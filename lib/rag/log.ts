// One JSON line per stage of an assistant request, readable in the platform's log view (docs/operations/assistant-logs.md).
// Privacy: only the fields listed in LogFields are written, and each is a number, a fixed word or an error name. There is
// no field for the question, the answer, the history, a key, an address, a user id or anything about someone's health.
import type { ChatAnswerMode } from "@/lib/rag/types";

export type LogStage = "request" | "triage" | "recipe_lookup" | "retrieval" | "budget" | "generation" | "output_check" | "feedback";
export type LogOutcome = "ok" | "error" | "aborted" | "rate_limited" | "invalid_request" | "warning" | "exhausted" | "blocked";

export interface LogFields {
  stage: LogStage;
  /** Duration in whole milliseconds. */
  ms?: number;
  outcome?: LogOutcome;
  status?: number;
  mode?: ChatAnswerMode;
  /** Passages that will be used for the answer. */
  chunks?: number;
  provider?: "extractive" | "gemini" | "anthropic";
  inputTokens?: number;
  outputTokens?: number;
  rating?: "up" | "down";
  /** Which daily model budget: one visitor's or the whole site's. */
  scope?: "user" | "system";
  /** Model calls counted in the current window, and the limit. */
  used?: number;
  limit?: number;
  /** Which output check stopped a model answer. */
  rule?: "medicine" | "dose" | "allergy";
  /** Built by describeFailure, or an HTTP status: never an error message. */
  error?: string;
}

export type RequestLog = (fields: LogFields) => void;

const KEYS = ["stage", "ms", "outcome", "status", "mode", "chunks", "provider", "inputTokens", "outputTokens", "rating", "scope", "used", "limit", "rule", "error"] as const;

export const noLog: RequestLog = () => {};

export const newRequestId = (): string => crypto.randomUUID();

/** Milliseconds since `start`, a value of performance.now(). */
export const since = (start: number): number => Math.round(performance.now() - start);

/** A logger bound to one request. Records with an error go to console.error so the platform marks them as errors. */
export function createRequestLog(requestId: string): RequestLog {
  return (fields) => {
    // Copy key by key: an extra property on the object passed in must never reach the log.
    const record: Record<string, unknown> = { log: "assistant", requestId };
    for (const key of KEYS) if (fields[key] !== undefined) record[key] = fields[key];
    const write = fields.outcome === "error" ? console.error : fields.outcome === "warning" || fields.outcome === "exhausted" ? console.warn : console.log;
    write(JSON.stringify(record));
  };
}
