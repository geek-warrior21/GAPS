import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  attempts,
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  findOrCreateItemInstance,
  getDb,
  getItemInstance,
  learningSessions,
  seedDatabase,
  studentState,
  syncContent,
  users,
  verifyStudentReplay,
  worlds,
} from "@gaps/db";
import { TEMPLATES, generateItem } from "@gaps/content";
import { format, type AnswerSpec, type ConceptId } from "@gaps/domain";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  generateDomainId,
  processSessionAttempt,
  requestSessionHelp,
  serializeForDb,
  startLearningSession,
  startWorldQuickCheck,
} from "./session/engine";
import type { StepDto } from "@gaps/contracts";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { replayStudentConceptsTx } from "./intel/promotion";
import { abandonIdleSessions, resolveSessionIdleTimeoutMs } from "./session/pending-tries";

const IDLE_MS = resolveSessionIdleTimeoutMs({});

function formatCorrectAnswer(answerSpec: AnswerSpec): string {
  switch (answerSpec.kind) {
    case "rational":
      return format(answerSpec.value, answerSpec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return answerSpec.value.toString();
    case "decimal": {
      const whole = answerSpec.value.n / answerSpec.value.d;
      const rem = answerSpec.value.n % answerSpec.value.d;
      if (rem === 0n) return whole.toString();
      const dec = Number(answerSpec.value.n) / Number(answerSpec.value.d);
      return String(dec);
    }
    case "comparison":
    case "choice":
      return answerSpec.value;
    case "order":
      return answerSpec.value.map((r) => format(r, "improper")).join(", ");
  }
}

describe("Batch 2 Regressions: Learning-Evidence Integrity (R1–R4)", () => {
  const db = getDb();
  const createdStudentIds: string[] = [];
  const worldByStudent = new Map<string, string>();
  let seq = 0;

  async function createFreshStudent(label: string): Promise<string> {
    seq += 1;
    const id = `stu_ev_${label}_${Date.now()}_${seq}`;
    const worldId = `wld_ev_${label}_${Date.now()}_${seq}`;
    createdStudentIds.push(id);
    worldByStudent.set(id, worldId);

    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Evidence ${label}`,
      username: `ev_${label}_${Date.now()}_${seq}`,
      pinHash: "hash",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId: id,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_ev_${label}_${Date.now()}_${seq}`,
      studentId: id,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "EV-TEST",
      recordedBy: "usr_01J00000000000000000000001",
      grantedAt: new Date(),
    });

    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId: id,
      courseId: "MATH-FRACTIONS",
      origin: "seeded",
      lastOpenedAt: new Date(),
    });

    return id;
  }

  async function createItemFromTemplate(conceptId: ConceptId, templateIndex: number, seed: number) {
    const tpls = TEMPLATES.filter((t) => t.conceptId === conceptId);
    const tpl = tpls[templateIndex]!;
    const gen = generateItem(tpl, seed);
    const instance = await findOrCreateItemInstance(db, {
      id: generateDomainId("itemInstance"),
      templateId: tpl.id,
      templateVersion: tpl.version,
      seed,
      conceptId,
      prompt: serializeForDb(gen.prompt) as Record<string, unknown>,
      visual: gen.visual ? (serializeForDb(gen.visual) as Record<string, unknown>) : undefined,
      answer: serializeForDb(gen.answer) as Record<string, unknown>,
      misconceptionAnswers: gen.misconceptions
        ? (serializeForDb(gen.misconceptions) as Record<string, unknown>)
        : undefined,
      hints: serializeForDb(gen.hints) as Record<string, unknown>[],
      workedExample: serializeForDb(gen.workedExample) as Record<string, unknown>,
    });
    return {
      instance,
      correctRaw: formatCorrectAnswer(gen.answer),
    };
  }

  /**
   * Reaches verified "demonstrated" on MATH-FRAC-PART through independent correct practice answers
   * (the adaptive-lesson flow this used before I7 is deleted; the invariants under test only need
   * a verified demonstrated belief).
   */
  async function demonstrateViaPractice(studentId: string): Promise<void> {
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    const repo = createStudentRepo(studentId, db);
    let step: StepDto = initialStep;
    for (let i = 0; i < 8; i++) {
      const { res } = await answerCurrentItemCorrectly(
        studentId,
        session.id,
        step,
        crypto.randomUUID(),
      );
      if ((await repo.getConceptBelief("MATH-FRAC-PART"))?.status === "demonstrated") return;
      if (!res.nextStep) break;
      step = res.nextStep;
    }
    expect((await repo.getConceptBelief("MATH-FRAC-PART"))?.status).toBe("demonstrated");
  }

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);
  });

  afterAll(async () => {
    for (const id of createdStudentIds) {
      await db.delete(users).where(eq(users.id, id));
    }
    await closeSqlClients();
  });

  async function answerCurrentItemCorrectly(
    studentId: string,
    sessionId: string,
    startStep: StepDto,
    clientAttemptId: string,
  ) {
    let step = startStep;
    let itemView = extractItemViewFromStep(step);
    let guard = 0;
    while (!itemView && guard < 4) {
      guard += 1;
      const adv = await advanceLearningSessionStep(studentId, sessionId, db);
      step = adv.step;
      itemView = extractItemViewFromStep(step);
    }
    expect(itemView).not.toBeNull();
    if (!itemView) throw new Error("Expected item step");

    const loaded = await getItemInstance(db, itemView.id);
    expect(loaded).not.toBeNull();
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(loaded!.answer));
    const res = await processSessionAttempt(
      studentId,
      sessionId,
      {
        clientAttemptId,
        itemInstanceId: itemView.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 500,
      },
      db,
    );
    return { res, itemId: itemView.id };
  }

  it("R1: Two correct practice answers on heuristic concepts never record misconceptionId or set needs_support", async () => {
    const studentId = await createFreshStudent("r1");
    const conceptsToCheck: ConceptId[] = [
      "MATH-FRAC-PART",
      "MATH-FRAC-NUMLINE",
      "MATH-FRAC-COMPARE",
      "MATH-FRAC-DEC",
    ];

    let attemptCounter = 0;
    for (const conceptId of conceptsToCheck) {
      const { session, initialStep } = await startLearningSession(
        studentId,
        {
          mode: "learn",
          worldId: worldByStudent.get(studentId)!,
          focusConceptId: conceptId,
          budgetS: 900,
        },
        db,
      );

      let step = initialStep;
      for (let i = 0; i < 2; i++) {
        attemptCounter += 1;
        const { res } = await answerCurrentItemCorrectly(
          studentId,
          session.id,
          step,
          `11111111-1111-4111-8111-${String(attemptCounter).padStart(12, "0")}`,
        );
        expect(res.outcome).toBe("correct");
        expect(res.belief?.status).toBe("developing");
        expect(res.belief?.activeMisconceptionIds).toEqual([]);
        if (res.nextStep) step = res.nextStep;
      }

      const repo = createStudentRepo(studentId, db);
      const conceptAttempts = (await repo.getAllAttempts()).filter(
        (a) => a.conceptId === conceptId,
      );
      expect(conceptAttempts.every((a) => a.misconceptionId === null)).toBe(true);
    }

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.ok).toBe(true);
  });

  it("R2: Practice reaches demonstrated across 2 templates, and practice after mastery preserves demonstrated without re-awarding Sparks", async () => {
    // Part A: Pure practice reaches demonstrated on served items across >= 2 templates
    const studentA = await createFreshStudent("r2_practice");
    const { session: sA, initialStep: sAStep } = await startLearningSession(
      studentA,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentA)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );

    let lastStatus = "";
    let masterySparks = 0;
    let stepA = sAStep;
    const seenTemplates = new Set<string>();
    let nA = 0;
    while (lastStatus !== "demonstrated" && nA < 6) {
      nA += 1;
      const { res, itemId } = await answerCurrentItemCorrectly(
        studentA,
        sA.id,
        stepA,
        `22222222-2222-4222-8222-${String(nA).padStart(12, "0")}`,
      );
      expect(res.outcome).toBe("correct");
      const loaded = await getItemInstance(db, itemId);
      if (loaded) seenTemplates.add(loaded.templateId);
      lastStatus = res.belief?.status ?? "";
      masterySparks += res.sparksAwarded;
      if (res.nextStep) stepA = res.nextStep;
    }

    expect(lastStatus).toBe("demonstrated");
    expect(seenTemplates.size).toBeGreaterThanOrEqual(2);
    // SPEC §19.7: nA * (+10 independent correct) + 30 demonstrated
    expect(masterySparks).toBe(nA * 10 + 30);
    expect((await verifyStudentReplay(studentA, db)).ok).toBe(true);

    // Part B: Demonstrate through practice, then answer 1 more correct practice item -> stays demonstrated, no demotion, no re-awarded +20 Sparks
    const studentB = await createFreshStudent("r2_transition");
    await demonstrateViaPractice(studentB);

    const repoB = createStudentRepo(studentB, db);
    const beliefAfterLesson = await repoB.getConceptBelief("MATH-FRAC-PART");
    expect(beliefAfterLesson?.status).toBe("demonstrated");
    const sparksBeforePractice = await repoB.getSparksTotal();

    const { session: sB, initialStep: sBStep } = await startLearningSession(
      studentB,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentB)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    const { res: pracRes } = await answerCurrentItemCorrectly(
      studentB,
      sB.id,
      sBStep,
      "22222222-2222-4222-8222-000000000099",
    );

    expect(pracRes.outcome).toBe("correct");
    expect(pracRes.belief?.status).toBe("demonstrated");
    // Only +10 independent-correct Sparks (SPEC §19.7), NOT +30 re-demonstration
    expect(pracRes.sparksAwarded).toBe(10);
    expect(await repoB.getSparksTotal()).toBe(sparksBeforePractice + 10);
    expect((await verifyStudentReplay(studentB, db)).ok).toBe(true);
  });

  it("R3: Diagnostic completion updates recommended start without overwriting verified progress", async () => {
    const studentId = await createFreshStudent("r3_diag");

    // 1. Establish verified demonstrated mastery on MATH-FRAC-PART via practice
    await demonstrateViaPractice(studentId);

    // 2. Establish developing progress on MATH-FRAC-EQUIV via practice
    const { session: equivSession, initialStep: equivStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-EQUIV",
        budgetS: 900,
      },
      db,
    );
    await answerCurrentItemCorrectly(
      studentId,
      equivSession.id,
      equivStep,
      "33333333-3333-4333-8333-000000000001",
    );

    const repo = createStudentRepo(studentId, db);
    const beforePart = await repo.getConceptBelief("MATH-FRAC-PART");
    const beforeEquiv = await repo.getConceptBelief("MATH-FRAC-EQUIV");
    expect(beforePart?.status).toBe("demonstrated");
    expect(beforeEquiv?.status).toBe("developing");

    // 3. Complete a full diagnostic session (intentionally missing questions)
    const { session: diagSession, initialStep } = await startLearningSession(
      studentId,
      { mode: "diagnostic", budgetS: 900 },
      db,
    );

    let step = initialStep;
    let done = false;
    let n = 0;
    while (!done && n < 10) {
      n += 1;
      const diagItem = extractItemViewFromStep(step);
      expect(diagItem).not.toBeNull();
      const itemId = diagItem!.id;
      const res = await processSessionAttempt(
        studentId,
        diagSession.id,
        {
          clientAttemptId: `33333333-3333-4333-8333-${String(10 + n).padStart(12, "0")}`,
          itemInstanceId: itemId,
          rawAnswer: "999/999",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 400,
        },
        db,
      );
      done = res.sessionCompleted;
      if (res.nextStep) step = res.nextStep;
    }
    expect(done).toBe(true);

    // 4. Verified beliefs must be completely preserved (never overwritten outside beliefReducer)
    const afterPart = await repo.getConceptBelief("MATH-FRAC-PART");
    const afterEquiv = await repo.getConceptBelief("MATH-FRAC-EQUIV");
    expect(afterPart?.status).toBe("demonstrated");
    expect(afterPart?.demonstratedAt?.toISOString()).toBe(
      beforePart?.demonstratedAt?.toISOString(),
    );
    expect(afterEquiv?.status).toBe("developing");

    // Recommended focus concept is updated in the student's Fractions world
    const studentWorlds = await db.select().from(worlds).where(eq(worlds.studentId, studentId));
    expect(studentWorlds[0]?.focusConceptId).toBeTruthy();

    // Authoritative replay verification still matches 100%
    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.ok).toBe(true);
    expect(replay.mismatches).toEqual([]);
  });

  it("R4: Boss and diagnostic attempts never gain mastery eligibility through later practice replay", async () => {
    const studentId = await createFreshStudent("r4_ineligible");
    const repo = createStudentRepo(studentId, db);

    // Create synthetic boss & diagnostic sessions and record 2 correct independent attempts
    // on MATH-FRAC-PART across 2 templates (1 boss, 1 diagnostic).
    const bossSessionId = generateDomainId("session");
    await repo.createSession({
      id: bossSessionId,
      mode: "boss",
      focusConceptId: "MATH-FRAC-PART",
      status: "completed",
      budgetS: 900,
      stepSeq: 1,
      counters: {},
      plan: {},
    });
    const diagSessionId = generateDomainId("session");
    await repo.createSession({
      id: diagSessionId,
      mode: "diagnostic",
      focusConceptId: "MATH-FRAC-PART",
      status: "completed",
      budgetS: 900,
      stepSeq: 1,
      counters: {},
      plan: {},
    });

    const item1 = await createItemFromTemplate("MATH-FRAC-PART", 0, 401);
    const item2 = await createItemFromTemplate("MATH-FRAC-PART", 1, 402);

    await repo.recordAttempt({
      id: generateDomainId("attempt"),
      sessionId: bossSessionId,
      clientAttemptId: "44444444-4444-4444-8444-000000000001",
      stepSeq: 1,
      itemInstanceId: item1.instance.id,
      conceptId: "MATH-FRAC-PART",
      rawAnswer: item1.correctRaw,
      parsed: {},
      outcome: "correct",
      misconceptionId: null,
      assistanceLevel: 0,
      tryNo: 1,
      isReview: false,
      evidenceGrade: "E1",
      mode: "boss",
      verifierVersion: "verify-1.0",
      latencyMs: 500,
    });

    await repo.recordAttempt({
      id: generateDomainId("attempt"),
      sessionId: diagSessionId,
      clientAttemptId: "44444444-4444-4444-8444-000000000002",
      stepSeq: 1,
      itemInstanceId: item2.instance.id,
      conceptId: "MATH-FRAC-PART",
      rawAnswer: item2.correctRaw,
      parsed: {},
      outcome: "correct",
      misconceptionId: null,
      assistanceLevel: 0,
      tryNo: 1,
      isReview: false,
      evidenceGrade: "E1",
      mode: "diagnostic",
      verifierVersion: "verify-1.0",
      latencyMs: 500,
    });

    // Now submit 1 correct independent practice attempt on the served item ->
    // If boss & diagnostic leaked into replay, 3/3 across 2 templates would wrongly set "demonstrated"!
    const { session: learnSession, initialStep: learnStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    const { res: learnRes, itemId: learnItemId } = await answerCurrentItemCorrectly(
      studentId,
      learnSession.id,
      learnStep,
      "44444444-4444-4444-8444-000000000003",
    );

    expect(learnRes.outcome).toBe("correct");
    expect(learnRes.belief?.status).toBe("developing");

    const beliefAfterPractice = await repo.getConceptBelief("MATH-FRAC-PART");
    expect(beliefAfterPractice?.status).toBe("developing");
    expect(beliefAfterPractice?.independentN).toBe(1);

    // Check raw attempts row count vs replay verification
    const rawAttempts = await db.select().from(attempts).where(eq(attempts.studentId, studentId));
    expect(rawAttempts).toHaveLength(3); // boss + diagnostic + one practice attempt

    // Sanity check itemInstance deserialization for at least one recorded item
    const loadedItem = await getItemInstance(db, learnItemId);
    expect(loadedItem).not.toBeNull();
    expect(deserializeAnswerSpec(loadedItem!.answer)).toBeDefined();

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.ok).toBe(true);
    expect(replay.mismatches).toEqual([]);
  });
  it("Replay parity: a learner who answers wrong once and leaves has a stored belief equal to a fresh replay (the open try is pending on both sides)", async () => {
    const studentId = await createFreshStudent("parity");
    const repo = createStudentRepo(studentId, db);
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    let step: StepDto = initialStep;
    let itemView = extractItemViewFromStep(step);
    for (let i = 0; !itemView && i < 4; i++) {
      step = (await advanceLearningSessionStep(studentId, session.id, db)).step;
      itemView = extractItemViewFromStep(step);
    }
    if (!itemView) throw new Error("Expected item step");
    const loaded = await getItemInstance(db, itemView.id);
    const spec = deserializeAnswerSpec(loaded!.answer);
    // A parseable answer that is not the key.
    const wrongRaw =
      spec.kind === "choice"
        ? spec.options.find((o) => o.id !== spec.value)!.id
        : spec.kind === "comparison"
          ? spec.value === "<"
            ? ">"
            : "<"
          : "999/1000";

    const res = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: "55555555-5555-4555-8555-000000000001",
        itemInstanceId: itemView.id,
        rawAnswer: wrongRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 4000,
      },
      db,
    );
    expect(res.outcome).toBe("incorrect");
    expect(res.tryAgain).toBe(true);
    // The learner leaves here: no second try. The miss is pending (its item never resolved), so
    // it changes no stored belief (R19), and the replay leaves it out the same way.

    const stored = await repo.getConceptBelief("MATH-FRAC-PART");
    expect(stored).toBeNull();
    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });
  // Session 6, the one pending-try rule: a pending try counts once its session ends.
  async function answerWrongOnceAndLeave(label: string, clientAttemptId: string) {
    const studentId = await createFreshStudent(label);
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    let step: StepDto = initialStep;
    let itemView = extractItemViewFromStep(step);
    for (let i = 0; !itemView && i < 4; i++) {
      step = (await advanceLearningSessionStep(studentId, session.id, db)).step;
      itemView = extractItemViewFromStep(step);
    }
    if (!itemView) throw new Error("Expected item step");
    const loaded = await getItemInstance(db, itemView.id);
    const spec = deserializeAnswerSpec(loaded!.answer);
    const wrongRaw =
      spec.kind === "choice"
        ? spec.options.find((o) => o.id !== spec.value)!.id
        : spec.kind === "comparison"
          ? spec.value === "<"
            ? ">"
            : "<"
          : "999/1000";
    const res = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId,
        itemInstanceId: itemView.id,
        rawAnswer: wrongRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 4000,
      },
      db,
    );
    expect(res.outcome).toBe("incorrect");
    expect(res.tryAgain).toBe(true);
    // While the session is live, R19 holds: no belief change mid-item.
    expect(await createStudentRepo(studentId, db).getConceptBelief("MATH-FRAC-PART")).toBeNull();
    expect((await verifyStudentReplay(studentId, db)).mismatches).toEqual([]);
    return { studentId, sessionId: session.id };
  }

  async function expectMissCountedAndStable(studentId: string) {
    const repo = createStudentRepo(studentId, db);
    const stored = await repo.getConceptBelief("MATH-FRAC-PART");
    // The miss is evidence now: one independent attempt, none correct.
    expect(stored).not.toBeNull();
    expect(stored!.independentN).toBe(1);
    expect(stored!.independentCorrectN).toBe(0);
    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);

    // A regrade gives the same result.
    await db.transaction(async (tx) => {
      await replayStudentConceptsTx(tx, [{ studentId, conceptId: "MATH-FRAC-PART" }]);
    });
    const regraded = await repo.getConceptBelief("MATH-FRAC-PART");
    expect(regraded!.status).toBe(stored!.status);
    expect(regraded!.estimate).toBe(stored!.estimate);
    expect(regraded!.independentN).toBe(stored!.independentN);
    expect(regraded!.independentCorrectN).toBe(stored!.independentCorrectN);
    expect((await verifyStudentReplay(studentId, db)).mismatches).toEqual([]);
  }

  it("Pending tries resolve at session end: a miss left open counts once the session is abandoned, and a regrade agrees", async () => {
    const { studentId } = await answerWrongOnceAndLeave(
      "pending-abandon",
      "55555555-5555-4555-8555-000000000002",
    );
    // Starting another session abandons the first one.
    await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    await expectMissCountedAndStable(studentId);
  });

  it("Pending tries resolve at session end: the idle timeout ends the session and the miss counts", async () => {
    const { studentId, sessionId } = await answerWrongOnceAndLeave(
      "pending-timeout",
      "55555555-5555-4555-8555-000000000003",
    );
    const later = new Date(Date.now() + IDLE_MS + 60_000);
    expect(await abandonIdleSessions(db, later, IDLE_MS, { studentId })).toBe(1);
    const [row] = await db
      .select({ status: learningSessions.status })
      .from(learningSessions)
      .where(eq(learningSessions.id, sessionId));
    expect(row!.status).toBe("abandoned");
    await expectMissCountedAndStable(studentId);
  });
  it("One open session: a miss left open, then a new session 10 minutes later starts from a belief that counts the miss and equals a fresh replay; the old tab cannot continue", async () => {
    const { studentId, sessionId } = await answerWrongOnceAndLeave(
      "one-open",
      "55555555-5555-4555-8555-000000000004",
    );
    // The learner comes back 10 minutes later (well inside the idle timeout).
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000);
    await db
      .update(attempts)
      .set({ createdAt: tenMinutesAgo })
      .where(eq(attempts.sessionId, sessionId));
    await db
      .update(learningSessions)
      .set({ startedAt: new Date(tenMinutesAgo.getTime() - 60_000) })
      .where(eq(learningSessions.id, sessionId));

    const next = await startWorldQuickCheck(studentId, worldByStudent.get(studentId)!, db);
    // Starting the new session ended the open one first, so the new session reads the settled belief.
    const sessions = await db
      .select({ id: learningSessions.id, status: learningSessions.status })
      .from(learningSessions)
      .where(eq(learningSessions.studentId, studentId));
    expect(sessions.filter((x) => x.status === "active").map((x) => x.id)).toEqual([
      next.session.id,
    ]);
    expect(sessions.find((x) => x.id === sessionId)!.status).toBe("abandoned");
    const belief = await createStudentRepo(studentId, db).getConceptBelief("MATH-FRAC-PART");
    expect(belief!.independentN).toBe(1);
    expect(belief!.independentCorrectN).toBe(0);
    expect((await verifyStudentReplay(studentId, db)).mismatches).toEqual([]);

    // The old tab: answer, help and continue all get SESSION_INACTIVE, and nothing is recorded.
    const before = await createStudentRepo(studentId, db).getAttemptsForSession(sessionId);
    await expect(
      requestSessionHelp(studentId, sessionId, { kind: "hint" }, db),
    ).rejects.toMatchObject({ statusCode: 400, code: "SESSION_INACTIVE" });
    await expect(advanceLearningSessionStep(studentId, sessionId, db)).rejects.toMatchObject({
      statusCode: 400,
      code: "SESSION_INACTIVE",
    });
    expect(await createStudentRepo(studentId, db).getAttemptsForSession(sessionId)).toHaveLength(
      before.length,
    );
  });
});
