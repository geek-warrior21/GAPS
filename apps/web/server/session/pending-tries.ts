import {
  and,
  asc,
  attempts,
  eq,
  inArray,
  isPendingTry,
  learningSessions,
  lt,
  sql,
  type DbClient,
} from "@gaps/db";
import { z } from "zod";
import { log } from "../log";
import { syncPracticeStatusOnAttemptTx } from "../intel/pedagogy-sync";
import { replayStudentConceptsTx, type TxClient } from "../intel/promotion";

/**
 * The idle timeout: an open session with no attempt for this long is ended by the worker, so its
 * pending tries count. Not tied to the session's time budget (learners are pulled away mid-lesson
 * and come back). Config: SESSION_IDLE_TIMEOUT_MINUTES, a whole number of minutes, default 120.
 */
export const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 120;

const IdleMinutesSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(7 * 24 * 60);

export function resolveSessionIdleTimeoutMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.SESSION_IDLE_TIMEOUT_MINUTES;
  if (raw === undefined || raw.trim() === "") return DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES * 60_000;
  const parsed = IdleMinutesSchema.safeParse(raw.trim());
  if (!parsed.success) {
    throw new Error("SESSION_IDLE_TIMEOUT_MINUTES must be a whole number of minutes (1 to 10080)");
  }
  return parsed.data * 60_000;
}

/**
 * Folds a learner's pending tries into evidence once their sessions have ended (I9 answers: the
 * one pending-try rule, @gaps/db withoutLivePendingTries). Call it after the sessions' status left
 * `active`. A concept with a pending E1 try is recomputed the way a regrade recomputes it; one with
 * only a pending E2 try gets its practice status recomputed. Returns the concepts recomputed.
 */
export async function settlePendingTries(
  db: DbClient,
  studentId: string,
  sessionIds: readonly string[],
): Promise<number> {
  if (sessionIds.length === 0) return 0;
  const rows = await db
    .select({
      id: attempts.id,
      itemInstanceId: attempts.itemInstanceId,
      conceptId: attempts.conceptId,
      outcome: attempts.outcome,
      tryNo: attempts.tryNo,
      mode: attempts.mode,
      evidenceGrade: attempts.evidenceGrade,
    })
    .from(attempts)
    .where(and(eq(attempts.studentId, studentId), inArray(attempts.sessionId, [...sessionIds])))
    .orderBy(asc(attempts.createdAt), asc(attempts.id));

  const laterOnItem = new Set<string>();
  const e1 = new Set<string>();
  const e2 = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const a = rows[i]!;
    if (isPendingTry(a, laterOnItem.has(a.itemInstanceId))) {
      if (a.evidenceGrade === "E1") e1.add(a.conceptId);
      else if (a.evidenceGrade === "E2") e2.add(a.conceptId);
    }
    laterOnItem.add(a.itemInstanceId);
  }
  if (e1.size === 0 && e2.size === 0) return 0;

  if (e1.size > 0) {
    await replayStudentConceptsTx(
      db as unknown as TxClient,
      [...e1].map((conceptId) => ({ studentId, conceptId })),
    );
  }
  for (const conceptId of e2) {
    if (!e1.has(conceptId)) await syncPracticeStatusOnAttemptTx(db, { studentId, conceptId });
  }
  return new Set([...e1, ...e2]).size;
}

/**
 * The timeout: abandons open sessions with no attempt (or start) within the idle timeout
 * (resolveSessionIdleTimeoutMs) and settles their pending tries. Run by the worker.
 */
export async function abandonIdleSessions(
  db: DbClient,
  now: Date = new Date(),
  idleMs: number = resolveSessionIdleTimeoutMs(),
  scope?: { readonly studentId: string },
): Promise<number> {
  const cutoff = new Date(now.getTime() - idleMs);
  const idle = await db
    .select({ id: learningSessions.id, studentId: learningSessions.studentId })
    .from(learningSessions)
    .where(
      and(
        eq(learningSessions.status, "active"),
        lt(learningSessions.startedAt, cutoff),
        sql`not exists (select 1 from ${attempts} where ${attempts.sessionId} = ${learningSessions.id} and ${attempts.createdAt} >= ${cutoff.toISOString()}::timestamptz)`,
        scope ? eq(learningSessions.studentId, scope.studentId) : undefined,
      ),
    )
    .limit(500);

  let ended = 0;
  for (const s of idle) {
    const done = await db.transaction(async (tx) => {
      const txDb = tx as unknown as DbClient;
      const updated = await txDb
        .update(learningSessions)
        .set({ status: "abandoned", endedAt: now })
        .where(and(eq(learningSessions.id, s.id), eq(learningSessions.status, "active")))
        .returning({ id: learningSessions.id });
      if (updated.length === 0) return false;
      await settlePendingTries(txDb, s.studentId, [s.id]);
      return true;
    });
    if (done) ended += 1;
  }
  if (ended > 0) log.info("session.idle_abandoned", { count: ended });
  return ended;
}
