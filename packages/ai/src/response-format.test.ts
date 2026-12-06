import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  BlindSolverOutputSchema,
  CriticOutputSchema,
  PackAuthorOutputSchema,
} from "@gaps/contracts";
import { LessonPlanSchema } from "@gaps/contracts/intel";
import {
  JSON_SCHEMA_PURPOSES,
  TopicGateDecisionSchema,
  TopicMapOutputSchema,
  applyRoleSettings,
  contractJsonSchema,
  roleResponseFormat,
  type GenerateRequest,
  type LlmPurpose,
} from "./index";

/** Session 11: JSON roles send response_format json_schema generated from their Zod contract. */

const ISO = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
};

/** Each JSON role and the contract its call site steers the model with. */
const CONTRACTS: ReadonlyArray<[LlmPurpose, z.ZodType<unknown>]> = [
  ["plan", LessonPlanSchema],
  ["plan_repair", LessonPlanSchema],
  ["topic_gate", TopicGateDecisionSchema],
  ["topic_map", TopicMapOutputSchema],
  ["author", PackAuthorOutputSchema],
  ["solve_check", BlindSolverOutputSchema],
  ["solve_check_writer", BlindSolverOutputSchema],
  ["critic", CriticOutputSchema],
];

const req = (purpose: LlmPurpose, schema: z.ZodType<unknown>): GenerateRequest<unknown> => ({
  purpose,
  system: "S",
  input: "I",
  schema,
  maxOutputTokens: 100,
  timeoutMs: 1000,
});

describe("json_schema response format (Session 11)", () => {
  it("covers exactly the JSON roles, and every one of their contracts converts cleanly", () => {
    expect([...JSON_SCHEMA_PURPOSES].sort()).toEqual(CONTRACTS.map(([p]) => p).sort());
    for (const [purpose, contract] of CONTRACTS) {
      const json = contractJsonSchema(contract);
      expect(json, purpose).not.toBeNull();
      expect(json, purpose).toMatchObject({ type: "object" });
      expect(roleResponseFormat(purpose, contract, ISO)).toEqual({
        type: "json_schema",
        json_schema: { name: `gaps_${purpose}`, schema: json },
      });
    }
    // The plan schema is the plan contract (gaps.plan/1), not the raw object the pipeline parses.
    expect(contractJsonSchema(LessonPlanSchema)).toMatchObject({
      properties: { schema: { const: "gaps.plan/1" } },
    });
  });

  it("is set by the role settings on ISOQUANT, from responseSchema when the call site gives one", () => {
    const raw = z.record(z.string(), z.unknown());
    const plan = applyRoleSettings({ ...req("plan", raw), responseSchema: LessonPlanSchema }, ISO);
    expect(plan.responseFormat).toEqual({
      type: "json_schema",
      json_schema: { name: "gaps_plan", schema: contractJsonSchema(LessonPlanSchema) },
    });
    // The parse schema itself is untouched: validation after the reply is exactly as before.
    expect(plan.schema).toBe(raw);
    // Other providers, and roles that are not on the list, get none.
    expect(applyRoleSettings(req("critic", CriticOutputSchema), {}).responseFormat).toBeUndefined();
    expect(
      applyRoleSettings(req("rephrase", z.object({ a: z.string() })), ISO).responseFormat,
    ).toBeUndefined();
  });

  it("a per-role setting turns json_schema off (json_object instead)", () => {
    const env = { ...ISO, LLM_JSON_SCHEMA_CRITIC: "false" };
    expect(applyRoleSettings(req("critic", CriticOutputSchema), env).responseFormat).toEqual({
      type: "json_object",
    });
    expect(
      applyRoleSettings(req("author", PackAuthorOutputSchema), env).responseFormat,
    ).toMatchObject({ type: "json_schema" });
  });

  it("a contract that does not convert cleanly uses json_object", () => {
    const unrepresentable = z.object({ at: z.date() });
    expect(contractJsonSchema(unrepresentable)).toBeNull();
    expect(roleResponseFormat("critic", unrepresentable, ISO)).toEqual({ type: "json_object" });
  });
});
