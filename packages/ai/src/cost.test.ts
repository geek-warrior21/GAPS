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
  readModelPrices,
  readMonthlyBudgetInr,
  readTopicCostEstimateInr,
  worstCaseCostMicroInr,
} from "./index";

describe("AI cost arithmetic (E2.4)", () => {
  it("reads per-model prices (INR per million tokens), falling back to the single price, then 0", () => {
    const env = {
      LLM_PRICE_WRITER_IN_PER_MTOK_INR: "12",
      LLM_PRICE_WRITER_OUT_PER_MTOK_INR: "48",
      LLM_PRICE_CHECKER_IN_PER_MTOK_INR: "8",
      LLM_PRICE_IN_PER_MTOK_INR: "5",
      LLM_PRICE_OUT_PER_MTOK_INR: "20",
    };
    expect(readModelPrices(env)).toEqual({
      writer: { inPerMtokInr: 12, outPerMtokInr: 48 },
      checker: { inPerMtokInr: 8, outPerMtokInr: 20 },
    });
    expect(priceForPurpose("critic", env)).toEqual({ inPerMtokInr: 8, outPerMtokInr: 20 });
    expect(priceForPurpose("author", env)).toEqual({ inPerMtokInr: 12, outPerMtokInr: 48 });
    expect(readModelPrices({})).toEqual({
      writer: { inPerMtokInr: 0, outPerMtokInr: 0 },
      checker: { inPerMtokInr: 0, outPerMtokInr: 0 },
    });
    expect(readModelPrices({ LLM_PRICE_WRITER_IN_PER_MTOK_INR: "-3" }).writer.inPerMtokInr).toBe(0);
  });

  it("costs a call in micro-INR (₹ per million tokens = micro-₹ per token), rounded up", () => {
    const p = { inPerMtokInr: 12, outPerMtokInr: 48 };
    expect(callCostMicroInr(1000, 500, p)).toBe(36_000); // ₹0.036
    expect(callCostMicroInr(1, 0, { inPerMtokInr: 0.4, outPerMtokInr: 0 })).toBe(1);
    expect(callCostMicroInr(0, 0, p)).toBe(0);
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
    const env = { LLM_PRICE_WRITER_IN_PER_MTOK_INR: "10", LLM_PRICE_WRITER_OUT_PER_MTOK_INR: "40" };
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
