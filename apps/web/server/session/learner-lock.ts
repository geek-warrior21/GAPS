import { sql, type DbClient } from "@gaps/db";

/**
 * Minimal transaction surface needed for the learner lock (a Drizzle transaction or client).
 */
interface SqlExecutor {
  execute(query: ReturnType<typeof sql>): Promise<unknown>;
}

/**
 * Per-learner write serialisation (SPEC §19.8, I7 rev 2 Part 0.3).
 *
 * Beliefs, Sparks and `student_state` are per learner, while a learner can have several
 * sessions open in different worlds. Every transaction that writes learner state therefore
 * takes this transaction-scoped advisory lock on the student id FIRST, before any per-session
 * lock, so two sessions of the same learner never interleave and the lock order can never
 * invert (no deadlocks). The lock is released automatically at commit or rollback.
 */
export async function lockLearner(tx: SqlExecutor, studentId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('student'), hashtext(${studentId}))`);
}

/**
 * Takes the learner lock (if not already held in this transaction; advisory locks are
 * re-entrant) and increments `student_state.state_version`, returning the new version.
 * Call once per transaction that records new evidence or changes beliefs.
 */
export async function bumpLearnerStateVersion(tx: SqlExecutor, studentId: string): Promise<number> {
  await lockLearner(tx, studentId);
  const rows = (await tx.execute(sql`
    INSERT INTO student_state (student_id, state_version)
    VALUES (${studentId}, 1)
    ON CONFLICT (student_id) DO UPDATE SET state_version = student_state.state_version + 1
    RETURNING state_version
  `)) as unknown as Array<{ state_version: number }>;
  const version = rows[0]?.state_version;
  if (typeof version !== "number") {
    throw new Error("Failed to increment student_state.state_version");
  }
  return version;
}

/**
 * Runs `fn` in one transaction that holds the learner lock from the start. Nested calls (a start
 * that delegates to another start) become savepoints and re-take the same re-entrant lock.
 */
export async function withLearnerLock<T>(
  db: DbClient,
  studentId: string,
  fn: (tx: DbClient) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await lockLearner(tx, studentId);
    return fn(tx as unknown as DbClient);
  });
}
