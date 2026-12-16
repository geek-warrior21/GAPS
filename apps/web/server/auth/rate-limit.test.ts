import { describe, expect, it } from "vitest";
import {
  clientAddress,
  createRateLimiter,
  enforceAccountRateLimit,
  enforceRateLimit,
  readAuthRateLimitSettings,
} from "./rate-limit";

describe("auth rate limiter", () => {
  it("allows up to the limit inside the window, then refuses with a retry time", () => {
    let time = 1_000_000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 }, () => time);
    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(true);
    const refused = limiter.hit("a");
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBe(60);

    time += 30_000;
    expect(limiter.hit("a").retryAfterSeconds).toBe(30);
    time += 30_001;
    expect(limiter.hit("a").allowed).toBe(true);
  });

  it("keeps separate counts per key and clears on reset", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 }, () => 5);
    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("b").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(false);
    limiter.reset();
    expect(limiter.hit("a").allowed).toBe(true);
  });

  it("reads the first forwarded address", () => {
    const req = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    });
    expect(clientAddress(req)).toBe("203.0.113.7");
    expect(clientAddress(new Request("http://localhost/"))).toBe("unknown");
  });

  it("defaults to shared-network IP limits (200 sign-up / 300 sign-in) while keeping tight per-account limits", () => {
    const defaults = readAuthRateLimitSettings({});
    expect(defaults.signupIp).toEqual({ limit: 200, windowMs: 60 * 60 * 1000 });
    expect(defaults.signinIp).toEqual({ limit: 300, windowMs: 15 * 60 * 1000 });
    expect(defaults.signupAccount).toEqual({ limit: 5, windowMs: 60 * 60 * 1000 });
    expect(defaults.signinAccount).toEqual({ limit: 10, windowMs: 15 * 60 * 1000 });
    expect(defaults.staffIp).toEqual({ limit: 20, windowMs: 15 * 60 * 1000 });
  });

  it("reads configurable env limits and enforces identical generic copy for IP and account limits before resetting", () => {
    const cfg = readAuthRateLimitSettings({
      RATE_LIMIT_SIGNUP_IP_MAX: "2",
      RATE_LIMIT_SIGNUP_IP_WINDOW_MINUTES: "10",
      RATE_LIMIT_SIGNUP_ACCOUNT_MAX: "2",
      RATE_LIMIT_SIGNUP_ACCOUNT_WINDOW_MINUTES: "10",
      RATE_LIMIT_SIGNIN_IP_MAX: "3",
      RATE_LIMIT_SIGNIN_IP_WINDOW_MINUTES: "5",
      RATE_LIMIT_SIGNIN_ACCOUNT_MAX: "2",
      RATE_LIMIT_SIGNIN_ACCOUNT_WINDOW_MINUTES: "5",
    });
    expect(cfg.signupIp).toEqual({ limit: 2, windowMs: 10 * 60 * 1000 });
    expect(cfg.signupAccount).toEqual({ limit: 2, windowMs: 10 * 60 * 1000 });
    expect(cfg.signinIp).toEqual({ limit: 3, windowMs: 5 * 60 * 1000 });
    expect(cfg.signinAccount).toEqual({ limit: 2, windowMs: 5 * 60 * 1000 });

    let nowMs = 1_000_000;
    const ipLim = createRateLimiter(
      () => cfg.signupIp,
      () => nowMs,
    );
    const acctLim = createRateLimiter(
      () => cfg.signupAccount,
      () => nowMs,
    );
    const req = new Request("http://localhost/", { headers: { "x-forwarded-for": "203.0.113.9" } });

    enforceRateLimit(ipLim, req);
    enforceRateLimit(ipLim, req);
    let ipMsg = "";
    try {
      enforceRateLimit(ipLim, req);
    } catch (e) {
      ipMsg = (e as Error).message;
    }

    enforceAccountRateLimit(acctLim, "Learner@Example.com");
    enforceAccountRateLimit(acctLim, "learner@example.com");
    let acctMsg = "";
    try {
      enforceAccountRateLimit(acctLim, "learner@example.com");
    } catch (e) {
      acctMsg = (e as Error).message;
    }

    expect(ipMsg).toBe("Please wait a few minutes and try again.");
    expect(acctMsg).toBe(ipMsg);

    nowMs += 10 * 60 * 1000 + 1;
    expect(() => enforceRateLimit(ipLim, req)).not.toThrow();
    expect(() => enforceAccountRateLimit(acctLim, "learner@example.com")).not.toThrow();
  });
});
