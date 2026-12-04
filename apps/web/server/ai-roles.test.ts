import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getDb } from "@gaps/db";
import { describeModelPair } from "./admin/console-service";
import { createModelCaller, resetSameFamilyReportForTests } from "./ai/gateway";
import { log } from "./log";

const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  AI_ZDR_CONFIRMED: "true",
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
    expect(bodies[0]).toMatchObject({ model: "glm-5.3-flash", max_tokens: 150, temperature: 0.1 });
    expect(bodies[1]).toMatchObject({
      model: "deepseek-v4.1-flash",
      max_tokens: 150,
      temperature: 0.1,
    });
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
      confirmed: true,
    });
  });
});
