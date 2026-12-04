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
  /** Topic safety gate: screen typed topics against §A13 / C3 policy. */
  | "topic_gate"
  /** Topic map generator (C4, map-1.1): concepts + categoryId + icon for generated world. */
  | "topic_map"
  /** Concept pack author (C5, author-1.1): misconceptions, explanations, items. */
  | "author"
  /** Blind item solver check (C6, solve-1.0). */
  | "solve_check"
  /** The same blind solve by the writer (author) model: one half of the E1.4 key re-check pair. */
  | "solve_check_writer"
  /** Concept pack critic review (C7, critic-1.0). */
  | "critic"
  /** Voice rephrase (C8, rephrase-1.1). */
  | "rephrase";

export interface GenerateRequest<T> {
  purpose: LlmPurpose;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  timeoutMs: number;
  temperature?: number;
  /** Reasoning ("thinking") on or off, where the host supports switching it (E2.2). */
  reasoning?: boolean;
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
  | "budget_exceeded"
  /** The monthly AI budget is reached (E2.4, H5). */
  | "budget_monthly";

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
  readonly name: "openai" | "groq" | "isoquant" | "mock" | "disabled";
  /** The model id this provider sends, when it has one. */
  readonly model?: string;
  /** The model family label, when known (writer and checker must differ, E2 = A). */
  readonly family?: string;
  generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
  moderate(text: string): Promise<ModerationResult>;
}
