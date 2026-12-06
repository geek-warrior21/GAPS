import {
  aiBudgetMonths,
  and,
  eq,
  featureFlags,
  gte,
  inArray,
  learningSessions,
  lessonPlans,
  llmCalls,
  sql,
  type DbClient,
} from "../../packages/db/src/index";
import { MockProvider } from "../../packages/ai/src/index";
import { istMonthKey, monthToDateMicroInr } from "../../apps/web/server/ai/budget";
import { planForStudentWorld } from "../../apps/web/server/intel/planner";
import { startLearningSession } from "../../apps/web/server/session/engine";
import { inContext } from "./instrument";
import { createLearner, type SimClasses, type SimLearner } from "./learners";
import type { BudgetObservation } from "./violations";

/**
 * The monthly cap (E2.4, H5), with mock prices on. Step 1: the cap is set about two worst-case
 * calls above this month's spend and six learners plan at once; the spend may pass the cap by at
 * most one call. Step 2: the cap is lowered to the spend so far; a fresh learner's planning falls
 * back to rules, no spend is added, and their next session step runs on the rules plan. The run's own llm_calls rows are removed afterwards and
 * the month counter put back, so the real month's spend is unchanged.
 */

export interface BudgetResult {
  readonly plannerOutcomes: Record<string, number>;
  readonly capMicroInr: number;
  readonly spentMicroInr: number;
  readonly maxCallMicroInr: number;
  /** Step 2, with the cap reached: the planner outcome for a fresh learner. */
  readonly atCapPlanner: string;
  /** Spend added in step 2 (must be 0: every call refuses at the cap). */
  readonly atCapSpentDeltaMicroInr: number;
  readonly nextStepSource: string;
  readonly observations: readonly BudgetObservation[];
  readonly note: string | null;
}

const CAP_FLAG = "ai_monthly_budget_inr";
/** Step 1 headroom: about two worst-case planner calls at the mock prices (one reserves ~₹0.28). */
const HEADROOM_MICRO_INR = 600_000;
// Session 11: prices are USD per million tokens × USD_INR; USD_INR 1 keeps the INR figures.
const PRICED = {
  USD_INR: "1",
  LLM_PRICE_WRITER_INPUT_USD_PER_MTOK: "15",
  LLM_PRICE_WRITER_OUTPUT_USD_PER_MTOK: "60",
  LLM_PRICE_CHECKER_INPUT_USD_PER_MTOK: "15",
  LLM_PRICE_CHECKER_OUTPUT_USD_PER_MTOK: "60",
} as const;

async function readSpent(db: DbClient, monthKey: string): Promise<number> {
  const [row] = await db
    .select({ spent: aiBudgetMonths.spentMicroInr })
    .from(aiBudgetMonths)
    .where(eq(aiBudgetMonths.month, monthKey));
  return row ? Number(row.spent) : await monthToDateMicroInr(db);
}

export async function runBudgetPhase(
  db: DbClient,
  params: {
    readonly runTag: string;
    readonly seqStart: number;
    readonly classes: SimClasses;
    readonly courseId: string;
    readonly baseEnv: Record<string, string | undefined>;
  },
): Promise<{ result: BudgetResult; learners: SimLearner[] }> {
  const learners: SimLearner[] = [];
  const now = new Date();
  const monthKey = istMonthKey(now);
  const phaseStart = new Date(Date.now() - 1000);

  // A staff-raised cap overrides a lower env cap; set it aside for the phase.
  const [raised] = await db.select().from(featureFlags).where(eq(featureFlags.key, CAP_FLAG));
  if (raised) await db.delete(featureFlags).where(eq(featureFlags.key, CAP_FLAG));
  const savedEnv = {
    AI_MONTHLY_BUDGET_INR: process.env.AI_MONTHLY_BUDGET_INR,
    ...Object.fromEntries(Object.keys(PRICED).map((k) => [k, process.env[k]])),
  };
  try {
    for (let i = 0; i < 6; i++) {
      learners.push(
        await createLearner(db, {
          runTag: params.runTag,
          seq: params.seqStart + i,
          kind: "teen_no_class",
          intelMode: "on",
          classes: params.classes,
          courseIds: [params.courseId],
        }),
      );
    }
    const spent0 = await readSpent(db, monthKey);
    const capMicro = spent0 + HEADROOM_MICRO_INR;
    const env = {
      ...params.baseEnv,
      ...PRICED,
      AI_MONTHLY_BUDGET_INR: String(capMicro / 1_000_000),
    };
    // Engine code that reads process.env sees the same low cap during the phase.
    Object.assign(process.env, PRICED, { AI_MONTHLY_BUDGET_INR: env.AI_MONTHLY_BUDGET_INR });

    const plannerOutcomes: Record<string, number> = {};
    await Promise.all(
      learners.map((l) =>
        inContext({ studentId: l.id, learnerKind: l.kind, path: "other" }, async () => {
          const res = await planForStudentWorld(db, {
            studentId: l.id,
            worldId: l.worldIds[0]!,
            mode: "learn",
            trigger: "plan_ahead",
            provider: new MockProvider(),
            env,
          });
          const key = res.status === "stored" ? (res.source ?? "stored") : `${res.status}`;
          plannerOutcomes[key] = (plannerOutcomes[key] ?? 0) + 1;
        }),
      ),
    );
    const spent1 = await readSpent(db, monthKey);
    const [maxRow] = await db
      .select({ max: sql<string>`coalesce(max(${llmCalls.costMicroInr}), 0)::text` })
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, phaseStart), eq(llmCalls.provider, "mock")));
    const maxCallMicroInr = Math.max(Number(maxRow?.max ?? "0"), 1);

    // Step 2: the cap is now reached (cap = spend so far). A learner planning next must get a
    // rules plan, and their next session step must run on it.
    const capReachedInr = String(spent1 / 1_000_000);
    const atCapEnv = { ...env, AI_MONTHLY_BUDGET_INR: capReachedInr };
    process.env.AI_MONTHLY_BUDGET_INR = capReachedInr;
    const fresh = await createLearner(db, {
      runTag: params.runTag,
      seq: params.seqStart + learners.length,
      kind: "teen_no_class",
      intelMode: "on",
      classes: params.classes,
      courseIds: [params.courseId],
    });
    learners.push(fresh);
    let atCapPlanner = "not_run";
    let nextStepSource = "not_started";
    await inContext({ studentId: fresh.id, learnerKind: fresh.kind, path: "other" }, async () => {
      const res = await planForStudentWorld(db, {
        studentId: fresh.id,
        worldId: fresh.worldIds[0]!,
        mode: "learn",
        trigger: "plan_ahead",
        provider: new MockProvider(),
        env: atCapEnv,
      });
      atCapPlanner = res.status === "stored" ? (res.source ?? "stored") : `${res.status}`;
      try {
        const s = await startLearningSession(
          fresh.id,
          { mode: "learn", worldId: fresh.worldIds[0]!, budgetS: 300 },
          db,
        );
        const [sess] = await db
          .select({ planId: learningSessions.planId })
          .from(learningSessions)
          .where(eq(learningSessions.id, s.session.id));
        if (sess?.planId) {
          const [plan] = await db
            .select({ provider: lessonPlans.provider })
            .from(lessonPlans)
            .where(eq(lessonPlans.id, sess.planId));
          nextStepSource =
            plan?.provider === "rules" ? "rules" : `model (${plan?.provider ?? "?"})`;
        } else {
          nextStepSource = "rules (no stored plan)";
        }
      } catch (err) {
        nextStepSource = `error: ${err instanceof Error ? err.message.slice(0, 60) : "unknown"}`;
      }
    });
    const spent2 = await readSpent(db, monthKey);

    return {
      learners,
      result: {
        plannerOutcomes,
        capMicroInr: capMicro,
        spentMicroInr: spent1,
        maxCallMicroInr,
        atCapPlanner,
        atCapSpentDeltaMicroInr: spent2 - spent1,
        nextStepSource,
        observations: [
          { capMicroInr: capMicro, spentMicroInr: spent1, maxCallMicroInr },
          { capMicroInr: spent1, spentMicroInr: spent2, maxCallMicroInr },
        ],
        note: raised ? "a staff-raised cap was set aside for this phase and restored" : null,
      },
    };
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // Remove this phase's calls and give their cost back to the month counter.
    const rows = await db
      .select({ id: llmCalls.id, cost: llmCalls.costMicroInr })
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, phaseStart), eq(llmCalls.provider, "mock")));
    const total = rows.reduce((a, r) => a + Number(r.cost), 0);
    for (let i = 0; i < rows.length; i += 500) {
      await db.delete(llmCalls).where(
        inArray(
          llmCalls.id,
          rows.slice(i, i + 500).map((r) => r.id),
        ),
      );
    }
    if (total > 0) {
      await db
        .update(aiBudgetMonths)
        .set({ spentMicroInr: sql`${aiBudgetMonths.spentMicroInr} - ${total}` })
        .where(eq(aiBudgetMonths.month, monthKey));
    }
    if (raised) await db.insert(featureFlags).values(raised).onConflictDoNothing();
  }
}
