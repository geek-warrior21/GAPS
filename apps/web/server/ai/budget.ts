import {
  budgetWarning,
  dailyTopicCap,
  daysLeftInIstMonth,
  istMonthStart,
  readMonthlyBudgetInr,
  readTopicCostEstimateInr,
} from "@gaps/ai";
import {
  and,
  auditLog,
  courseTopics,
  eq,
  featureFlags,
  gte,
  inArray,
  llmCalls,
  lt,
  sql,
  type DbClient,
} from "@gaps/db";
import { generateDomainId } from "../session/engine";

/**
 * The monthly AI budget (task E2.4, founder decision H5) and the budget-derived daily topic cap
 * (B4). Month-to-date spend is the sum of `llm_calls.cost_micro_inr` in the IST calendar month.
 *
 * Before every model call the gateway reserves the call's worst-case cost: with the month's counter
 * row (`ai_budget_months`, seeded from llm_calls and kept in step with it) locked, it checks the
 * reservation fits under the cap, inserts the call's `llm_calls` row with outcome `reserved` and that
 * cost, and adds it to the counter. After the call the row gets the real tokens and cost, and the
 * counter the difference. Calls queue only on that check, so parallel calls never take the spend
 * past the cap by more than one call (and not at all while the input estimate holds).
 */

const CAP_FLAG = "ai_monthly_budget_inr";
const MICRO = 1_000_000;

/** The cap in force: a staff-raised cap (feature flag) if set, else AI_MONTHLY_BUDGET_INR. */
export async function getMonthlyCapInr(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const [row] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, CAP_FLAG))
    .limit(1);
  const raised = (row?.value as { inr?: unknown } | undefined)?.inr;
  const envCap = readMonthlyBudgetInr(env);
  return typeof raised === "number" && Number.isFinite(raised) && raised > envCap ? raised : envCap;
}

export async function monthToDateMicroInr(db: DbClient, now: Date = new Date()): Promise<number> {
  // Bounded by the month's end: rows dated after `now`'s month (a fake clock in tests, or a clock
  // change) never count toward this month.
  const from = istMonthStart(now);
  const to = istMonthStart(new Date(from.getTime() + 32 * 24 * 60 * 60 * 1000));
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${llmCalls.costMicroInr}), 0)::text` })
    .from(llmCalls)
    .where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
  return Number(row?.total ?? "0");
}

export type BudgetReservation =
  | {
      readonly ok: true;
      readonly callId: string;
      readonly monthKey: string;
      readonly reservedMicroInr: number;
    }
  | { readonly ok: false; readonly reason: "budget_monthly" };

/** The IST calendar month of `now`, as YYYY-MM. */
export function istMonthKey(now: Date): string {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

/**
 * Reserves a call's worst-case cost, or refuses when it would take spend past the cap. The month's
 * counter row (seeded from llm_calls on first use) is locked FOR UPDATE, so concurrent reservations
 * queue on it and parallel calls cannot overshoot.
 */
export async function reserveModelCall(
  db: DbClient,
  params: {
    readonly purpose: string;
    readonly provider: string;
    readonly model: string;
    readonly reserveMicroInr: number;
    readonly env?: Record<string, string | undefined>;
    readonly now?: Date;
  },
): Promise<BudgetReservation> {
  const now = params.now ?? new Date();
  const monthKey = istMonthKey(now);
  const capMicro = Math.round((await getMonthlyCapInr(db, params.env)) * MICRO);
  const callId = `llm_${generateDomainId("decision")}`;
  const allowed = await db.transaction(async (tx) => {
    const lockRow = async () =>
      rowsOf<{ spent: string }>(
        await tx.execute(
          sql`SELECT spent_micro_inr::text AS spent FROM ai_budget_months WHERE month = ${monthKey} FOR UPDATE`,
        ),
      )[0];
    let row = await lockRow();
    if (!row) {
      // First call of the month: seed the counter from llm_calls (once per month).
      const from = istMonthStart(now);
      const to = istMonthStart(new Date(from.getTime() + 32 * 24 * 60 * 60 * 1000));
      await tx.execute(sql`
        INSERT INTO ai_budget_months (month, spent_micro_inr)
        SELECT ${monthKey}, coalesce(sum(cost_micro_inr), 0)
        FROM llm_calls
        WHERE created_at >= ${from.toISOString()}::timestamptz
          AND created_at < ${to.toISOString()}::timestamptz
        ON CONFLICT (month) DO NOTHING
      `);
      row = await lockRow();
    }
    const spent = Number(row?.spent ?? "0");
    // At the cap every call refuses, free ones included; below it, the reservation must fit.
    if (spent >= capMicro || spent + params.reserveMicroInr > capMicro) return false;
    await tx.insert(llmCalls).values({
      id: callId,
      purpose: params.purpose,
      provider: params.provider,
      model: params.model,
      inputTokens: 0,
      outputTokens: 0,
      costMicroInr: String(params.reserveMicroInr),
      latencyMs: 0,
      outcome: "reserved",
      createdAt: now,
    });
    await tx.execute(sql`
      UPDATE ai_budget_months
      SET spent_micro_inr = spent_micro_inr + ${params.reserveMicroInr}, updated_at = now()
      WHERE month = ${monthKey}
    `);
    return true;
  });
  if (allowed) {
    return { ok: true, callId, monthKey, reservedMicroInr: params.reserveMicroInr };
  }
  await db.insert(llmCalls).values({
    id: callId,
    purpose: params.purpose,
    provider: params.provider,
    model: params.model,
    inputTokens: 0,
    outputTokens: 0,
    costMicroInr: "0",
    latencyMs: 0,
    outcome: "budget_monthly",
    createdAt: now,
  });
  return { ok: false, reason: "budget_monthly" };
}

/** Replaces a reservation with what the call really used, adjusting the month's counter. */
export async function settleModelCall(
  db: DbClient,
  reservation: {
    readonly callId: string;
    readonly monthKey: string;
    readonly reservedMicroInr: number;
  },
  actual: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly costMicroInr: number;
    readonly latencyMs: number;
    readonly outcome: string;
    readonly finishReason?: string;
    /** Session 11 metadata (never content): provider request id, HTTP status, error code, etc. */
    readonly requestId?: string;
    readonly httpStatus?: number;
    readonly errorCode?: string;
    readonly reasoningTokens?: number;
    readonly cachedInputTokens?: number;
    readonly retryDecision?: string;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(llmCalls)
      .set({
        inputTokens: actual.inputTokens,
        outputTokens: actual.outputTokens,
        costMicroInr: String(actual.costMicroInr),
        latencyMs: actual.latencyMs,
        outcome: actual.outcome,
        finishReason: actual.finishReason?.slice(0, 32) ?? null,
        requestId: actual.requestId?.slice(0, 128) ?? null,
        httpStatus: actual.httpStatus ?? null,
        errorCode: actual.errorCode?.slice(0, 64) ?? null,
        reasoningTokens: actual.reasoningTokens ?? null,
        cachedInputTokens: actual.cachedInputTokens ?? null,
        retryDecision: actual.retryDecision?.slice(0, 32) ?? null,
      })
      .where(eq(llmCalls.id, reservation.callId));
    const delta = actual.costMicroInr - reservation.reservedMicroInr;
    if (delta !== 0) {
      await tx.execute(sql`
        UPDATE ai_budget_months
        SET spent_micro_inr = spent_micro_inr + ${delta}, updated_at = now()
        WHERE month = ${reservation.monthKey}
      `);
    }
  });
}

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

export interface BudgetStatus {
  readonly monthToDateInr: number;
  readonly capInr: number;
  readonly percentUsed: number;
  readonly warning: "none" | "50" | "80" | "cap";
  readonly daysLeft: number;
}

export async function getBudgetStatus(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<BudgetStatus> {
  const [capInr, spentMicro] = await Promise.all([
    getMonthlyCapInr(db, env),
    monthToDateMicroInr(db, now),
  ]);
  const monthToDateInr = spentMicro / MICRO;
  return {
    monthToDateInr: Number(monthToDateInr.toFixed(2)),
    capInr,
    percentUsed: capInr > 0 ? Number(((monthToDateInr / capInr) * 100).toFixed(1)) : 100,
    warning: budgetWarning(monthToDateInr, capInr),
    daysLeft: daysLeftInIstMonth(now),
  };
}

export class BudgetError extends Error {
  readonly statusCode: number;
  readonly code: string;
  constructor(message: string, statusCode = 400, code = "BUDGET_ERROR") {
    super(message);
    this.name = "BudgetError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** Staff raise the cap (audit-logged). Lowering it is not offered. */
export async function raiseMonthlyCap(
  db: DbClient,
  params: {
    readonly actorId: string;
    readonly capInr: number;
    readonly env?: Record<string, string | undefined>;
  },
): Promise<{ readonly capInr: number; readonly previousCapInr: number }> {
  const previousCapInr = await getMonthlyCapInr(db, params.env);
  if (!(params.capInr > previousCapInr)) {
    throw new BudgetError("The new cap must be higher than the current cap", 400, "CAP_NOT_HIGHER");
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(featureFlags)
      .values({ key: CAP_FLAG, value: { inr: params.capInr }, updatedBy: params.actorId })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { inr: params.capInr }, updatedBy: params.actorId },
      });
    await tx.insert(auditLog).values({
      id: `aud_${generateDomainId("decision")}`,
      actorId: params.actorId,
      action: "staff.ai_budget.raise_cap",
      targetType: "feature_flag",
      targetId: CAP_FLAG,
      metadata: { previousCapInr, capInr: params.capInr },
      createdAt: now,
    });
  });
  return { capInr: params.capInr, previousCapInr };
}

/** Purposes that make up the cost of authoring a new topic (B4's average). */
const TOPIC_PURPOSES = ["topic_gate", "topic_map", "author", "solve_check", "critic"];
const MIN_TOPICS_FOR_MEASURED_COST = 10;
const RECOMPUTE_MS = 60 * 60 * 1000;

export interface DailyTopicCap {
  /** Null when topics cost nothing (no cap derives from the budget). */
  readonly cap: number | null;
  readonly avgTopicCostInr: number;
  readonly costSource: "estimate" | "measured";
  readonly remainingInr: number;
  readonly daysLeft: number;
  readonly computedAt: string;
}

let cached: { readonly key: string; readonly value: DailyTopicCap; readonly at: number } | null =
  null;

/** Test hook: forget the hourly cache. */
export function resetDailyTopicCapCacheForTests(): void {
  cached = null;
}

/**
 * B4, recomputed at most hourly: floor(remaining monthly budget ÷ days left ÷ average cost of a new
 * topic over the last 30 days), using EXPLORE_TOPIC_COST_ESTIMATE_INR until 10 topics exist.
 */
export async function getDailyTopicCap(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<DailyTopicCap> {
  const capInr = await getMonthlyCapInr(db, env);
  const key = `${capInr}|${readTopicCostEstimateInr(env)}`;
  if (
    cached &&
    cached.key === key &&
    now.getTime() - cached.at < RECOMPUTE_MS &&
    now.getTime() >= cached.at
  ) {
    return cached.value;
  }
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [spentMicro, [totalTopics], [recentTopics], [recentCost]] = await Promise.all([
    monthToDateMicroInr(db, now),
    // Session 15: learners' topics only. Catalog topics loaded from files have no llm_calls of
    // their own in this database, so counting them would understate the cost of a topic.
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(courseTopics)
      .where(and(eq(courseTopics.createdFrom, "student"), lt(courseTopics.createdAt, now))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(courseTopics)
      .where(
        and(
          eq(courseTopics.createdFrom, "student"),
          gte(courseTopics.createdAt, since),
          lt(courseTopics.createdAt, now),
        ),
      ),
    db
      .select({ total: sql<string>`coalesce(sum(${llmCalls.costMicroInr}), 0)::text` })
      .from(llmCalls)
      .where(
        and(
          gte(llmCalls.createdAt, since),
          lt(llmCalls.createdAt, now),
          inArray(llmCalls.purpose, TOPIC_PURPOSES),
        ),
      ),
  ]);
  const measured =
    (totalTopics?.n ?? 0) >= MIN_TOPICS_FOR_MEASURED_COST && (recentTopics?.n ?? 0) > 0;
  const avgTopicCostInr = measured
    ? Number(recentCost?.total ?? "0") / MICRO / (recentTopics?.n ?? 1)
    : readTopicCostEstimateInr(env);
  const remainingInr = Math.max(0, capInr - spentMicro / MICRO);
  const daysLeft = daysLeftInIstMonth(now);
  const value: DailyTopicCap = {
    cap: dailyTopicCap({ remainingInr, daysLeft, avgTopicCostInr }),
    avgTopicCostInr: Number(avgTopicCostInr.toFixed(4)),
    costSource: measured ? "measured" : "estimate",
    remainingInr: Number(remainingInr.toFixed(2)),
    daysLeft,
    computedAt: now.toISOString(),
  };
  cached = { key, value, at: now.getTime() };
  return value;
}

/**
 * Session 11: ISOQUANT answers 402 when the account's prepaid credit is used up. That is treated
 * like the budget cap: the gateway records it here, every model call then refuses (rules mode on
 * the next step, catalog only) for LLM_CREDIT_PAUSE_MINUTES (default 30), after which one call
 * tries again, and /console/intel shows a staff alert. Staff can clear the pause at once after a
 * top-up (resumeProviderCredit, Session 14).
 */
const CREDIT_FLAG = "ai_provider_credit";

export function creditPauseMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.LLM_CREDIT_PAUSE_MINUTES?.trim();
  const minutes = raw && /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : 30;
  return Math.min(24 * 60, Math.max(1, minutes)) * 60_000;
}

export interface ProviderCreditState {
  /** When the provider last answered 402, or null. */
  readonly exhaustedAt: string | null;
  /** Model calls refuse until this instant (null when not paused). */
  readonly pausedUntil: string | null;
}

export async function getProviderCreditState(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<ProviderCreditState> {
  const [row] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, CREDIT_FLAG))
    .limit(1);
  const value = row?.value as { exhaustedAt?: unknown; resumedAt?: unknown } | undefined;
  const exhausted = isoDate(value?.exhaustedAt);
  if (!exhausted) return { exhaustedAt: null, pausedUntil: null };
  // Session 14: staff confirmed a top-up ("Credit added, resume now") after this 402.
  const resumed = isoDate(value?.resumedAt);
  const until = new Date(exhausted.getTime() + creditPauseMs(env));
  return {
    exhaustedAt: exhausted.toISOString(),
    pausedUntil: until > now && !(resumed && resumed >= exhausted) ? until.toISOString() : null,
  };
}

function isoDate(v: unknown): Date | null {
  return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v) : null;
}

/**
 * Session 14: staff added credit on ISOQUANT's Billing page and clear the pause at once
 * (audit-logged). The next model call goes out; a new 402 pauses again. Refused (409) when
 * nothing is paused.
 */
export async function resumeProviderCredit(
  db: DbClient,
  params: {
    readonly actorId: string;
    readonly env?: Record<string, string | undefined>;
    readonly now?: Date;
  },
): Promise<{ readonly resumedAt: string; readonly exhaustedAt: string }> {
  const now = params.now ?? new Date();
  return db.transaction(async (tx) => {
    // Lock the flag row so a 402 recorded at the same moment is not overwritten.
    const [row] = await tx
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, CREDIT_FLAG))
      .for("update");
    const state = await getProviderCreditState(tx, params.env, now);
    if (!row || !state.pausedUntil || !state.exhaustedAt) {
      throw new BudgetError(
        "Model calls are not paused for provider credit",
        409,
        "CREDIT_NOT_PAUSED",
      );
    }
    const value = { exhaustedAt: state.exhaustedAt, resumedAt: now.toISOString() };
    await tx
      .update(featureFlags)
      .set({ value, updatedBy: params.actorId })
      .where(eq(featureFlags.key, CREDIT_FLAG));
    await tx.insert(auditLog).values({
      id: `aud_${generateDomainId("decision")}`,
      actorId: params.actorId,
      action: "staff.ai_credit.resume",
      targetType: "feature_flag",
      targetId: CREDIT_FLAG,
      metadata: { exhaustedAt: state.exhaustedAt, pausedUntil: state.pausedUntil },
      createdAt: now,
    });
    return { resumedAt: value.resumedAt, exhaustedAt: state.exhaustedAt };
  });
}

export async function recordProviderCreditExhausted(
  db: DbClient,
  now: Date = new Date(),
): Promise<void> {
  const value = { exhaustedAt: now.toISOString() };
  await db
    .insert(featureFlags)
    .values({ key: CREDIT_FLAG, value, updatedBy: "ai-gateway" })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: "ai-gateway" } });
}
