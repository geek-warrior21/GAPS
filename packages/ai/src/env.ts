import { areTestSwitchesAllowed } from "@gaps/contracts/runtime-switches";
import { z } from "zod";

import type { LlmPurpose } from "./types";

const LlmProviderSchema = z.enum(["disabled", "mock", "openai", "groq"]);

export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
export const DEFAULT_GROQ_BASE_URL = "https://api.groq.com/openai/v1";

export interface ModelPurposeEnvConfig {
  readonly dpaNoRetention: boolean;
  readonly planTimeoutMs: number;
  readonly planRepairTimeoutMs: number;
  readonly plansPerStudentPerDay: number;
  readonly plannerModel: string;
}

export interface AuthorEnvConfig {
  readonly authorTimeoutMs: number;
  readonly solveCheckTimeoutMs: number;
  readonly criticTimeoutMs: number;
  readonly exploreTopicsPerStudentPerDay: number;
  readonly exploreGenerationsPerDay: number;
  readonly authorModel: string;
  readonly solverModel: string;
  readonly criticModel: string;
}

/** Resolves an OpenAI-compatible model name, defaulting empty/whitespace values (R10). */
export function resolveOpenAiModel(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_OPENAI_MODEL;
}

function resolveDistinctOpenAiSolverModel(authorModel: string): string {
  return authorModel === DEFAULT_OPENAI_MODEL ? "gpt-4o" : DEFAULT_OPENAI_MODEL;
}

function resolveDistinctGroqSolverModel(authorModel: string): string {
  return authorModel === DEFAULT_GROQ_MODEL ? "qwen-qwq-32b" : DEFAULT_GROQ_MODEL;
}

/** Resolves OpenAI model for a given AI purpose (§A12, §A16). */
export function resolveOpenAiModelForPurpose(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): string {
  if (purpose === "plan" || purpose === "plan_repair") {
    return resolveOpenAiModel(env.LLM_MODEL_PLANNER || env.LLM_MODEL_TUTOR);
  }
  if (purpose === "topic_map" || purpose === "author" || purpose === "solve_check_writer") {
    return resolveOpenAiModel(env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR);
  }
  if (purpose === "critic") {
    return resolveOpenAiModel(env.LLM_MODEL_CRITIC || env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR);
  }
  if (purpose === "solve_check") {
    const explicit = env.LLM_MODEL_SOLVER?.trim();
    if (explicit) return explicit;
    const authorModel = resolveOpenAiModel(env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR);
    return resolveDistinctOpenAiSolverModel(authorModel);
  }
  return resolveOpenAiModel(env.LLM_MODEL_TUTOR);
}

/** Resolves Groq model for a given AI purpose (§A12, §A16). */
export function resolveGroqModelForPurpose(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): string {
  if (purpose === "plan" || purpose === "plan_repair") {
    return resolveGroqModel(env.LLM_MODEL_PLANNER || env.LLM_MODEL_TUTOR || env.GROQ_MODEL);
  }
  if (purpose === "topic_map" || purpose === "author" || purpose === "solve_check_writer") {
    return resolveGroqModel(env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR || env.GROQ_MODEL);
  }
  if (purpose === "critic") {
    return resolveGroqModel(
      env.LLM_MODEL_CRITIC || env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR || env.GROQ_MODEL,
    );
  }
  if (purpose === "solve_check") {
    const explicit = env.LLM_MODEL_SOLVER?.trim();
    if (explicit) return explicit;
    const authorModel = resolveGroqModel(
      env.LLM_MODEL_AUTHOR || env.LLM_MODEL_TUTOR || env.GROQ_MODEL,
    );
    return resolveDistinctGroqSolverModel(authorModel);
  }
  return resolveGroqModel(env.LLM_MODEL_TUTOR || env.GROQ_MODEL);
}

/** Resolves an OpenAI-compatible base URL, defaulting empty/whitespace values (R10). */
export function resolveOpenAiBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  const base = trimmed && trimmed.length > 0 ? trimmed : DEFAULT_OPENAI_BASE_URL;
  return base.replace(/\/+$/, "");
}

/** Resolves a Groq model name, defaulting empty/whitespace values. */
export function resolveGroqModel(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_GROQ_MODEL;
}

/** Resolves a Groq base URL, defaulting empty/whitespace values. */
export function resolveGroqBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  const base = trimmed && trimmed.length > 0 ? trimmed : DEFAULT_GROQ_BASE_URL;
  return base.replace(/\/+$/, "");
}

export type LlmProviderKind = z.infer<typeof LlmProviderSchema>;
export type LlmHealthStatus = "ok" | "disabled" | "degraded";

export interface AiEnvConfig {
  readonly provider: LlmProviderKind;
  readonly apiKeyConfigured: boolean;
  readonly zdrConfirmed: boolean;
  readonly timeoutMs: number;
  readonly dailyCallsPerStudent: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Reads AI runtime flags defensively. Defaults to LLM_PROVIDER="disabled" and
 * AI_ZDR_CONFIRMED=false so no external model calls can run unintentionally.
 */
export function readAiEnv(env: Record<string, string | undefined> = process.env): AiEnvConfig {
  const providerParsed = LlmProviderSchema.safeParse(env.LLM_PROVIDER ?? "disabled");
  let provider: LlmProviderKind = providerParsed.success ? providerParsed.data : "disabled";
  // The mock provider is a test switch: in production it acts only on the browser-test harness.
  if (provider === "mock" && !areTestSwitchesAllowed(env)) provider = "disabled";

  let apiKeyConfigured = false;
  if (provider === "openai") {
    apiKeyConfigured = Boolean(env.OPENAI_API_KEY && env.OPENAI_API_KEY.trim().length > 0);
  } else if (provider === "groq") {
    apiKeyConfigured = Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length > 0);
  }

  return {
    provider,
    apiKeyConfigured,
    zdrConfirmed: env.AI_ZDR_CONFIRMED === "true",
    timeoutMs: parsePositiveInt(env.LLM_TIMEOUT_MS, 8000),
    dailyCallsPerStudent: parsePositiveInt(env.LLM_DAILY_CALLS_PER_STUDENT, 40),
  };
}

/** Returns public health status without leaking credentials or key metadata. */
export function getLlmHealthStatus(
  env: Record<string, string | undefined> = process.env,
): LlmHealthStatus {
  const cfg = readAiEnv(env);
  if (cfg.provider === "disabled") {
    return "disabled";
  }
  if ((cfg.provider === "openai" || cfg.provider === "groq") && !cfg.apiKeyConfigured) {
    return "degraded";
  }
  return "ok";
}

/**
 * Global runtime AI readiness gate. Phase 7 adds per-class, per-student
 * ai_free_text consent, daily budget, and kill-switch checks on top of this.
 */
export function isAiRuntimeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const cfg = readAiEnv(env);
  if (cfg.provider === "disabled") return false;
  if (!cfg.zdrConfirmed) return false;
  if ((cfg.provider === "openai" || cfg.provider === "groq") && !cfg.apiKeyConfigured) return false;
  return true;
}

/**
 * Reads §A16 intelligence planner configuration (timeouts, daily cap, DPA no-retention).
 */
export function readPlannerEnv(
  env: Record<string, string | undefined> = process.env,
): ModelPurposeEnvConfig {
  return {
    dpaNoRetention: env.AI_DPA_NO_RETENTION === "true",
    planTimeoutMs: parsePositiveInt(env.PLAN_TIMEOUT_MS, 15000),
    planRepairTimeoutMs: parsePositiveInt(env.PLAN_REPAIR_TIMEOUT_MS, 10000),
    plansPerStudentPerDay: parsePositiveInt(env.INTEL_PLANS_PER_STUDENT_PER_DAY, 8),
    plannerModel: resolveOpenAiModelForPurpose("plan", env),
  };
}

/**
 * Planner calls require AI_ZDR_CONFIRMED or AI_DPA_NO_RETENTION alongside provider readiness (§A15).
 */
export function isPlannerAiEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const cfg = readAiEnv(env);
  const plannerCfg = readPlannerEnv(env);
  if (cfg.provider === "disabled") return false;
  if (!cfg.zdrConfirmed && !plannerCfg.dpaNoRetention) return false;
  if ((cfg.provider === "openai" || cfg.provider === "groq") && !cfg.apiKeyConfigured) return false;
  return true;
}

/**
 * Reads §A12 / §A13 / §A16 author pipeline and Explore budget configuration.
 */
export function readAuthorEnv(
  env: Record<string, string | undefined> = process.env,
): AuthorEnvConfig {
  return {
    authorTimeoutMs: parsePositiveInt(env.AUTHOR_TIMEOUT_MS, 60000),
    solveCheckTimeoutMs: parsePositiveInt(env.SOLVE_CHECK_TIMEOUT_MS, 15000),
    criticTimeoutMs: parsePositiveInt(env.CRITIC_TIMEOUT_MS, 25000),
    exploreTopicsPerStudentPerDay: parsePositiveInt(env.EXPLORE_TOPICS_PER_STUDENT_PER_DAY, 2),
    exploreGenerationsPerDay: parsePositiveInt(env.EXPLORE_GENERATIONS_PER_DAY, 50),
    authorModel: resolveOpenAiModelForPurpose("author", env),
    solverModel: resolveOpenAiModelForPurpose("solve_check", env),
    criticModel: resolveOpenAiModelForPurpose("critic", env),
  };
}
