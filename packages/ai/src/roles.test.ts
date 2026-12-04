import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ROLE_MAP,
  ROLE_SETTINGS,
  applyRoleSettings,
  checkModelPair,
  roleForPurpose,
  withModelNotes,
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
  it("caps output tokens at the §A18 budgets", () => {
    const budgets: Array<[LlmPurpose, number]> = [
      ["plan", 2500],
      ["plan_repair", 2500],
      ["topic_gate", 200],
      ["topic_map", 1500],
      ["author", 6000],
      ["solve_check", 150],
      ["critic", 2000],
    ];
    for (const [purpose, budget] of budgets) {
      expect(applyRoleSettings(req(purpose)).maxOutputTokens, purpose).toBe(budget);
      expect(applyRoleSettings(req(purpose, { maxOutputTokens: 50 })).maxOutputTokens).toBe(50);
    }
  });

  it("applies the role's temperature and reasoning unless the call site sets them, and caps the timeout from the call site's env", () => {
    expect(applyRoleSettings(req("author")).temperature).toBe(0.7);
    expect(applyRoleSettings(req("critic")).temperature).toBe(0.1);
    expect(applyRoleSettings(req("solve_check", { temperature: 0.5 })).temperature).toBe(0.5);
    expect(applyRoleSettings(req("plan")).reasoning).toBe(false);
    expect(applyRoleSettings(req("plan", { reasoning: true })).reasoning).toBe(true);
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
