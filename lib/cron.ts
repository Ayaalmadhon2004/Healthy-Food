/**
 * Whether a request may run a scheduled job: Vercel Cron sends CRON_SECRET as a Bearer token.
 * Without the secret the job routes are only reachable outside production.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return secret ? request.headers.get("authorization") === `Bearer ${secret}` : process.env.NODE_ENV !== "production";
}
