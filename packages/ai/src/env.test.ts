import { describe, expect, it } from "vitest";
import {
  getLlmHealthStatus,
  isAiRuntimeEnabled,
  isPlannerAiEnabled,
  readAiEnv,
  readPlannerEnv,
  resolveOpenAiModelForPurpose,
} from "./index";

describe("@gaps/ai phase 0 safety defaults", () => {
  it("defaults to LLM_PROVIDER=disabled and AI_ZDR_CONFIRMED=false", () => {
    const cfg = readAiEnv({});
    expect(cfg.provider).toBe("disabled");
    expect(cfg.zdrConfirmed).toBe(false);
    expect(getLlmHealthStatus({})).toBe("disabled");
    expect(isAiRuntimeEnabled({})).toBe(false);
  });

  it("blocks runtime AI when AI_ZDR_CONFIRMED is not true", () => {
    expect(isAiRuntimeEnabled({ LLM_PROVIDER: "mock", AI_ZDR_CONFIRMED: "false" })).toBe(false);
    expect(
      isAiRuntimeEnabled({
        LLM_PROVIDER: "openai",
        OPENAI_API_KEY: "test-key",
        AI_ZDR_CONFIRMED: "false",
      }),
    ).toBe(false);
  });

  it("reports degraded when openai provider has no API key", () => {
    expect(getLlmHealthStatus({ LLM_PROVIDER: "openai" })).toBe("degraded");
    expect(isAiRuntimeEnabled({ LLM_PROVIDER: "openai", AI_ZDR_CONFIRMED: "true" })).toBe(false);
  });

  it("allows mock runtime only when explicitly enabled and ZDR-confirmed", () => {
    expect(getLlmHealthStatus({ LLM_PROVIDER: "mock" })).toBe("ok");
    expect(isAiRuntimeEnabled({ LLM_PROVIDER: "mock", AI_ZDR_CONFIRMED: "true" })).toBe(true);
  });

  it("enforces strict secret isolation between Groq and OpenAI", () => {
    // Groq with no GROQ_API_KEY is degraded even if OPENAI_API_KEY is set
    const groqWithOpenAiKey = readAiEnv({
      LLM_PROVIDER: "groq",
      OPENAI_API_KEY: "sk-openai-key",
    });
    expect(groqWithOpenAiKey.provider).toBe("groq");
    expect(groqWithOpenAiKey.apiKeyConfigured).toBe(false);
    expect(
      getLlmHealthStatus({
        LLM_PROVIDER: "groq",
        OPENAI_API_KEY: "sk-openai-key",
      }),
    ).toBe("degraded");
    expect(
      isAiRuntimeEnabled({
        LLM_PROVIDER: "groq",
        OPENAI_API_KEY: "sk-openai-key",
        AI_ZDR_CONFIRMED: "true",
      }),
    ).toBe(false);

    // OpenAI with no OPENAI_API_KEY is degraded even if GROQ_API_KEY is set
    const openAiWithGroqKey = readAiEnv({
      LLM_PROVIDER: "openai",
      GROQ_API_KEY: "gsk-groq-key",
    });
    expect(openAiWithGroqKey.provider).toBe("openai");
    expect(openAiWithGroqKey.apiKeyConfigured).toBe(false);
    expect(
      getLlmHealthStatus({
        LLM_PROVIDER: "openai",
        GROQ_API_KEY: "gsk-groq-key",
      }),
    ).toBe("degraded");
    expect(
      isAiRuntimeEnabled({
        LLM_PROVIDER: "openai",
        GROQ_API_KEY: "gsk-groq-key",
        AI_ZDR_CONFIRMED: "true",
      }),
    ).toBe(false);

    // Groq with GROQ_API_KEY and ZDR confirmed is enabled
    const groqValid = readAiEnv({
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: "gsk-groq-key",
      AI_ZDR_CONFIRMED: "true",
    });
    expect(groqValid.apiKeyConfigured).toBe(true);
    expect(
      getLlmHealthStatus({
        LLM_PROVIDER: "groq",
        GROQ_API_KEY: "gsk-groq-key",
      }),
    ).toBe("ok");
    expect(
      isAiRuntimeEnabled({
        LLM_PROVIDER: "groq",
        GROQ_API_KEY: "gsk-groq-key",
        AI_ZDR_CONFIRMED: "true",
      }),
    ).toBe(true);
  });

  it("reads §A16 planner env defaults and allows AI_DPA_NO_RETENTION as ZDR substitute", () => {
    const defaults = readPlannerEnv({});
    expect(defaults.dpaNoRetention).toBe(false);
    expect(defaults.planTimeoutMs).toBe(15000);
    expect(defaults.planRepairTimeoutMs).toBe(10000);
    expect(defaults.plansPerStudentPerDay).toBe(8);
    expect(defaults.plannerModel).toBe("gpt-4o-mini");

    expect(
      resolveOpenAiModelForPurpose("plan", {
        LLM_MODEL_PLANNER: "gpt-4.1",
        LLM_MODEL_TUTOR: "gpt-4o-mini",
      }),
    ).toBe("gpt-4.1");

    expect(isPlannerAiEnabled({ LLM_PROVIDER: "mock" })).toBe(false);
    expect(isPlannerAiEnabled({ LLM_PROVIDER: "mock", AI_DPA_NO_RETENTION: "true" })).toBe(true);
    expect(
      isPlannerAiEnabled({
        LLM_PROVIDER: "openai",
        OPENAI_API_KEY: "sk-test",
        AI_DPA_NO_RETENTION: "true",
      }),
    ).toBe(true);
  });
});
