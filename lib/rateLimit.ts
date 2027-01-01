import { describeFailure } from "@/lib/describeFailure";
import { prisma } from "@/lib/prisma";
import { decide, getClientIp } from "@/lib/rateLimitCore";
import type { RateLimitOptions, RateLimitResult } from "@/lib/rateLimitCore";

export type { RateLimitOptions, RateLimitResult };
export { getClientIp };

const CLEANUP_PROBABILITY = 0.01;
const MS_PER_SECOND = 1000;
// The table is shared by windows of different lengths, up to the day-long model budget (lib/rag/budget.ts). Cleanup
// runs with one caller's window, so it must keep every row for at least the longest one.
const MIN_RETENTION_MS = 24 * 3600 * MS_PER_SECOND;

interface HitRow {
  count: number;
  remaining_ms: number;
}

/**
 * Counts one hit in the fixed window of `key` and returns the new state, or null when no row came back. A single
 * INSERT ... ON CONFLICT DO UPDATE makes the increment atomic across concurrent requests and instances; the database
 * clock is used so instances cannot disagree about window boundaries. Throws when the database is unavailable.
 */
export async function countHit(key: string, windowMs: number): Promise<{ count: number; remainingMs: number } | null> {
  const rows = await prisma.$queryRaw<HitRow[]>`
    INSERT INTO "rate_limits" ("key", "windowStart", "count")
    VALUES (${key}, (now() AT TIME ZONE 'UTC'), 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "rate_limits"."windowStart" + (${windowMs}::double precision * interval '1 millisecond') <= (now() AT TIME ZONE 'UTC')
        THEN 1 ELSE "rate_limits"."count" + 1 END,
      "windowStart" = CASE
        WHEN "rate_limits"."windowStart" + (${windowMs}::double precision * interval '1 millisecond') <= (now() AT TIME ZONE 'UTC')
        THEN (now() AT TIME ZONE 'UTC') ELSE "rate_limits"."windowStart" END
    RETURNING "count",
      (EXTRACT(EPOCH FROM ("windowStart" + (${windowMs}::double precision * interval '1 millisecond') - (now() AT TIME ZONE 'UTC'))) * ${MS_PER_SECOND})::double precision AS remaining_ms`;

  const row = rows[0];
  return row ? { count: Number(row.count), remainingMs: Number(row.remaining_ms) } : null;
}

/**
 * Durable fixed-window limiter backed by PostgreSQL. Fails open (and logs) if the database is unavailable.
 */
export async function rateLimit(key: string, opts: RateLimitOptions): Promise<RateLimitResult> {
  const { limit, windowMs } = opts;
  try {
    const hit = await countHit(key, windowMs);
    if (!hit) return { ok: true, retryAfter: 0 };

    if (Math.random() < CLEANUP_PROBABILITY) void cleanupExpired(windowMs);

    // Express the DB result as a WindowState relative to "now = 0".
    return decide({ windowStart: hit.remainingMs - windowMs, count: hit.count }, 0, { limit, windowMs });
  } catch (error) {
    // Names and codes only: a database message can quote the key, which holds an address or a user id.
    console.error("Rate limiter unavailable, failing open:", describeFailure(error));
    return { ok: true, retryAfter: 0 };
  }
}

async function cleanupExpired(windowMs: number): Promise<void> {
  try {
    const retention = Math.max(windowMs, MIN_RETENTION_MS);
    await prisma.$executeRaw`
      DELETE FROM "rate_limits"
      WHERE "windowStart" < (now() AT TIME ZONE 'UTC') - (${retention}::double precision * interval '1 millisecond')`;
  } catch (error) {
    console.error("Rate limit cleanup failed:", describeFailure(error));
  }
}
