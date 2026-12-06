import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  DEFAULT_REASONING_ALLOWANCE_TOKENS,
  ROLE_MAP,
  ROLE_SETTINGS,
  applyRoleSettings,
  checkModelPair,
  roleForPurpose,
  roleOutputCap,
  REASONING_BY_FAMILY,
  reasoningEffortProblems,
  roleReasoningAllowance,
  roleReasoningEffort,
  withModelNotes,
  worstCaseCostMicroInr,
  type GenerateRequest,
  type LlmPurpose,
} from "./index";

const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
};

const req = (
  purpose: LlmPurpose,
  over: Partial<GenerateRequest<unknown>> = {},
): GenerateRequest<unknown> => ({
  purpose,
  system: "SYSTEM",
  input: "INPUT",
  schema: z.unknown(),
  maxOutputTokens: 100_000,
  timeoutMs: 600_000,
  ...over,
});

describe("role map (E2.2)", () => {
  it("writer for planner, plan_repair, topic_gate, topic_map, author, rephrase and tutor; checker for solve_check and critic", () => {
    const writer: LlmPurpose[] = [
      "plan",
      "plan_repair",
      "topic_gate",
      "topic_map",
      "author",
      "rephrase",
      "tutor",
    ];
    for (const p of writer) expect(roleForPurpose(p), p).toBe("writer");
    for (const p of ["solve_check", "critic"] as LlmPurpose[])
      expect(roleForPurpose(p), p).toBe("checker");
    // The E1 key re-check pair: one solve from each model; the graduation re-check is the checker's.
    expect(roleForPurpose("solve_check_writer")).toBe("writer");
    expect(roleForPurpose("solve_check")).toBe("checker");
    // Every purpose has a role and settings.
    expect(Object.keys(ROLE_MAP).sort()).toEqual(Object.keys(ROLE_SETTINGS).sort());
  });

  it("the writer and checker must be from different families (E2 = A)", () => {
    expect(checkModelPair(ISO_ENV)).toEqual({
      ok: true,
      writerFamily: "deepseek",
      checkerFamily: "glm",
    });
    // Swapped after key day: still two families.
    expect(
      checkModelPair({
        ...ISO_ENV,
        LLM_MODEL_WRITER: "glm-5.3-flash",
        LLM_MODEL_WRITER_FAMILY: "glm",
        LLM_MODEL_CHECKER: "deepseek-v4.1-flash",
        LLM_MODEL_CHECKER_FAMILY: "deepseek",
      }).ok,
    ).toBe(true);
    expect(checkModelPair({ ...ISO_ENV, LLM_MODEL_CHECKER_FAMILY: "DeepSeek" })).toEqual({
      ok: false,
      reason: "same_family",
      writerFamily: "deepseek",
      checkerFamily: "deepseek",
    });
    // Other providers have no pair to check.
    expect(checkModelPair({ LLM_PROVIDER: "mock" }).ok).toBe(true);
  });
});

describe("per-role settings (E2.2, H3)", () => {
  it("caps output tokens at the role budgets (blind solve 300 and topic gate 250, as the callers asked)", () => {
    const budgets: Array<[LlmPurpose, number]> = [
      ["plan", 2500],
      ["plan_repair", 2500],
      ["topic_gate", 250],
      ["topic_map", 1500],
      ["author", 6000],
      ["solve_check", 300],
      ["solve_check_writer", 300],
      ["critic", 2000],
    ];
    for (const [purpose, budget] of budgets) {
      expect(applyRoleSettings(req(purpose)).maxOutputTokens, purpose).toBe(budget);
      expect(applyRoleSettings(req(purpose, { maxOutputTokens: 50 })).maxOutputTokens).toBe(50);
    }
  });

  it("makes every role's cap configurable (LLM_MAX_OUTPUT_TOKENS_<PURPOSE>)", () => {
    const env = { LLM_MAX_OUTPUT_TOKENS_SOLVE_CHECK: "400", LLM_MAX_OUTPUT_TOKENS_EXPLAIN: "90" };
    expect(roleOutputCap("solve_check", env)).toBe(400);
    expect(
      applyRoleSettings(req("solve_check", { maxOutputTokens: 1000 }), env).maxOutputTokens,
    ).toBe(400);
    // A role with no default cap gets one from env; junk values fall back to the default.
    expect(applyRoleSettings(req("explain", { maxOutputTokens: 1000 }), env).maxOutputTokens).toBe(
      90,
    );
    expect(roleOutputCap("explain", {})).toBeUndefined();
    expect(roleOutputCap("topic_gate", { LLM_MAX_OUTPUT_TOKENS_TOPIC_GATE: "-5" })).toBe(250);
    expect(roleOutputCap("topic_gate", { LLM_MAX_OUTPUT_TOKENS_TOPIC_GATE: "1e3" })).toBe(250);
  });

  it("ISOQUANT reasoning: effort low by default per role; max_tokens = visible budget + allowance (2048), and the reservation uses it", () => {
    const iso = {
      LLM_PROVIDER: "isoquant",
      ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
      ISOQUANT_API_KEY: "iso-test-key-1234567890",
      LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
      LLM_MODEL_CHECKER: "glm-5.3-flash",
      USD_INR: "1",
      LLM_PRICE_CHECKER_INPUT_USD_PER_MTOK: "0",
      LLM_PRICE_CHECKER_OUTPUT_USD_PER_MTOK: "10",
    };
    const solve = applyRoleSettings(req("solve_check", { maxOutputTokens: 1000 }), iso);
    expect(solve.reasoningEffort).toBe("low");
    expect(solve.maxOutputTokens).toBe(300 + DEFAULT_REASONING_ALLOWANCE_TOKENS);
    // The worst-case reservation covers every token max_tokens allows, reasoning included.
    expect(worstCaseCostMicroInr(solve, iso)).toBe((300 + 2048) * 10);
    expect(
      applyRoleSettings(req("solve_check", { maxOutputTokens: 1000 }), {
        ...iso,
        LLM_REASONING_ALLOWANCE_TOKENS: "512",
        LLM_REASONING_EFFORT_SOLVE_CHECK: "medium",
      }),
    ).toMatchObject({ maxOutputTokens: 812, reasoningEffort: "medium" });
    expect(
      applyRoleSettings(req("critic", { maxOutputTokens: 5000 }), {
        ...iso,
        LLM_REASONING_ALLOWANCE_CRITIC: "100",
      }).maxOutputTokens,
    ).toBe(2100);
    // Effort "none" (a DeepSeek role: the writer) adds no allowance.
    expect(
      applyRoleSettings(req("author", { maxOutputTokens: 9000 }), {
        ...iso,
        LLM_REASONING_EFFORT_AUTHOR: "none",
      }),
    ).toMatchObject({ maxOutputTokens: 6000, reasoningEffort: "none" });
    // Session 11: GLM (the checker) always reasons; "none" is not one of its efforts, so the role
    // default is used and the allowance stays.
    expect(
      applyRoleSettings(req("critic", { maxOutputTokens: 5000 }), {
        ...iso,
        LLM_REASONING_EFFORT_CRITIC: "none",
      }),
    ).toMatchObject({ maxOutputTokens: 2000 + 2048, reasoningEffort: "low" });
    // With no effort sent (control "none") the model reasons at its own default, so the
    // allowance still applies; a provider other than ISOQUANT gets none.
    expect(
      applyRoleSettings(req("critic", { maxOutputTokens: 5000 }), {
        ...iso,
        ISOQUANT_REASONING_CONTROL: "none",
      }).maxOutputTokens,
    ).toBe(2000 + 2048);
    expect(applyRoleSettings(req("critic", { maxOutputTokens: 5000 })).maxOutputTokens).toBe(2000);
    expect(roleReasoningEffort("plan", { LLM_REASONING_EFFORT_PLAN: "turbo" })).toBe("low");
    expect(roleReasoningAllowance("plan", {})).toBe(2048);
  });

  it("validates each role's reasoning effort against its model family at start-up (Session 11)", () => {
    const iso = {
      LLM_PROVIDER: "isoquant",
      ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
      ISOQUANT_API_KEY: "iso-test-key-1234567890",
      LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
      LLM_MODEL_CHECKER: "glm-5.3-flash",
    };
    // Today's defaults ("low" everywhere) are valid for both models.
    expect(reasoningEffortProblems(iso)).toEqual([]);
    // DeepSeek roles may use none and max; GLM roles may use medium (= high) and max.
    expect(
      reasoningEffortProblems({
        ...iso,
        LLM_REASONING_EFFORT_PLAN: "none",
        LLM_REASONING_EFFORT_AUTHOR: "max",
        LLM_REASONING_EFFORT_CRITIC: "medium",
        LLM_REASONING_EFFORT_SOLVE_CHECK: "max",
      }),
    ).toEqual([]);
    // GLM refuses "none"; DeepSeek has no "medium"; unknown values are refused too.
    const problems = reasoningEffortProblems({
      ...iso,
      LLM_REASONING_EFFORT_CRITIC: "none",
      LLM_REASONING_EFFORT_TOPIC_MAP: "medium",
      LLM_REASONING_EFFORT_PLAN: "turbo",
    });
    expect(problems.map((p) => [p.key, p.value, p.family])).toEqual([
      ["LLM_REASONING_EFFORT_PLAN", "turbo", "deepseek"],
      ["LLM_REASONING_EFFORT_TOPIC_MAP", "medium", "deepseek"],
      ["LLM_REASONING_EFFORT_CRITIC", "none", "glm"],
    ]);
    expect(problems.find((p) => p.purpose === "critic")?.allowed).toEqual([
      "low",
      "medium",
      "high",
      "max",
    ]);
    // An invalid value is never sent: the role default is used at call time.
    expect(roleReasoningEffort("critic", { ...iso, LLM_REASONING_EFFORT_CRITIC: "none" })).toBe(
      "low",
    );
    expect(roleReasoningEffort("plan", { ...iso, LLM_REASONING_EFFORT_PLAN: "none" })).toBe("none");
    expect(REASONING_BY_FAMILY.deepseek?.hostDefault).toBe("high");
    expect(REASONING_BY_FAMILY.glm?.hostDefault).toBe("max");
  });

  it("applies the role's temperature and reasoning unless the call site sets them, and caps the timeout from the call site's env", () => {
    expect(applyRoleSettings(req("author")).temperature).toBe(0.7);
    expect(applyRoleSettings(req("critic")).temperature).toBe(0.1);
    expect(applyRoleSettings(req("solve_check", { temperature: 0.5 })).temperature).toBe(0.5);
    expect(applyRoleSettings(req("plan")).reasoningEffort).toBe("low");
    expect(applyRoleSettings(req("plan", { reasoningEffort: "high" })).reasoningEffort).toBe(
      "high",
    );
    expect(applyRoleSettings(req("author"), { AUTHOR_TIMEOUT_MS: "45000" }).timeoutMs).toBe(45_000);
    expect(applyRoleSettings(req("plan"), { PLAN_TIMEOUT_MS: "12000" }).timeoutMs).toBe(12_000);
    expect(applyRoleSettings(req("critic", { timeoutMs: 1000 })).timeoutMs).toBe(1000);
  });

  it("appends a versioned model-notes block for the family and purpose; the prompt itself is unchanged", () => {
    const notes = { glm: { critic: { version: "notes-glm-1", text: "Answer in English only." } } };
    const out = withModelNotes("PART C CRITIC PROMPT", "GLM", "critic", notes);
    expect(out.notesVersion).toBe("notes-glm-1");
    expect(out.system.startsWith("PART C CRITIC PROMPT")).toBe(true);
    expect(out.system).toBe(
      "PART C CRITIC PROMPT\n\nMODEL NOTES (notes-glm-1):\nAnswer in English only.",
    );
    expect(withModelNotes("P", "deepseek", "critic", notes)).toEqual({
      system: "P",
      notesVersion: null,
    });
    expect(withModelNotes("P", "glm", "author", notes)).toEqual({
      system: "P",
      notesVersion: null,
    });
    expect(withModelNotes("P", undefined, "critic", notes)).toEqual({
      system: "P",
      notesVersion: null,
    });
    // No notes ship yet.
    expect(withModelNotes("P", "glm", "critic")).toEqual({ system: "P", notesVersion: null });
  });
});
