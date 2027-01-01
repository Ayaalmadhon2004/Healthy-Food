// The daily budget of model calls that cost money or a free quota (Gemini, Claude), counted in the rate_limits table.
// A spent budget never fails a request: the caller answers with the key-less extractive generator instead. Unlike the
// question rate limit this fails CLOSED: if the calls cannot be counted, none is made.
import { describeFailure } from "@/lib/describeFailure";
import { MODEL_BUDGET_WARN_SHARE, MODEL_BUDGET_WINDOW_MS, MODEL_DAILY_LIMITS } from "@/lib/rag/constants";
import { noLog } from "@/lib/rag/log";
import type { RequestLog } from "@/lib/rag/log";

/** Counts one hit and returns the new count, or null when unknown. May throw. */
export type HitCounter = (key: string, windowMs: number) => Promise<{ count: number } | null>;

/** A whole number from 0 up; anything else keeps the default. 0 switches model calls off. */
function limitFrom(value: string | undefined, fallback: number): number {
  const text = value?.trim() ?? "";
  return /^\d+$/.test(text) ? Number(text) : fallback;
}

export function modelLimits(env: NodeJS.ProcessEnv = process.env): { perUser: number; total: number } {
  return {
    perUser: limitFrom(env.LLM_DAILY_LIMIT_PER_USER, MODEL_DAILY_LIMITS.perUser),
    total: limitFrom(env.LLM_DAILY_LIMIT_TOTAL, MODEL_DAILY_LIMITS.total),
  };
}

const databaseCounter: HitCounter = async (key, windowMs) => (await import("@/lib/rateLimit")).countHit(key, windowMs);

/**
 * True when one more model call may be made for this visitor ("user:<id>" or "ip:<address>"), and counts it.
 * The visitor's budget is checked first, so someone who has spent theirs does not use up the site's.
 */
export async function takeModelBudget(
  visitor: string,
  { log = noLog, env = process.env, count = databaseCounter }: { log?: RequestLog; env?: NodeJS.ProcessEnv; count?: HitCounter } = {},
): Promise<boolean> {
  const limits = modelLimits(env);
  const budgets = [
    { scope: "user", key: `llm:day:${visitor}`, limit: limits.perUser },
    { scope: "system", key: "llm:day:all", limit: limits.total },
  ] as const;
  for (const { scope, key, limit } of budgets) {
    let used: number;
    try {
      const hit = limit > 0 ? await count(key, MODEL_BUDGET_WINDOW_MS) : { count: 1 };
      if (!hit) throw new Error("no count");
      used = hit.count;
    } catch (error) {
      log({ stage: "budget", outcome: "error", scope, error: describeFailure(error) });
      return false;
    }
    if (used > limit) {
      log({ stage: "budget", outcome: "exhausted", scope, limit });
      return false;
    }
    if (used === Math.ceil(limit * MODEL_BUDGET_WARN_SHARE)) log({ stage: "budget", outcome: "warning", scope, used, limit });
  }
  return true;
}
