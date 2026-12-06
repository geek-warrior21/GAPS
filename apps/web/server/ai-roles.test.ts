import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { GenerateResult } from "@gaps/ai";
import { aiBudgetMonths, and, eq, getDb, gte, llmCalls, lt } from "@gaps/db";
import { describeCutOffs, describeModelPair } from "./admin/console-service";
import { createModelCaller, resetSameFamilyReportForTests } from "./ai/gateway";
import { log } from "./log";

const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
};

function fakeEndpoint(content: string) {
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
      { status: 200 },
    );
  });
  return bodies;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("gateway role map, settings and the family rule (E2.2)", () => {
  it("routes each purpose to its role's model with the role's settings", async () => {
    const bodies = fakeEndpoint('{"answer":"a","ambiguous":false,"issue":null}');
    const caller = createModelCaller({ db: getDb(), env: ISO_ENV });
    const schema = z.object({ answer: z.string(), ambiguous: z.boolean(), issue: z.null() });
    await caller.generate({
      purpose: "solve_check",
      system: "S",
      input: "I",
      schema,
      maxOutputTokens: 300,
      timeoutMs: 15000,
    });
    await caller.generate({
      purpose: "solve_check_writer",
      system: "S",
      input: "I",
      schema,
      maxOutputTokens: 300,
      timeoutMs: 15000,
    });
    // Visible budget 300 (the blind solve) + the default 2048-token reasoning allowance at "low".
    expect(bodies[0]).toMatchObject({
      model: "glm-5.3-flash",
      max_tokens: 300 + 2048,
      temperature: 0.1,
      reasoning_effort: "low",
    });
    expect(bodies[1]).toMatchObject({
      model: "deepseek-v4.1-flash",
      max_tokens: 300 + 2048,
      temperature: 0.1,
      reasoning_effort: "low",
    });
  });

  it("counts replies cut off by the output cap (finish_reason length) per purpose for /console/intel", async () => {
    const db = getDb();
    const now = new Date("2025-03-10T06:00:00Z");
    const from = new Date("2025-02-28T18:30:00Z"); // 1 March 2025, 00:00 IST
    const to = new Date("2025-03-31T18:30:00Z"); // 1 April 2025, 00:00 IST: only this test's fake month
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-03"));
    let finish = "length";
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: finish, message: { content: '{"answer":"4"' } }],
            usage: { prompt_tokens: 5, completion_tokens: 300 },
          }),
          { status: 200 },
        ),
    );
    const caller = createModelCaller({ db, env: ISO_ENV, now: () => now });
    const call = (purpose: "solve_check" | "critic") =>
      caller.generate({
        purpose,
        system: "S",
        input: "I",
        schema: z.object({ answer: z.string() }),
        maxOutputTokens: 300,
        timeoutMs: 15000,
      });
    expect(await call("solve_check")).toMatchObject({ ok: false, finishReason: "length" });
    await call("solve_check");
    await call("critic");
    finish = "stop";
    await call("critic");
    expect(await describeCutOffs(db, ISO_ENV, now)).toEqual([
      { purpose: "solve_check", role: "checker", count: 2, cap: 300 },
      { purpose: "critic", role: "checker", count: 1, cap: 2000 },
    ]);
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-03"));
  });

  it("a cut-off reply is a failed call even from a provider that parsed it; logged with the role, and billed at the reservation (Session 11)", async () => {
    const db = getDb();
    const now = new Date("2025-04-10T06:00:00Z");
    const from = new Date("2025-03-31T18:30:00Z"); // 1 April 2025, 00:00 IST
    const to = new Date("2025-04-30T18:30:00Z"); // 1 May 2025, 00:00 IST: only this test's fake month
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-04"));
    const warns = vi.spyOn(log, "warn");
    // A provider that returns a parsed value with finish_reason length (the gateway's guard).
    const provider = {
      name: "isoquant" as const,
      model: "deepseek-v4.1-flash",
      family: "deepseek",
      generate: async <T>(): Promise<GenerateResult<T>> => ({
        ok: true as const,
        value: { answer: "4" } as T,
        usage: { inTok: 5, outTok: 2348 },
        finishReason: "length",
      }),
      moderate: async () => ({ ok: true, flagged: false, categories: [] }),
    };
    const env = { ...ISO_ENV, USD_INR: "1", LLM_PRICE_WRITER_OUTPUT_USD_PER_MTOK: "10" };
    const caller = createModelCaller({ db, env, provider, now: () => now });
    const res = await caller.generate({
      purpose: "plan",
      system: "S",
      input: "I",
      schema: z.object({ answer: z.string() }),
      maxOutputTokens: 300,
      timeoutMs: 15000,
    });
    expect(res).toEqual({
      ok: false,
      reason: "invalid_output",
      finishReason: "length",
      message: "Reply cut off at max_tokens (finish_reason length)",
    });
    expect(warns.mock.calls.find(([e]) => e === "ai.gateway.truncated")?.[1]).toMatchObject({
      purpose: "plan",
      role: "writer",
      maxTokens: 300 + 2048,
    });
    const [row] = await db
      .select()
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    expect(row).toMatchObject({ outcome: "invalid_output", finishReason: "length" });
    expect(Number(row!.costMicroInr)).toBeGreaterThanOrEqual((300 + 2048) * 10);
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-04"));
  });

  it("refuses every model call when the writer and checker share a family, with one error log and a console warning", async () => {
    resetSameFamilyReportForTests();
    const bodies = fakeEndpoint("{}");
    const errors = vi.spyOn(log, "error");
    const env = { ...ISO_ENV, LLM_MODEL_CHECKER_FAMILY: "deepseek" };
    const caller = createModelCaller({ db: getDb(), env });
    for (const purpose of ["plan", "author", "critic", "solve_check"] as const) {
      const res = await caller.generate({
        purpose,
        system: "S",
        input: "I",
        schema: z.unknown(),
        maxOutputTokens: 100,
        timeoutMs: 1000,
      });
      expect(res, purpose).toMatchObject({ ok: false, reason: "disabled" });
    }
    expect(bodies).toHaveLength(0);
    expect(
      errors.mock.calls.filter(([event]) => event === "ai.model_pair_same_family"),
    ).toHaveLength(1);
    expect(describeModelPair(env)).toMatchObject({
      provider: "isoquant",
      sameFamily: true,
      writer: { model: "deepseek-v4.1-flash", family: "deepseek" },
      checker: { model: "glm-5.3-flash", family: "deepseek" },
    });
    expect(describeModelPair(ISO_ENV).sameFamily).toBe(false);
  });

  it("E2.3: /console/intel shows the provider terms and whether they are confirmed", () => {
    expect(describeModelPair(ISO_ENV).providerTerms).toEqual({
      provider: null,
      noRetention: false,
      noTraining: false,
      confirmedOn: null,
      region: null,
      privacyPolicyUrl: null,
      policyCheckedOn: null,
      confirmed: false,
    });
    expect(
      describeModelPair({
        ...ISO_ENV,
        PROVIDER_TERMS_PROVIDER: "isoquant",
        PROVIDER_TERMS_NO_RETENTION: "true",
        PROVIDER_TERMS_NO_TRAINING: "true",
        PROVIDER_TERMS_CONFIRMED_ON: "2026-12-04",
        PROVIDER_TERMS_REGION: "India",
      }).providerTerms,
    ).toEqual({
      provider: "isoquant",
      noRetention: true,
      noTraining: true,
      confirmedOn: "2026-12-04",
      region: "India",
      privacyPolicyUrl: null,
      policyCheckedOn: null,
      confirmed: true,
    });
  });
});
