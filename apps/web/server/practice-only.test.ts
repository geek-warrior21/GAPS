import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  and,
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  getDb,
  getItemInstance,
  jobs,
  studentState,
  users,
} from "@gaps/db";
import type { ConceptId } from "@gaps/domain";
import { correctAnswerText } from "@/test/evidence";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  deserializeAnswerSpec,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import { conceptItemSupply } from "./worlds/item-supply";
import { listMyWorlds } from "./worlds/service";

/**
 * Session 8: a concept with fewer distinct E1 items than "demonstrated" needs never traps a
 * learner. SCI-ELEC-CONDUCTORS has one item (its lesson check).
 */
const THIN = "SCI-ELEC-CONDUCTORS" as ConceptId;
const COURSE = "SCI-ELECTRICITY";
const AUTHOR_KEY = `author_concept:${THIN}`;

describe("practice-only concepts", () => {
  const db = getDb();
  const tag = `${Date.now()}`;
  const studentId = `stu_thin_${tag}`;
  const worldId = `wld_thin_${tag}`;

  beforeAll(async () => {
    // Exactly one job across the sessions below: start from none for this concept.
    await db.delete(jobs).where(eq(jobs.dedupeKey, AUTHOR_KEY));
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: "Thin concept learner",
      username: `thin_${tag}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId, stateVersion: 1, sparksTotal: 0 });
    await db.insert(consentRecords).values({
      id: `con_thin_${tag}`,
      studentId,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "THIN-TEST",
      recordedBy: "usr_01J00000000000000000000001",
      grantedAt: new Date(),
    });
    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId,
      courseId: COURSE,
      origin: "seeded",
      lastOpenedAt: new Date(),
    });
  });

  afterAll(async () => {
    await closeSqlClients();
  });

  it("a learner focused on SCI-ELEC-CONDUCTORS moves on after its one item, and one author job is queued across sessions", async () => {
    const supply = await conceptItemSupply(db, THIN);
    expect(supply).toMatchObject({ source: "lesson", servableItems: 1, demonstrable: false });

    // Focused on the thin concept: its one item, answered, ends the session (no loop).
    const first = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: THIN, budgetS: 900 },
      db,
    );
    const view = extractItemViewFromStep(first.initialStep)!;
    const instance = await getItemInstance(db, view.id);
    expect(instance!.conceptId).toBe(THIN);
    const res = await processSessionAttempt(
      studentId,
      first.session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: view.id,
        rawAnswer: correctAnswerText(deserializeAnswerSpec(instance!.answer)),
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 3000,
      },
      db,
    );
    expect(res.sessionCompleted).toBe(true);

    // It is never the focus again: not the world's next step, not a new session's focus.
    const world = (await listMyWorlds(studentId, db)).worlds.find((w) => w.id === worldId)!;
    expect(world.next?.conceptId).toBeDefined();
    expect(world.next?.conceptId).not.toBe(THIN);
    for (let i = 0; i < 3; i++) {
      const next = await startLearningSession(
        studentId,
        { mode: "learn", worldId, budgetS: 900 },
        db,
      );
      expect(next.session.focusConceptId).not.toBe(THIN);
    }
    // The learner may still choose it; that queues nothing new.
    await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: THIN, budgetS: 900 },
      db,
    );

    const queued = await db
      .select({ id: jobs.id, kind: jobs.kind, payload: jobs.payload })
      .from(jobs)
      .where(and(eq(jobs.dedupeKey, AUTHOR_KEY)));
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ kind: "author_concept", payload: { conceptId: THIN } });
  });
});
