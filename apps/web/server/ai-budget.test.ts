import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  MockProvider,
  estimateInputTokens,
  worstCaseCostMicroInr,
  type GenerateRequest,
  type GenerateResult,
  type LLMProvider,
  providerTermsEnv,
} from "@gaps/ai";
import {
  aiBudgetMonths,
  and,
  auditLog,
  closeSqlClients,
  consentRecords,
  eq,
  featureFlags,
  getDb,
  gte,
  llmCalls,
  lt,
  sql,
  studentState,
  users,
} from "@gaps/db";
import { PUT as raiseBudgetHandler } from "@/app/api/v1/admin/intel/budget/route";
import { createAuthSession } from "./auth/session";
import { describeBudget } from "./admin/console-service";
import {
  getDailyTopicCap,
  getMonthlyCapInr,
  istMonthKey,
  resetDailyTopicCapCacheForTests,
} from "./ai/budget";
import { checkExploreRequestPermissionAndBudget, createModelCaller } from "./ai/gateway";

/**
 * The monthly AI budget and topic caps (E2.4, H5, B3, B4) on a fake clock in February 2025, a
 * month no other data uses, so nothing here touches the real month's spend.
 */
const NOW = new Date("2025-02-10T06:00:00Z"); // 10 Feb 2025, 11:30 IST: 19 days left
const MONTH_FROM = new Date("2025-01-31T18:30:00Z");
const MONTH_TO = new Date("2025-02-28T18:30:00Z");
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const CAP_FLAG = "ai_monthly_budget_inr";

const PRICED_ENV = {
  LLM_PROVIDER: "mock",
  ...providerTermsEnv("mock"),
  LLM_PRICE_WRITER_IN_PER_MTOK_INR: "100",
  LLM_PRICE_WRITER_OUT_PER_MTOK_INR: "400",
  LLM_PRICE_CHECKER_IN_PER_MTOK_INR: "100",
  LLM_PRICE_CHECKER_OUT_PER_MTOK_INR: "400",
};

/**
 * A provider whose usage equals the gateway's worst-case estimate, so each settled call costs
 * exactly what it reserved and the arithmetic is deterministic.
 */
class WorstCaseProvider implements LLMProvider {
  readonly name = "mock" as const;
  calls = 0;
  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.calls += 1;
    return {
      ok: true,
      value: {} as T,
      usage: { inTok: estimateInputTokens(req.system, req.input), outTok: req.maxOutputTokens },
    };
  }
  async moderate() {
    return { ok: true, flagged: false };
  }
}

const REQ = {
  purpose: "topic_gate" as const,
  system: "You screen topics.",
  input: "<student_text>volcanoes</student_text>",
  schema: z.unknown(),
  maxOutputTokens: 200,
  timeoutMs: 5000,
};

describe("monthly AI budget and topic caps (E2.4)", () => {
  const db = getDb();
  let originalCapFlag: unknown;
  let originalIndividualFlag: unknown;
  const originalBudgetEnv = process.env.AI_MONTHLY_BUDGET_INR;
  const studentId = `stu_budget_${Date.now()}`;

  const cleanMonth = async () => {
    await db
      .delete(llmCalls)
      .where(and(gte(llmCalls.createdAt, MONTH_FROM), lt(llmCalls.createdAt, MONTH_TO)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-02"));
    resetDailyTopicCapCacheForTests();
  };

  beforeAll(async () => {
    const [flag] = await db.select().from(featureFlags).where(eq(featureFlags.key, CAP_FLAG));
    originalCapFlag = flag?.value;
    const [individual] = await db
      .select()
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_ai_enabled"));
    originalIndividualFlag = individual?.value;
    await db.delete(featureFlags).where(eq(featureFlags.key, CAP_FLAG));
    await cleanMonth();
    await db.insert(users).values({
      id: studentId,
      role: "student",
      displayName: "Budget Learner",
      username: `budget_${Date.now()}`,
      pinHash: "hash",
      status: "active",
      // An adult without a class (A3: a learner who may be under 13 gets no model call).
      birthYear: 1990,
      birthMonth: 1,
    });
    await db.insert(studentState).values({ studentId, stateVersion: 0 });
  });

  afterAll(async () => {
    await cleanMonth();
    await db.delete(featureFlags).where(eq(featureFlags.key, CAP_FLAG));
    if (originalCapFlag !== undefined) {
      await db
        .insert(featureFlags)
        .values({ key: CAP_FLAG, value: originalCapFlag, updatedBy: STAFF_ID });
    }
    if (originalIndividualFlag !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: originalIndividualFlag })
        .where(eq(featureFlags.key, "individual_ai_enabled"));
    }
    process.env.AI_MONTHLY_BUDGET_INR = originalBudgetEnv;
    await db.delete(auditLog).where(eq(auditLog.targetId, CAP_FLAG));
    await db.delete(consentRecords).where(eq(consentRecords.studentId, studentId));
    await db.delete(users).where(eq(users.id, studentId));
    await closeSqlClients();
  });

  const worst = worstCaseCostMicroInr({ ...REQ, maxOutputTokens: 200 }, PRICED_ENV);
  const spend = async () => {
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${llmCalls.costMicroInr}), 0)::text` })
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, MONTH_FROM), lt(llmCalls.createdAt, MONTH_TO)));
    const [counter] = await db
      .select()
      .from(aiBudgetMonths)
      .where(eq(aiBudgetMonths.month, "2025-02"));
    return { llmCalls: Number(row?.total ?? "0"), counter: Number(counter?.spentMicroInr ?? "0") };
  };

  it("reserves each call's worst case before it runs, refuses at the cap with budget_monthly, and never overshoots", async () => {
    await cleanMonth();
    expect(istMonthKey(NOW)).toBe("2025-02");
    // Room for exactly 3 worst-case calls.
    const capInr = (worst * 3.5) / 1_000_000;
    const env = { ...PRICED_ENV, AI_MONTHLY_BUDGET_INR: String(capInr) };
    const provider = new WorstCaseProvider();
    const caller = createModelCaller({ db, provider, env, now: () => NOW });
    const outcomes: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await caller.generate(REQ);
      outcomes.push(res.ok ? "ok" : res.reason);
    }
    expect(outcomes).toEqual(["ok", "ok", "ok", "budget_monthly", "budget_monthly"]);
    expect(provider.calls).toBe(3);
    const s = await spend();
    expect(s.llmCalls).toBeLessThanOrEqual(capInr * 1_000_000);
    expect(s.counter).toBe(s.llmCalls);
    const refused = await db
      .select()
      .from(llmCalls)
      .where(
        and(
          gte(llmCalls.createdAt, MONTH_FROM),
          lt(llmCalls.createdAt, MONTH_TO),
          eq(llmCalls.outcome, "budget_monthly"),
        ),
      );
    expect(refused).toHaveLength(2);
    expect(refused.every((r) => r.costMicroInr === "0")).toBe(true);
  });

  it("parallel calls at the cap never take spend past it by more than one call", async () => {
    await cleanMonth();
    const capInr = (worst * 4.5) / 1_000_000;
    const env = { ...PRICED_ENV, AI_MONTHLY_BUDGET_INR: String(capInr) };
    const provider = new WorstCaseProvider();
    const caller = createModelCaller({ db, provider, env, now: () => NOW });
    const results = await Promise.all(Array.from({ length: 16 }, () => caller.generate(REQ)));
    const ok = results.filter((r) => r.ok).length;
    // Exactly the 4 reservations that fit go through, however the 16 interleave.
    expect(ok).toBe(4);
    expect(provider.calls).toBe(4);
    expect(results.filter((r) => !r.ok && r.reason === "budget_monthly")).toHaveLength(16 - ok);
    const s = await spend();
    expect(s.llmCalls).toBeLessThanOrEqual(capInr * 1_000_000 + worst);
    expect(s.llmCalls).toBeLessThanOrEqual(capInr * 1_000_000);
    expect(s.counter).toBe(s.llmCalls);
  });

  it("at the cap even a free call refuses (rules mode, catalog only)", async () => {
    await cleanMonth();
    const caller = createModelCaller({
      db,
      provider: new MockProvider(),
      env: { LLM_PROVIDER: "mock", ...providerTermsEnv("mock"), AI_MONTHLY_BUDGET_INR: "0" },
      now: () => NOW,
    });
    expect(await caller.generate(REQ)).toMatchObject({ ok: false, reason: "budget_monthly" });
  });

  it("B4 with a fake clock: floor(remaining ÷ days left ÷ topic cost), estimate until topics are measured, recomputed hourly, never below 0", async () => {
    await cleanMonth();
    const env = { AI_MONTHLY_BUDGET_INR: "2000", EXPLORE_TOPIC_COST_ESTIMATE_INR: "10" };
    const first = await getDailyTopicCap(db, env, NOW);
    // No topics in the 30 days before 10 Feb 2025: the configured estimate. 2000 / 19 / 10 = 10.5.
    expect(first).toMatchObject({
      cap: 10,
      avgTopicCostInr: 10,
      costSource: "estimate",
      remainingInr: 2000,
      daysLeft: 19,
    });

    // Spend ₹1,900 this month: within the hour the cached value holds; after it, it is recomputed.
    await db.insert(llmCalls).values({
      id: `llm_budget_${Date.now()}`,
      purpose: "author",
      provider: "mock",
      model: "mock",
      costMicroInr: String(1900 * 1_000_000),
      outcome: "ok",
      createdAt: NOW,
    });
    const minutesLater = (m: number) => new Date(NOW.getTime() + m * 60_000);
    expect((await getDailyTopicCap(db, env, minutesLater(59))).cap).toBe(10);
    const recomputed = await getDailyTopicCap(db, env, minutesLater(61));
    expect(recomputed).toMatchObject({ remainingInr: 100, cap: 0 }); // 100 / 19 / 10 = 0.52
    // Past the cap: remaining is 0, never negative, and the cap is 0.
    await db.insert(llmCalls).values({
      id: `llm_budget_over_${Date.now()}`,
      purpose: "author",
      provider: "mock",
      model: "mock",
      costMicroInr: String(500 * 1_000_000),
      outcome: "ok",
      createdAt: NOW,
    });
    expect(await getDailyTopicCap(db, env, minutesLater(125))).toMatchObject({
      remainingInr: 0,
      cap: 0,
    });
  });

  it("B4 cap reached: a learner AI may serve gets the existing 'come back tomorrow' refusal (global_explore_budget)", async () => {
    // A learner without a class whom AI may serve: individual AI on, own AI consent.
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: true } } });
    await db.insert(consentRecords).values({
      id: `con_budget_${Date.now()}`,
      studentId,
      scope: "ai_free_text",
      method: "self_online",
      evidenceRef: "E2-TEST",
      recordedBy: studentId,
      grantedAt: new Date(),
    });
    // The budget is spent (previous test), so the Gaps-wide topic cap is 0 on 10 Feb 2025.
    const env = {
      LLM_PROVIDER: "mock",
      ...providerTermsEnv("mock"),
      AI_MONTHLY_BUDGET_INR: "2000",
      EXPLORE_TOPIC_COST_ESTIMATE_INR: "10",
      EXPLORE_GENERATIONS_PER_DAY: "100000",
    };
    resetDailyTopicCapCacheForTests();
    const res = await checkExploreRequestPermissionAndBudget(studentId, db, env, NOW);
    expect((await getDailyTopicCap(db, env, NOW)).cap).toBe(0);
    expect(res).toEqual({ allowed: false, reason: "global_explore_budget" });
  });

  it("the console shows month-to-date spend, the cap and the 50% / 80% warnings", async () => {
    await cleanMonth();
    const env = { AI_MONTHLY_BUDGET_INR: "2000" };
    const at = async (inr: number) => {
      await cleanMonth();
      if (inr > 0) {
        await db.insert(llmCalls).values({
          id: `llm_tile_${Date.now()}_${inr}`,
          purpose: "author",
          provider: "mock",
          model: "mock",
          costMicroInr: String(inr * 1_000_000),
          outcome: "ok",
          createdAt: NOW,
        });
      }
      return describeBudget(db, env, NOW);
    };
    expect(await at(0)).toMatchObject({ monthToDateInr: 0, capInr: 2000, warning: "none" });
    expect(await at(1000)).toMatchObject({ monthToDateInr: 1000, percentUsed: 50, warning: "50" });
    expect(await at(1700)).toMatchObject({ percentUsed: 85, warning: "80" });
    expect(await at(2000)).toMatchObject({ warning: "cap" });
  });

  it("staff can raise the cap (audit-logged); learners and teachers cannot; lowering is refused", async () => {
    const put = (cookie: string | undefined, body: unknown) =>
      raiseBudgetHandler(
        new Request("http://localhost:3000/api/v1/admin/intel/budget", {
          method: "PUT",
          headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
          body: JSON.stringify(body),
        }),
      );
    const cookieFor = async (id: string) =>
      `gaps_session=${(await createAuthSession(id, "personal", db)).token}`;
    const learner = await cookieFor(studentId);
    const teacher = await cookieFor(TEACHER_ID);
    const staff = await cookieFor(STAFF_ID);
    // The route reads the deployed cap (the test run lifts it); use the real default here.
    process.env.AI_MONTHLY_BUDGET_INR = "2000";

    expect((await put(undefined, { capInr: 3000 })).status).toBe(401);
    expect((await put(learner, { capInr: 3000 })).status).toBe(403);
    expect((await put(teacher, { capInr: 3000 })).status).toBe(403);
    expect((await put(staff, { capInr: -5 })).status).toBe(400);
    expect((await put(staff, { capInr: 1500 })).status).toBe(400);
    const ok = await put(staff, { capInr: 3000 });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ capInr: 3000, previousCapInr: 2000 });
    expect(await getMonthlyCapInr(db, {})).toBe(3000);
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.targetId, CAP_FLAG), eq(auditLog.action, "staff.ai_budget.raise_cap")),
      );
    expect(audit).toMatchObject({
      actorId: STAFF_ID,
      metadata: { previousCapInr: 2000, capInr: 3000 },
    });
  });
});
