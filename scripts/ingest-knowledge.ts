// Builds every knowledge chunk (recipes, tips, kitchens, curated documents), embeds them and upserts.
//   npm run ingest               full run (needs DATABASE_URL and the embedding model)
//   npm run ingest -- --dry-run  validate + print counts; no database, no model, works offline
//   --dir <path>                 read curated documents from another folder (default data/knowledge)
import { loadCuratedDocuments, KNOWLEDGE_DIR } from "@/lib/rag/sources";
import { curatedToChunks } from "@/lib/rag/chunking";
import type { ChunkInput } from "@/lib/rag/types";

let usedDatabase = false;

function summarize(chunks: ChunkInput[]): string[] {
  const counts = new Map<string, number>();
  for (const c of chunks) {
    const key = `${c.kind}/${c.lang}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const lines = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `  ${k.padEnd(14)} ${n}`);
  lines.push(`  ${"total".padEnd(14)} ${chunks.length}`);
  return lines;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const dirIndex = args.indexOf("--dir");
  const dir = dirIndex >= 0 ? args[dirIndex + 1] : KNOWLEDGE_DIR;

  const { documents, problems } = await loadCuratedDocuments(dir);
  if (problems.length) {
    console.error("Curated documents are invalid:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  const curated = documents.flatMap(curatedToChunks);

  if (dryRun) {
    console.log(`Dry run: ${documents.length} curated document(s) valid in ${dir}`);
    if (documents.length === 0) console.warn("Warning: no curated documents found.");
    console.log("Curated chunks:");
    for (const line of summarize(curated)) console.log(line);
    console.log("Recipes, tips and kitchens are read from the database on a real run; nothing was written.");
    return;
  }

  usedDatabase = true;
  const { retrieverMode } = await import("@/lib/rag/mode");
  const useEmbeddings = retrieverMode() === "pgvector";
  const embed = useEmbeddings ? (await import("@/lib/rag/embed")).embedPassages : undefined;
  const { appSources, reconcileKnowledge } = await import("@/lib/rag/sync");

  const report = await reconcileKnowledge({ sources: appSources(dir), embed, reembedAll: true });
  console.log(`Built ${report.chunks.length} chunks:`);
  for (const line of summarize(report.chunks)) console.log(line);
  console.log(`Upserted ${report.stored} chunks.`);
  if (report.removed) console.log(`Removed ${report.removed} stale chunk(s).`);
  if (report.notEmbedded) console.warn(`${report.notEmbedded} chunk(s) have no embedding (embedder unavailable): full-text search only.`);
  for (const { kind, error } of report.failed) console.error(`${kind} was not synced:`, error);
  if (report.failed.length) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    // Close the pool opened by lib/prisma so the process can exit.
    if (usedDatabase) import("@/lib/prisma").then(({ prisma }) => prisma.$disconnect()).catch(() => undefined);
  });
