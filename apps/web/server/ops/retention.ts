import {
  and,
  authSessions,
  eq,
  errorEvents,
  errorGroups,
  inArray,
  jobs,
  llmCalls,
  lt,
  or,
  sql,
  stepTimings,
  type DbClient,
} from "@gaps/db";
import { log } from "../log";

/**
 * Session 10: retention for the tables that grow without bound and are not evidence. Attempts,
 * events, item instances, beliefs and plans are the learning record (replay, audits) and are
 * never pruned here; a learner's erasure removes theirs.
 *
 * - auth_sessions: expired or revoked more than 7 days ago (sign-in sessions, ~0.4 KB each).
 * - jobs: done or failed more than JOBS_RETENTION_DAYS ago (default 30).
 * - step_timings: older than 30 days (the console reads the last 7).
 * - llm_calls: older than LLM_CALLS_RETENTION_DAYS (default 180, at least 62 so the current and
 *   previous month's AI spend stays whole; 0 keeps everything).
 *
 * Runs on every tick, at most RETENTION_BATCH rows per table, so a backlog drains over a few ticks.
 */
export const RETENTION_BATCH = 5000;
const DAY = 24 * 60 * 60 * 1000;

function readDays(
  env: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
  min: number,
): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${key} must be a whole number of days`);
  const days = Number(raw);
  return days === 0 ? 0 : Math.max(min, days);
}

export interface RetentionResult {
  readonly authSessions: number;
  readonly jobs: number;
  readonly llmCalls: number;
  readonly stepTimings: number;
  readonly errorEvents: number;
  readonly errorGroups: number;
}

export async function pruneByRetention(
  db: DbClient,
  now: Date = new Date(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<RetentionResult> {
  const sessionCutoff = new Date(now.getTime() - 7 * DAY);
  const jobDays = readDays(env, "JOBS_RETENTION_DAYS", 30, 1);
  const llmDays = readDays(env, "LLM_CALLS_RETENTION_DAYS", 180, 62);

  const sessionIds = db
    .select({ id: authSessions.id })
    .from(authSessions)
    .where(or(lt(authSessions.expiresAt, sessionCutoff), lt(authSessions.revokedAt, sessionCutoff)))
    .limit(RETENTION_BATCH);
  const prunedSessions = await db
    .delete(authSessions)
    .where(inArray(authSessions.id, sessionIds))
    .returning({ id: authSessions.id });

  let prunedJobs: Array<{ id: string }> = [];
  if (jobDays > 0) {
    const cutoff = new Date(now.getTime() - jobDays * DAY);
    const ids = db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          inArray(jobs.status, ["done", "failed"]),
          sql`coalesce(${jobs.completedAt}, ${jobs.createdAt}) < ${cutoff.toISOString()}::timestamptz`,
        ),
      )
      .limit(RETENTION_BATCH);
    prunedJobs = await db.delete(jobs).where(inArray(jobs.id, ids)).returning({ id: jobs.id });
  }

  let prunedCalls: Array<{ id: string }> = [];
  if (llmDays > 0) {
    const cutoff = new Date(now.getTime() - llmDays * DAY);
    const ids = db
      .select({ id: llmCalls.id })
      .from(llmCalls)
      .where(lt(llmCalls.createdAt, cutoff))
      .limit(RETENTION_BATCH);
    prunedCalls = await db
      .delete(llmCalls)
      .where(inArray(llmCalls.id, ids))
      .returning({ id: llmCalls.id });
  }

  const timingIds = db
    .select({ id: stepTimings.id })
    .from(stepTimings)
    .where(lt(stepTimings.createdAt, new Date(now.getTime() - 30 * DAY)))
    .limit(RETENTION_BATCH);
  const prunedTimings = await db
    .delete(stepTimings)
    .where(inArray(stepTimings.id, timingIds))
    .returning({ id: stepTimings.id });

  const errorDays = readDays(env, "ERRORS_RETENTION_DAYS", 30, 1);
  let prunedErrorEvents: Array<{ id: string }> = [];
  let prunedErrorGroups: Array<{ id: string }> = [];
  if (errorDays > 0) {
    const errorCutoff = new Date(now.getTime() - errorDays * DAY);
    const eventIds = db
      .select({ id: errorEvents.id })
      .from(errorEvents)
      .where(lt(errorEvents.occurredAt, errorCutoff))
      .limit(RETENTION_BATCH);
    prunedErrorEvents = await db
      .delete(errorEvents)
      .where(inArray(errorEvents.id, eventIds))
      .returning({ id: errorEvents.id });

    const groupIds = db
      .select({ id: errorGroups.id })
      .from(errorGroups)
      .where(
        and(
          eq(errorGroups.status, "resolved"),
          sql`coalesce(${errorGroups.resolvedAt}, ${errorGroups.lastSeen}) < ${errorCutoff.toISOString()}::timestamptz`,
        ),
      )
      .limit(RETENTION_BATCH);
    prunedErrorGroups = await db
      .delete(errorGroups)
      .where(inArray(errorGroups.id, groupIds))
      .returning({ id: errorGroups.id });
  }

  const result = {
    stepTimings: prunedTimings.length,
    authSessions: prunedSessions.length,
    jobs: prunedJobs.length,
    llmCalls: prunedCalls.length,
    errorEvents: prunedErrorEvents.length,
    errorGroups: prunedErrorGroups.length,
  };
  if (
    result.authSessions +
      result.jobs +
      result.llmCalls +
      result.stepTimings +
      result.errorEvents +
      result.errorGroups >
    0
  )
    log.info("ops.retention", result);
  return result;
}
