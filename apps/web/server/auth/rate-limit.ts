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
  /** Reports whether the key has used up its limit, without recording anything. */
  isLimited(key: string): boolean;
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
    isLimited(key) {
      const time = now();
      const recent = (hits.get(key) ?? []).filter((stamp) => time - stamp < rule.windowMs);
      return recent.length >= rule.limit;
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

// Class codes (lookup and join share these): only codes that find no class count, so a learner
// who mistypes 10 times in an hour, or an address that does 30 times, waits.
export const classCodeLearnerLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 });
export const classCodeAddressLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

export const CLASS_CODE_RATE_LIMITED_MESSAGE =
  "Let's take a short break from codes. Please try again in a little while.";

/** Refuses a class-code request when the learner or their address has used up its tries. */
export function assertClassCodeTriesLeft(studentId: string, req: Request): void {
  if (
    classCodeLearnerLimiter.isLimited(studentId) ||
    classCodeAddressLimiter.isLimited(clientAddress(req))
  ) {
    throw new AuthError(CLASS_CODE_RATE_LIMITED_MESSAGE, 429, "RATE_LIMITED");
  }
}

/** Counts one code that found no class against the learner and their address. */
export function recordFailedClassCode(studentId: string, req: Request): void {
  classCodeLearnerLimiter.hit(studentId);
  classCodeAddressLimiter.hit(clientAddress(req));
}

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
