import { describe, expect, it } from "vitest";
import {
  buildCostTable,
  formatCostTable,
  observeSize,
  sentMaxTokens,
  type SizeMap,
} from "./cost-table";

/** Session 11: the verify:intel cost table (pure; no model call). */

function sizes(): SizeMap {
  const m: SizeMap = new Map();
  // One planned session: plan and its repair; one topic: map, one author, 4 solver, one critic.
  observeSize(m, {
    purpose: "plan",
    system: "s".repeat(2970),
    input: "i".repeat(3000),
    maxOutputTokens: 2500,
  });
  observeSize(m, {
    purpose: "plan",
    system: "s".repeat(300),
    input: "i".repeat(30),
    maxOutputTokens: 900,
  });
  observeSize(m, {
    purpose: "plan_repair",
    system: "s".repeat(2970),
    input: "i".repeat(3000),
    maxOutputTokens: 2500,
  });
  observeSize(m, {
    purpose: "topic_map",
    system: "s".repeat(900),
    input: "i".repeat(300),
    maxOutputTokens: 1400,
  });
  observeSize(m, {
    purpose: "author",
    system: "s".repeat(6000),
    input: "i".repeat(600),
    maxOutputTokens: 4000,
  });
  for (let i = 0; i < 4; i++) {
    observeSize(m, {
      purpose: "solve_check",
      system: "s".repeat(600),
      input: "i".repeat(300),
      maxOutputTokens: 300,
    });
  }
  observeSize(m, {
    purpose: "critic",
    system: "s".repeat(1500),
    input: "i".repeat(3000),
    maxOutputTokens: 1200,
  });
  return m;
}

/** One authored topic; Solve With Me and earned trust made 40 more solve_check calls elsewhere. */
const AUTHORING: TopicAuthoring = {
  topics: 1,
  calls: { topic_map: 1, author: 1, solve_check: 4, critic: 1 },
};

describe("verify:intel cost table (Session 11)", () => {
  it("keeps the largest prompt and request per purpose, and counts calls", () => {
    expect(sizes().get("plan")).toEqual({
      calls: 2,
      maxSystemChars: 2970,
      maxInputChars: 3000,
      maxRequestedTokens: 2500,
    });
  });

  it("sends the role's capped max_tokens plus the reasoning allowance (ISOQUANT)", () => {
    const env = {
      LLM_PROVIDER: "isoquant",
      ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
      ISOQUANT_API_KEY: "cost-table-placeholder-not-a-key",
      LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
      LLM_MODEL_CHECKER: "glm-5.3-flash",
    };
    expect(sentMaxTokens("plan", 2500, env)).toBe(2500 + 2048);
    expect(sentMaxTokens("author", 4000, env)).toBe(4000 + 2048); // under the 6000 cap
    expect(sentMaxTokens("solve_check", 900, env)).toBe(300 + 2048); // capped at 300
  });

  it("prices each call at the published prices × USD_INR, with and without the cached prefix", () => {
    const t = buildCostTable(sizes(), {});
    expect(t.usdInr).toBe(95);
    const plan = t.rows.find((r) => r.purpose === "plan")!;
    // (2970 + 3000) / 3 + 32 = 2022 input tokens, 990 of them the system prompt; 4548 out.
    expect(plan).toMatchObject({
      role: "writer",
      inputTokens: 2022,
      prefixTokens: 990,
      maxTokens: 4548,
    });
    // DeepSeek ₹ per Mtok at 95: input 3.8, cached 0.475, output 35.15 (micro-₹ per token, rounded up).
    expect(plan.worstInr).toBe(Math.ceil(2022 * 3.8 + 4548 * 35.15) / 1e6);
    expect(plan.worstCachedInr).toBe(Math.ceil(1032 * 3.8 + 990 * 0.475 + 4548 * 35.15) / 1e6);
    expect(plan.worstCachedInr).toBeLessThan(plan.worstInr);
    const critic = t.rows.find((r) => r.purpose === "critic")!;
    expect(critic.role).toBe("checker"); // priced at GLM's rates
    // GLM ₹ per Mtok at 95: input 6.65, output 14.25; (1500 + 3000) / 3 + 32 = 1532 input tokens.
    expect(critic.worstInr).toBe(Math.ceil(1532 * 6.65 + (1200 + 2048) * 14.25) / 1e6);
  });

  it("totals a planned session (plan + repair) and a topic (measured mix, and packs regenerated), and what the budget covers", () => {
    const m = sizes();
    // solve_check calls outside authoring (earned trust, Solve With Me) do not count per topic.
    for (let i = 0; i < 40; i++) {
      observeSize(m, { purpose: "solve_check", system: "s", input: "i", maxOutputTokens: 300 });
    }
    const t = buildCostTable(m, {}, AUTHORING);
    const row = (p: string) => t.rows.find((r) => r.purpose === p)!;
    expect(t.perSession!.worstInr).toBeCloseTo(
      row("plan").worstInr + row("plan_repair").worstInr,
      9,
    );
    expect(t.topicCalls).toEqual({
      topic_gate: 1,
      topic_map: 1,
      author: 1,
      solve_check: 4,
      critic: 1,
    });
    // topic_gate was not exercised in this run: it is named as unmeasured, not guessed.
    expect(t.unmeasuredTopicPurposes).toEqual(["topic_gate"]);
    expect(formatCostTable(t).join("\n")).toContain("not measured in this run: topic_gate");
    const pack = row("author").worstInr + 4 * row("solve_check").worstInr + row("critic").worstInr;
    expect(t.perTopic!.worstInr).toBeCloseTo(row("topic_map").worstInr + pack, 9);
    expect(t.perTopicRegenerated!.worstInr).toBeCloseTo(row("topic_map").worstInr + 2 * pack, 9);
    expect(t.budgetInr).toBe(2000);
    expect(t.sessionsCovered!.worst).toBe(Math.floor(2000 / t.perSession!.worstInr));
    expect(t.sessionsCovered!.cached).toBeGreaterThanOrEqual(t.sessionsCovered!.worst);
    expect(t.topicsCovered!.worst).toBe(Math.floor(2000 / t.perTopicRegenerated!.worstInr));
    // The suggestion: the regenerated worst case rounded up to ₹0.50; the setting is untouched.
    expect(t.topicEstimateInr).toBe(10);
    expect(t.suggestedTopicEstimateInr).toBe(
      Math.max(0.5, Math.ceil(t.perTopicRegenerated!.worstInr * 2) / 2),
    );
    const lines = formatCostTable(t);
    expect(lines.join("\n")).toContain("Per planned session (plan + one repair)");
    expect(lines.join("\n")).toContain("₹2,000 covers");
    expect(lines.at(-1)).toContain("not applied");
  });

  it("says what it could not measure instead of guessing", () => {
    const t = buildCostTable(new Map(), {});
    expect(t.perSession).toBeNull();
    // Without an authoring count there is no per-topic figure, even when topic_map ran.
    expect(buildCostTable(sizes(), {}).perTopic).toBeNull();
    expect(t.perTopic).toBeNull();
    expect(t.suggestedTopicEstimateInr).toBeNull();
    expect(formatCostTable(t).join("\n")).toContain("not measured");
  });

  it("uses the LLM_PRICE_* and USD_INR settings when set", () => {
    const base = buildCostTable(sizes(), {}).rows.find((r) => r.purpose === "plan")!;
    const doubled = buildCostTable(sizes(), { USD_INR: "190" }).rows.find(
      (r) => r.purpose === "plan",
    )!;
    expect(doubled.worstInr).toBeCloseTo(base.worstInr * 2, 5);
  });
});
