import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { aiBudgetMonths, and, eq, featureFlags, getDb, gte, llmCalls, lt } from "@gaps/db";
import { describeBudget } from "./admin/console-service";
import { createModelCaller } from "./ai/gateway";
import { isModelOffReason } from "./solve/chat";

/**
 * Session 11, task 4: ISOQUANT error classes through the gateway, from fixture replies (fetch is
 * stubbed; no real model call). Each class: how many requests went out, what was waited, what the
 * caller gets, and the retry decision llm_calls keeps.
 */

const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
};

const db = getDb();
const NOW = new Date("2025-06-10T06:00:00Z");
const FROM = new Date("2025-05-31T18:30:00Z"); // 1 June 2025, 00:00 IST
const TO = new Date("2025-06-30T18:30:00Z"); // 1 July 2025, 00:00 IST
/** Only this file's rows (the fake clock's June 2025), never other files' real-time rows. */
const OURS = and(gte(llmCalls.createdAt, FROM), lt(llmCalls.createdAt, TO));

type Reply = { status: number; headers?: Record<string, string>; error?: Record<string, string> };

/** Replies in order; the last one repeats. Returns the request count. */
function fixture(replies: Reply[]): { count: () => number } {
  let n = 0;
  vi.stubGlobal("fetch", async () => {
    const r = replies[Math.min(n, replies.length - 1)]!;
    n += 1;
    const headers = { "x-request-id": `req_err_${n}`, ...(r.headers ?? {}) };
    if (r.status === 200) {
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers },
      );
    }
    return new Response(
      JSON.stringify({ error: { code: "err", message: "fixture", ...(r.error ?? {}) } }),
      { status: r.status, headers },
    );
  });
  return { count: () => n };
}

function caller(now: Date = NOW, env: Record<string, string> = ISO_ENV) {
  const waits: number[] = [];
  const c = createModelCaller({
    db,
    env,
    now: () => now,
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  const call = () =>
    c.generate({
      purpose: "plan",
      system: "S",
      input: "I",
      schema: z.object({ ok: z.boolean() }),
      maxOutputTokens: 100,
      timeoutMs: 5000,
    });
  return { call, waits };
}

async function lastRow() {
  const rows = await db.select().from(llmCalls).where(OURS);
  return rows.at(-1)!;
}

async function clean() {
  await db.delete(llmCalls).where(OURS);
  await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-06"));
  await db.delete(featureFlags).where(eq(featureFlags.key, "ai_provider_credit"));
}

beforeEach(clean);
afterEach(async () => {
  vi.unstubAllGlobals();
  await clean();
});

describe("ISOQUANT error handling (Session 11)", () => {
  it.each([400, 401, 403, 404, 405, 413, 415])(
    "%i: no retry; the caller falls back; llm_calls records status, code and no_retry",
    async (status) => {
      const f = fixture([{ status, error: { code: `code_${status}` } }]);
      const { call, waits } = caller();
      const res = await call();
      expect(res).toMatchObject({ ok: false, reason: "error", httpStatus: status });
      expect(f.count()).toBe(1);
      expect(waits).toEqual([]);
      expect(await lastRow()).toMatchObject({
        httpStatus: status,
        errorCode: `code_${status}`,
        retryDecision: "no_retry",
        requestId: "req_err_1",
        outcome: "error",
        costMicroInr: "0",
      });
    },
  );

  it("402: treated like the budget cap: no retry, calls pause (no request), staff alert; one call tries again after the pause", async () => {
    const f = fixture([{ status: 402, error: { code: "insufficient_credit" } }]);
    const first = caller();
    expect(await first.call()).toMatchObject({ ok: false, reason: "budget_credit" });
    expect(f.count()).toBe(1);
    expect(first.waits).toEqual([]);
    expect(await lastRow()).toMatchObject({ httpStatus: 402, retryDecision: "credit" });
    // Rules mode on the next step: the next call refuses without a request.
    expect(await first.call()).toMatchObject({ ok: false, reason: "budget_credit" });
    expect(f.count()).toBe(1);
    expect(isModelOffReason("budget_credit")).toBe(true);
    // The staff alert on /console/intel.
    const budget = await describeBudget(db, ISO_ENV, NOW);
    expect(budget.providerCredit).toEqual({
      exhaustedAt: NOW.toISOString(),
      pausedUntil: new Date(NOW.getTime() + 30 * 60_000).toISOString(),
    });
    // After the pause (LLM_CREDIT_PAUSE_MINUTES, default 30) one call tries again.
    const later = new Date(NOW.getTime() + 31 * 60_000);
    vi.unstubAllGlobals();
    const g = fixture([{ status: 200 }]);
    expect(await caller(later).call()).toMatchObject({ ok: true });
    expect(g.count()).toBe(1);
    expect((await describeBudget(db, ISO_ENV, later)).providerCredit?.pausedUntil).toBeNull();
  });

  it("429: honours Retry-After within the bounded wait", async () => {
    const f = fixture([{ status: 429, headers: { "retry-after": "2" } }, { status: 200 }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: true });
    expect(f.count()).toBe(2);
    expect(waits).toEqual([2000]);
    expect(await lastRow()).toMatchObject({
      retryDecision: "retried_ok:1",
      httpStatus: 200,
      requestId: "req_err_2",
    });
  });

  it("429: a Retry-After longer than the bound is not waited (plan jobs never pile up)", async () => {
    const f = fixture([{ status: 429, headers: { "retry-after": "30" } }, { status: 200 }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: false, reason: "rate_limited", httpStatus: 429 });
    expect(f.count()).toBe(1);
    expect(waits).toEqual([]);
    expect(await lastRow()).toMatchObject({ retryDecision: "gave_up", httpStatus: 429 });
  });

  it("429: repeated capacity errors stop at the attempt limit, and the total wait stays bounded", async () => {
    const f = fixture([{ status: 429, headers: { "retry-after": "4" } }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: false, reason: "rate_limited" });
    // 4 s + 4 s fits the 10 s bound; a third wait would not, and 3 attempts is the limit anyway.
    expect(f.count()).toBe(3);
    expect(waits).toEqual([4000, 4000]);
    expect(waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(10_000);
    expect(await lastRow()).toMatchObject({ retryDecision: "gave_up:2" });
  });

  it.each([502, 503, 504])("%i: bounded retry with backoff, then success", async (status) => {
    const f = fixture([{ status }, { status }, { status: 200 }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: true });
    expect(f.count()).toBe(3);
    expect(waits).toEqual([500, 1000]);
    expect(await lastRow()).toMatchObject({ retryDecision: "retried_ok:2", httpStatus: 200 });
  });

  it("503 that never recovers: gives up after the attempt limit and falls back", async () => {
    const f = fixture([{ status: 503 }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: false, reason: "error", httpStatus: 503 });
    expect(f.count()).toBe(3);
    expect(waits).toEqual([500, 1000]);
    expect(await lastRow()).toMatchObject({ retryDecision: "gave_up:2", httpStatus: 503 });
  });

  it("a ZDR refusal is never retried (and never resent without the header)", async () => {
    const f = fixture([{ status: 412, error: { code: "zdr_unavailable" } }, { status: 200 }]);
    const { call, waits } = caller();
    expect(await call()).toMatchObject({ ok: false, reason: "refused" });
    expect(f.count()).toBe(1);
    expect(waits).toEqual([]);
    expect(await lastRow()).toMatchObject({
      retryDecision: "no_retry",
      errorCode: "zdr_not_honoured",
    });
  });
});
