import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  and,
  attempts,
  categories,
  chapters,
  closeSqlClients,
  concepts,
  consentRecords,
  contentPacks,
  courses,
  createOrUnarchiveWorld,
  createStudentRepo,
  decisionTraces,
  eq,
  events,
  getDb,
  getItemInstance,
  inArray,
  jobs,
  listCourses,
  packExplanations,
  packItems,
  packMisconceptions,
  pedagogyStats,
  practiceStatus,
  seedDatabase,
  sparksLedger,
  studentState,
  syncContent,
  users,
  verifyStudentReplay,
} from "@gaps/db";
import { format, type ConceptId } from "@gaps/domain";
import type { StepDto } from "@gaps/contracts";
import { enqueueJob, runWorkerBatch } from "./intel/jobs";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  generateDomainId,
  processSessionAttempt,
  requestSessionHelp,
  startLearningSession,
} from "./session/engine";
import { loadCourseGraph } from "./worlds/course-graph";

function formatCorrectAnswer(rawSpec: unknown): string {
  const obj = (rawSpec ?? {}) as Record<string, unknown>;
  if (obj.kind === "choice" && typeof obj.key === "string") {
    return obj.key;
  }
  if (obj.kind === "multi_select" && Array.isArray(obj.key)) {
    return JSON.stringify(obj.key);
  }
  if (obj.kind === "order" && Array.isArray(obj.key)) {
    return JSON.stringify(obj.key);
  }
  if (obj.kind === "match" && obj.key && typeof obj.key === "object") {
    return JSON.stringify(obj.key);
  }
  if (obj.kind === "cloze" && Array.isArray(obj.blanks)) {
    return JSON.stringify((obj.blanks as string[][]).map((b) => b[0] ?? ""));
  }
  if (
    obj.kind === "quantity" &&
    typeof obj.value === "string" &&
    Array.isArray(obj.acceptedUnits)
  ) {
    return `${obj.value} ${String(obj.acceptedUnits[0] ?? "")}`.trim();
  }

  const answerSpec = deserializeAnswerSpec(rawSpec);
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

function getScreenComponents(step: unknown): ReadonlyArray<{
  readonly c: string;
  readonly content?: unknown;
  readonly props?: unknown;
}> {
  if (!step || typeof step !== "object") return [];
  const obj = step as {
    kind?: string;
    screen?: { components?: Array<{ c: string; content?: unknown; props?: unknown }> };
  };
  if (obj.kind !== "screen" || !obj.screen?.components) return [];
  return obj.screen.components;
}

describe("Phase I4: Intelligence runtime on rules-compiled plans", () => {
  const db = getDb();
  const createdUserIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdJobIds: string[] = [];

  let exactCourseId = "";
  let primaryConceptId: ConceptId = "";
  let secondConceptId: ConceptId = "";
  let defaultCategoryId = "";

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);

    const readyCourses = (await listCourses(db, { status: "ready" })).filter(
      (c) => c.kind === "curated",
    );
    expect(readyCourses.length).toBeGreaterThan(0);
    const { TEMPLATES } = await import("@gaps/content");
    let chosenCourse = readyCourses[0]!;
    let chosenGraph = await loadCourseGraph(chosenCourse.id, db);
    for (const c of readyCourses) {
      const g = await loadCourseGraph(c.id, db);
      if (TEMPLATES.some((t) => g.conceptIds.has(t.conceptId))) {
        chosenCourse = c;
        chosenGraph = g;
        break;
      }
    }
    exactCourseId = chosenCourse.id;

    expect(chosenGraph.ownConcepts.length).toBeGreaterThanOrEqual(2);
    primaryConceptId = chosenGraph.ownConcepts[0]!.id;
    secondConceptId = chosenGraph.ownConcepts[1]!.id;

    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    defaultCategoryId = cat!.id;
  });

  afterAll(async () => {
    if (createdJobIds.length > 0) {
      await db.delete(jobs).where(inArray(jobs.id, createdJobIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (createdCourseIds.length > 0) {
      for (const cid of createdCourseIds) {
        const chaps = await db
          .select({ id: chapters.id })
          .from(chapters)
          .where(eq(chapters.courseId, cid));
        for (const ch of chaps) {
          const cons = await db
            .select({ id: concepts.id })
            .from(concepts)
            .where(eq(concepts.chapterId, ch.id));
          const conIds = cons.map((c) => c.id);
          if (conIds.length > 0) {
            const { itemInstances } = await import("@gaps/db");
            await db.delete(itemInstances).where(inArray(itemInstances.conceptId, conIds));
          }
          await db.delete(concepts).where(eq(concepts.chapterId, ch.id));
        }
        await db.delete(chapters).where(eq(chapters.courseId, cid));
        await db.delete(courses).where(eq(courses.id, cid));
      }
    }
    await closeSqlClients();
  });

  async function createTestStudentWithWorld(
    label: string,
    courseId: string = exactCourseId,
  ): Promise<{ readonly studentId: string; readonly worldId: string }> {
    const studentId = generateDomainId("student");
    const worldId = generateDomainId("world");
    createdUserIds.push(studentId);

    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Intel ${label}`,
      username: `i4_${label}_${studentId.slice(-8)}`,
      pinHash: "hash",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_${studentId.slice(4)}`,
      studentId,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "I4-TEST",
      recordedBy: "usr_01J00000000000000000000001",
      grantedAt: new Date(),
    });

    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId,
      courseId,
      origin: courseId === exactCourseId ? "browsed" : "typed",
      lastOpenedAt: new Date(),
    });

    return { studentId, worldId };
  }

  async function createEphemeralGeneratedCourse(label: string): Promise<{
    readonly courseId: string;
    readonly unitId: string;
    readonly conceptId: ConceptId;
  }> {
    const alphaSuffix = `${label}_${crypto
      .randomUUID()
      .replace(/[^a-f]/gi, "")
      .slice(0, 6)}`.toUpperCase();
    const courseId = `GEN-TEST-${alphaSuffix}`;
    const unitId = `UNIT-GEN-${alphaSuffix}`;
    const conceptId = `CON-GEN-${alphaSuffix}` as ConceptId;
    createdCourseIds.push(courseId);

    await db.insert(courses).values({
      id: courseId,
      kind: "generated",
      categoryId: defaultCategoryId,
      subjectId: null,
      title: `Explore Topic ${label}`,
      studentTitle: `Explore Topic ${label}`,
      description: `Open exploration unit for ${label}`,
      icon: "sparkles",
      gradeMin: 6,
      gradeMax: 8,
      status: "ready",
      contentVersion: 1,
    });

    await db.insert(chapters).values({
      id: unitId,
      courseId,
      subjectId: null,
      strand: "explore",
      title: `Explore ${label}`,
      ord: 1,
    });

    await db.insert(concepts).values({
      id: conceptId,
      chapterId: unitId,
      subjectId: null,
      source: "generated",
      verifiability: "rubric",
      safetyClass: "standard",
      objective: `Understand key patterns in ${label}`,
      title: `Concept ${label}`,
      studentTitle: `Concept ${label}`,
      description: `Explore how ${label} works.`,
      gradeMin: 6,
      gradeMax: 8,
      topoOrder: 1,
    });

    const packId = `pck_${alphaSuffix}`;
    await db.insert(contentPacks).values({
      id: packId,
      courseId,
      conceptId,
      version: 1,
      gradeBand: "6",
      locale: "en-IN",
      authorPromptVersion: "author-1.0",
      tier: "T3",
      reviewStatus: "pending",
      critic: { ok: true },
    });

    await db.insert(packExplanations).values([
      {
        id: `pkx_p_${alphaSuffix}`,
        packId,
        conceptId,
        route: "picture",
        body: [{ t: "text", v: `Picture guide for ${label}` }],
        visual: null,
      },
      {
        id: `pkx_e_${alphaSuffix}`,
        packId,
        conceptId,
        route: "everyday",
        body: [{ t: "text", v: `Everyday example for ${label}` }],
        visual: null,
      },
      {
        id: `pkx_s_${alphaSuffix}`,
        packId,
        conceptId,
        route: "steps",
        body: [{ t: "text", v: `Step by step check for ${label}` }],
        visual: null,
      },
    ]);

    await db.insert(packMisconceptions).values([
      {
        id: `pkm_1_${alphaSuffix}`,
        packId,
        conceptId,
        code: "GMC-1",
        title: "Surface guess",
        studentFeedback: "Look closely at the cause.",
        teacherNote: "Review core mechanism.",
      },
      {
        id: `pkm_2_${alphaSuffix}`,
        packId,
        conceptId,
        code: "GMC-2",
        title: "Reversed order",
        studentFeedback: "Trace the sequence carefully.",
        teacherNote: "Review ordering.",
      },
    ]);

    await db.insert(packItems).values(
      ([1, 1, 2, 2, 3, 3] as const).map((diff, idx) => ({
        id: `pki_${alphaSuffix}_${idx + 1}`,
        packId,
        conceptId,
        itemRefId: `itm${idx + 1}`,
        kind: "choice",
        difficulty: diff,
        prompt: {
          segments: [{ t: "text", v: `${label} practice check ${idx + 1}` }],
          input: {
            kind: "choice",
            choices: [
              { id: "opt_a", label: [{ t: "text", v: "Correct core idea" }] },
              { id: "opt_b", label: [{ t: "text", v: "Unrelated guess" }] },
            ],
          },
        },
        key: { kind: "choice", key: "opt_a", distractorMap: { opt_b: "GMC-1" } },
        distractorMap: { opt_b: "GMC-1" },
        hints: [[{ t: "text", v: "Look closely at how this idea works." }]],
        workedExample: {
          steps: [[{ t: "text", v: "Connect the cause to what changes." }]],
          result: [{ t: "text", v: "Option A matches." }],
        },
        visual: null,
        visualRole: "prompt",
        solver: { consensus: true },
        critic: { ok: true },
        tier: "T3",
        status: "active",
      })),
    );

    return { courseId, unitId, conceptId };
  }

  it("serves default { kind: 'screen' } for learn and review with LLM_PROVIDER=disabled (I15) and enqueues plan_ahead", async () => {
    const prevProvider = process.env.LLM_PROVIDER;
    process.env.LLM_PROVIDER = "disabled";
    try {
      const { studentId, worldId } = await createTestStudentWithWorld("learn_review");
      const repo = createStudentRepo(studentId, db);

      // 1. Learn session emits Screen steps, reaches summary.card, enqueues plan_ahead
      const startedLearn = await startLearningSession(
        studentId,
        { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
        db,
      );
      expect(startedLearn.initialStep.kind).toBe("screen");
      if (startedLearn.initialStep.kind !== "screen") return;
      expect(startedLearn.initialStep.source).toBe("rules");
      expect(startedLearn.initialStep.awaits).toBe("answer");

      const comps = getScreenComponents(startedLearn.initialStep);
      expect(comps.some((c) => c.c === "progress.dots")).toBe(true);
      expect(comps.some((c) => c.c === "item.card")).toBe(true);

      let step: StepDto = startedLearn.initialStep;
      let stepsCompleted = 0;
      let finished = false;
      while (!finished && stepsCompleted < 8) {
        if (step.kind !== "screen") break;
        const view = extractItemViewFromStep(step);
        if (!view) {
          if (step.awaits === "continue" || step.awaits === "choice") {
            const adv = await advanceLearningSessionStep(studentId, startedLearn.session.id, db);
            finished = Boolean(adv.sessionCompleted);
            step = adv.step;
            stepsCompleted += 1;
            continue;
          }
          break;
        }
        const stored = await getItemInstance(db, view.id);
        const rawCorrect = formatCorrectAnswer(deserializeAnswerSpec(stored!.answer));
        const res = await processSessionAttempt(
          studentId,
          startedLearn.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: view.id,
            rawAnswer: rawCorrect,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 600,
          },
          db,
        );
        stepsCompleted += 1;
        finished = res.sessionCompleted;
        if (res.nextStep) step = res.nextStep;
      }

      expect(finished).toBe(true);
      const summaryComps = getScreenComponents(step);
      expect(summaryComps.some((c) => c.c === "summary.card")).toBe(true);

      const belief = await repo.getConceptBelief(primaryConceptId);
      expect(belief?.status).toBe("demonstrated");

      const queuedJobs = await db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.kind, "plan_ahead"),
            eq(jobs.dedupeKey, `plan_ahead:${studentId}:${worldId}:learn`),
          ),
        );
      for (const j of queuedJobs) createdJobIds.push(j.id);
      expect(queuedJobs.length).toBe(1);

      // 2. Schedule due review -> review mode emits Screen RETRIEVAL_REVIEW step
      await repo.scheduleReview({
        id: generateDomainId("decision").replace(/^dec_/, "rev_"),
        conceptId: secondConceptId,
        kind: "retention",
        dueAt: new Date(Date.now() - 60_000),
        status: "due",
      });
      const startedReview = await startLearningSession(
        studentId,
        { mode: "review", worldId, focusConceptId: secondConceptId, budgetS: 600 },
        db,
      );
      expect(startedReview.initialStep.kind).toBe("screen");
      const reviewComps = getScreenComponents(startedReview.initialStep);
      expect(reviewComps.some((c) => c.c === "item.card")).toBe(true);
    } finally {
      if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prevProvider;
    }
  });

  it("drives explore flow across goal/text/explain/guided/reflect/summary and keeps E2 separate from E1 beliefs", async () => {
    const { courseId, conceptId } = await createEphemeralGeneratedCourse("volcanoes_i4");
    const { studentId, worldId } = await createTestStudentWithWorld("explore_e2", courseId);
    const repo = createStudentRepo(studentId, db);

    const started = await startLearningSession(
      studentId,
      { mode: "explore", worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(started.initialStep.kind).toBe("screen");
    const c1 = getScreenComponents(started.initialStep);
    expect(c1.some((c) => c.c === "goal.banner")).toBe(true);
    expect(c1.some((c) => c.c === "text.frame")).toBe(true);
    if (started.initialStep.kind === "screen") {
      expect(started.initialStep.awaits).toBe("continue");
    }

    // Step 2: explain.card
    const s2 = await advanceLearningSessionStep(studentId, started.session.id, db);
    expect(s2.step.kind).toBe("screen");
    expect(getScreenComponents(s2.step).some((c) => c.c === "explain.card")).toBe(true);

    // Step 3: guided practice -> item.card + hint.card + label.ai_made + button.dispute
    const s3 = await advanceLearningSessionStep(studentId, started.session.id, db);
    const c3 = getScreenComponents(s3.step);
    expect(c3.some((c) => c.c === "item.card")).toBe(true);
    expect(c3.some((c) => c.c === "hint.card")).toBe(true);
    expect(c3.some((c) => c.c === "label.ai_made")).toBe(true);
    expect(c3.some((c) => c.c === "button.dispute")).toBe(true);

    let cur = s3.step;
    let sawReflect = false;
    let completed = false;
    for (let guard = 0; guard < 12 && !completed; guard++) {
      if (cur.kind !== "screen") break;
      const comps = getScreenComponents(cur);
      if (comps.some((c) => c.c === "reflect.helped_most")) {
        sawReflect = true;
        const reflected = await advanceLearningSessionStep(studentId, started.session.id, db, {
          reflectChoice: "picture",
          reflectConfidence: "got_it",
        });
        cur = reflected.step;
        completed = Boolean(reflected.sessionCompleted);
        continue;
      }
      const view = extractItemViewFromStep(cur);
      if (view) {
        const stored = await getItemInstance(db, view.id);
        const ans = formatCorrectAnswer(stored!.answer);
        const res = await processSessionAttempt(
          studentId,
          started.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: view.id,
            rawAnswer: ans,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 500,
          },
          db,
        );
        completed = res.sessionCompleted;
        if (res.nextStep) cur = res.nextStep;
        continue;
      }
      const adv = await advanceLearningSessionStep(studentId, started.session.id, db);
      completed = Boolean(adv.sessionCompleted);
      cur = adv.step;
    }

    expect(sawReflect).toBe(true);
    expect(completed).toBe(true);
    expect(getScreenComponents(cur).some((c) => c.c === "summary.card")).toBe(true);

    // E2 / T3 recorded; E1 concept_beliefs untouched (invariant I13)
    const allAtt = await repo.getAllAttempts();
    expect(allAtt.length).toBeGreaterThanOrEqual(2);
    expect(allAtt.every((a) => a.evidenceGrade === "E2" && a.contentTier === "T3")).toBe(true);

    const beliefs = await repo.getConceptBeliefs();
    expect(beliefs).toHaveLength(0);

    const [prac] = await db
      .select()
      .from(practiceStatus)
      .where(and(eq(practiceStatus.studentId, studentId), eq(practiceStatus.conceptId, conceptId)));
    expect(["explored", "practising", "confident"]).toContain(prac?.status);

    // E3 reflect event persisted & pedagogy self_report_n synced + replay matches 100%
    const reflectEvts = await db
      .select()
      .from(events)
      .where(and(eq(events.studentId, studentId), eq(events.type, "reflect_submitted")));
    expect(reflectEvts).toHaveLength(1);

    const ped = await db.select().from(pedagogyStats).where(eq(pedagogyStats.studentId, studentId));
    expect(ped.some((p) => p.moveFamily === "EXPLAIN_PICTURE" && p.selfReportN === 1)).toBe(true);

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });

  it("routes /help through nextStep, logs decision_traces & assistance_source (ignoring spoof), and matches pedagogy replay", async () => {
    const { studentId, worldId } = await createTestStudentWithWorld("help_traces");
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );
    const view1 = extractItemViewFromStep(started.initialStep);
    expect(view1).not.toBeNull();

    // 1. Trigger miss1 (gives GIVE_HINT trace) -> then help hint -> then help explain -> answer with spoofed assistanceLevel: 0
    await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: view1!.id,
        rawAnswer: "999/1",
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 500,
      },
      db,
    );

    const helpHint = await requestSessionHelp(
      studentId,
      started.session.id,
      { kind: "hint", rung: 1 },
      db,
    );
    expect(helpHint.step?.kind).toBe("screen");
    if (helpHint.step?.kind === "screen" && started.initialStep.kind === "screen") {
      expect(helpHint.step.stepSeq).toBeGreaterThan(started.initialStep.stepSeq);
      expect(getScreenComponents(helpHint.step).some((c) => c.c === "hint.card")).toBe(true);
    }

    const helpExp = await requestSessionHelp(
      studentId,
      started.session.id,
      { kind: "explanation", route: "picture" },
      db,
    );
    expect(helpExp.step?.kind).toBe("screen");
    if (helpExp.step?.kind === "screen") {
      expect(getScreenComponents(helpExp.step).some((c) => c.c === "explain.card")).toBe(true);
    }

    // Advance back to item & answer correctly claiming assistanceLevel: 0 (spoofed)
    const resumed = await advanceLearningSessionStep(studentId, started.session.id, db);
    const activeItem = extractItemViewFromStep(resumed.step) ?? view1!;
    const stored = await getItemInstance(db, activeItem.id);
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(stored!.answer));

    const attemptRes = await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: activeItem.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 2,
        latencyMs: 700,
      },
      db,
    );
    expect(attemptRes.outcome).toBe("correct");

    const [storedAttempt] = await db
      .select()
      .from(attempts)
      .where(eq(attempts.id, attemptRes.attemptId));
    expect(storedAttempt?.assistanceLevel).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(storedAttempt?.assistanceSource)).toBe(true);
    const sourceComps = (storedAttempt?.assistanceSource as Array<{ c: string }>) ?? [];
    expect(sourceComps.some((s) => s.c === "hint.card" || s.c === "explain.card")).toBe(true);

    // Next fresh item solved independently triggers pedagogy_stats delta if a move preceded it
    if (attemptRes.nextStep) {
      const nextItem = extractItemViewFromStep(attemptRes.nextStep);
      if (nextItem) {
        const nextStored = await getItemInstance(db, nextItem.id);
        await processSessionAttempt(
          studentId,
          started.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: nextItem.id,
            rawAnswer: formatCorrectAnswer(deserializeAnswerSpec(nextStored!.answer)),
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 400,
          },
          db,
        );
      }
    }

    const traces = await db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.sessionId, started.session.id));
    expect(traces.length).toBeGreaterThanOrEqual(4);
    expect(
      traces.every((t) => Boolean(t.situation) && Boolean(t.source) && Boolean(t.planId)),
    ).toBe(true);
    expect(traces.some((t) => t.beatId !== null)).toBe(true);

    const helpEvents = await db
      .select()
      .from(events)
      .where(and(eq(events.sessionId, started.session.id), eq(events.type, "help_requested")));
    expect(helpEvents.length).toBe(2);

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });

  it("drains 12 jobs across 4 concurrent SKIP LOCKED workers without duplicate claims and enforces dedupeKey", async () => {
    const tag = `job_${Date.now()}`;
    const dedupeKey = `plan_ahead:dedupe:${tag}`;
    const first = await enqueueJob(db, {
      kind: "plan_ahead",
      payload: { test: tag },
      dedupeKey,
    });
    const dup = await enqueueJob(db, {
      kind: "plan_ahead",
      payload: { test: tag },
      dedupeKey,
    });
    createdJobIds.push(first.id);
    expect(first.enqueued).toBe(true);
    expect(dup.enqueued).toBe(false);
    expect(dup.id).toBe(first.id);

    const kinds = [
      "plan_ahead",
      "plan_refresh",
      "author_topic",
      "regrade",
      "priors_rollup",
    ] as const;
    const expectedIds = new Set<string>([first.id]);
    for (let i = 0; i < 11; i++) {
      const res = await enqueueJob(db, {
        kind: kinds[i % kinds.length]!,
        payload: { idx: i, tag },
      });
      createdJobIds.push(res.id);
      expectedIds.add(res.id);
    }

    const handledByWorker = new Map<string, number>();
    const batch = await runWorkerBatch(db, {
      concurrency: 4,
      maxJobs: 50,
      handlers: {
        async plan_ahead({ job }) {
          handledByWorker.set(job.id, (handledByWorker.get(job.id) ?? 0) + 1);
        },
        async plan_refresh({ job }) {
          handledByWorker.set(job.id, (handledByWorker.get(job.id) ?? 0) + 1);
        },
        async author_topic({ job }) {
          handledByWorker.set(job.id, (handledByWorker.get(job.id) ?? 0) + 1);
        },
        async regrade({ job }) {
          handledByWorker.set(job.id, (handledByWorker.get(job.id) ?? 0) + 1);
        },
        async priors_rollup({ job }) {
          handledByWorker.set(job.id, (handledByWorker.get(job.id) ?? 0) + 1);
        },
      },
    });

    for (const id of expectedIds) {
      expect(handledByWorker.get(id)).toBe(1);
      expect(batch.claimedIds.filter((c) => c === id)).toHaveLength(1);
    }

    const dbRows = await db
      .select()
      .from(jobs)
      .where(inArray(jobs.id, [...expectedIds]));
    expect(dbRows).toHaveLength(12);
    expect(dbRows.every((r) => r.status === "done")).toBe(true);
  });

  it("handles 10 parallel identical clientAttemptId submissions with 1 attempt, 1 sparks award, and 1 pedagogy update", async () => {
    const { studentId, worldId } = await createTestStudentWithWorld("conc10");
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );
    const view = extractItemViewFromStep(started.initialStep)!;
    const stored = await getItemInstance(db, view.id);
    const correctRaw = formatCorrectAnswer(deserializeAnswerSpec(stored!.answer));

    // Record a teach move on item 1 (`explain`), complete item 1 (assisted -> 0 sparks),
    // then submit 10 parallel identical clientAttemptIds solving item 2 independently:
    // must record 1 attempt, award +2 Sparks ONCE, and update pedagogy_stats ONCE (tried=1, success=1).
    await requestSessionHelp(
      studentId,
      started.session.id,
      { kind: "explanation", route: "picture" },
      db,
    );
    await advanceLearningSessionStep(studentId, started.session.id, db);
    const assistedSolve = await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: view.id,
        rawAnswer: correctRaw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 300,
      },
      db,
    );
    expect(assistedSolve.sparksAwarded).toBe(5); // SPEC §19.7: assisted correct +5

    const nextItem = extractItemViewFromStep(assistedSolve.nextStep)!;
    const nextStored = await getItemInstance(db, nextItem.id);
    const nextCorrectRaw = formatCorrectAnswer(deserializeAnswerSpec(nextStored!.answer));

    const pedBefore = await db
      .select()
      .from(pedagogyStats)
      .where(eq(pedagogyStats.studentId, studentId));
    expect(pedBefore).toHaveLength(0);

    const sharedAttemptId = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        processSessionAttempt(
          studentId,
          started.session.id,
          {
            clientAttemptId: sharedAttemptId,
            itemInstanceId: nextItem.id,
            rawAnswer: nextCorrectRaw,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 500,
          },
          db,
        ),
      ),
    );

    const uniqueAttemptIds = new Set(results.map((r) => r.attemptId));
    expect(uniqueAttemptIds.size).toBe(1);
    expect(results[0]?.sparksAwarded).toBe(10); // SPEC §19.7: +10 independent correct

    const attRows = await db
      .select()
      .from(attempts)
      .where(
        and(
          eq(attempts.sessionId, started.session.id),
          eq(attempts.clientAttemptId, sharedAttemptId),
        ),
      );
    expect(attRows).toHaveLength(1);

    // Exactly one award for the shared attempt (the earlier assisted solve has its own +5 row).
    const sparksRows = await db
      .select()
      .from(sparksLedger)
      .where(
        and(
          eq(sparksLedger.studentId, studentId),
          eq(sparksLedger.sourceId, results[0]!.attemptId),
        ),
      );
    expect(sparksRows).toHaveLength(1);

    const pedRows = await db
      .select()
      .from(pedagogyStats)
      .where(eq(pedagogyStats.studentId, studentId));
    expect(pedRows).toHaveLength(1);
    expect(pedRows[0]?.moveFamily).toBe("VISUALIZE");
    expect(pedRows[0]?.tried).toBe(1);
    expect(pedRows[0]?.success).toBe(1);

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });

  it(
    "sustains 50 concurrent learner answer submissions with p95 <= 800 ms",
    { timeout: 30_000 },
    async () => {
      const learners = await Promise.all(
        Array.from({ length: 50 }, (_, idx) => createTestStudentWithWorld(`load50_${idx}`)),
      );

      const sessions = await Promise.all(
        learners.map((l) =>
          startLearningSession(
            l.studentId,
            { mode: "learn", worldId: l.worldId, focusConceptId: primaryConceptId, budgetS: 900 },
            db,
          ),
        ),
      );

      const prepared = await Promise.all(
        sessions.map(async (s, idx) => {
          const view = extractItemViewFromStep(s.initialStep)!;
          const stored = await getItemInstance(db, view.id);
          const answer = formatCorrectAnswer(deserializeAnswerSpec(stored!.answer));
          return {
            studentId: learners[idx]!.studentId,
            sessionId: s.session.id,
            itemId: view.id,
            rawAnswer: answer,
          };
        }),
      );

      const latencies = await Promise.all(
        prepared.map(async (req) => {
          const start = performance.now();
          const res = await processSessionAttempt(
            req.studentId,
            req.sessionId,
            {
              clientAttemptId: crypto.randomUUID(),
              itemInstanceId: req.itemId,
              rawAnswer: req.rawAnswer,
              assistanceLevel: 0,
              tryNo: 1,
              latencyMs: 500,
            },
            db,
          );
          expect(res.outcome).toBe("correct");
          return performance.now() - start;
        }),
      );

      latencies.sort((a, b) => a - b);
      const p95Index = Math.max(0, Math.ceil(0.95 * latencies.length) - 1);
      const p95Ms = latencies[p95Index]!;
      expect(p95Ms).toBeLessThanOrEqual(800);
    },
  );
});
