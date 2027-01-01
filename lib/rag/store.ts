import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { toSearchText } from "@/lib/rag/normalize";
import { toVectorLiteral } from "@/lib/rag/fusion";
import type { ChunkInput } from "@/lib/rag/types";

const UPSERT_BATCH_SIZE = 50;

function row(chunk: ChunkInput, embedding: number[] | null): Prisma.Sql {
  const vector = embedding ? Prisma.sql`${toVectorLiteral(embedding)}::vector` : Prisma.sql`NULL::vector`;
  return Prisma.sql`(${chunk.sourceKey}, ${chunk.kind}, ${chunk.lang}, ${chunk.title}, ${chunk.content}, ${toSearchText(
    chunk.title,
    chunk.content,
  )}, ${chunk.sourceName ?? null}, ${chunk.sourceUrl ?? null}, ${chunk.sourceDate ?? null}, ${vector}, NOW(), NOW())`;
}

/**
 * Insert or update chunks keyed on sourceKey. A null embedding never wipes an existing one unless the
 * title or content changed (then the old vector would be stale, so it is cleared). Returns how many
 * chunks were written.
 */
export async function upsertChunks(chunks: ChunkInput[], embeddings: (number[] | null)[]): Promise<number> {
  if (chunks.length !== embeddings.length) {
    throw new Error(`upsertChunks: ${chunks.length} chunks but ${embeddings.length} embeddings`);
  }
  // A duplicate sourceKey inside one INSERT would make Postgres reject the statement; last one wins.
  const bySource = new Map<string, { chunk: ChunkInput; embedding: number[] | null }>();
  chunks.forEach((chunk, i) => bySource.set(chunk.sourceKey, { chunk, embedding: embeddings[i] ?? null }));
  const items = [...bySource.values()];

  for (let start = 0; start < items.length; start += UPSERT_BATCH_SIZE) {
    const rows = items.slice(start, start + UPSERT_BATCH_SIZE).map((i) => row(i.chunk, i.embedding));
    await prisma.$executeRaw`
      INSERT INTO knowledge_chunks
        ("sourceKey", "kind", "lang", "title", "content", "searchText", "sourceName", "sourceUrl", "sourceDate", "embedding", "createdAt", "updatedAt")
      VALUES ${Prisma.join(rows)}
      ON CONFLICT ("sourceKey") DO UPDATE SET
        "kind" = EXCLUDED."kind",
        "lang" = EXCLUDED."lang",
        "title" = EXCLUDED."title",
        "content" = EXCLUDED."content",
        "searchText" = EXCLUDED."searchText",
        "sourceName" = EXCLUDED."sourceName",
        "sourceUrl" = EXCLUDED."sourceUrl",
        "sourceDate" = EXCLUDED."sourceDate",
        "embedding" = CASE
          WHEN EXCLUDED."embedding" IS NOT NULL THEN EXCLUDED."embedding"
          WHEN knowledge_chunks."title" = EXCLUDED."title" AND knowledge_chunks."content" = EXCLUDED."content"
            THEN knowledge_chunks."embedding"
          ELSE NULL
        END,
        "updatedAt" = NOW()`;
  }
  return items.length;
}

export async function countChunks(): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM knowledge_chunks`;
  return Number(rows[0]?.count ?? 0);
}

/**
 * Remove chunks of the given kinds whose sourceKey is no longer produced (deleted recipe, shorter document...).
 * Refuses to run with an empty keep-list so a failed build can never wipe the table.
 * `candidates` limits the deletion to keys that were already stored before the caller read its source rows,
 * so a chunk written while a long run was in progress is never removed by it.
 */
export async function deleteStaleChunks(kinds: string[], keepKeys: string[], candidates?: string[]): Promise<number> {
  if (kinds.length === 0 || keepKeys.length === 0 || candidates?.length === 0) return 0;
  const among = candidates ? Prisma.sql`AND "sourceKey" IN (${Prisma.join(candidates)})` : Prisma.empty;
  // Prisma.join expands to one parameter per value, which every driver adapter handles (an array parameter does not).
  return prisma.$executeRaw`
    DELETE FROM knowledge_chunks
    WHERE kind IN (${Prisma.join(kinds)}) AND "sourceKey" NOT IN (${Prisma.join(keepKeys)}) ${among}`;
}

/** What is stored for one kind, and whether each chunk already has a vector. */
export async function storedChunks(kind: string): Promise<{ sourceKey: string; title: string; content: string; embedded: boolean }[]> {
  return prisma.$queryRaw`
    SELECT "sourceKey", "title", "content", "embedding" IS NOT NULL AS "embedded"
    FROM knowledge_chunks WHERE kind = ${kind}`;
}

/**
 * Remove the chunks of ONE row (`baseKey` such as "kitchen:12") that are not in `keepKeys`. An empty keep-list removes
 * them all, so only call this after the row was read successfully.
 */
export async function deleteRowChunks(baseKey: string, keepKeys: string[] = []): Promise<number> {
  const keep = keepKeys.length ? Prisma.sql`AND "sourceKey" NOT IN (${Prisma.join(keepKeys)})` : Prisma.empty;
  return prisma.$executeRaw`DELETE FROM knowledge_chunks WHERE "sourceKey" LIKE ${`${baseKey}:%`} ${keep}`;
}
