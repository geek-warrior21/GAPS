import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  budgetWarning,
  callCostMicroInr,
  dailyTopicCap,
  daysLeftInIstMonth,
  estimateInputTokens,
  istMonthStart,
  priceForPurpose,
  readAuthorEnv,
  PUBLISHED_PRICES_USD,
  readModelPrices,
  readMonthlyBudgetInr,
  readUsdInr,
  readUsdPrices,
  readTopicCostEstimateInr,
  worstCaseCostMicroInr,
} from "./index";

describe("AI cost arithmetic (E2.4)", () => {
  it("reads per-model prices in USD per million tokens (input, cached input, output) × USD_INR (Session 11)", () => {
    const env = {
      USD_INR: "100",
      LLM_PRICE_WRITER_INPUT_USD_PER_MTOK: "0.12",
      LLM_PRICE_WRITER_CACHED_INPUT_USD_PER_MTOK: "0.03",
      LLM_PRICE_WRITER_OUTPUT_USD_PER_MTOK: "0.48",
      LLM_PRICE_CHECKER_INPUT_USD_PER_MTOK: "0.08",
    };
    const prices = readModelPrices(env);
    expect(prices.writer.inPerMtokInr).toBeCloseTo(12, 10);
    expect(prices.writer.cachedInPerMtokInr).toBeCloseTo(3, 10);
    expect(prices.writer.outPerMtokInr).toBeCloseTo(48, 10);
    // A setting left unset uses the published price for that model's family (GLM here).
    expect(prices.checker.inPerMtokInr).toBeCloseTo(8, 10);
    expect(prices.checker.cachedInPerMtokInr).toBeCloseTo(2.5, 10);
    expect(prices.checker.outPerMtokInr).toBeCloseTo(15, 10);
    expect(priceForPurpose("critic", env)).toEqual(prices.checker);
    expect(priceForPurpose("author", env)).toEqual(prices.writer);
    // Defaults: ISOQUANT's published prices at ₹95 per dollar.
    expect(PUBLISHED_PRICES_USD).toEqual({
      deepseek: { input: 0.04, cachedInput: 0.005, output: 0.37 },
      glm: { input: 0.07, cachedInput: 0.025, output: 0.15 },
    });
    expect(readUsdInr({})).toBe(95);
    expect(readUsdPrices({})).toEqual({
      writer: { input: 0.04, cachedInput: 0.005, output: 0.37 },
      checker: { input: 0.07, cachedInput: 0.025, output: 0.15 },
    });
    const d = readModelPrices({});
    expect(d.writer.inPerMtokInr).toBeCloseTo(3.8, 10);
    expect(d.writer.cachedInPerMtokInr).toBeCloseTo(0.475, 10);
    expect(d.writer.outPerMtokInr).toBeCloseTo(35.15, 10);
    expect(d.checker.outPerMtokInr).toBeCloseTo(14.25, 10);
    // A swapped pair takes its prices from the families; junk falls back to the default.
    expect(
      readUsdPrices({ LLM_MODEL_WRITER_FAMILY: "glm", LLM_MODEL_CHECKER_FAMILY: "deepseek" }).writer
        .output,
    ).toBe(0.15);
    expect(readUsdPrices({ LLM_PRICE_WRITER_INPUT_USD_PER_MTOK: "-3" }).writer.input).toBe(0.04);
    expect(readUsdPrices({ LLM_MODEL_WRITER_FAMILY: "other" }).writer).toEqual({
      input: 0,
      cachedInput: 0,
      output: 0,
    });
    expect(readUsdInr({ USD_INR: "0" })).toBe(95);
    expect(readUsdInr({ USD_INR: "83.5" })).toBe(83.5);
  });

  it("costs a call in micro-INR (₹ per million tokens = micro-₹ per token), rounded up", () => {
    const p = { inPerMtokInr: 12, cachedInPerMtokInr: 0, outPerMtokInr: 48 };
    expect(callCostMicroInr(1000, 500, p)).toBe(36_000); // ₹0.036
    expect(
      callCostMicroInr(1, 0, { inPerMtokInr: 0.4, cachedInPerMtokInr: 0, outPerMtokInr: 0 }),
    ).toBe(1);
    expect(callCostMicroInr(0, 0, p)).toBe(0);
  });

  it("costs cached input tokens at the cached-input price when usage reports them (Session 11)", () => {
    const p = { inPerMtokInr: 12, cachedInPerMtokInr: 3, outPerMtokInr: 48 };
    // 1000 input of which 600 cached: 400 × 12 + 600 × 3 + 500 × 48.
    expect(callCostMicroInr(1000, 500, p, 600)).toBe(400 * 12 + 600 * 3 + 500 * 48);
    // A cached count above the input count is capped at the input count.
    expect(callCostMicroInr(100, 0, p, 1000)).toBe(100 * 3);
    expect(callCostMicroInr(1000, 500, p, 0)).toBe(36_000);
  });

  it("reserves the worst case: an over-estimate of input plus every output token allowed", () => {
    expect(estimateInputTokens("x".repeat(300), "y".repeat(300))).toBe(232);
    const req = {
      purpose: "author" as const,
      system: "x".repeat(300),
      input: "y".repeat(300),
      schema: z.unknown(),
      maxOutputTokens: 1000,
      timeoutMs: 1000,
    };
    const env = {
      USD_INR: "1",
      LLM_PRICE_WRITER_INPUT_USD_PER_MTOK: "10",
      LLM_PRICE_WRITER_OUTPUT_USD_PER_MTOK: "40",
    };
    // No cache is assumed: the reservation is a worst case.
    expect(worstCaseCostMicroInr(req, env)).toBe(232 * 10 + 1000 * 40);
  });

  it("reads the monthly budget (₹2,000 by default), the topic cost estimate and B3", () => {
    expect(readMonthlyBudgetInr({})).toBe(2000);
    expect(readMonthlyBudgetInr({ AI_MONTHLY_BUDGET_INR: "3500.5" })).toBe(3500.5);
    expect(readMonthlyBudgetInr({ AI_MONTHLY_BUDGET_INR: "nope" })).toBe(2000);
    expect(readTopicCostEstimateInr({})).toBe(10);
    expect(readTopicCostEstimateInr({ EXPLORE_TOPIC_COST_ESTIMATE_INR: "4" })).toBe(4);
    expect(readAuthorEnv({}).exploreTopicsPerStudentPerDay).toBe(3);
  });

  it("uses the IST calendar month (fake clock)", () => {
    // 31 Dec 2026, 20:00 UTC is 1 Jan 2027, 01:30 IST: January already.
    expect(istMonthStart(new Date("2026-12-31T20:00:00Z")).toISOString()).toBe(
      "2026-12-31T18:30:00.000Z",
    );
    expect(daysLeftInIstMonth(new Date("2026-12-31T20:00:00Z"))).toBe(31);
    // 31 Dec 2026, 18:29 UTC is 23:59 IST on the 31st: the last day.
    expect(istMonthStart(new Date("2026-12-31T18:29:00Z")).toISOString()).toBe(
      "2026-11-30T18:30:00.000Z",
    );
    expect(daysLeftInIstMonth(new Date("2026-12-31T18:29:00Z"))).toBe(1);
    expect(daysLeftInIstMonth(new Date("2027-02-10T06:00:00Z"))).toBe(19);
  });

  it("warns at 50% and 80% of the cap, and at the cap", () => {
    expect(budgetWarning(0, 2000)).toBe("none");
    expect(budgetWarning(999.99, 2000)).toBe("none");
    expect(budgetWarning(1000, 2000)).toBe("50");
    expect(budgetWarning(1600, 2000)).toBe("80");
    expect(budgetWarning(2000, 2000)).toBe("cap");
    expect(budgetWarning(0, 0)).toBe("cap");
  });

  it("B4: floor(remaining ÷ days left ÷ average topic cost), never below 0, none when topics are free", () => {
    const table: Array<[number, number, number, number | null]> = [
      [2000, 19, 10, 10], // 2000 / 19 / 10 = 10.5
      [2000, 31, 10, 6],
      [100, 1, 7, 14],
      [9.99, 1, 10, 0],
      [0, 10, 10, 0],
      [-50, 10, 10, 0],
      [2000, 0, 10, 200], // days left is at least 1
      [2000, 10, 0, null],
    ];
    for (const [remainingInr, daysLeft, avgTopicCostInr, cap] of table) {
      expect(
        dailyTopicCap({ remainingInr, daysLeft, avgTopicCostInr }),
        `${remainingInr}/${daysLeft}/${avgTopicCostInr}`,
      ).toBe(cap);
    }
  });
});
