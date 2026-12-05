/**
 * One-off backfill for the pending-try rule (Session 6): folds every pending try in an ended session
 * into its learner's beliefs and practice status, the way the session end now does live.
 *
 *   pnpm settle:pending            report only (dry run)
 *   pnpm settle:pending --apply    apply, then re-run the replay audit for each changed learner
 *
 * Prints counts only: no learner ids, no answers.
 */
import {
  and,
  asc,
  attempts,
  closeSqlClients,
  conceptBeliefs,
  eq,
  getDb,
  inArray,
  isPendingTry,
  learningSessions,
  loadRootEnv,
  not,
  practiceStatus,
  verifyStudentReplay,
} from "../packages/db/src/index";
import { settlePendingTries } from "../apps/web/server/session/pending-tries";

loadRootEnv();
const apply = process.argv.includes("--apply");
const db = getDb();

async function snapshot(studentId: string): Promise<string> {
  const b = await db
    .select({
      c: conceptBeliefs.conceptId,
      s: conceptBeliefs.status,
      e: conceptBeliefs.estimate,
      n: conceptBeliefs.independentN,
    })
    .from(conceptBeliefs)
    .where(eq(conceptBeliefs.studentId, studentId))
    .orderBy(asc(conceptBeliefs.conceptId));
  const p = await db
    .select({ c: practiceStatus.conceptId, s: practiceStatus.status, v: practiceStatus.version })
    .from(practiceStatus)
    .where(eq(practiceStatus.studentId, studentId))
    .orderBy(asc(practiceStatus.conceptId));
  return JSON.stringify([b, p]);
}

async function main(): Promise<void> {
  const ended = await db
    .select({ id: learningSessions.id, studentId: learningSessions.studentId })
    .from(learningSessions)
    .where(not(eq(learningSessions.status, "active")));
  const sessionsByStudent = new Map<string, string[]>();
  for (const s of ended) {
    const list = sessionsByStudent.get(s.studentId) ?? [];
    list.push(s.id);
    sessionsByStudent.set(s.studentId, list);
  }

  let learnersWithPending = 0;
  let pendingTries = 0;
  let learnersChanged = 0;
  let mismatchesBefore = 0;
  let mismatchesAfter = 0;
  for (const [studentId, sessionIds] of sessionsByStudent) {
    const rows = await db
      .select({
        itemInstanceId: attempts.itemInstanceId,
        outcome: attempts.outcome,
        tryNo: attempts.tryNo,
        mode: attempts.mode,
      })
      .from(attempts)
      .where(and(eq(attempts.studentId, studentId), inArray(attempts.sessionId, sessionIds)))
      .orderBy(asc(attempts.createdAt), asc(attempts.id));
    const later = new Set<string>();
    let pending = 0;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const a = rows[i]!;
      if (isPendingTry(a, later.has(a.itemInstanceId))) pending += 1;
      later.add(a.itemInstanceId);
    }
    if (pending === 0) continue;
    learnersWithPending += 1;
    pendingTries += pending;
    if ((await verifyStudentReplay(studentId, db)).mismatches.length > 0) mismatchesBefore += 1;
    if (!apply) continue;
    const before = await snapshot(studentId);
    await db.transaction(async (tx) => {
      await settlePendingTries(tx as unknown as typeof db, studentId, sessionIds);
    });
    if ((await snapshot(studentId)) !== before) learnersChanged += 1;
    if ((await verifyStudentReplay(studentId, db)).mismatches.length > 0) mismatchesAfter += 1;
  }

  process.stdout.write(
    `${apply ? "applied" : "dry run"}: ${sessionsByStudent.size} learners with ended sessions; ` +
      `${learnersWithPending} with pending tries (${pendingTries} tries); ` +
      `replay mismatches before ${mismatchesBefore}` +
      (apply
        ? `; learners changed ${learnersChanged}; replay mismatches after ${mismatchesAfter}`
        : "") +
      "\n",
  );
}

main()
  .catch((err: unknown) => {
    process.stderr.write(
      `settle-pending-tries failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(() => closeSqlClients());
