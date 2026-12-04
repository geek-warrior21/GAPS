import { afterAll, describe, expect, it } from "vitest";
import {
  closeSqlClients,
  createAdminRepo,
  eq,
  eraseLearner,
  getDb,
  learningSessions,
  lessonPlans,
  sql,
  users,
  worlds,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "./auth/learner";
import { lockLearner, withLearnerLock } from "./session/learner-lock";

/**
 * Class join follow-up F6: erasing a learner (SPEC §12, S15) while a session and a plan job are
 * writing for them. The Postgres log of the flaky `intel-ai.spec.ts` cleanup showed the cycle:
 * `DELETE FROM users` held the user row and cascaded into a child row a learner writer had
 * locked, while that writer's next insert waited for the user row (FOR KEY SHARE). Production
 * erasure ran the same bare delete.
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const COURSE_ID = "MATH-FRACTIONS";
const db = getDb();
const created: string[] = [];

afterAll(async () => {
  for (const id of created) await db.delete(users).where(eq(users.id, id));
  await closeSqlClients();
});

async function learnerWithSession() {
  const studentId = `stu_${makeUlid(Date.now(), cryptoRng)}`;
  const worldId = `wld_${makeUlid(Date.now(), cryptoRng)}`;
  const sessionId = `ses_${makeUlid(Date.now(), cryptoRng)}`;
  created.push(studentId);
  await db.insert(users).values({
    id: studentId,
    role: "student",
    displayName: "Erasure",
    status: "active",
  });
  await db.insert(worlds).values({ id: worldId, studentId, courseId: COURSE_ID, origin: "typed" });
  await db.insert(learningSessions).values({ id: sessionId, studentId, worldId, mode: "learn" });
  return { studentId, worldId, sessionId };
}

function planRow(studentId: string, worldId: string) {
  return {
    id: `pln_${makeUlid(Date.now(), cryptoRng)}`,
    studentId,
    worldId,
    conceptId: "MATH-FRAC-EQUIV",
    mode: "learn",
    basis: {},
    snapshot: {},
    plan: {},
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A session write as the engine does it: learner lock first, then the session row, then (after a
 * pause that lets erasure start) a plan insert, which needs a key share on the user row.
 */
function sessionWrite(
  client: DbClient,
  ids: { studentId: string; worldId: string; sessionId: string },
) {
  return client.transaction(async (tx) => {
    await lockLearner(tx, ids.studentId);
    await tx
      .update(learningSessions)
      .set({ stepSeq: sql`${learningSessions.stepSeq} + 1` })
      .where(eq(learningSessions.id, ids.sessionId));
    await pause(400);
    await tx.insert(lessonPlans).values(planRow(ids.studentId, ids.worldId));
  });
}

/** A plan job's write as planner.ts now does it (withLearnerLock). */
function planJobWrite(client: DbClient, ids: { studentId: string; worldId: string }) {
  return withLearnerLock(client, ids.studentId, async (tx) => {
    await tx.insert(lessonPlans).values(planRow(ids.studentId, ids.worldId));
  });
}

const sqlCode = (err: unknown): string | undefined => {
  for (let e: unknown = err, d = 0; e && typeof e === "object" && d < 4; d += 1) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
};

// These tests wait on purpose (pauses that let erasure start, and Postgres's 1 s deadlock
// detection), so they get more than the default 5 s when the full suite loads the machine.
describe("F6: erasure lock order", { timeout: 20_000 }, () => {
  it("the old bare delete deadlocks with a session write (the hazard this fixes)", async () => {
    const ids = await learnerWithSession();
    const writer = sessionWrite(db, ids);
    await pause(100);
    const bareDelete = db.delete(users).where(eq(users.id, ids.studentId));
    const results = await Promise.allSettled([writer, bareDelete]);
    const codes = results.map((r) => (r.status === "rejected" ? sqlCode(r.reason) : "ok"));
    expect(codes).toContain("40P01");
  });

  it("erasing a learner while a session and a plan job write: no deadlock, nothing left", async () => {
    const ids = await learnerWithSession();
    const session = sessionWrite(db, ids);
    await pause(100);
    const plan = planJobWrite(db, ids);
    const erasure = createAdminRepo(STAFF_ID, db).deleteStudentHard(ids.studentId);
    const results = await Promise.allSettled([session, plan, erasure]);
    expect(results.map((r) => (r.status === "rejected" ? sqlCode(r.reason) : "ok"))).toEqual([
      "ok",
      "ok",
      "ok",
    ]);
    expect((results[2] as PromiseFulfilledResult<boolean>).value).toBe(true);
    // The writes landed before the erasure and were removed with the learner.
    expect(await db.select().from(users).where(eq(users.id, ids.studentId))).toHaveLength(0);
    expect(
      await db.select().from(lessonPlans).where(eq(lessonPlans.studentId, ids.studentId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(learningSessions).where(eq(learningSessions.id, ids.sessionId)),
    ).toHaveLength(0);
  });

  it("retries a detected deadlock and then gives up after 3 tries", async () => {
    const ids = await learnerWithSession();
    let calls = 0;
    const deadlocking = {
      transaction: async () => {
        calls += 1;
        throw Object.assign(new Error("deadlock detected"), { code: "40P01" });
      },
    } as unknown as DbClient;
    await expect(eraseLearner(deadlocking, ids.studentId, { backoffMs: 1 })).rejects.toThrow(
      "deadlock detected",
    );
    expect(calls).toBe(3);
    // A client whose first try deadlocks succeeds on the second.
    let flaky = 0;
    const once = {
      transaction: async (fn: (tx: DbClient) => Promise<boolean>) => {
        flaky += 1;
        if (flaky === 1) throw Object.assign(new Error("x"), { cause: { code: "40P01" } });
        return db.transaction(fn);
      },
    } as unknown as DbClient;
    expect(await eraseLearner(once, ids.studentId, { backoffMs: 1 })).toBe(true);
    expect(flaky).toBe(2);
  });

  it("uses the same advisory lock as learner writers", async () => {
    const ids = await learnerWithSession();
    let erased = false;
    let erasure: Promise<void> = Promise.resolve();
    await withLearnerLock(db, ids.studentId, async () => {
      erasure = eraseLearner(db, ids.studentId).then((v) => {
        erased = v;
      });
      await pause(300);
      // Still waiting for the learner lock this transaction holds.
      expect(erased).toBe(false);
    });
    await erasure;
    expect(erased).toBe(true);
  });
});
