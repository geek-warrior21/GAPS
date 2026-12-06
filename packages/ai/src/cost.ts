import { roleForPurpose, type ModelRole } from "./roles";
import type { GenerateRequest, LlmPurpose } from "./types";

/**
 * AI cost arithmetic (task E2.4, founder decisions H5, B4; Session 11 prices). Pure: no I/O, the
 * clock is a parameter.
 *
 * Prices are set per model in USD per million tokens (input, cached input, output), defaulting to
 * ISOQUANT's published prices for the model's family, and converted to rupees with USD_INR
 * (default 95). The budget stays in rupees. A price in INR per million tokens is exactly micro-INR
 * per token, so a call costs `uncachedIn × in + cachedIn × cachedIn + out × out` micro-INR.
 * Reasoning tokens bill as output (they are part of the output count).
 */

export interface ModelPrice {
  readonly inPerMtokInr: number;
  /** Input tokens served from the prompt-prefix cache (cache hits bill at this rate). */
  readonly cachedInPerMtokInr: number;
  readonly outPerMtokInr: number;
}

export interface UsdPrices {
  readonly input: number;
  readonly cachedInput: number;
  readonly output: number;
}

/**
 * ISOQUANT's published prices, USD per million tokens (founders' compilation of the public docs,
 * 6 Dec 2026), by model family. Confirm the account's prices on key day (INTEL_PLAN.md).
 */
export const PUBLISHED_PRICES_USD: Readonly<Record<string, UsdPrices>> = {
  deepseek: { input: 0.04, cachedInput: 0.005, output: 0.37 },
  glm: { input: 0.07, cachedInput: 0.025, output: 0.15 },
};

export const DEFAULT_USD_INR = 95;

function positive(raw: string | undefined): number | undefined {
  const t = raw?.trim();
  if (!t) return undefined;
  const v = Number.parseFloat(t);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** USD_INR: rupees per US dollar (default 95). */
export function readUsdInr(env: Record<string, string | undefined> = process.env): number {
  const v = positive(env.USD_INR);
  return v !== undefined && v > 0 ? v : DEFAULT_USD_INR;
}

/** The family of each role's model (the ISOQUANT labels; defaults deepseek and glm). */
function roleFamilies(env: Record<string, string | undefined>): Record<ModelRole, string> {
  return {
    writer: (env.LLM_MODEL_WRITER_FAMILY?.trim() || "deepseek").toLowerCase(),
    checker: (env.LLM_MODEL_CHECKER_FAMILY?.trim() || "glm").toLowerCase(),
  };
}

/**
 * Per-model prices in USD per million tokens: LLM_PRICE_<WRITER|CHECKER>_INPUT_USD_PER_MTOK,
 * …_CACHED_INPUT_USD_PER_MTOK and …_OUTPUT_USD_PER_MTOK, each defaulting to the published price
 * for that model's family (0 for a family without one).
 */
export function readUsdPrices(
  env: Record<string, string | undefined> = process.env,
): Readonly<Record<ModelRole, UsdPrices>> {
  const families = roleFamilies(env);
  const one = (role: ModelRole): UsdPrices => {
    const published = PUBLISHED_PRICES_USD[families[role]] ?? {
      input: 0,
      cachedInput: 0,
      output: 0,
    };
    const key = (part: string) => env[`LLM_PRICE_${role.toUpperCase()}_${part}_USD_PER_MTOK`];
    return {
      input: positive(key("INPUT")) ?? published.input,
      cachedInput: positive(key("CACHED_INPUT")) ?? published.cachedInput,
      output: positive(key("OUTPUT")) ?? published.output,
    };
  };
  return { writer: one("writer"), checker: one("checker") };
}

/** Per-model prices in rupees per million tokens (USD prices × USD_INR). */
export function readModelPrices(
  env: Record<string, string | undefined> = process.env,
): Readonly<Record<ModelRole, ModelPrice>> {
  const usd = readUsdPrices(env);
  const rate = readUsdInr(env);
  const inr = (p: UsdPrices): ModelPrice => ({
    inPerMtokInr: p.input * rate,
    cachedInPerMtokInr: p.cachedInput * rate,
    outPerMtokInr: p.output * rate,
  });
  return { writer: inr(usd.writer), checker: inr(usd.checker) };
}

export function priceForPurpose(
  purpose: LlmPurpose,
  env: Record<string, string | undefined> = process.env,
): ModelPrice {
  return readModelPrices(env)[roleForPurpose(purpose)];
}

/**
 * Cost of a call in micro-INR (rounded up). `cachedInTok` (part of `inTok`) bills at the
 * cached-input price when the provider reports it.
 */
export function callCostMicroInr(
  inTok: number,
  outTok: number,
  p: ModelPrice,
  cachedInTok = 0,
): number {
  const input = Math.max(0, inTok);
  const cached = Math.min(input, Math.max(0, cachedInTok));
  return Math.ceil(
    (input - cached) * p.inPerMtokInr +
      cached * p.cachedInPerMtokInr +
      Math.max(0, outTok) * p.outPerMtokInr,
  );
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
