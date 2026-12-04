import { readAiEnv, readAuthorEnv, readIsoquantEnv, readPlannerEnv } from "./env";
import type { GenerateRequest, LlmPurpose } from "./types";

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
 * Per-role settings ("adapted to each role", H3). `maxOutputTokens` are the §A18 budgets and cap
 * whatever a call site asks for; `temperature` and `reasoning` apply when the call site does not
 * set them; the timeout caps the call site's, from the same env variables the call sites read
 * (`roleTimeoutMs`), so changing one of those changes both. Reasoning is off by default (Flash models,
 * and reasoning tokens would count against the output budgets); it is sent only where the host's
 * reasoning control is configured (ISOQUANT_REASONING_CONTROL).
 */
export interface RoleSettings {
  readonly temperature: number;
  readonly maxOutputTokens?: number;
  readonly reasoning: boolean;
}

export const ROLE_SETTINGS_VERSION = "roles-1.0" as const;

export const ROLE_SETTINGS: Readonly<Record<LlmPurpose, RoleSettings>> = {
  plan: { temperature: 0.2, maxOutputTokens: 2500, reasoning: false },
  plan_repair: { temperature: 0, maxOutputTokens: 2500, reasoning: false },
  topic_gate: { temperature: 0, maxOutputTokens: 200, reasoning: false },
  topic_map: { temperature: 0.3, maxOutputTokens: 1500, reasoning: false },
  author: { temperature: 0.7, maxOutputTokens: 6000, reasoning: false },
  rephrase: { temperature: 0.5, maxOutputTokens: 1400, reasoning: false },
  tutor: { temperature: 0.3, maxOutputTokens: 150, reasoning: false },
  explain: { temperature: 0.3, reasoning: false },
  solve_parse: { temperature: 0, reasoning: false },
  solve_step: { temperature: 0.3, reasoning: false },
  solve_check_writer: { temperature: 0.1, maxOutputTokens: 150, reasoning: false },
  solve_check: { temperature: 0.1, maxOutputTokens: 150, reasoning: false },
  critic: { temperature: 0.1, maxOutputTokens: 2000, reasoning: false },
};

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
  return {
    ...req,
    temperature: req.temperature ?? s.temperature,
    reasoning: req.reasoning ?? s.reasoning,
    maxOutputTokens:
      s.maxOutputTokens !== undefined
        ? Math.min(req.maxOutputTokens, s.maxOutputTokens)
        : req.maxOutputTokens,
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
