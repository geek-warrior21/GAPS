import { afterEach, describe, expect, it } from "vitest";
import { getDb, users, attempts, conceptBeliefs, learningSessions, events, eq } from "@gaps/db";
import { MockProvider } from "@gaps/ai";
import { createModelCaller } from "./ai/gateway";
import { OpenTopicEngine } from "./open-topic/engine";
import {
  type OpenTopicDeps,
  createOpenLesson,
  respondToOpenLesson,
  startOrResumeOpenLesson,
  askOpenLessonQuestion,
} from "./open-topic/session";
import {
  getCompactLearnerContext,
  formatLearnerContextForPrompt,
} from "./open-topic/learner-context";
import { findSources } from "./open-topic/topics";

describe("Open-Topic Cross-Session Learner Context & Provenance", () => {
  const db = getDb();
  const createdUserIds: string[] = [];

  async function createTestStudent(prefix: string) {
    const id = `stu_ctx_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    createdUserIds.push(id);
    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Context Student ${prefix}`,
      status: "active",
      avatar: { color: "teal", icon: "spark" },
      settings: {},
    });
    return id;
  }

  afterEach(async () => {
    for (const id of createdUserIds.splice(0)) {
      await db.delete(users).where(eq(users.id, id));
    }
  });

  function makeDeps(): OpenTopicDeps {
    const mock = new MockProvider();
    return {
      resolveEngine: async () => ({
        engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
      }),
    };
  }

  const TOPIC = "-3 + 5";

  it("returning learner who previously asked 'Why do we cross zero?' and requested another explanation receives targeted zero-crossing opening", async () => {
    const returningStudentId = await createTestStudent("returning");
    const deps = makeDeps();

    // Session 1: Returning learner explores -3 + 5
    const lesson1 = await createOpenLesson(
      returningStudentId,
      { topic: TOPIC, level: 6 },
      db,
      deps,
    );
    expect(lesson1.status).toBe("ready");
    if (lesson1.status !== "ready") return;

    const started1 = await startOrResumeOpenLesson(returningStudentId, lesson1.lessonId, db, deps);
    expect(started1.lesson.title).toBe("Moving Right from -3");

    // Advance past step 1 (intro)
    const step1 = started1.activeActivity;
    expect(step1).toBeDefined();
    const res1 = await respondToOpenLesson(
      returningStudentId,
      lesson1.lessonId,
      step1!.id,
      { acknowledged: true },
      db,
      deps,
    );
    expect(res1.accepted).toBe(true);

    // Step 2 is the number line question
    const step2 = res1.activeActivity;
    expect(step2).toBeDefined();
    expect(step2?.config.type).toBe("number_line");

    // 1. Learner asks "Why do we cross zero?"
    const askRes = await askOpenLessonQuestion(
      returningStudentId,
      lesson1.lessonId,
      step2!.id,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );
    expect(askRes.answer).toBeTruthy();
    expect(askRes.qa.some((q) => q.question === "Why do we cross zero?")).toBe(true);

    // 2. Learner misses with -8 and defers action
    const missRes = await respondToOpenLesson(
      returningStudentId,
      lesson1.lessonId,
      step2!.id,
      { answer: "-8", deferMissAction: true },
      db,
      deps,
    );
    expect(missRes.isCorrect).toBe(false);

    // 3. Learner chooses "Show me another way" (representation shift)
    const anotherWayRes = await respondToOpenLesson(
      returningStudentId,
      lesson1.lessonId,
      step2!.id,
      { missChoice: "another_way" },
      db,
      deps,
    );
    expect(anotherWayRes.accepted).toBe(true);
    expect(anotherWayRes.activeActivity?.title).toBe("Split the Move at Zero");

    // 4. Learner reviews and acknowledges the alternative representation
    const ackRes = await respondToOpenLesson(
      returningStudentId,
      lesson1.lessonId,
      anotherWayRes.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    expect(ackRes.accepted).toBe(true);

    // Inspect the compact context generated for returning learner
    const sources = findSources(TOPIC);
    const compactContext = await getCompactLearnerContext(returningStudentId, TOPIC, sources, db);
    expect(compactContext.hasPriorHistory).toBe(true);
    expect(compactContext.questionsAsked.some((q) => q.question.includes("cross zero"))).toBe(true);
    expect(compactContext.helpRequested.some((h) => h.kind === "another_way")).toBe(true);
    expect(
      compactContext.recentResponses.some(
        (r) => r.submittedAnswer === "-8" && r.isCorrect === false,
      ),
    ).toBe(true);
    expect(compactContext.stoppingPoint).toBeDefined();

    // Now returning learner starts a NEW session on the same topic
    const lesson2 = await createOpenLesson(
      returningStudentId,
      { topic: TOPIC, level: 6 },
      db,
      deps,
    );
    expect(lesson2.status).toBe("ready");
    if (lesson2.status !== "ready") return;

    const started2 = await startOrResumeOpenLesson(returningStudentId, lesson2.lessonId, db, deps);

    // Assert that the planner adapted the opening specifically for the returning learner:
    expect(started2.lesson.title).toBe("Moving Right from -3: Crossing Zero");
    expect(started2.lesson.curiosityQuestion).toContain(
      "How does splitting a move at zero help us",
    );
    expect(started2.activeActivity?.title).toBe("Crossing Zero on the Number Line");

    const introConfig = started2.activeActivity?.config as { headline?: string; body?: string };
    expect(introConfig.headline).toContain("Zero is the bridge between negative and positive");
    expect(introConfig.body).toContain("You previously asked why we cross zero");

    // Advance to step 2: fresh application question for returning learner
    const step1Next = await respondToOpenLesson(
      returningStudentId,
      lesson2.lessonId,
      started2.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    expect(step1Next.activeActivity?.title).toBe("Fresh Move: Start at -4, Move 6 Right");
    const numConfig = step1Next.activeActivity?.config as { prompt?: string };
    expect(numConfig.prompt).toContain("start at -4 on the number line and move 6 units right");
  });

  it("new learner with no history receives standard foundational opening on the same objective", async () => {
    const newStudentId = await createTestStudent("new_learner");
    const deps = makeDeps();

    // Verify context for new learner has no history
    const sources = findSources(TOPIC);
    const compactContext = await getCompactLearnerContext(newStudentId, TOPIC, sources, db);
    expect(compactContext.hasPriorHistory).toBe(false);
    expect(compactContext.questionsAsked).toHaveLength(0);
    expect(compactContext.helpRequested).toHaveLength(0);
    expect(compactContext.recentResponses).toHaveLength(0);
    expect(compactContext.stoppingPoint).toBeUndefined();

    // Start session for new learner on the same topic
    const created = await createOpenLesson(newStudentId, { topic: TOPIC, level: 6 }, db, deps);
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(newStudentId, created.lessonId, db, deps);

    // Assert standard new learner opening
    expect(started.lesson.title).toBe("Moving Right from -3");
    expect(started.lesson.curiosityQuestion).toBe(
      "Why do we cross zero into positive numbers when adding 5 to -3 on a number line?",
    );
    expect(started.activeActivity?.title).toBe("Moving Right on the Number Line");
    const introConfig = started.activeActivity?.config as { headline?: string };
    expect(introConfig.headline).toContain(
      "Adding a positive number moves right on the number line",
    );
  });

  it("enforces strict learner isolation: Student A's history never leaks to Student B", async () => {
    const studentA = await createTestStudent("iso_a");
    const studentB = await createTestStudent("iso_b");
    const deps = makeDeps();

    // Student A has a rich session with a question
    const lessonA = await createOpenLesson(studentA, { topic: TOPIC, level: 6 }, db, deps);
    expect(lessonA.status).toBe("ready");
    if (lessonA.status !== "ready") return;

    const startedA = await startOrResumeOpenLesson(studentA, lessonA.lessonId, db, deps);
    await respondToOpenLesson(
      studentA,
      lessonA.lessonId,
      startedA.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    const resA = await startOrResumeOpenLesson(studentA, lessonA.lessonId, db, deps);

    await askOpenLessonQuestion(
      studentA,
      lessonA.lessonId,
      resA.activeActivity!.id,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );

    // Now inspect Student B's context for the exact same topic
    const sources = findSources(TOPIC);
    const contextB = await getCompactLearnerContext(studentB, TOPIC, sources, db);
    expect(contextB.hasPriorHistory).toBe(false);
    expect(contextB.questionsAsked).toHaveLength(0);
    expect(contextB.helpRequested).toHaveLength(0);

    const promptTextB = formatLearnerContextForPrompt(contextB);
    expect(promptTextB).toContain("This is a new learner with no previous sessions on this topic");
    expect(promptTextB).not.toContain("cross zero");
    expect(promptTextB).not.toContain(studentA);
  });

  it("preserves provenance: verified beliefs, practice observations, and model hypotheses remain distinct with timestamps and assistance status", async () => {
    const studentId = await createTestStudent("provenance");
    const deps = makeDeps();

    // Add a verified curriculum belief for a seeded concept
    await db.insert(conceptBeliefs).values({
      studentId,
      conceptId: "MATH-FRAC-EQUIV",
      status: "developing",
      demonstratedAt: new Date("2026-11-01T10:00:00Z"),
      lastEvidenceAt: new Date("2026-11-01T10:00:00Z"),
    });

    // Create and run an open practice session
    const lesson = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
    expect(lesson.status).toBe("ready");
    if (lesson.status !== "ready") return;

    const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    const step1 = started.activeActivity!;
    await respondToOpenLesson(
      studentId,
      lesson.lessonId,
      step1.id,
      { acknowledged: true },
      db,
      deps,
    );

    const step2Res = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    const step2 = step2Res.activeActivity!;

    // Ask a question (assistance)
    await askOpenLessonQuestion(
      studentId,
      lesson.lessonId,
      step2.id,
      "How do I know which direction to move?",
      undefined,
      db,
      deps,
    );

    // Answer correctly after assistance
    await respondToOpenLesson(studentId, lesson.lessonId, step2.id, { answer: "2" }, db, deps);

    const sources = findSources(TOPIC);
    const ctx = await getCompactLearnerContext(studentId, TOPIC, sources, db);

    // 1. Verified belief provenance
    expect(ctx.verifiedBeliefs.length).toBeGreaterThan(0);
    const firstBelief = ctx.verifiedBeliefs[0];
    expect(firstBelief).toBeDefined();
    expect(firstBelief!.provenance).toBe("verified_belief");
    expect(firstBelief!.conceptId).toBe("MATH-FRAC-EQUIV");
    expect(firstBelief!.status).toBe("developing");
    expect(firstBelief!.updatedAt).toBeDefined();

    // 2. Practice observation provenance
    expect(ctx.recentResponses.length).toBeGreaterThan(0);
    const practiceResp = ctx.recentResponses.find((r) => r.submittedAnswer === "2");
    expect(practiceResp).toBeDefined();
    expect(practiceResp!.provenance).toBe("practice_observation");
    expect(practiceResp!.assistanceStatus).toBe("assisted");
    expect(practiceResp!.isCorrect).toBe(true);
    expect(practiceResp!.timestamp).toBeDefined();

    // 3. Questions asked
    expect(ctx.questionsAsked.some((q) => q.question.includes("which direction"))).toBe(true);

    // 4. Model hypothesis provenance
    expect(ctx.modelHypotheses.length).toBeGreaterThan(0);
    for (const h of ctx.modelHypotheses) {
      expect(h.provenance).toBe("model_hypothesis");
      expect(h.observedCount).toBeGreaterThanOrEqual(1);
    }

    // 5. Formatted prompt provenance tags
    const formatted = formatLearnerContextForPrompt(ctx);
    expect(formatted).toContain("[verified_belief]");
    expect(formatted).toContain("[practice_observation]");
    expect(formatted).toContain("[model_hypothesis]");
    expect(formatted).toContain("Do NOT treat past observations as permanent labels");
    expect(formatted).toContain("do not declare a misconception from a single answer");
  });

  it("supports fresh-start choice without deleting historical evidence", async () => {
    const studentId = await createTestStudent("fresh_start");
    const deps = makeDeps();

    // Session 1: Returning learner has history
    const lesson1 = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
    expect(lesson1.status).toBe("ready");
    if (lesson1.status !== "ready") return;

    const started1 = await startOrResumeOpenLesson(studentId, lesson1.lessonId, db, deps);
    await respondToOpenLesson(
      studentId,
      lesson1.lessonId,
      started1.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );

    const step2Res = await startOrResumeOpenLesson(studentId, lesson1.lessonId, db, deps);
    await askOpenLessonQuestion(
      studentId,
      lesson1.lessonId,
      step2Res.activeActivity!.id,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );
    await respondToOpenLesson(
      studentId,
      lesson1.lessonId,
      step2Res.activeActivity!.id,
      { answer: "-8", deferMissAction: true },
      db,
      deps,
    );
    await respondToOpenLesson(
      studentId,
      lesson1.lessonId,
      step2Res.activeActivity!.id,
      { missChoice: "another_way" },
      db,
      deps,
    );

    // Session 2: Learner explicitly requests freshStart: true
    const lesson2 = await createOpenLesson(
      studentId,
      { topic: TOPIC, level: 6, freshStart: true },
      db,
      deps,
    );
    expect(lesson2.status).toBe("ready");
    if (lesson2.status !== "ready") return;

    const started2 = await startOrResumeOpenLesson(studentId, lesson2.lessonId, db, deps);

    // Assert that freshStart yields the standard opening, NOT the returning learner opening
    expect(started2.lesson.title).toBe("Moving Right from -3");
    expect(started2.activeActivity?.title).toBe("Moving Right on the Number Line");

    // Critical: Verify that historical evidence in the database was NOT deleted
    const allSessions = await db
      .select()
      .from(learningSessions)
      .where(eq(learningSessions.studentId, studentId));
    expect(allSessions.length).toBe(2);

    const allEvents = await db.select().from(events).where(eq(events.studentId, studentId));
    expect(allEvents.length).toBeGreaterThan(0);
  });

  it("preserves delivered activity when resuming and through page refresh", async () => {
    const studentId = await createTestStudent("resume");
    const deps = makeDeps();

    const lesson = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
    expect(lesson.status).toBe("ready");
    if (lesson.status !== "ready") return;

    // First resume / load
    const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    const initialActivityId = started.activeActivity?.id;
    const initialTitle = started.activeActivity?.title;
    expect(initialActivityId).toBeDefined();

    // Second resume (simulating browser page refresh)
    const refreshed = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    expect(refreshed.activeActivity?.id).toBe(initialActivityId);
    expect(refreshed.activeActivity?.title).toBe(initialTitle);
    expect(refreshed.currentActivityIndex).toBe(started.currentActivityIndex);
  });

  it("maintains non-negotiable mastery invariants: generated practice never alters concept beliefs or records curriculum attempts", async () => {
    const studentId = await createTestStudent("mastery_invariants");
    const deps = makeDeps();

    // Pre-check: No attempts exist
    const initialAttempts = await db
      .select()
      .from(attempts)
      .where(eq(attempts.studentId, studentId));
    expect(initialAttempts).toHaveLength(0);

    // Pre-check: No concept beliefs exist
    const initialBeliefs = await db
      .select()
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, studentId));
    expect(initialBeliefs).toHaveLength(0);

    // Complete generated open practice steps
    const lesson = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
    expect(lesson.status).toBe("ready");
    if (lesson.status !== "ready") return;

    const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    await respondToOpenLesson(
      studentId,
      lesson.lessonId,
      started.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    const step2Res = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    await respondToOpenLesson(
      studentId,
      lesson.lessonId,
      step2Res.activeActivity!.id,
      { answer: "2" },
      db,
      deps,
    );

    // Post-check: Still 0 attempts (Non-negotiables #1 & #3)
    const postAttempts = await db.select().from(attempts).where(eq(attempts.studentId, studentId));
    expect(postAttempts).toHaveLength(0);

    // Post-check: Still 0 concept beliefs (Non-negotiables #1 & #3)
    const postBeliefs = await db
      .select()
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, studentId));
    expect(postBeliefs).toHaveLength(0);
  });

  it("strictly excludes personal identifiers from planner prompt and compact context", async () => {
    const studentId = await createTestStudent("anonymity_check");
    const deps = makeDeps();

    const lesson = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
    if (lesson.status !== "ready") return;

    const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
    await respondToOpenLesson(
      studentId,
      lesson.lessonId,
      started.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    const step2Res = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);

    await askOpenLessonQuestion(
      studentId,
      lesson.lessonId,
      step2Res.activeActivity!.id,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );

    const sources = findSources(TOPIC);
    const ctx = await getCompactLearnerContext(studentId, TOPIC, sources, db);
    const formatted = formatLearnerContextForPrompt(ctx);

    // Verify personal identifiers are absent
    expect(formatted).not.toContain(studentId);
    expect(formatted).not.toContain("Context Student");
    expect(formatted).not.toContain("stu_");
    expect(formatted).not.toContain("org_");
    expect(formatted).not.toContain("coh_");
  });
});
