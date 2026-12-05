import { and, eq, lte, sql } from "drizzle-orm";
import type { DbClient } from "./client";
import { users } from "./schema";

/**
 * The per-learner write lock (SPEC §19.8): a transaction-scoped advisory lock on the student id.
 * Every transaction that writes a learner's rows takes it FIRST (apps/web/server/session/
 * learner-lock.ts uses this statement), so learner writers and erasure always lock in one order.
 */
export function learnerLockStatement(studentId: string) {
  return sql`SELECT pg_advisory_xact_lock(hashtext('student'), hashtext(${studentId}))`;
}

const DEADLOCK_DETECTED = "40P01";
const ERASURE_ATTEMPTS = 3;

function isDeadlock(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth += 1) {
    if ((e as { code?: unknown }).code === DEADLOCK_DETECTED) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Erases one learner (SPEC §12, S15): deletes the user row, and every student-owned row cascades.
 *
 * Lock order (class join follow-up F6): deleting `users` locks the user row and then the cascade
 * deletes child rows (worlds, sessions, plans …). A learner writer that already holds a key-share
 * lock on one of those child rows (say a `worlds` row, through an insert's foreign key) and then
 * needs the user row deadlocks with it. Taking the learner lock first means erasure waits for any
 * in-flight learner transaction to commit, and learner writers that start later wait for erasure.
 * Writers outside the learner lock are covered by retrying a detected deadlock up to 3 times.
 */
export async function eraseLearner(
  db: DbClient,
  studentId: string,
  options: {
    readonly backoffMs?: number;
    /**
     * Erase only if, under the learner lock, the account is still waiting for deletion and due by
     * this time (the cool-down sweep, I9): a restore that committed after the sweep listed the
     * learner wins, and nothing is erased.
     */
    readonly onlyIfDeletionDueBy?: Date;
  } = {},
): Promise<boolean> {
  const backoffMs = options.backoffMs ?? 100;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(learnerLockStatement(studentId));
        const dueBy = options.onlyIfDeletionDueBy;
        const deleted = await tx
          .delete(users)
          .where(
            and(
              eq(users.id, studentId),
              eq(users.role, "student"),
              ...(dueBy
                ? [eq(users.status, "deletion_pending"), lte(users.deletionScheduledFor, dueBy)]
                : []),
            ),
          )
          .returning({ id: users.id });
        return deleted.length > 0;
      });
    } catch (err) {
      if (!isDeadlock(err) || attempt >= ERASURE_ATTEMPTS) throw err;
      await new Promise((resolve) => setTimeout(resolve, backoffMs * 2 ** (attempt - 1)));
    }
  }
}
