// Keeps knowledge_chunks in step with the app's data. Used by `npm run ingest`, by the nightly cron route and,
// for one kitchen at a time, by the server actions that change kitchens (see lib/rag/syncAfterSave.ts).
// Nothing here loads the embedding model: callers that want vectors pass an `embed` function.
import { prisma } from "@/lib/prisma";
import { kitchenToChunks } from "@/lib/rag/chunking";
import { curatedChunks, kitchenChunks, recipeChunks, tipChunks } from "@/lib/rag/sources";
import { deleteRowChunks, deleteStaleChunks, storedChunks, upsertChunks } from "@/lib/rag/store";
import type { ChunkInput } from "@/lib/rag/types";

const EMBED_BATCH = 16;

export type Embed = (texts: string[]) => Promise<(number[] | null)[]>;

/** One kind of chunk and how to build all of its chunks. `load` must throw when the source cannot be read. */
export interface ChunkSource {
  kind: string;
  load: () => Promise<ChunkInput[]>;
}

export function appSources(knowledgeDir?: string): ChunkSource[] {
  return [
    { kind: "RECIPE", load: recipeChunks },
    { kind: "TIP", load: tipChunks },
    { kind: "KITCHEN", load: kitchenChunks },
    { kind: "DOCUMENT", load: () => curatedChunks(knowledgeDir) },
  ];
}

export interface SyncReport {
  chunks: ChunkInput[];
  stored: number;
  removed: number;
  /** Chunks sent to `embed` that came back without a vector. */
  notEmbedded: number;
  failed: { kind: string; error: unknown }[];
}

export interface SyncOptions {
  sources?: ChunkSource[];
  embed?: Embed;
  /** Embed every chunk again, not only the new, changed or vectorless ones. */
  reembedAll?: boolean;
}

/**
 * Upsert every chunk of every source and delete the ones whose row or document is gone. A source that cannot be read
 * is reported and left as it is; a source that yields nothing deletes nothing, so a wrong or empty database or folder
 * never wipes stored chunks. Without `embed`, vectors of unchanged text are kept (see upsertChunks).
 */
export async function reconcileKnowledge(options: SyncOptions = {}): Promise<SyncReport> {
  const report: SyncReport = { chunks: [], stored: 0, removed: 0, notEmbedded: 0, failed: [] };
  for (const { kind, load } of options.sources ?? appSources()) {
    try {
      // Read what is stored first: only these keys may be deleted as stale.
      const before = await storedChunks(kind);
      const chunks = await load();
      report.chunks.push(...chunks);

      const vectors = new Map<string, number[] | null>();
      if (options.embed) {
        const embedded = new Map(before.filter((c) => c.embedded).map((c) => [c.sourceKey, c]));
        const pending = chunks.filter((c) => {
          const old = embedded.get(c.sourceKey);
          return options.reembedAll || !old || old.title !== c.title || old.content !== c.content;
        });
        for (let i = 0; i < pending.length; i += EMBED_BATCH) {
          const batch = pending.slice(i, i + EMBED_BATCH);
          const result = await options.embed(batch.map((c) => c.content));
          batch.forEach((c, j) => vectors.set(c.sourceKey, result[j] ?? null));
        }
        report.notEmbedded += [...vectors.values()].filter((v) => v === null).length;
      }

      report.stored += await upsertChunks(chunks, chunks.map((c) => vectors.get(c.sourceKey) ?? null));
      report.removed += await deleteStaleChunks([kind], chunks.map((c) => c.sourceKey), before.map((c) => c.sourceKey));
    } catch (error) {
      report.failed.push({ kind, error });
    }
  }
  return report;
}

/**
 * Bring the chunks of one kitchen up to date, or remove them when the kitchen no longer exists. No vectors are computed:
 * changed text loses its old one until the nightly job or `npm run ingest` adds it (full-text search meanwhile).
 */
export async function syncKitchen(id: number): Promise<void> {
  if (!Number.isInteger(id)) return;
  const row = await prisma.kitchen.findUnique({ where: { id } });
  const chunks = row ? kitchenToChunks(row) : [];
  await upsertChunks(chunks, chunks.map(() => null));
  await deleteRowChunks(`kitchen:${id}`, chunks.map((c) => c.sourceKey));
}
