import { describe, expect, it } from "vitest";
import { clientAddress, createRateLimiter } from "./rate-limit";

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
});
