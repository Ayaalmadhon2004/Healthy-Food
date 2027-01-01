import { getServerMessages } from "@/lib/i18n";
import { getSessionUser } from "@/lib/auth";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { CHAT_RATE_LIMIT, MAX_CHAT_BODY_CHARS } from "@/lib/rag/constants";
import { describeFailure, encodeSseEvent, isSafetyQuestion, runChat } from "@/lib/rag/chat";
import { createRequestLog, newRequestId, since } from "@/lib/rag/log";
import type { LogOutcome, RequestLog } from "@/lib/rag/log";
import { chatRequestSchema } from "@/lib/rag/types";
import type { ChatAnswerMode, ChatEvent } from "@/lib/rag/types";
import { toLang } from "@/lib/types";

export const runtime = "nodejs";
// Always dynamic: the answer depends on the request and must never be cached.
export const dynamic = "force-dynamic";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;

interface RequestContext {
  id: string;
  startedAt: number;
  log: RequestLog;
}

/** Streams the events and writes the "request" record, once, when the stream ends for any reason. */
function sseResponse(events: AsyncIterator<ChatEvent>, abort: AbortController, request: RequestContext, status = HTTP_OK, extra: Record<string, string> = {}): Response {
  const encoder = new TextEncoder();
  let mode: ChatAnswerMode | undefined;
  let outcome: LogOutcome | undefined;
  let logged = false;
  const finish = (): void => {
    if (logged) return;
    logged = true;
    request.log({ stage: "request", ms: since(request.startedAt), status, mode, outcome: outcome ?? "aborted" });
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) {
          finish();
          controller.close();
          return;
        }
        const event = next.value;
        if (event.type === "meta") mode = event.mode;
        else if (event.type === "done") outcome = "ok";
        else if (event.type === "error") outcome = event.code === "rate_limited" ? "rate_limited" : "error";
        controller.enqueue(encoder.encode(encodeSseEvent(event)));
      } catch (error) {
        // Never log the question; the error name is enough.
        outcome = "error";
        request.log({ stage: "request", ms: since(request.startedAt), status, mode, outcome, error: describeFailure(error) });
        logged = true;
        controller.enqueue(encoder.encode(encodeSseEvent({ type: "error", code: "unavailable" })));
        controller.close();
      }
    },
    async cancel() {
      abort.abort();
      await events.return?.();
      finish();
    },
  });
  return new Response(body, { status, headers: { ...SSE_HEADERS, "X-Request-Id": request.id, ...extra } });
}

async function* single(event: ChatEvent): AsyncGenerator<ChatEvent> {
  yield event;
}

export async function POST(request: Request): Promise<Response> {
  const id = newRequestId();
  const context: RequestContext = { id, startedAt: performance.now(), log: createRequestLog(id) };
  try {
    return await answer(request, context);
  } catch (error) {
    context.log({ stage: "request", ms: since(context.startedAt), status: HTTP_SERVER_ERROR, outcome: "error", error: describeFailure(error) });
    throw error;
  }
}

async function answer(request: Request, context: RequestContext): Promise<Response> {
  // Refuse oversized bodies before reading them into memory; the text is parsed by hand so the cap also holds without a Content-Length.
  let payload: unknown = null;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!(declared > MAX_CHAT_BODY_CHARS)) {
    try {
      const text = await request.text();
      payload = text.length > MAX_CHAT_BODY_CHARS ? null : JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  const parsed = chatRequestSchema.safeParse(payload);
  if (!parsed.success) {
    const requested = typeof payload === "object" && payload !== null && "lang" in payload ? (payload as { lang?: unknown }).lang : undefined;
    const m = await getServerMessages(toLang(typeof requested === "string" ? requested : undefined));
    context.log({ stage: "request", ms: since(context.startedAt), status: HTTP_BAD_REQUEST, outcome: "invalid_request" });
    return Response.json({ error: m.chat.invalidRequest }, { status: HTTP_BAD_REQUEST, headers: { "Cache-Control": "no-store", "X-Request-Id": context.id } });
  }

  // Guests are allowed: the key is the signed-in user when there is one, otherwise the client address.
  const user = await getSessionUser();
  const visitor = user ? `user:${user.id}` : `ip:${getClientIp(request)}`;
  const limit = await rateLimit(`chat:${visitor}`, CHAT_RATE_LIMIT);
  const abort = new AbortController();
  // A shared address can use up the allowance; that must never hide an emergency reply.
  if (!limit.ok && !isSafetyQuestion(parsed.data)) {
    return sseResponse(single({ type: "error", code: "rate_limited", retryAfter: limit.retryAfter }), abort, context, HTTP_TOO_MANY_REQUESTS, {
      "Retry-After": String(limit.retryAfter),
    });
  }

  // Stop the upstream model call as soon as the visitor goes away.
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });
  return sseResponse(runChat(parsed.data, { signal: abort.signal, visitor, log: context.log }), abort, context);
}
