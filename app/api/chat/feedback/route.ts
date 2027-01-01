import { getSessionUser } from "@/lib/auth";
import { describeFailure } from "@/lib/describeFailure";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { FEEDBACK_RATE_LIMIT, MAX_FEEDBACK_BODY_CHARS } from "@/lib/rag/constants";
import { createRequestLog } from "@/lib/rag/log";
import { feedbackRequestSchema } from "@/lib/rag/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (status: number, headers: Record<string, string> = {}): Response =>
  new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FEEDBACK_BODY_CHARS) return null;
  try {
    const text = await request.text();
    return text.length > MAX_FEEDBACK_BODY_CHARS ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** A thumbs up or down on one answer. Nothing is stored: the log record is the feedback. */
export async function POST(request: Request): Promise<Response> {
  const parsed = feedbackRequestSchema.safeParse(await readBody(request));
  if (!parsed.success) return reply(400);
  const { requestId, rating, mode } = parsed.data;
  const log = createRequestLog(requestId);
  try {
    const user = await getSessionUser();
    const key = user ? `feedback:user:${user.id}` : `feedback:ip:${getClientIp(request)}`;
    const limit = await rateLimit(key, FEEDBACK_RATE_LIMIT);
    if (!limit.ok) return reply(429, { "Retry-After": String(limit.retryAfter) });
    log({ stage: "feedback", rating, mode });
    return reply(204);
  } catch (error) {
    log({ stage: "feedback", outcome: "error", error: describeFailure(error) });
    return reply(500);
  }
}
