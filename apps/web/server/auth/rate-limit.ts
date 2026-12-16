import { SERVER_ERRORS } from "../server-errors";
import { AuthError } from "./service";

/**
 * In-memory sliding-window limits for the public auth endpoints. Gaps runs as one Next.js
 * process (SPEC §7), so a per-process map is enough; per-account lockout still applies on top.
 */
export interface RateLimitRule {
  readonly limit: number;
  readonly windowMs: number;
}

export interface AuthRateLimitSettings {
  readonly signupIp: RateLimitRule;
  readonly signupAccount: RateLimitRule;
  readonly signinIp: RateLimitRule;
  readonly signinAccount: RateLimitRule;
  readonly staffIp: RateLimitRule;
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number = 10_000): number {
  const n = Number.parseInt(raw?.trim() ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

export function readAuthRateLimitSettings(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AuthRateLimitSettings {
  const MIN = 60 * 1000;
  const signupIpLimit = readPositiveInt(env.RATE_LIMIT_SIGNUP_IP_MAX, 200);
  const signupIpWindowMs = readPositiveInt(env.RATE_LIMIT_SIGNUP_IP_WINDOW_MINUTES, 60) * MIN;
  const signupAccountLimit = readPositiveInt(env.RATE_LIMIT_SIGNUP_ACCOUNT_MAX, 5);
  const signupAccountWindowMs =
    readPositiveInt(env.RATE_LIMIT_SIGNUP_ACCOUNT_WINDOW_MINUTES, 60) * MIN;

  const signinIpLimit = readPositiveInt(env.RATE_LIMIT_SIGNIN_IP_MAX, 300);
  const signinIpWindowMs = readPositiveInt(env.RATE_LIMIT_SIGNIN_IP_WINDOW_MINUTES, 15) * MIN;
  const signinAccountLimit = readPositiveInt(env.RATE_LIMIT_SIGNIN_ACCOUNT_MAX, 10);
  const signinAccountWindowMs =
    readPositiveInt(env.RATE_LIMIT_SIGNIN_ACCOUNT_WINDOW_MINUTES, 15) * MIN;

  return {
    signupIp: { limit: signupIpLimit, windowMs: signupIpWindowMs },
    signupAccount: { limit: signupAccountLimit, windowMs: signupAccountWindowMs },
    signinIp: { limit: signinIpLimit, windowMs: signinIpWindowMs },
    signinAccount: { limit: signinAccountLimit, windowMs: signinAccountWindowMs },
    staffIp: { limit: Math.min(20, signinIpLimit), windowMs: signinIpWindowMs },
  };
}

export interface RateLimiter {
  /** Records one attempt for the key and reports whether it is within the limit. */
  hit(key: string): { readonly allowed: boolean; readonly retryAfterSeconds: number };
  /** Reports whether the key has used up its limit, without recording anything. */
  isLimited(key: string): boolean;
  reset(): void;
}

const MAX_TRACKED_KEYS = 10_000;

export function createRateLimiter(
  ruleOrGetter: RateLimitRule | (() => RateLimitRule),
  now: () => number = Date.now,
): RateLimiter {
  const hits = new Map<string, number[]>();
  const getRule = typeof ruleOrGetter === "function" ? ruleOrGetter : () => ruleOrGetter;

  const prune = (time: number, windowMs: number) => {
    for (const [key, stamps] of hits) {
      const live = stamps.filter((stamp) => time - stamp < windowMs);
      if (live.length === 0) hits.delete(key);
      else hits.set(key, live);
    }
  };

  return {
    hit(key) {
      const time = now();
      const rule = getRule();
      if (hits.size >= MAX_TRACKED_KEYS) prune(time, rule.windowMs);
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
      const rule = getRule();
      const recent = (hits.get(key) ?? []).filter((stamp) => time - stamp < rule.windowMs);
      return recent.length >= rule.limit;
    },
    reset() {
      hits.clear();
    },
  };
}

function withPairedReset(primary: RateLimiter, secondary: RateLimiter): RateLimiter {
  return {
    hit: (key) => primary.hit(key),
    isLimited: (key) => primary.isLimited(key),
    reset: () => {
      primary.reset();
      secondary.reset();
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

export const signupAccountLimiter = createRateLimiter(
  () => readAuthRateLimitSettings().signupAccount,
);
export const learnerLoginAccountLimiter = createRateLimiter(
  () => readAuthRateLimitSettings().signinAccount,
);
export const staffLoginAccountLimiter = createRateLimiter(
  () => readAuthRateLimitSettings().signinAccount,
);

// Generous per-address limits: a whole school can share one address.
export const signupLimiter = withPairedReset(
  createRateLimiter(() => readAuthRateLimitSettings().signupIp),
  signupAccountLimiter,
);
export const learnerLoginLimiter = withPairedReset(
  createRateLimiter(() => readAuthRateLimitSettings().signinIp),
  learnerLoginAccountLimiter,
);
export const googleStartLimiter = createRateLimiter(() => readAuthRateLimitSettings().signinIp);
// Teacher and staff sign-in: far fewer people share an address; per-account lockout applies too.
export const staffLoginLimiter = withPairedReset(
  createRateLimiter(() => readAuthRateLimitSettings().staffIp),
  staffLoginAccountLimiter,
);

// Class codes (lookup and join share these): only codes that find no class count, so a learner
// who mistypes 10 times in an hour, or an address that does 30 times, waits.
export const classCodeLearnerLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 });
export const classCodeAddressLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

export const CLASS_CODE_RATE_LIMITED_MESSAGE = SERVER_ERRORS.classCodeRateLimited;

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
    throw new AuthError(SERVER_ERRORS.networkRateLimited, 429, "RATE_LIMITED");
  }
}

export function enforceAccountRateLimit(limiter: RateLimiter, accountKey: string): void {
  const normalized = accountKey.trim().toLowerCase();
  if (!normalized) return;
  const result = limiter.hit(normalized);
  if (!result.allowed) {
    throw new AuthError(SERVER_ERRORS.networkRateLimited, 429, "RATE_LIMITED");
  }
}
