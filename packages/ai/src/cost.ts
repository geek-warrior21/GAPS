import { roleForPurpose, type ModelRole } from "./roles";
import type { GenerateRequest, LlmPurpose } from "./types";

/**
 * AI cost arithmetic (task E2.4, founder decisions H5, B4). Pure: no I/O, the clock is a parameter.
 *
 * Prices are INR per million tokens, per model (role), from env. A price in INR per million tokens
 * is exactly micro-INR per token, so a call costs `inTok × inPrice + outTok × outPrice` micro-INR.
 */

export interface ModelPrice {
  readonly inPerMtokInr: number;
  readonly outPerMtokInr: number;
}

function price(raw: string | undefined, fallback: string | undefined): number {
  const v = Number.parseFloat((raw ?? "").trim() || (fallback ?? "").trim() || "0");
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Per-model prices: LLM_PRICE_WRITER_IN_PER_MTOK_INR, LLM_PRICE_WRITER_OUT_PER_MTOK_INR,
 * LLM_PRICE_CHECKER_IN_PER_MTOK_INR, LLM_PRICE_CHECKER_OUT_PER_MTOK_INR; each falls back to the
 * single LLM_PRICE_IN_PER_MTOK_INR / LLM_PRICE_OUT_PER_MTOK_INR, then 0.
 */
export function readModelPrices(
  env: Record<string, string | undefined> = process.env,
): Readonly<Record<ModelRole, ModelPrice>> {
  return {
    writer: {
      inPerMtokInr: price(env.LLM_PRICE_WRITER_IN_PER_MTOK_INR, env.LLM_PRICE_IN_PER_MTOK_INR),
      outPerMtokInr: price(env.LLM_PRICE_WRITER_OUT_PER_MTOK_INR, env.LLM_PRICE_OUT_PER_MTOK_INR),
    },
    checker: {
      inPerMtokInr: price(env.LLM_PRICE_CHECKER_IN_PER_MTOK_INR, env.LLM_PRICE_IN_PER_MTOK_INR),
      outPerMtokInr: price(env.LLM_PRICE_CHECKER_OUT_PER_MTOK_INR, env.LLM_PRICE_OUT_PER_MTOK_INR),
    },
  };
}

export function priceForPurpose(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): ModelPrice {
  return readModelPrices(env)[roleForPurpose(purpose)];
}

/** Cost of a call in micro-INR (rounded up). */
export function callCostMicroInr(inTok: number, outTok: number, p: ModelPrice): number {
  return Math.ceil(Math.max(0, inTok) * p.inPerMtokInr + Math.max(0, outTok) * p.outPerMtokInr);
}

/**
 * A safe over-estimate of a request's input tokens (about 3 characters per token for English
 * prompts, plus chat-format overhead), so the reservation is a worst case.
 */
export function estimateInputTokens(system: string, input: string): number {
  return Math.ceil((system.length + input.length) / 3) + 32;
}

/** Worst-case cost of a request: estimated input plus every output token it may use. */
export function worstCaseCostMicroInr<T>(
  req: GenerateRequest<T>,
  env: Record<string, string | undefined> = process.env,
): number {
  return callCostMicroInr(
    estimateInputTokens(req.system, req.input),
    req.maxOutputTokens,
    priceForPurpose(req.purpose, env),
  );
}

/** AI_MONTHLY_BUDGET_INR (default ₹2,000, H5). */
export function readMonthlyBudgetInr(
  env: Record<string, string | undefined> = process.env,
): number {
  const v = Number.parseFloat(env.AI_MONTHLY_BUDGET_INR?.trim() ?? "");
  return Number.isFinite(v) && v >= 0 ? v : 2000;
}

/** EXPLORE_TOPIC_COST_ESTIMATE_INR: the cost of a new topic used until 10 topics exist (B4). */
export function readTopicCostEstimateInr(
  env: Record<string, string | undefined> = process.env,
): number {
  const v = Number.parseFloat(env.EXPLORE_TOPIC_COST_ESTIMATE_INR?.trim() ?? "");
  return Number.isFinite(v) && v > 0 ? v : 10;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The start of the IST calendar month containing `now`, as a UTC instant. */
export function istMonthStart(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS);
}

/** Days left in the IST calendar month, counting today (at least 1). */
export function daysLeftInIstMonth(now: Date): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const daysInMonth = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return Math.max(1, daysInMonth - ist.getUTCDate() + 1);
}

/** Spend warnings for the console: at 50% and 80% of the cap, and at the cap. */
export function budgetWarning(spentInr: number, capInr: number): "none" | "50" | "80" | "cap" {
  if (capInr <= 0 || spentInr >= capInr) return "cap";
  const share = spentInr / capInr;
  if (share >= 0.8) return "80";
  if (share >= 0.5) return "50";
  return "none";
}

/**
 * B4: the Gaps-wide daily cap on new topics = floor(remaining monthly budget ÷ days left in the
 * month ÷ average cost of a new topic), never below 0. Null when topics cost nothing (no cap
 * derives from the budget then).
 */
export function dailyTopicCap(params: {
  readonly remainingInr: number;
  readonly daysLeft: number;
  readonly avgTopicCostInr: number;
}): number | null {
  if (!(params.avgTopicCostInr > 0)) return null;
  const raw = Math.floor(
    Math.max(0, params.remainingInr) / Math.max(1, params.daysLeft) / params.avgTopicCostInr,
  );
  return Math.max(0, raw);
}
