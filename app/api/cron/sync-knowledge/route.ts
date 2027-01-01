// Nightly job (vercel.json): makes the assistant's knowledge_chunks match the database and data/knowledge.
import { isCronRequest } from "@/lib/cron";
import { getServerMessages } from "@/lib/i18n";
import { retrieverMode } from "@/lib/rag/mode";
import { reconcileKnowledge } from "@/lib/rag/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const m = await getServerMessages();
  if (!isCronRequest(request)) {
    return Response.json({ status: "Error", message: m.cronUnauthorized }, { status: 401 });
  }

  const embed = retrieverMode() === "pgvector" ? (await import("@/lib/rag/embed")).embedPassages : undefined;
  const { stored, removed, notEmbedded, failed } = await reconcileKnowledge({ embed });
  for (const { kind, error } of failed) console.error(`knowledge sync: ${kind} failed:`, error);

  const counts = { stored, removed, notEmbedded, failed: failed.map((f) => f.kind) };
  if (failed.length) return Response.json({ status: "Error", message: m.cronSyncFailed, ...counts }, { status: 500 });
  return Response.json({ status: "Success", ...counts });
}
