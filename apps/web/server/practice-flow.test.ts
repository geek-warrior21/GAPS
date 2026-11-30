import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  and,
  attempts,
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  findOrCreateItemInstance,
  getDb,
  getItemInstance,
  seedDatabase,
  studentState,
  syncContent,
  users,
  verifyStudentReplay,
} from "@gaps/db";
import { TEMPLATES, generateItem } from "@gaps/content";
import { format, type AnswerSpec } from "@gaps/domain";
import type { StepDto, VisualSpecDto } from "@gaps/contracts";
import { isEditableKeyboardTarget } from "@/components/math/AnswerPad";
import { VisualViewer } from "@/components/visuals/VisualViewer";
import {
  EngineError,
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  generateDomainId,
  processSessionAttempt,
  requestSessionHelp,
  serializeForDb,
  startLearningSession,
} from "./session/engine";
import { handleTutorTurn } from "./tutor/service";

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
      return String(Number(answerSpec.value.n) / Number(answerSpec.value.d));
    }
    case "comparison":
    case "choice":
      return answerSpec.value;
    case "order":
      return answerSpec.value.map((r) => format(r, "improper")).join(", ");
  }
}

function formatIncorrectAnswer(answerSpec: AnswerSpec): string {
  switch (answerSpec.kind) {
    case "rational":
      return `${answerSpec.value.n + 7n}/${answerSpec.value.d + 3n}`;
    case "integer":
      return (answerSpec.value + 99n).toString();
    case "decimal":
      return "999.9";
    case "comparison":
      return answerSpec.value === "<" ? ">" : "<";
    case "choice":
      return answerSpec.value === "a" ? "b" : "a";
    case "order":
      return "9/1, 8/1, 7/1";
  }
}

describe("Practice Flow Regressions (R16, R18–R20, R22)", () => {
  const db = getDb();
  const createdStudentIds: string[] = [];
  const worldByStudent = new Map<string, string>();
  let seq = 0;

  async function createFreshStudent(label: string): Promise<string> {
    seq += 1;
    const id = `stu_pf_${label}_${Date.now()}_${seq}`;
    const worldId = `wld_pf_${label}_${Date.now()}_${seq}`;
    createdStudentIds.push(id);
    worldByStudent.set(id, worldId);

    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Practice ${label}`,
      username: `pf_${label}_${Date.now()}_${seq}`,
      pinHash: "hash",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId: id,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_pf_${label}_${Date.now()}_${seq}`,
      studentId: id,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "PF-TEST",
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

  async function ensureItemStep(
    studentId: string,
    sessionId: string,
    step: StepDto,
  ): Promise<Extract<StepDto, { kind: "item" | "feedback_then_retry" }>> {
    let cur = step;
    let guard = 0;
    while (cur.kind !== "item" && cur.kind !== "feedback_then_retry" && guard < 4) {
      guard += 1;
      const adv = await advanceLearningSessionStep(studentId, sessionId, db, {
        stepFormat: "legacy",
      });
      cur = adv.step;
    }
    if (cur.kind !== "item" && cur.kind !== "feedback_then_retry") {
      throw new Error(`Expected item step, got ${cur.kind}`);
    }
    return cur;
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

  // =========================================================================
  // R19: Attempt identity, idempotent duplicate delivery, current-item & tryNo
  // =========================================================================
  it("R19: duplicate delivery (sequential and concurrent) records one attempt and awards Sparks once", async () => {
    const studentId = await createFreshStudent("r19_dup");
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step = await ensureItemStep(studentId, session.id, initialStep);
    const loaded = await getItemInstance(db, step.item.id);
    expect(loaded).not.toBeNull();
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(loaded!.answer));
    const sharedAttemptId = crypto.randomUUID();

    // Concurrent duplicate delivery
    const [r1, r2, r3] = await Promise.all([
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: sharedAttemptId,
          itemInstanceId: step.item.id,
          rawAnswer: correctRaw,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 500,
        },
        db,
        { stepFormat: "legacy" },
      ),
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: sharedAttemptId,
          itemInstanceId: step.item.id,
          rawAnswer: correctRaw,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 500,
        },
        db,
        { stepFormat: "legacy" },
      ),
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: sharedAttemptId,
          itemInstanceId: step.item.id,
          rawAnswer: correctRaw,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 500,
        },
        db,
        { stepFormat: "legacy" },
      ),
    ]);

    expect(r1.attemptId).toBe(r2.attemptId);
    expect(r2.attemptId).toBe(r3.attemptId);
    expect(r1.outcome).toBe("correct");

    // Sequential duplicate retry after session has moved to next step
    const r4 = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: sharedAttemptId,
        itemInstanceId: step.item.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 500,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(r4.attemptId).toBe(r1.attemptId);
    expect(r4.outcome).toBe("correct");

    // Strictly 1 attempt row and +2 Sparks total
    const rows = await db.select().from(attempts).where(eq(attempts.sessionId, session.id));
    expect(rows).toHaveLength(1);
    const repo = createStudentRepo(studentId, db);
    expect(await repo.getSparksTotal()).toBe(2);
    const freshSession = await repo.getSession(session.id);
    expect((freshSession?.counters as Record<string, unknown>)?.completedSteps).toBe(1);
  });

  it("R19: legacy attempt row with empty cached response is not double-counted on retry", async () => {
    const studentId = await createFreshStudent("r19_legacy");
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step = await ensureItemStep(studentId, session.id, initialStep);
    const loaded = await getItemInstance(db, step.item.id);
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(loaded!.answer));
    const clientAttemptId = crypto.randomUUID();

    const first = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId,
        itemInstanceId: step.item.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 400,
      },
      db,
      { stepFormat: "legacy" },
    );

    // Simulate a legacy row whose response cache was empty {}
    await db.update(attempts).set({ response: {} }).where(eq(attempts.id, first.attemptId));

    const retried = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId,
        itemInstanceId: step.item.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 400,
      },
      db,
      { stepFormat: "legacy" },
    );

    expect(retried.attemptId).toBe(first.attemptId);
    expect(retried.sparksAwarded).toBe(0);
    const rows = await db.select().from(attempts).where(eq(attempts.sessionId, session.id));
    expect(rows).toHaveLength(1);
  });

  it("R19: rejects mismatched itemInstanceId with 409 ITEM_MISMATCH and derives tryNo server-side", async () => {
    const studentId = await createFreshStudent("r19_validate");
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step = await ensureItemStep(studentId, session.id, initialStep);
    const loaded = await getItemInstance(db, step.item.id);
    const spec = deserializeAnswerSpec(loaded!.answer);
    const correctRaw = formatCorrectAnswer(spec);
    const wrongRaw = formatIncorrectAnswer(spec);

    // Create an unrelated item instance and try submitting it against this session
    const tpl = TEMPLATES.find((t) => t.conceptId === "MATH-FRAC-EQUIV")!;
    const gen = generateItem(tpl, 999);
    const foreignItem = await findOrCreateItemInstance(db, {
      id: generateDomainId("itemInstance"),
      templateId: tpl.id,
      templateVersion: tpl.version,
      seed: 999,
      conceptId: tpl.conceptId,
      prompt: serializeForDb(gen.prompt) as Record<string, unknown>,
      visual: gen.visual ? (serializeForDb(gen.visual) as Record<string, unknown>) : undefined,
      answer: serializeForDb(gen.answer) as Record<string, unknown>,
      misconceptionAnswers: gen.misconceptions
        ? (serializeForDb(gen.misconceptions) as Record<string, unknown>)
        : undefined,
      hints: serializeForDb(gen.hints) as Record<string, unknown>[],
      workedExample: serializeForDb(gen.workedExample) as Record<string, unknown>,
    });

    await expect(
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: foreignItem.id,
          rawAnswer: formatCorrectAnswer(gen.answer),
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 300,
        },
        db,
        { stepFormat: "legacy" },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "ITEM_MISMATCH",
    } satisfies Partial<EngineError>);

    // First substantive wrong try -> tryAgain: true, recorded with tryNo = 1
    const miss1 = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: wrongRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 300,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(miss1.outcome).toBe("incorrect");
    expect(miss1.tryAgain).toBe(true);

    // Second attempt spoofing tryNo: 1 -> server MUST enforce effectiveTryNo = 2
    // (resolves item, and since it is try 2, correct answer gets 0 first-try Sparks!)
    const hit2 = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1, // spoofed!
        latencyMs: 300,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(hit2.outcome).toBe("correct");
    expect(hit2.tryAgain).toBe(false);
    expect(hit2.sparksAwarded).toBe(0);

    const saved = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.sessionId, session.id), eq(attempts.id, hit2.attemptId)));
    expect(saved[0]?.tryNo).toBe(2);

    // Re-submitting the now-resolved item with a new clientAttemptId is rejected (409)
    await expect(
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: step.item.id,
          rawAnswer: correctRaw,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 300,
        },
        db,
        { stepFormat: "legacy" },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  // =========================================================================
  // R22: Concurrent answer + help/tutor writes preserve progress & provenance
  // =========================================================================
  it("R22: concurrent answer and help/tutor requests preserve counters, progress, and assistance provenance", async () => {
    const studentId = await createFreshStudent("r22_conc");
    const repo = createStudentRepo(studentId, db);

    // Part A: Concurrent processSessionAttempt + requestSessionHelp on step 1
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step1 = await ensureItemStep(studentId, session.id, initialStep);
    const loaded1 = await getItemInstance(db, step1.item.id);
    const correct1 = formatCorrectAnswer(deserializeAnswerSpec(loaded1!.answer));

    const [attemptRes, helpRes] = await Promise.all([
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: step1.item.id,
          rawAnswer: correct1,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 500,
        },
        db,
        { stepFormat: "legacy" },
      ),
      requestSessionHelp(studentId, session.id, { kind: "hint", rung: 1 }, db, {
        stepFormat: "legacy",
      }),
    ]);

    expect(attemptRes.outcome).toBe("correct");
    expect(helpRes.kind).toBe("hint");

    // Regardless of lock winner order, session progress AND itemAssistance MUST both survive!
    const afterPartA = await repo.getSession(session.id);
    const countersA = (afterPartA?.counters as Record<string, unknown>) ?? {};
    expect(countersA.completedSteps).toBe(1);
    expect(countersA.correctN).toBe(1);
    const itemAssistA = (countersA.itemAssistance as Record<string, number>) ?? {};
    expect(Object.keys(itemAssistA).length).toBeGreaterThanOrEqual(1);

    // Part B: Concurrent processSessionAttempt + handleTutorTurn on step 2
    expect(attemptRes.nextStep).not.toBeNull();
    const step2 = await ensureItemStep(studentId, session.id, attemptRes.nextStep!);
    const loaded2 = await getItemInstance(db, step2.item.id);
    const correct2 = formatCorrectAnswer(deserializeAnswerSpec(loaded2!.answer));

    const [attemptRes2, tutorRes] = await Promise.all([
      processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: step2.item.id,
          rawAnswer: correct2,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 500,
        },
        db,
        { stepFormat: "legacy" },
      ),
      handleTutorTurn(
        studentId,
        session.id,
        {
          message: "Can I get a hint for this question?",
          intent: "hint",
          clientMessageId: crypto.randomUUID(),
        },
        db,
      ),
    ]);

    expect(attemptRes2.outcome).toBe("correct");
    expect(tutorRes.reply.role).toBe("assistant");

    // Neither writer clobbered the other: completedSteps === 2 AND tutorMessages persisted!
    const afterPartB = await repo.getSession(session.id);
    const countersB = (afterPartB?.counters as Record<string, unknown>) ?? {};
    expect(countersB.completedSteps).toBe(2);
    expect(countersB.correctN).toBe(2);
    expect(Array.isArray(countersB.tutorMessages)).toBe(true);
    expect((countersB.tutorMessages as unknown[]).length).toBe(2);
    expect((countersB.itemAssistance as Record<string, number> | undefined)?.[step2.item.id]).toBe(
      1,
    );

    // Part C: Deterministic assistance provenance — help before answer MUST tag attempt as assisted
    // and MUST NOT promote mastery or award first-try Sparks, even if client claims assistanceLevel: 0.
    const studentProv = await createFreshStudent("r22_prov");
    const repoProv = createStudentRepo(studentProv, db);
    const { session: sProv, initialStep: pStep } = await startLearningSession(
      studentProv,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentProv)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const stepP = await ensureItemStep(studentProv, sProv.id, pStep);
    const loadedP = await getItemInstance(db, stepP.item.id);
    const correctP = formatCorrectAnswer(deserializeAnswerSpec(loadedP!.answer));

    await requestSessionHelp(studentProv, sProv.id, { kind: "hint", rung: 2 }, db, {
      stepFormat: "legacy",
    });
    const assistedAttempt = await processSessionAttempt(
      studentProv,
      sProv.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: stepP.item.id,
        rawAnswer: correctP,
        assistanceLevel: 0, // client claims 0; server must enforce >= 2
        tryNo: 1,
        latencyMs: 500,
      },
      db,
      { stepFormat: "legacy" },
    );

    expect(assistedAttempt.outcome).toBe("correct");
    expect(assistedAttempt.sparksAwarded).toBe(0);
    const savedProv = await db
      .select()
      .from(attempts)
      .where(eq(attempts.id, assistedAttempt.attemptId));
    expect(savedProv[0]?.assistanceLevel).toBe(2);
    const beliefProv = await repoProv.getConceptBelief("MATH-FRAC-PART");
    expect(beliefProv?.independentN).toBe(0);
    expect(beliefProv?.status).not.toBe("demonstrated");
    expect((await verifyStudentReplay(studentProv, db)).ok).toBe(true);
  });

  // =========================================================================
  // R20: Invalid-format (unparseable / not_simplified) retry policy
  // =========================================================================
  it("R20: unparseable answers ask for clarification without consuming the question or a try", async () => {
    const studentId = await createFreshStudent("r20_unparseable");
    const repo = createStudentRepo(studentId, db);
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step = await ensureItemStep(studentId, session.id, initialStep);
    const loaded = await getItemInstance(db, step.item.id);
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(loaded!.answer));

    // Submit two unparseable responses in a row ("abc", "1/0")
    for (const badInput of ["abc", "1/0"]) {
      const res = await processSessionAttempt(
        studentId,
        session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: step.item.id,
          rawAnswer: badInput,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 250,
        },
        db,
        { stepFormat: "legacy" },
      );
      expect(res.outcome).toBe("unparseable");
      expect(res.tryAgain).toBe(true);
      expect(res.teachingAction).toBe("ASK_CLARIFICATION");
      expect(res.sessionCompleted).toBe(false);
      expect(res.nextStep?.kind).toBe("feedback_then_retry");
      if (res.nextStep?.kind === "feedback_then_retry") {
        expect(res.nextStep.item.id).toBe(step.item.id);
        expect(res.nextStep.stepSeq).toBe(step.stepSeq);
      }
    }

    // Session stepSeq & completedSteps MUST NOT have advanced
    const midSession = await repo.getSession(session.id);
    expect(midSession?.stepSeq).toBe(step.stepSeq);
    expect((midSession?.counters as Record<string, unknown>)?.completedSteps ?? 0).toBe(0);

    // Student now enters the valid correct answer -> still try 1 and earns +2 first-try Sparks!
    const good = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 400,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(good.outcome).toBe("correct");
    expect(good.tryAgain).toBe(false);
    expect(good.sparksAwarded).toBe(2);
    expect((await verifyStudentReplay(studentId, db)).ok).toBe(true);
  });

  it("R20: not_simplified answers do not consume a try even after a first incorrect try", async () => {
    const studentId = await createFreshStudent("r20_notsimp");
    const { session, initialStep } = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: worldByStudent.get(studentId)!,
        focusConceptId: "MATH-FRAC-SIMPLIFY",
        budgetS: 900,
        stepFormat: "legacy",
      },
      db,
    );
    const step = await ensureItemStep(studentId, session.id, initialStep);
    const loaded = await getItemInstance(db, step.item.id);
    const spec = deserializeAnswerSpec(loaded!.answer);
    expect(spec.kind).toBe("rational");
    if (spec.kind !== "rational") return;

    const unsimplified = `${spec.value.n * 2n}/${spec.value.d * 2n}`;
    const simplified = formatCorrectAnswer(spec);
    const wrongRaw = formatIncorrectAnswer(spec);

    // 1. First substantive incorrect try -> consumes try 1, gives retry
    const miss1 = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: wrongRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 300,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(miss1.outcome).toBe("incorrect");
    expect(miss1.tryAgain).toBe(true);

    // 2. Now submit unsimplified equivalent fraction -> MUST NOT consume try 2!
    const notSimp = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: unsimplified,
        assistanceLevel: 0,
        tryNo: 2,
        latencyMs: 300,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(notSimp.outcome).toBe("not_simplified");
    expect(notSimp.tryAgain).toBe(true);
    expect(notSimp.teachingAction).toBe("ASK_CLARIFICATION");

    // 3. Student simplifies and answers correctly on try 2 -> succeeds!
    const hit = await processSessionAttempt(
      studentId,
      session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: step.item.id,
        rawAnswer: simplified,
        assistanceLevel: 0,
        tryNo: 2,
        latencyMs: 300,
      },
      db,
      { stepFormat: "legacy" },
    );
    expect(hit.outcome).toBe("correct");
    expect(hit.tryAgain).toBe(false);
    expect((await verifyStudentReplay(studentId, db)).ok).toBe(true);
  });

  // =========================================================================
  // R16: Visual disclosure — equiv bar fixed, number-line point preserved
  // =========================================================================
  it("R16: equivMissingNumeratorTemplate preserves aligned bar without pre-shading the answer", () => {
    const equivTemplate = TEMPLATES.find((t) => t.id === "MATH-FRAC-EQUIV/missing-numerator");
    expect(equivTemplate).toBeDefined();
    for (let seed = 1; seed <= 50; seed++) {
      const gen = generateItem(equivTemplate!, seed);
      expect(gen.answer.kind).toBe("integer");
      if (gen.answer.kind !== "integer") continue;
      const expectedAnswer = Number(gen.answer.value);

      expect(gen.visual?.type).toBe("fraction_bar");
      if (gen.visual?.type !== "fraction_bar") continue;

      expect(gen.visual.bars).toHaveLength(2);
      const [bar1, bar2] = gen.visual.bars;
      expect(bar1!.shaded).toBeGreaterThan(0);
      expect(bar2!.parts).toBeGreaterThan(bar1!.parts);
      // Bar 2 MUST NOT pre-shade the answer a*k
      expect(bar2!.shaded).toBe(0);
      expect(bar2!.highlightUnknown).toBe(true);
      expect(bar2!.shaded).not.toBe(expectedAnswer);

      // Verify student-facing rendered HTML from VisualViewer
      const html = renderToStaticMarkup(
        React.createElement(VisualViewer, {
          visual: serializeForDb(gen.visual) as unknown as VisualSpecDto,
        }),
      );
      expect(html).toContain('data-unknown="true"');
      // Only bar1's shaded cells should have data-shaded="true" (bar2 remains unshaded)
      const shadedCount = (html.match(/data-shaded="true"/g) ?? []).length;
      expect(shadedCount).toBe(bar1!.shaded);
    }
  });

  it("R16: number-line templates keep the plotted point as question content without printing the fraction answer", () => {
    const numlineTemplates = [
      TEMPLATES.find((t) => t.id === "MATH-FRAC-NUMLINE/unit-interval"),
      TEMPLATES.find((t) => t.id === "MATH-FRAC-NUMLINE/beyond-one"),
    ];
    for (const tpl of numlineTemplates) {
      expect(tpl).toBeDefined();
      for (let seed = 1; seed <= 20; seed++) {
        const gen = generateItem(tpl!, seed);
        expect(gen.visual?.type).toBe("number_line");
        if (gen.visual?.type !== "number_line") continue;

        expect(gen.visual.markers?.length ?? 0).toBeGreaterThanOrEqual(1);
        const html = renderToStaticMarkup(
          React.createElement(VisualViewer, {
            visual: serializeForDb(gen.visual) as unknown as VisualSpecDto,
          }),
        );
        // The plotted dot is rendered so the student can read the position
        expect(html).toContain("<circle");
        // The answer fraction string itself is NOT rendered in the SVG text
        const answerStr = formatCorrectAnswer(gen.answer);
        expect(html).not.toContain(`>${answerStr}<`);
      }
    }
  });

  // =========================================================================
  // R18: Editable keyboard target guard for AnswerPad
  // =========================================================================
  it("R18: isEditableKeyboardTarget detects inputs, textareas, selects, contentEditable, and descendants", () => {
    expect(isEditableKeyboardTarget(null)).toBe(false);
    expect(isEditableKeyboardTarget({ tagName: "DIV" } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyboardTarget({ tagName: "BODY" } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyboardTarget({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);

    expect(isEditableKeyboardTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: "SELECT" } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableKeyboardTarget({
        tagName: "DIV",
        isContentEditable: true,
      } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableKeyboardTarget({
        tagName: "SPAN",
        closest: (sel: string) => (sel.includes("input") ? {} : null),
      } as unknown as EventTarget),
    ).toBe(true);
  });
});
