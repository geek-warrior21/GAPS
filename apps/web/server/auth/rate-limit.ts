import { AuthError } from "./service";

/**
 * In-memory sliding-window limits for the public auth endpoints. Gaps runs as one Next.js
 * process (SPEC §7), so a per-process map is enough; per-account lockout still applies on top.
 */
export interface RateLimitRule {
  readonly limit: number;
  readonly windowMs: number;
}

export interface RateLimiter {
  /** Records one attempt for the key and reports whether it is within the limit. */
  hit(key: string): { readonly allowed: boolean; readonly retryAfterSeconds: number };
  reset(): void;
}

const MAX_TRACKED_KEYS = 10_000;

export function createRateLimiter(rule: RateLimitRule, now: () => number = Date.now): RateLimiter {
  const hits = new Map<string, number[]>();

  const prune = (time: number) => {
    for (const [key, stamps] of hits) {
      const live = stamps.filter((stamp) => time - stamp < rule.windowMs);
      if (live.length === 0) hits.delete(key);
      else hits.set(key, live);
    }
  };

  return {
    hit(key) {
      const time = now();
      if (hits.size >= MAX_TRACKED_KEYS) prune(time);
      const recent = (hits.get(key) ?? []).filter((stamp) => time - stamp < rule.windowMs);
      if (recent.length >= rule.limit) {
        hits.set(key, recent);
        const oldest = recent[0] ?? time;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + rule.windowMs - time) / 1000)),
        };
      }
      recent.push(time);
      hits.set(key, recent);
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}

/** Client address as reported by the reverse proxy (Caddy sets X-Forwarded-For). */
export function clientAddress(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

// Generous per-address limits: a whole school can share one address.
export const signupLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });
export const learnerLoginLimiter = createRateLimiter({ limit: 60, windowMs: 15 * 60 * 1000 });
export const googleStartLimiter = createRateLimiter({ limit: 60, windowMs: 15 * 60 * 1000 });
// Teacher and staff sign-in: far fewer people share an address; per-account lockout applies too.
export const staffLoginLimiter = createRateLimiter({ limit: 20, windowMs: 15 * 60 * 1000 });

export function enforceRateLimit(limiter: RateLimiter, req: Request): void {
  const result = limiter.hit(clientAddress(req));
  if (!result.allowed) {
    throw new AuthError(
      "Too many tries from this network. Please wait a few minutes and try again.",
      429,
      "RATE_LIMITED",
    );
  }
}
