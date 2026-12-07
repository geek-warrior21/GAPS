import { z } from "zod";
import type { ResponseFormat } from "./response-format";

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
  /** Concept pack author (C5, author-1.2): the concept kit of content standard v1. */
  | "author"
  /** Blind item solver check (C6, solve-1.0). */
  | "solve_check"
  /** The same blind solve by the writer (author) model: one half of the E1.4 key re-check pair. */
  | "solve_check_writer"
  /** Concept pack critic review (C7, critic-1.1). */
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
  /**
   * Reasoning effort, where the host supports it (E2.2; ISOQUANT settings: "low" by default for
   * every role). `none` switches reasoning off (DeepSeek only).
   */
  reasoningEffort?: ReasoningEffort;
  /**
   * Session 11: the contract the reply must follow, when it differs from `schema` (the planner
   * parses a raw object, then validates it against LessonPlanSchema). Sent as json_schema.
   */
  responseSchema?: z.ZodType<unknown>;
  /** The response_format to send, set by the role settings (json_schema or json_object). */
  responseFormat?: ResponseFormat;
}

/**
 * Reasoning effort (ISOQUANT `reasoning_effort`). Which values a model takes depends on its family:
 * DeepSeek none | low | high | max; GLM low | medium (= high) | high | max (reasoning always on).
 */
export type ReasoningEffort = "none" | "low" | "medium" | "high" | "max";

export interface GenerateUsage {
  inTok: number;
  outTok: number;
  /** Reasoning tokens, when the provider reports them separately (part of `outTok`). */
  reasoningTok?: number;
  /** Input tokens served from the provider's prompt-prefix cache (part of `inTok`), when reported. */
  cachedInTok?: number;
  /** False when the provider's reply carried no usage block (tokens then read as 0). */
  reported?: boolean;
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
  | "budget_monthly"
  /** The provider's prepaid credit is used up (HTTP 402); treated like the budget cap. */
  | "budget_credit";

export type GenerateResult<T> =
  | {
      ok: true;
      value: T;
      usage: GenerateUsage;
      finishReason?: string;
      /** The provider's request id (x-request-id), for support and llm_calls. */
      requestId?: string;
    }
  | {
      ok: false;
      requestId?: string;
      reason: GenerateFailureReason;
      /** The provider's finish_reason when a reply arrived (`length` = cut off by max_tokens). */
      finishReason?: string;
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
