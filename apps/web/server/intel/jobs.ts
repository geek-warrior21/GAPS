import { and, eq, inArray, jobs, sql, type DbClient } from "@gaps/db";
import { log } from "../log";
import { makeIntelId } from "./ids";

export const INTEL_JOB_KINDS = [
  "plan_ahead",
  "plan_refresh",
  "author_topic",
  "author_concept",
  "regrade",
  "priors_rollup",
  "trust_eval",
  "trust_recheck",
  "trust_nightly",
  "topic_regate",
  "account_erasure",
] as const;

export type IntelJobKind = (typeof INTEL_JOB_KINDS)[number];
export type JobRow = typeof jobs.$inferSelect;

export interface EnqueueJobInput {
  readonly kind: IntelJobKind;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly dedupeKey?: string;
  readonly runAfter?: Date;
}

export interface EnqueueJobResult {
  readonly id: string;
  readonly enqueued: boolean;
}

export interface JobHandlerContext {
  readonly db: DbClient;
  readonly job: JobRow;
}

export type IntelJobHandler = (ctx: JobHandlerContext) => Promise<void>;
export type IntelJobHandlers = Partial<Record<IntelJobKind, IntelJobHandler>>;

/** Enqueues an idempotent background job keyed by optional `dedupeKey`. */
export async function enqueueJob(db: DbClient, input: EnqueueJobInput): Promise<EnqueueJobResult> {
  const jobId = makeIntelId("job");
  const inserted = await db
    .insert(jobs)
    .values({
      id: jobId,
      kind: input.kind,
      dedupeKey: input.dedupeKey ?? null,
      payload: input.payload as Record<string, unknown>,
      runAfter: input.runAfter ?? new Date(),
      status: "pending",
      attempts: 0,
    })
    .onConflictDoNothing()
    .returning({ id: jobs.id });

  if (inserted[0]) {
    return { id: inserted[0].id, enqueued: true };
  }

  if (input.dedupeKey) {
    const [existing] = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.dedupeKey, input.dedupeKey), inArray(jobs.status, ["pending", "running"])))
      .limit(1);
    if (existing) {
      return { id: existing.id, enqueued: false };
    }
  }

  return { id: jobId, enqueued: false };
}

/**
 * Atomically claims the next due pending job using PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED`
 * so concurrent worker coroutines never claim the same row.
 */
export async function claimNextJob(db: DbClient, now: Date = new Date()): Promise<JobRow | null> {
  const nowIso = now.toISOString();
  const claimed = await db.execute(sql`
    UPDATE "jobs"
    SET
      "status" = 'running',
      "locked_at" = ${nowIso}::timestamptz,
      "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id"
      FROM "jobs"
      WHERE "status" = 'pending'
        AND "run_after" <= ${nowIso}::timestamptz
      ORDER BY "run_after" ASC, "created_at" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING
      "id",
      "kind",
      "dedupe_key" AS "dedupeKey",
      "payload",
      "run_after" AS "runAfter",
      "locked_at" AS "lockedAt",
      "attempts",
      "last_error" AS "lastError",
      "status",
      "created_at" AS "createdAt",
      "completed_at" AS "completedAt"
  `);

  const rows = (
    Array.isArray(claimed) ? claimed : ((claimed as { rows?: JobRow[] }).rows ?? [])
  ) as JobRow[];
  return rows[0] ?? null;
}

const DEFAULT_STUB_HANDLERS: Readonly<Record<IntelJobKind, IntelJobHandler>> = {
  async plan_ahead({ db, job }) {
    const { handlePlannerJob } = await import("./planner");
    await handlePlannerJob(db, job);
  },
  async plan_refresh({ db, job }) {
    const { handlePlannerJob } = await import("./planner");
    await handlePlannerJob(db, job);
  },
  async author_topic({ db, job }) {
    const { handleAuthorTopicJob } = await import("./author");
    await handleAuthorTopicJob(db, job);
  },
  async author_concept({ db, job }) {
    const { handleAuthorConceptJob } = await import("./author");
    await handleAuthorConceptJob(db, job);
  },
  async regrade({ db, job }) {
    const { handleRegradeJob } = await import("./promotion");
    await handleRegradeJob(db, job);
  },
  async priors_rollup({ job }) {
    log.info("intel.job.stub_executed", { jobId: job.id, kind: "priors_rollup" });
  },
  async trust_eval({ db, job }) {
    const { handleTrustEvalJob } = await import("./trust-eval");
    await handleTrustEvalJob(db, job);
  },
  async trust_recheck({ db, job }) {
    const { handleTrustRecheckJob } = await import("./trust-eval");
    await handleTrustRecheckJob(db, job);
  },
  async trust_nightly({ db }) {
    const { handleTrustNightlyJob } = await import("./trust-eval");
    await handleTrustNightlyJob(db);
  },
  async topic_regate({ db }) {
    const { handleTopicRegateJob } = await import("../explore/regate");
    await handleTopicRegateJob(db);
  },
  async account_erasure({ db }) {
    const { eraseDueAccounts } = await import("../account/deletion");
    await eraseDueAccounts(db);
  },
};

/** The handler the worker runs for each job kind (read-only; tests wrap them). */
export const INTEL_JOB_HANDLERS: Readonly<Record<IntelJobKind, IntelJobHandler>> =
  DEFAULT_STUB_HANDLERS;

const MAX_JOB_ATTEMPTS = 3;

/** Claims and processes one queued job; returns whether work was processed. */
export async function processNextJob(
  db: DbClient,
  handlers: IntelJobHandlers = {},
  now: Date = new Date(),
): Promise<{ readonly processed: boolean; readonly jobId?: string; readonly kind?: IntelJobKind }> {
  const job = await claimNextJob(db, now);
  if (!job) {
    return { processed: false };
  }

  const kind = job.kind as IntelJobKind;
  const handler = handlers[kind] ?? DEFAULT_STUB_HANDLERS[kind];

  try {
    if (!handler) {
      throw new Error(`Unknown intel job kind: ${job.kind}`);
    }
    await handler({ db, job });
    await db
      .update(jobs)
      .set({
        status: "done",
        completedAt: new Date(),
        lockedAt: null,
        lastError: null,
      })
      .where(eq(jobs.id, job.id));
    return { processed: true, jobId: job.id, kind };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const shouldFail = job.attempts >= MAX_JOB_ATTEMPTS;
    const retryAfter = new Date(Date.now() + Math.min(60_000, job.attempts * 2_000));
    await db
      .update(jobs)
      .set({
        status: shouldFail ? "failed" : "pending",
        runAfter: retryAfter,
        lockedAt: null,
        lastError: message.slice(0, 500),
      })
      .where(eq(jobs.id, job.id));
    log.error("intel.job.failed", {
      jobId: job.id,
      kind: job.kind,
      attempts: job.attempts,
      terminal: shouldFail,
      error: message,
    });
    return { processed: true, jobId: job.id, kind };
  }
}

export function getWorkerConcurrency(override?: number): number {
  const raw = override ?? Number.parseInt(process.env.INTEL_WORKER_CONCURRENCY ?? "2", 10);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(16, Math.trunc(raw));
}

/**
 * Drains queued jobs across `INTEL_WORKER_CONCURRENCY` parallel worker loops.
 * Useful both in tests and scheduled worker runs.
 */
export async function runWorkerBatch(
  db: DbClient,
  options?: {
    readonly concurrency?: number;
    readonly maxJobs?: number;
    readonly handlers?: IntelJobHandlers;
  },
): Promise<{ readonly processedCount: number; readonly claimedIds: readonly string[] }> {
  const concurrency = getWorkerConcurrency(options?.concurrency);
  const maxJobs = options?.maxJobs ?? 100;
  const claimedIds: string[] = [];
  let processedCount = 0;

  const workerLoop = async () => {
    while (processedCount < maxJobs) {
      const res = await processNextJob(db, options?.handlers);
      if (!res.processed) break;
      processedCount += 1;
      if (res.jobId) claimedIds.push(res.jobId);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => workerLoop()));
  return { processedCount, claimedIds };
}
