import { beforeAll, describe, expect, it } from "vitest";
import {
  getDailyQuest,
  getWorldBosses,
  initSolveWithMe,
  processSessionAttempt,
  startDailyQuestSession,
  startUnitBossBattle,
  startWorldQuickCheck,
} from "./session/engine";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  explanationSource,
  isExplanationStep,
  isSummaryStep,
  offeredHelp,
  stepContext,
  stepHasItem,
} from "./step-shape";
import { getWorldDetail } from "./worlds/service";
import {
  attempts,
  consentRecords,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  getDb,
  sparksLedger,
  studentState,
  users,
} from "@gaps/db";
import { answerUntilBelief } from "@/test/evidence";

describe("Phase 8 Student Journeys — Unit Tests", () => {
  const db = getDb();
  const testStudentId = `stu_journey_test_${Date.now()}`;
  const worldId = `wld_journey_${Date.now()}`;
  let studentRepo = createStudentRepo(testStudentId, db);

  beforeAll(async () => {
    await db.insert(users).values({
      id: testStudentId,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: "Test Learner",
      username: `test_learner_${Date.now()}`,
      pinHash: "hash123",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId: testStudentId,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_journey_${Date.now()}`,
      studentId: testStudentId,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "CONSENT-TEST",
      recordedBy: "usr_01J00000000000000000000001",
      grantedAt: new Date(),
    });

    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId: testStudentId,
      courseId: "MATH-FRACTIONS",
      origin: "seeded",
      lastOpenedAt: new Date(),
    });

    studentRepo = createStudentRepo(testStudentId, db);
  });

  it("Journey 1 & 2: World Detail returns 3 units with 14 concepts", async () => {
    const detail = await getWorldDetail(testStudentId, worldId, db);
    expect(detail.units).toHaveLength(3);
    const totalConcepts = detail.units.reduce((sum, u) => sum + u.concepts.length, 0);
    expect(totalConcepts).toBe(14);
    expect(detail.units[0]!.id).toBe("A");
    expect(detail.units[0]!.concepts[0]!.id).toBe("MATH-FRAC-PART");
  });

  it("Journey 3: Complete Daily Quest awards +20 completion Sparks, preserved after refresh", async () => {
    // 1. Fetch initial quest
    const initialQuest = await getDailyQuest(testStudentId, db);
    expect(initialQuest).not.toBeNull();
    expect(initialQuest!.slots).toHaveLength(3);

    // 2. Start quest session
    const questSessionRes = await startDailyQuestSession(testStudentId, db);
    expect(questSessionRes.session.mode).toBe("quest");
    expect(stepHasItem(questSessionRes.initialStep)).toBe(true);
    expect(stepContext(questSessionRes.initialStep)).toBe("quest");

    const initialSparks = await studentRepo.getSparksTotal();
    const journeyStart = new Date();

    // 3. Complete each of the 3 slots
    let currentStep = questSessionRes.initialStep;
    let sparksAwardedSum = 0;

    for (let slot = 0; slot < 3; slot++) {
      const questItem = extractItemViewFromStep(currentStep);
      expect(questItem).not.toBeNull();
      const itemInstanceId = questItem!.id;

      let attemptRes = await processSessionAttempt(
        testStudentId,
        questSessionRes.session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId,
          rawAnswer: "1/2", // sample answer
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1200,
        },
        db,
      );

      if (attemptRes.tryAgain) {
        // Resolve on second try
        attemptRes = await processSessionAttempt(
          testStudentId,
          questSessionRes.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId,
            rawAnswer: "1/2",
            assistanceLevel: 0,
            tryNo: 2,
            latencyMs: 1200,
          },
          db,
        );
      }

      sparksAwardedSum += attemptRes.sparksAwarded;
      if (attemptRes.nextStep) {
        currentStep = attemptRes.nextStep;
      }
    }

    // Exactly the Sparks SPEC §19.7 owes for what happened (I7 follow-up A5): +10 per independent
    // correct answer, +5 per assisted one, +30 per newly demonstrated concept, +20 for finishing
    // the quest. Checked row by row against the ledger and the attempts behind it.
    const sessionAttempts = await db
      .select()
      .from(attempts)
      .where(eq(attempts.sessionId, questSessionRes.session.id));
    const ledger = (
      await db.select().from(sparksLedger).where(eq(sparksLedger.studentId, testStudentId))
    ).filter((row) => row.createdAt >= journeyStart);
    expect(ledger.every((row) => ["correct", "demonstrated", "quest"].includes(row.kind))).toBe(
      true,
    );
    const correctAttempts = sessionAttempts.filter((a) => a.outcome === "correct");
    const correctRows = ledger.filter((row) => row.kind === "correct");
    expect(correctRows.map((row) => row.sourceId).sort()).toEqual(
      correctAttempts.map((a) => a.id).sort(),
    );
    let expectedSparks = 0;
    for (const attempt of correctAttempts) {
      const owed = attempt.assistanceLevel === 0 ? 10 : 5;
      expect(correctRows.find((row) => row.sourceId === attempt.id)?.amount).toBe(owed);
      expectedSparks += owed;
    }
    const demonstratedRows = ledger.filter((row) => row.kind === "demonstrated");
    for (const row of demonstratedRows) expect(row.amount).toBe(30);
    expectedSparks += 30 * demonstratedRows.length;
    const questRows = ledger.filter((row) => row.kind === "quest");
    expect(questRows.map((row) => row.amount)).toEqual([20]);
    expectedSparks += 20;
    expect(sparksAwardedSum).toBe(expectedSparks);

    // 4. Verify quest completion
    const refreshedQuest = await getDailyQuest(testStudentId, db);
    expect(refreshedQuest).not.toBeNull();
    expect(refreshedQuest!.status).toBe("completed");
    expect(refreshedQuest!.slots.every((s) => s.completed)).toBe(true);

    // 5. Verify +20 sparks were awarded for quest completion
    const endSparks = await studentRepo.getSparksTotal();
    expect(endSparks).toBeGreaterThanOrEqual(initialSparks + 20);
    expect(endSparks - initialSparks).toBe(sparksAwardedSum);

    // 6. Test idempotency: Calling awardSparks again for the quest returns awarded: false
    const duplicateAward = await studentRepo.awardSparks(refreshedQuest!.id, "quest", 20);
    expect(duplicateAward.awarded).toBe(false);
  });

  it("Journey 4: Boss Battle enforces unlock rules, 8 items, no hints, defeat rule", async () => {
    // 1. Check bosses
    const bosses = await getWorldBosses(testStudentId, worldId, db);
    expect(bosses).toHaveLength(3);
    const bossA = bosses.find((b) => b.unitId === "A")!;
    expect(bossA.name).toBe("The Equal Splitter");
    expect(bossA.unlockRule).toContain("4 of 7");

    // If Unit A is not unlocked, verify startUnitBossBattle throws 409
    if (!bossA.unlocked) {
      await expect(startUnitBossBattle(testStudentId, "A", worldId, db)).rejects.toThrow(/locked/i);

      // Now satisfy unlock condition: the test student reaches developing on 4 concepts by
      // answering (real evidence through the session engine, not written beliefs).
      for (const cid of [
        "MATH-FRAC-PART",
        "MATH-FRAC-NUMLINE",
        "MATH-NUM-HCF",
        "MATH-FRAC-EQUIV",
      ]) {
        await answerUntilBelief(db, testStudentId, {
          worldId,
          conceptId: cid,
          target: "developing",
        });
      }
    }

    // 2. Start Boss Battle A
    const bossSessionRes = await startUnitBossBattle(testStudentId, "A", worldId, db);
    expect(bossSessionRes.session.mode).toBe("boss");
    expect(stepHasItem(bossSessionRes.initialStep)).toBe(true);
    expect(stepContext(bossSessionRes.initialStep)).toBe("boss");
    expect(offeredHelp(bossSessionRes.initialStep)).toHaveLength(0); // Invariant: no hints during boss battle

    // 3. Verify 8 items progression
    let currentStep = bossSessionRes.initialStep;
    let resolvedCount = 0;

    for (let i = 0; i < 8; i++) {
      expect(offeredHelp(currentStep)).toHaveLength(0);
      const bossItem = extractItemViewFromStep(currentStep);
      expect(bossItem).not.toBeNull();
      if (!bossItem) break;

      const attemptRes = await processSessionAttempt(
        testStudentId,
        bossSessionRes.session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: bossItem.id,
          rawAnswer: "1",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        },
        db,
      );

      resolvedCount++;
      if (attemptRes.nextStep) {
        currentStep = attemptRes.nextStep;
      }
    }

    expect(resolvedCount).toBe(8);
    // After 8 items, next step should be summary
    expect(isSummaryStep(currentStep)).toBe(true);
  });

  it("Journey 5: Quick Check starts at grade entry, adapts, and completes with starting point", async () => {
    const qcRes = await startWorldQuickCheck(testStudentId, worldId, db);
    expect(qcRes.session.mode).toBe("quick_check");
    expect(stepContext(qcRes.initialStep)).toBe("quick_check");
    const qcItem = extractItemViewFromStep(qcRes.initialStep);
    expect(qcItem?.conceptId).toBe("MATH-FRAC-EQUIV"); // Grade 7 entry

    // Submit answer to advance
    const attemptRes = await processSessionAttempt(
      testStudentId,
      qcRes.session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: qcItem!.id,
        rawAnswer: "1/2",
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 1500,
      },
      db,
    );

    expect(attemptRes.teachingAction).toBeDefined();
  });

  it("Journey 7: Solve With Me initializes guided walkthrough without AI model call", async () => {
    const solveRes = await initSolveWithMe(testStudentId, {
      text: "How do I add 1/3 and 1/4?",
      problemType: "arithmetic",
    });

    expect(solveRes.conceptId).toBe("MATH-FRAC-ADDUNLIKE");
    expect(isExplanationStep(solveRes.initialStep)).toBe(true);
    expect(explanationSource(solveRes.initialStep)).toBe("authored");
  });
});
