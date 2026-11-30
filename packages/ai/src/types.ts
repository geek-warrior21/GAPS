import { z } from "zod";

export type LlmPurpose =
  | "explain"
  | "solve_parse"
  | "solve_step"
  | "tutor"
  /** Adaptive session planner (C1 plan-1.0). */
  | "plan"
  /** Adaptive session plan repair (C2 plan-repair-1.0). */
  | "plan_repair"
  /** Open-topic teaching: choose a short opening sequence for a learning goal. */
  | "lesson_open"
  /** Open-topic teaching: choose the next step from the learner's responses. */
  | "lesson_step"
  /** Topic safety gate: screen typed topics against §A13 / C3 policy. */
  | "topic_gate"
  /** Topic map generator (C4, map-1.1): concepts + categoryId + icon for generated world. */
  | "topic_map"
  /** Concept pack author (C5, author-1.0): misconceptions, explanations, items. */
  | "author"
  /** Blind item solver check (C6, solve-1.0). */
  | "solve_check"
  /** Concept pack critic review (C7, critic-1.0). */
  | "critic"
  /** Dynamic curriculum: decompose any topic into concepts and misconceptions. */
  | "curriculum_decompose"
  /** Dynamic curriculum: generate interactive assessment items on the fly. */
  | "curriculum_generate_item"
  /** Dynamic curriculum: semantically evaluate student reasoning and explanations. */
  | "curriculum_evaluate_reasoning";

export interface GenerateRequest<T> {
  purpose: LlmPurpose;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  timeoutMs: number;
  temperature?: number;
}

export interface GenerateUsage {
  inTok: number;
  outTok: number;
}

export type GenerateFailureReason =
  | "timeout"
  | "error"
  | "refused"
  | "invalid_output"
  | "disabled"
  | "rate_limited"
  | "budget_exceeded";

export type GenerateResult<T> =
  | { ok: true; value: T; usage: GenerateUsage }
  | {
      ok: false;
      reason: GenerateFailureReason;
      httpStatus?: number;
      providerErrorCode?: string;
      providerErrorType?: string;
      providerErrorParam?: string;
      retryAfterMs?: number;
      retryAfterHuman?: string;
      message?: string;
    };

export interface ModerationResult {
  ok: boolean;
  flagged?: boolean;
  categories?: string[];
}

export interface LLMProvider {
  readonly name: "openai" | "groq" | "mock" | "disabled";
  generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
  moderate(text: string): Promise<ModerationResult>;
}
