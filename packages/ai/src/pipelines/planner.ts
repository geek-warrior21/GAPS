import { z } from "zod";
import { LessonPlanSchema, type LearnerSnapshot, type LessonPlan } from "@gaps/contracts/intel";
import {
  compileRulesPlan,
  validatePlan,
  type ValidatePlanContext,
  type ValidationResult,
} from "@gaps/intelligence";
import { buildPlanPrompt, PLANNER_PROMPT_VERSION } from "../prompts/plan";
import { buildPlanRepairPrompt } from "../prompts/plan-repair";
import type { GenerateFailureReason, GenerateRequest, GenerateResult } from "../types";

export const RawPlanObjectSchema = z.record(z.string(), z.unknown());

export interface RunPlannerPipelineInput {
  readonly snapshot: LearnerSnapshot;
  readonly validationContext: Omit<ValidatePlanContext, "snapshot"> & {
    readonly snapshot?: LearnerSnapshot;
  };
  readonly callModel: <T>(req: GenerateRequest<T>) => Promise<GenerateResult<T>>;
  readonly planTimeoutMs?: number;
  readonly planRepairTimeoutMs?: number;
  readonly maxOutputTokens?: number;
}

export interface RunPlannerPipelineResult {
  readonly plan: LessonPlan;
  readonly source: "model" | "repaired" | "rules_fallback";
  readonly fallbackUsed: boolean;
  readonly fallbackReason: string | null;
  readonly repairCount: 0 | 1;
  readonly initialValidation: ValidationResult | null;
  readonly validation: ValidationResult;
  readonly promptVersion: string;
  readonly failureReason?: GenerateFailureReason;
  readonly usage: {
    readonly inTok: number;
    readonly outTok: number;
  };
}

function stripPlanMetadata(raw: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...raw };
  delete copy.planId;
  delete copy.basis;
  delete copy.policyVersion;
  delete copy.provider;
  delete copy.model;
  delete copy.promptVersion;
  return copy;
}

/**
 * Generates, validates, repairs (at most once on invalid JSON or V01-V17 failure), and falls
 * back deterministically to `compileRulesPlan` (§A10, §A11, invariant I12).
 */
export async function runPlannerPipeline(
  input: RunPlannerPipelineInput,
): Promise<RunPlannerPipelineResult> {
  const snapshot = input.snapshot;
  const mode = snapshot.session.mode;
  const planTimeoutMs = input.planTimeoutMs ?? 15000;
  const planRepairTimeoutMs = input.planRepairTimeoutMs ?? 10000;
  const maxOutputTokens = input.maxOutputTokens ?? 3000;
  const validationCtx: ValidatePlanContext = {
    ...input.validationContext,
    snapshot,
  };

  let inTok = 0;
  let outTok = 0;

  const planPrompt = buildPlanPrompt(mode, snapshot);
  const initialRes = await input.callModel({
    purpose: "plan",
    system: planPrompt.system,
    input: planPrompt.input,
    schema: RawPlanObjectSchema,
    // Session 11: the model is steered by the plan contract; parse and V01–V17 run as before.
    responseSchema: LessonPlanSchema,
    maxOutputTokens,
    timeoutMs: planTimeoutMs,
  });

  if (initialRes.ok) {
    inTok += initialRes.usage.inTok;
    outTok += initialRes.usage.outTok;
  }

  // Non-repairable transport/budget/safety failures fall straight back to rules (§A10 / I12).
  if (!initialRes.ok && initialRes.reason !== "invalid_output") {
    const rulesPlan = compileRulesPlan(snapshot);
    const rulesValidation = validatePlan(rulesPlan, validationCtx);
    return {
      plan: rulesPlan,
      source: "rules_fallback",
      fallbackUsed: true,
      fallbackReason: initialRes.reason,
      repairCount: 0,
      initialValidation: null,
      validation: rulesValidation,
      promptVersion: PLANNER_PROMPT_VERSION,
      failureReason: initialRes.reason,
      usage: { inTok, outTok },
    };
  }

  let initialValidation: ValidationResult;
  let previousRaw: unknown;

  if (!initialRes.ok) {
    initialValidation = {
      ok: false,
      errors: [
        {
          code: "V01",
          path: "",
          message: initialRes.message ?? "Planner output was not valid JSON",
        },
      ],
    };
    previousRaw = {};
  } else {
    initialValidation = validatePlan(initialRes.value, validationCtx);
    previousRaw = initialRes.value;

    if (initialValidation.ok) {
      const parsed = LessonPlanSchema.safeParse(stripPlanMetadata(initialRes.value));
      if (parsed.success) {
        return {
          plan: parsed.data,
          source: "model",
          fallbackUsed: false,
          fallbackReason: null,
          repairCount: 0,
          initialValidation,
          validation: initialValidation,
          promptVersion: PLANNER_PROMPT_VERSION,
          usage: { inTok, outTok },
        };
      }
      initialValidation = {
        ok: false,
        errors: [
          {
            code: "V01",
            path: "",
            message: parsed.error.issues[0]?.message ?? "LessonPlanSchema parse failed",
          },
        ],
      };
    }
  }

  // Invalid model output or validator error: perform at most one repair call (C2).
  const repairPrompt = buildPlanRepairPrompt(mode, snapshot, initialValidation.errors, previousRaw);
  const repairRes = await input.callModel({
    purpose: "plan_repair",
    system: repairPrompt.system,
    input: repairPrompt.input,
    schema: RawPlanObjectSchema,
    // Session 11: the model is steered by the plan contract; parse and V01–V17 run as before.
    responseSchema: LessonPlanSchema,
    maxOutputTokens,
    timeoutMs: planRepairTimeoutMs,
  });

  if (repairRes.ok) {
    inTok += repairRes.usage.inTok;
    outTok += repairRes.usage.outTok;
    const repairValidation = validatePlan(repairRes.value, validationCtx);
    if (repairValidation.ok) {
      const parsed = LessonPlanSchema.safeParse(stripPlanMetadata(repairRes.value));
      if (parsed.success) {
        return {
          plan: parsed.data,
          source: "repaired",
          fallbackUsed: false,
          fallbackReason: null,
          repairCount: 1,
          initialValidation,
          validation: repairValidation,
          promptVersion: PLANNER_PROMPT_VERSION,
          usage: { inTok, outTok },
        };
      }
    }

    const rulesPlan = compileRulesPlan(snapshot);
    return {
      plan: rulesPlan,
      source: "rules_fallback",
      fallbackUsed: true,
      fallbackReason: "validation_failed_after_repair",
      repairCount: 1,
      initialValidation,
      validation: repairValidation,
      promptVersion: PLANNER_PROMPT_VERSION,
      usage: { inTok, outTok },
    };
  }

  const rulesPlan = compileRulesPlan(snapshot);
  return {
    plan: rulesPlan,
    source: "rules_fallback",
    fallbackUsed: true,
    fallbackReason: `repair_${repairRes.reason}`,
    repairCount: 1,
    initialValidation,
    validation: initialValidation,
    promptVersion: PLANNER_PROMPT_VERSION,
    failureReason: repairRes.reason,
    usage: { inTok, outTok },
  };
}
