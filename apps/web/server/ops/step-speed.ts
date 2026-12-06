import { makeUlid } from "@gaps/domain";
import { sql, stepTimings, type DbClient } from "@gaps/db";
import { cryptoRng } from "../auth/learner";
import { log } from "../log";

/**
 * Session 10: how long the server takes from a learner's answer (or "next") to the next step.
 * Each successful attempt/advance request records its duration; /console/intel shows p50 and p95
 * over the last 7 days against the budget (p95 <= 800 ms).
 */
export const STEP_P95_BUDGET_MS = 800;
export const STEP_SPEED_WINDOW_DAYS = 7;
export const STEP_KINDS = ["attempt", "advance"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** Never fails the learner's request: a lost timing is only logged. */
export async function recordStepTiming(
  db: DbClient,
  kind: StepKind,
  startedMs: number,
  nowMs: number = performance.now(),
  /** When the step happened (tests use a fake week); defaults to now. */
  at?: Date,
): Promise<void> {
  const durationMs = Math.max(0, Math.round(nowMs - startedMs));
  try {
    await db.insert(stepTimings).values({
      id: `stt_${makeUlid(Date.now(), cryptoRng)}`,
      kind,
      durationMs,
      ...(at ? { createdAt: at } : {}),
    });
  } catch {
    log.warn("ops.step_timing_not_recorded", { kind });
  }
}

export interface StepSpeedRow {
  readonly kind: StepKind;
  readonly count: number;
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly overBudget: boolean;
}

export async function describeStepSpeed(
  db: DbClient,
  now: Date = new Date(),
): Promise<{ budgetP95Ms: number; windowDays: number; kinds: StepSpeedRow[] }> {
  const since = new Date(now.getTime() - STEP_SPEED_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = (await db.execute(sql`
    SELECT kind,
           count(*)::int AS n,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) AS p50,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95
    FROM step_timings
    WHERE created_at >= ${since.toISOString()}::timestamptz
      AND created_at <= ${now.toISOString()}::timestamptz
    GROUP BY kind`)) as unknown as Array<{ kind: string; n: number; p50: number; p95: number }>;
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return {
    budgetP95Ms: STEP_P95_BUDGET_MS,
    windowDays: STEP_SPEED_WINDOW_DAYS,
    kinds: STEP_KINDS.map((kind) => {
      const r = byKind.get(kind);
      const p95 = r ? Math.round(Number(r.p95)) : null;
      return {
        kind,
        count: r ? Number(r.n) : 0,
        p50Ms: r ? Math.round(Number(r.p50)) : null,
        p95Ms: p95,
        overBudget: p95 !== null && p95 > STEP_P95_BUDGET_MS,
      };
    }),
  };
}
