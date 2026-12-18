import { describe, expect, it } from "vitest";
import { getHealthSnapshot } from "./health";

describe("GET /api/v1/health snapshot", () => {
  it("returns 200 and db: ok when database is reachable", async () => {
    const result = await getHealthSnapshot({
      checkDb: async () => ({ ok: true, latencyMs: 3 }),
      checkLlm: () => "disabled",
      countPractice: async () => ({ concepts: 2, total: 16 }),
      version: "0.1.0",
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body).toEqual({
      status: "ok",
      db: "ok",
      llm: "disabled",
      version: "0.1.0",
      staffTotp: "dev_key",
      // Session 12: curated concepts with servable practice (ops:smoke prints it).
      practice: { concepts: 2, total: 16 },
    });
  });

  it("returns 503 and db: error when database is unreachable", async () => {
    const result = await getHealthSnapshot({
      checkDb: async () => ({ ok: false, latencyMs: 5 }),
      checkLlm: () => "disabled",
      version: "0.1.0",
    });

    expect(result.httpStatus).toBe(503);
    expect(result.body).toEqual({
      status: "degraded",
      db: "error",
      llm: "disabled",
      version: "0.1.0",
      staffTotp: "dev_key",
    });
  });

  it("E2.3: shows whether the model provider's written no-retention terms are confirmed", async () => {
    const iso = {
      LLM_PROVIDER: "isoquant",
      ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
      ISOQUANT_API_KEY: "iso-test-key-1234567890",
      LLM_MODEL_WRITER: "deepseek-v4.1-flash",
      LLM_MODEL_CHECKER: "glm-5.3-flash",
    };
    const snapshot = (env: Record<string, string>) =>
      getHealthSnapshot({
        checkDb: async () => ({ ok: true, latencyMs: 1 }),
        version: "0.1.0",
        env,
      });
    expect((await snapshot(iso)).body.aiProviderTerms).toBe("pending");
    expect(
      (
        await snapshot({
          ...iso,
          PROVIDER_TERMS_PROVIDER: "isoquant",
          PROVIDER_TERMS_NO_RETENTION: "true",
          PROVIDER_TERMS_NO_TRAINING: "true",
          PROVIDER_TERMS_CONFIRMED_ON: "2026-12-04",
        })
      ).body.aiProviderTerms,
    ).toBe("confirmed");
    expect((await snapshot({ LLM_PROVIDER: "mock" })).body).not.toHaveProperty("aiProviderTerms");
  });

  it("reports status: degraded with HTTP 200 when server errors exceed ERRORS_DEGRADED_PER_HOUR", async () => {
    const result = await getHealthSnapshot({
      checkDb: async () => ({ ok: true, latencyMs: 2 }),
      checkLlm: () => "disabled",
      countPractice: async () => ({ concepts: 2, total: 16 }),
      countServerErrorsLastHour: async () => 51,
      env: { ERRORS_DEGRADED_PER_HOUR: "50" },
      version: "0.1.0",
    });

    expect(result.httpStatus).toBe(200);
    expect(result.body.status).toBe("degraded");
    expect(result.body.db).toBe("ok");
  });
});
