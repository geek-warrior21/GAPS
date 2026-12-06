import { createHash, timingSafeEqual } from "node:crypto";
import { createRateLimiter } from "../auth/rate-limit";
import { log } from "../log";

/** OPS_TICK_TOKEN shorter than this is treated as unset (the tick then refuses every call). */
export const MIN_TICK_TOKEN_LENGTH = 32;

/** hPanel cron calls once every 5 minutes; this leaves room for a manual call or a retry. */
export const tickLimiter = createRateLimiter({ limit: 12, windowMs: 5 * 60 * 1000 });

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Session 10: the tick needs `Authorization: Bearer <OPS_TICK_TOKEN>`. The token is compared in
 * constant time (as fixed-length digests) and is never read from the URL, where it would end up
 * in access logs.
 */
export function isTickAuthorized(
  req: Request,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const expected = env.OPS_TICK_TOKEN?.trim() ?? "";
  if (expected.length < MIN_TICK_TOKEN_LENGTH) return false;
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer ([^\s]+)$/.exec(header.trim());
  const given = match?.[1] ?? "";
  return timingSafeEqual(digest(given), digest(expected)) && given.length > 0;
}

/**
 * Pings a Healthchecks.io-style URL after a successful run (tick or backup). The request carries
 * nothing: no body, no learner data, no counts. Failures are logged and never fail the caller.
 */
export async function pingHealthcheck(
  url: string | undefined,
  label: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const target = url?.trim();
  if (!target) return false;
  if (!/^https:\/\//.test(target)) {
    log.warn("ops.healthcheck.not_https", { label });
    return false;
  }
  try {
    const res = await fetchImpl(target, { method: "GET", signal: AbortSignal.timeout(5000) });
    if (!res.ok) log.warn("ops.healthcheck.failed", { label, status: res.status });
    return res.ok;
  } catch (err) {
    log.warn("ops.healthcheck.failed", {
      label,
      error: err instanceof Error ? err.name : "unknown",
    });
    return false;
  }
}
