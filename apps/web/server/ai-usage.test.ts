import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, inArray, llmCalls } from "@gaps/db";
import { defaultUsageRange, formatUsageReport, usageRangeBounds, usageReport } from "./ai/usage";

/**
 * Session 14: `pnpm ai:usage` aggregates llm_calls per purpose and model over IST days. The rows
 * here are dated in July 2023 (no other test uses it) and removed by id afterwards.
 */
const db = getDb();
const ids: string[] = [];
let n = 0;

function row(v: {
  purpose: string;
  model: string;
  at: string;
  reasoning?: number | null;
  output?: number;
  finish?: string | null;
  input?: number;
  cached?: number | null;
  costMicro?: number;
}) {
  const id = `llm_usage_test_${String(n++).padStart(4, "0")}`;
  ids.push(id);
  return {
    id,
    purpose: v.purpose,
    provider: "isoquant",
    model: v.model,
    inputTokens: v.input ?? 100,
    outputTokens: v.output ?? 50,
    costMicroInr: String(v.costMicro ?? 1000),
    latencyMs: 10,
    outcome: v.finish === null ? "error" : "ok",
    finishReason: v.finish === undefined ? "stop" : v.finish,
    reasoningTokens: v.reasoning === undefined ? null : v.reasoning,
    cachedInputTokens: v.cached === undefined ? null : v.cached,
    createdAt: new Date(v.at),
  };
}

beforeAll(async () => {
  const rows = [];
  // plan on DeepSeek: 100 calls on 10 July 2023 (IST), reasoning 1..100, outputs 1..100.
  for (let i = 1; i <= 100; i++) {
    rows.push(
      row({
        purpose: "plan",
        model: "deepseek-test",
        at: "2023-07-10T06:00:00Z",
        reasoning: i,
        output: i,
        finish: i <= 3 ? "length" : "stop",
        input: 1000,
        cached: 250,
        costMicro: i * 1000,
      }),
    );
  }
  // Two failed calls (no reply, no reasoning): counted as calls, not in the rates or percentiles.
  rows.push(
    row({
      purpose: "plan",
      model: "deepseek-test",
      at: "2023-07-10T07:00:00Z",
      finish: null,
      costMicro: 0,
    }),
  );
  rows.push(
    row({
      purpose: "plan",
      model: "deepseek-test",
      at: "2023-07-10T07:00:00Z",
      finish: null,
      costMicro: 0,
    }),
  );
  // critic on GLM: no reasoning or cache reported.
  rows.push(
    row({ purpose: "critic", model: "glm-test", at: "2023-07-11T06:00:00Z", costMicro: 5000 }),
  );
  // Outside the range on both sides (IST day boundaries): 9 July 23:59 IST and 13 July 00:00 IST.
  rows.push(
    row({
      purpose: "plan",
      model: "deepseek-test",
      at: "2023-07-09T18:29:00Z",
      costMicro: 9_999_999,
    }),
  );
  rows.push(
    row({
      purpose: "plan",
      model: "deepseek-test",
      at: "2023-07-12T18:30:00Z",
      costMicro: 9_999_999,
    }),
  );
  await db.insert(llmCalls).values(rows);
});

afterAll(async () => {
  await db.delete(llmCalls).where(inArray(llmCalls.id, ids));
});

describe("pnpm ai:usage (Session 14)", () => {
  it("reports calls, reasoning percentiles, p95 output, truncation, cache hits and ₹ per purpose and model", async () => {
    const rows = await usageReport(db, { from: "2023-07-10", to: "2023-07-12" });
    expect(rows).toEqual([
      {
        purpose: "critic",
        model: "glm-test",
        calls: 1,
        reasoningReported: 0,
        reasoningP50: null,
        reasoningP95: null,
        reasoningP99: null,
        outputP95: 50,
        truncationRate: 0,
        cacheHitRate: null,
        avgInr: 0.005,
        worstInr: 0.005,
      },
      {
        purpose: "plan",
        model: "deepseek-test",
        calls: 102,
        reasoningReported: 100,
        reasoningP50: 50,
        reasoningP95: 95,
        reasoningP99: 99,
        outputP95: 95,
        truncationRate: 0.03,
        cacheHitRate: 0.25,
        // (1 + 2 + … + 100) × ₹0.001 over 102 calls; the worst is ₹0.1.
        avgInr: expect.closeTo((5050 * 1000) / 102 / 1_000_000, 9) as unknown as number,
        worstInr: 0.1,
      },
    ]);
  });

  it("prints a table, and says so when the range has no calls", async () => {
    const range = { from: "2023-07-10", to: "2023-07-12" };
    const lines = formatUsageReport(range, await usageReport(db, range));
    expect(lines[0]).toBe("Model usage 2023-07-10 to 2023-07-12 (IST days, from llm_calls):");
    const plan = lines.find((l) => l.includes("plan") && l.includes("deepseek-test"))!;
    expect(plan.split(/\s+/).filter(Boolean)).toEqual([
      "plan",
      "deepseek-test",
      "102",
      "100",
      "50",
      "95",
      "99",
      "95",
      "3.0%",
      "25.0%",
      "0.0495",
      "0.1000",
    ]);
    const empty = { from: "2023-07-01", to: "2023-07-02" };
    expect(formatUsageReport(empty, await usageReport(db, empty))).toEqual([
      "Model usage 2023-07-01 to 2023-07-02 (IST days, from llm_calls):",
      "  No model calls in this range.",
    ]);
  });

  it("bounds a range by IST days and refuses bad dates", () => {
    expect(usageRangeBounds({ from: "2023-07-10", to: "2023-07-12" })).toEqual({
      start: new Date("2023-07-09T18:30:00Z"),
      end: new Date("2023-07-12T18:30:00Z"),
    });
    expect(() => usageRangeBounds({ from: "10/07/2023", to: "2023-07-12" })).toThrow();
    expect(() => usageRangeBounds({ from: "2023-07-12", to: "2023-07-10" })).toThrow();
    // Default: the last 30 IST days, today included (06:00 UTC on 7 Dec is 11:30 IST).
    expect(defaultUsageRange(new Date("2026-12-07T06:00:00Z"))).toEqual({
      from: "2026-11-08",
      to: "2026-12-07",
    });
    // 20:00 UTC on 7 Dec is already 8 Dec in India.
    expect(defaultUsageRange(new Date("2026-12-07T20:00:00Z")).to).toBe("2026-12-08");
  });
});
