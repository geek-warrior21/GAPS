import { readAiEnv, readAuthorEnv, readIsoquantEnv, readPlannerEnv } from "./env";
import type { z } from "zod";
import { roleResponseFormat } from "./response-format";
import type { GenerateRequest, LlmPurpose, ReasoningEffort } from "./types";

/**
 * Role map and per-role settings (task E2.2, founder decisions H2/H3, E2 = A).
 *
 * Two models, two roles: the **writer** plans, writes and tutors; the **checker** checks. They must
 * come from different model families; with the same family every model call refuses (rules mode,
 * catalog only). Swapping which model is the writer is an env change: exchange LLM_MODEL_WRITER
 * and LLM_MODEL_CHECKER (and their family labels).
 */

export type ModelRole = "writer" | "checker";

/** Which model serves each call. The E1 key re-check asks both (`solve_check_writer`, `solve_check`). */
export const ROLE_MAP: Readonly<Record<LlmPurpose, ModelRole>> = {
  plan: "writer",
  plan_repair: "writer",
  topic_gate: "writer",
  topic_map: "writer",
  author: "writer",
  rephrase: "writer",
  tutor: "writer",
  explain: "writer",
  solve_parse: "writer",
  solve_step: "writer",
  solve_check_writer: "writer",
  solve_check: "checker",
  critic: "checker",
};

export function roleForPurpose(purpose: LlmPurpose): ModelRole {
  return ROLE_MAP[purpose];
}

/**
 * Per-role settings ("adapted to each role", H3).
 *
 * - `maxOutputTokens` is the role's visible-output budget and caps whatever a call site asks for
 *   (E2 follow-ups: the blind solve is 300 and the topic gate 250, as the callers asked before).
 *   Every role's cap is configurable: LLM_MAX_OUTPUT_TOKENS_<PURPOSE> (for example
 *   LLM_MAX_OUTPUT_TOKENS_SOLVE_CHECK=300). A role with no default and no env value keeps the
 *   call site's number.
 * - `reasoningEffort` is sent where the host supports it (ISOQUANT_REASONING_CONTROL); default
 *   "low" for every role, configurable per role: LLM_REASONING_EFFORT_<PURPOSE>. The values a role
 *   may use depend on its model's family (REASONING_BY_FAMILY): DeepSeek none | low | high | max,
 *   GLM low | medium | high | max (reasoning is always on; "none" is invalid). Start-up checks each
 *   role's setting against its model (`reasoningEffortProblems`); at call time an invalid setting
 *   falls back to the role default, so an invalid value is never sent.
 * - Session 11 (ISOQUANT docs): reasoning and the answer share one output allowance, max_tokens.
 *   On ISOQUANT every call therefore sets max_tokens = the visible budget + a reasoning allowance
 *   (LLM_REASONING_ALLOWANCE_TOKENS, default 2048; per role LLM_REASONING_ALLOWANCE_<PURPOSE>),
 *   unless "none" is actually sent. With no effort sent (ISOQUANT_REASONING_CONTROL=none) the
 *   model reasons at its own default (DeepSeek high, GLM max), so the allowance still applies.
 *   The budget reservation uses that full max_tokens.
 * - `temperature` applies when the call site does not set one; the timeout caps the call site's,
 *   from the same env variables the call sites read (`roleTimeoutMs`).
 */
export interface RoleSettings {
  readonly temperature: number;
  readonly maxOutputTokens?: number;
  readonly reasoningEffort: ReasoningEffort;
}

export const ROLE_SETTINGS_VERSION = "roles-1.1" as const;

export const DEFAULT_REASONING_ALLOWANCE_TOKENS = 2048;

export const ROLE_SETTINGS: Readonly<Record<LlmPurpose, RoleSettings>> = {
  plan: { temperature: 0.2, maxOutputTokens: 2500, reasoningEffort: "low" },
  plan_repair: { temperature: 0, maxOutputTokens: 2500, reasoningEffort: "low" },
  topic_gate: { temperature: 0, maxOutputTokens: 250, reasoningEffort: "low" },
  topic_map: { temperature: 0.3, maxOutputTokens: 1500, reasoningEffort: "low" },
  author: { temperature: 0.7, maxOutputTokens: 6000, reasoningEffort: "low" },
  rephrase: { temperature: 0.5, maxOutputTokens: 1400, reasoningEffort: "low" },
  tutor: { temperature: 0.3, maxOutputTokens: 150, reasoningEffort: "low" },
  explain: { temperature: 0.3, reasoningEffort: "low" },
  solve_parse: { temperature: 0, reasoningEffort: "low" },
  solve_step: { temperature: 0.3, reasoningEffort: "low" },
  solve_check_writer: { temperature: 0.1, maxOutputTokens: 300, reasoningEffort: "low" },
  solve_check: { temperature: 0.1, maxOutputTokens: 300, reasoningEffort: "low" },
  critic: { temperature: 0.1, maxOutputTokens: 2000, reasoningEffort: "low" },
};

const EFFORTS: readonly ReasoningEffort[] = ["none", "low", "medium", "high", "max"];

/**
 * What each model family takes for reasoning_effort, and its default when none is sent (ISOQUANT
 * docs, 6 Dec 2026). A family not listed here is not checked (any value above).
 */
export const REASONING_BY_FAMILY: Readonly<
  Record<
    string,
    { readonly efforts: readonly ReasoningEffort[]; readonly hostDefault: ReasoningEffort }
  >
> = {
  deepseek: { efforts: ["none", "low", "high", "max"], hostDefault: "high" },
  glm: { efforts: ["low", "medium", "high", "max"], hostDefault: "max" },
};

/** The family label of the model that serves a purpose (ISOQUANT only; null otherwise). */
export function roleFamily(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (readAiEnv(env).provider !== "isoquant") return null;
  const iso = readIsoquantEnv(env);
  if (!iso) return null;
  return roleForPurpose(purpose) === "checker" ? iso.checker.family : iso.writer.family;
}

/** Whether a family's model takes this effort (unknown families take any known value). */
export function isEffortValidForFamily(effort: ReasoningEffort, family: string | null): boolean {
  const spec = family ? REASONING_BY_FAMILY[family] : undefined;
  return spec ? spec.efforts.includes(effort) : true;
}

export interface ReasoningEffortProblem {
  readonly purpose: LlmPurpose;
  readonly key: string;
  readonly value: string;
  readonly family: string | null;
  readonly allowed: readonly ReasoningEffort[];
}

/**
 * Start-up check (Session 11): every LLM_REASONING_EFFORT_<PURPOSE> must be a known effort that
 * the role's model takes ("none" is refused for GLM). Names the setting and value, never a secret.
 */
export function reasoningEffortProblems(
  env: Record<string, string | undefined> = process.env,
): ReasoningEffortProblem[] {
  const problems: ReasoningEffortProblem[] = [];
  for (const purpose of Object.keys(ROLE_SETTINGS) as LlmPurpose[]) {
    const key = envKey("LLM_REASONING_EFFORT", purpose);
    const raw = env[key]?.trim().toLowerCase();
    const family = roleFamily(purpose, env);
    const allowed = (family && REASONING_BY_FAMILY[family]?.efforts) || EFFORTS;
    const value = raw || ROLE_SETTINGS[purpose].reasoningEffort;
    const known = EFFORTS.find((e) => e === value);
    if (!known || !isEffortValidForFamily(known, family)) {
      problems.push({ purpose, key, value, family, allowed });
    }
  }
  return problems;
}

function envKey(prefix: string, purpose: LlmPurpose): string {
  return `${prefix}_${purpose.toUpperCase()}`;
}

function readInt(raw: string | undefined, min: number): number | undefined {
  const t = raw?.trim();
  if (!t || !/^\d+$/.test(t)) return undefined;
  const v = Number.parseInt(t, 10);
  return Number.isSafeInteger(v) && v >= min ? v : undefined;
}

/** A role's visible-output cap: LLM_MAX_OUTPUT_TOKENS_<PURPOSE>, else the default (if any). */
export function roleOutputCap(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): number | undefined {
  return (
    readInt(env[envKey("LLM_MAX_OUTPUT_TOKENS", purpose)], 1) ??
    ROLE_SETTINGS[purpose].maxOutputTokens
  );
}

/**
 * A role's reasoning effort: LLM_REASONING_EFFORT_<PURPOSE> when its model takes it, else the role
 * default ("low"). Start-up reports the invalid setting (`reasoningEffortProblems`).
 */
export function roleReasoningEffort(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): ReasoningEffort {
  const raw = env[envKey("LLM_REASONING_EFFORT", purpose)]?.trim().toLowerCase();
  const effort = EFFORTS.find((e) => e === raw);
  return effort && isEffortValidForFamily(effort, roleFamily(purpose, env))
    ? effort
    : ROLE_SETTINGS[purpose].reasoningEffort;
}

/** Tokens added to max_tokens for reasoning: per role, else LLM_REASONING_ALLOWANCE_TOKENS, else 2048. */
export function roleReasoningAllowance(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): number {
  return (
    readInt(env[envKey("LLM_REASONING_ALLOWANCE", purpose)], 0) ??
    readInt(env.LLM_REASONING_ALLOWANCE_TOKENS, 0) ??
    DEFAULT_REASONING_ALLOWANCE_TOKENS
  );
}

/** Whether the active provider is sent a reasoning setting at all (ISOQUANT with a control). */
export function reasoningIsSent(env: Record<string, string | undefined> = process.env): boolean {
  if (readAiEnv(env).provider !== "isoquant") return false;
  const iso = readIsoquantEnv(env);
  return iso !== null && iso.reasoningControl !== "none";
}

/**
 * Whether a call may reason, so its max_tokens needs the reasoning allowance (Session 11). On
 * ISOQUANT a model reasons unless "none" is actually sent; other providers get no allowance.
 */
export function callMayReason(
  effort: ReasoningEffort,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (readAiEnv(env).provider !== "isoquant" || readIsoquantEnv(env) === null) return false;
  return !(effort === "none" && reasoningIsSent(env));
}

/** A purpose's timeout, from the env variables its call site already reads. */
export function roleTimeoutMs(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): number {
  const planner = readPlannerEnv(env);
  const author = readAuthorEnv(env);
  switch (purpose) {
    case "plan":
      return planner.planTimeoutMs;
    case "plan_repair":
      return planner.planRepairTimeoutMs;
    case "author":
    case "topic_map":
      return author.authorTimeoutMs;
    case "solve_check":
    case "solve_check_writer":
      return author.solveCheckTimeoutMs;
    case "critic":
      return author.criticTimeoutMs;
    default:
      return Math.max(readAiEnv(env).timeoutMs, 15_000);
  }
}

/** Applies a purpose's role settings to a request (call-site values win where noted above). */
export function applyRoleSettings<T>(
  req: GenerateRequest<T>,
  env: Record<string, string | undefined> = process.env,
): GenerateRequest<T> {
  const s = ROLE_SETTINGS[req.purpose];
  const cap = roleOutputCap(req.purpose, env);
  const visible = cap !== undefined ? Math.min(req.maxOutputTokens, cap) : req.maxOutputTokens;
  const requested = req.reasoningEffort;
  const effort =
    requested && isEffortValidForFamily(requested, roleFamily(req.purpose, env))
      ? requested
      : roleReasoningEffort(req.purpose, env);
  // Session 11: JSON roles on ISOQUANT get a response_format from their contract.
  const responseFormat =
    readAiEnv(env).provider === "isoquant"
      ? roleResponseFormat(
          req.purpose,
          req.responseSchema ?? (req.schema as z.ZodType<unknown>),
          env,
        )
      : undefined;
  return {
    ...req,
    ...(responseFormat ? { responseFormat } : {}),
    temperature: req.temperature ?? s.temperature,
    reasoningEffort: effort,
    // One explicit max_tokens: the role's visible budget plus its reasoning allowance.
    maxOutputTokens: callMayReason(effort, env)
      ? visible + roleReasoningAllowance(req.purpose, env)
      : visible,
    timeoutMs: Math.min(req.timeoutMs, roleTimeoutMs(req.purpose, env)),
  };
}

/**
 * Versioned "model notes": a short block appended to a role's system prompt for one model family.
 * The Part C prompt text itself never changes. Empty until key day shows a model needs one.
 */
export interface ModelNote {
  readonly version: string;
  readonly text: string;
}

export type ModelNotes = Readonly<Record<string, Partial<Record<LlmPurpose, ModelNote>>>>;

export const MODEL_NOTES: ModelNotes = {};

/** The system prompt with the family's note for this purpose appended, and the note's version. */
export function withModelNotes(
  system: string,
  family: string | undefined,
  purpose: LlmPurpose,
  notes: ModelNotes = MODEL_NOTES,
): { readonly system: string; readonly notesVersion: string | null } {
  const note = family ? notes[family.toLowerCase()]?.[purpose] : undefined;
  if (!note) return { system, notesVersion: null };
  return {
    system: `${system}\n\nMODEL NOTES (${note.version}):\n${note.text}`,
    notesVersion: note.version,
  };
}

export type ModelPairCheck =
  | {
      readonly ok: true;
      readonly writerFamily: string | null;
      readonly checkerFamily: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: "same_family";
      readonly writerFamily: string;
      readonly checkerFamily: string;
    };

/**
 * E2 = A: the writer and checker must come from different families. Applies when the ISOQUANT
 * pair is configured; other providers have no pair to check.
 */
export function checkModelPair(
  env: Record<string, string | undefined> = process.env,
): ModelPairCheck {
  const iso = readAiEnv(env).provider === "isoquant" ? readIsoquantEnv(env) : null;
  if (!iso) return { ok: true, writerFamily: null, checkerFamily: null };
  if (iso.writer.family === iso.checker.family) {
    return {
      ok: false,
      reason: "same_family",
      writerFamily: iso.writer.family,
      checkerFamily: iso.checker.family,
    };
  }
  return { ok: true, writerFamily: iso.writer.family, checkerFamily: iso.checker.family };
}
