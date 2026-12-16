import { getDb, opsHeartbeat, sql, type DbClient } from "@gaps/db";
import { eraseDueAccounts } from "../account/deletion";
import { ensureTopicRegateScheduled } from "../explore/regate";
import {
  getWorkerConcurrency,
  requeueStaleJobs,
  runWorkerBatch,
  type IntelJobHandlers,
  type IntelJobKind,
} from "../intel/jobs";
import { ensureTrustNightlyScheduled } from "../intel/trust-eval";
import { log } from "../log";
import { abandonIdleSessions } from "../session/pending-tries";
import { describeDbSize, type DbSizeView } from "./db-size";
import { safeRefreshPilotMetricsForTick } from "../admin/pilot-metrics";
import { pruneByRetention, type RetentionResult } from "./retention";

/** A tick stops claiming new jobs after this long (hPanel cron calls it every 5 minutes). */
export const TICK_BUDGET_MS = 50_000;

export interface TickResult {
  readonly ok: true;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly staleRequeued: number;
  readonly idleSessionsEnded: number;
  readonly accountsErased: number;
  readonly jobsRun: number;
  readonly jobsByKind: Readonly<Partial<Record<IntelJobKind, number>>>;
  readonly stoppedAtDeadline: boolean;
  readonly retention: RetentionResult;
  readonly dbSize: DbSizeView;
  readonly tickCount: number;
}

export interface TickOptions {
  readonly db?: DbClient;
  readonly now?: () => Date;
  readonly budgetMs?: number;
  /** Tests: only these job kinds, and these handlers. Production runs every kind. */
  readonly kinds?: readonly IntelJobKind[];
  readonly handlers?: IntelJobHandlers;
}

/**
 * One pass of Gaps' background work (Session 10). Hostinger stops the app after a quiet spell,
 * so a cron job POSTs /api/ops/tick every 5 minutes; while the app is awake the in-process
 * worker (WORKER_MODE=inprocess) runs the same pass more often.
 *
 * Safe when two ticks overlap: jobs are claimed with FOR UPDATE SKIP LOCKED (one runner each),
 * the scheduling calls are deduplicated, idle-session ending and the erasure sweep re-check under
 * the learner lock, and the heartbeat is a single upsert.
 */
export async function runTick(options: TickOptions = {}): Promise<TickResult> {
  const db = options.db ?? getDb();
  const clock = options.now ?? (() => new Date());
  const started = clock();
  const deadline = new Date(Date.now() + (options.budgetMs ?? TICK_BUDGET_MS));

  const staleRequeued = await requeueStaleJobs(db, started);
  await ensureTrustNightlyScheduled(db);
  await ensureTopicRegateScheduled(db);
  const idleSessionsEnded = await abandonIdleSessions(db, started);
  // The 72-hour deletion: each request queues an account_erasure job due when its cool-down
  // ends; the sweep also runs here so a lost job can never keep an account past its date.
  const accountsErased = await eraseDueAccounts(db, started);

  const batch = await runWorkerBatch(db, {
    concurrency: getWorkerConcurrency(),
    maxJobs: 500,
    deadline,
    now: clock,
    ...(options.kinds ? { kinds: options.kinds } : {}),
    ...(options.handlers ? { handlers: options.handlers } : {}),
  });
  const stoppedAtDeadline = Date.now() >= deadline.getTime();
  const retention = await pruneByRetention(db, started);
  await safeRefreshPilotMetricsForTick(db, started);
  // Session 10: warn from 70% of the host's size limit (the console shows amber/red too).
  const dbSize = await describeDbSize(db);
  if (dbSize.level === "amber" || dbSize.level === "red") {
    log.warn("ops.db_size_warning", {
      sizeMb: dbSize.sizeMb,
      limitMb: dbSize.limitMb,
      percent: dbSize.percent,
      level: dbSize.level,
    });
  }
  const durationMs = Math.max(0, clock().getTime() - started.getTime());

  const summary = {
    staleRequeued,
    idleSessionsEnded,
    accountsErased,
    jobsRun: batch.processedCount,
    jobsByKind: batch.byKind,
    stoppedAtDeadline,
    retention,
    dbSize,
    durationMs,
  };
  const [beat] = await db
    .insert(opsHeartbeat)
    // The heartbeat is wall-clock time (the job clock can be moved in tests).
    .values({ id: "tick", lastTickAt: new Date(), tickCount: 1, lastResult: summary })
    .onConflictDoUpdate({
      target: opsHeartbeat.id,
      set: {
        lastTickAt: sql`excluded.last_tick_at`,
        tickCount: sql`${opsHeartbeat.tickCount} + 1`,
        lastResult: sql`excluded.last_result`,
      },
    })
    .returning({ tickCount: opsHeartbeat.tickCount });

  log.info("ops.tick.done", { ...summary, jobsByKind: { ...batch.byKind } });
  return {
    ok: true,
    startedAt: started.toISOString(),
    ...summary,
    tickCount: beat?.tickCount ?? 0,
  };
}
