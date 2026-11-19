import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  getDb,
  users,
  cohorts,
  consentRecords,
  featureFlags,
  hashPin,
  createStudentRepo,
  seedDatabase,
  syncContent,
  eq,
} from "@gaps/db";
import { MockProvider, type GenerateRequest, type GenerateResult } from "@gaps/ai";
import { createAuthSession } from "./auth/session";
import { OpenTopicEngine, type TextGenerator } from "./open-topic/engine";
import {
  type OpenTopicDeps,
  createOpenLesson,
  startOrResumeOpenLesson,
  askOpenLessonQuestion,
  respondToOpenLesson,
} from "./open-topic/session";
import { startOrResumeLessonSession } from "./lesson/service";
import { POST as askRouteHandler } from "@/app/api/v1/lessons/[lessonId]/ask/route";

type Handler = (req: GenerateRequest<unknown>) => unknown | { fail: "timeout" | "error" };

class ScriptedGenerator implements TextGenerator {
  readonly providerName = "scripted-test-double";
  readonly model = "none";
  readonly calls: GenerateRequest<unknown>[] = [];
  private readonly fallback = new MockProvider();

  constructor(private handler?: Handler) {}

  setHandler(handler: Handler | undefined) {
    this.handler = handler;
  }

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.calls.push(req as GenerateRequest<unknown>);
    const scripted = this.handler?.(req as GenerateRequest<unknown>);
    if (scripted === undefined) return this.fallback.generate(req);
    if (typeof scripted === "object" && scripted !== null && "fail" in scripted) {
      return { ok: false, reason: (scripted as { fail: "timeout" | "error" }).fail };
    }
    const parsed = req.schema.safeParse(scripted);
    return parsed.success
      ? { ok: true, value: parsed.data, usage: { inTok: 1, outTok: 1 } }
      : { ok: false, reason: "invalid_output" };
  }
}

const depsFor = (generator: TextGenerator): OpenTopicDeps => ({
  resolveEngine: async () => ({ engine: new OpenTopicEngine(generator, 1000) }),
});

describe("Open-topic 'Ask a question' contextual flow", () => {
  const db = getDb();
  let studentCounter = 0;

  beforeAll(async () => {
    await seedDatabase(db);
    await syncContent(db);
  });

  const createStudent = async (consent: "none" | "core_only" | "full" = "full", classAi = true) => {
    studentCounter += 1;
    const suffix = `${Date.now()}_${studentCounter}`;
    const studentId = `stu_ask_${suffix}`;
    const cohortId = `coh_ask_${suffix}`;
    const joinCode = `K${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    await db.insert(cohorts).values({
      id: cohortId,
      orgId: "org_01J00000000000000000000001",
      name: `Class ${studentCounter}`,
      grade: 7,
      joinCode,
      aiEnabled: classAi,
    });

    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId,
      displayName: `Ask Learner ${studentCounter}`,
      username: `asklearner_${suffix}`,
      pinHash: hashPin("123456"),
      status: "active",
      avatar: { color: "blue", icon: "spark" },
      settings: {},
    });

    const scopes =
      consent === "full"
        ? ["core_learning", "ai_free_text"]
        : consent === "core_only"
          ? ["core_learning"]
          : [];

    for (const scope of scopes) {
      await db.insert(consentRecords).values({
        id: `con_${studentId}_${scope}`,
        studentId,
        scope,
        method: "school_paper",
        evidenceRef: "REF",
        recordedBy: "usr_01J00000000000000000000001",
        grantedAt: new Date(),
      });
    }

    return studentId;
  };

  it("Demonstration (Class 7 maths): asks 'Why do we cross zero?' during explanation, sees answer in context, and continues", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    // 1. Start Class 7 maths moving right from -3 lesson
    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const initial = await startOrResumeLessonSession(studentId, created.lessonId, db);
    expect(initial.adaptive?.stepNumber).toBe(1);
    expect(initial.activeActivity?.type).toBe("intro");
    expect(initial.activeActivity?.title).toBe("Moving Right on the Number Line");

    const activityId = initial.activeActivity!.id;

    // 2. Learner asks "Why do we cross zero?" during this explanation step
    const askResult = await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      activityId,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );

    // 3. Receives age-appropriate answer connected to negative numbers & number line
    expect(askResult.activityId).toBe(activityId);
    expect(askResult.answer).toContain("Zero sits right between negative and positive numbers");
    expect(askResult.answer).toContain("cross zero");
    expect(askResult.qa).toHaveLength(1);
    expect(askResult.qa[0]!.question).toBe("Why do we cross zero?");
    expect(askResult.qa[0]!.answer).toBe(askResult.answer);

    // 4. Activity is still active and unmodified (learner can continue)
    const midSession = await startOrResumeLessonSession(studentId, created.lessonId, db);
    expect(midSession.adaptive?.stepNumber).toBe(1);
    expect(midSession.activeActivity?.id).toBe(activityId);
    expect(midSession.qa).toHaveLength(1);
    expect(midSession.qa?.[0]?.question).toBe("Why do we cross zero?");

    // 5. Learner continues the lesson at this same activity
    const responseResult = await respondToOpenLesson(
      studentId,
      created.lessonId,
      activityId,
      { acknowledged: true },
      db,
      deps,
    );

    expect(responseResult.accepted).toBe(true);
    // Advances to Step 2: "Start at -3, Move 5 Right"
    expect(responseResult.activeActivity?.title).toBe("Start at -3, Move 5 Right");
    expect(responseResult.activeActivity?.type).toBe("independent_check");
  });

  it("Context check: supplies topic, learning goal, prior step history, and current activity details to generator", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    if (created.status !== "ready") return;

    const session = await startOrResumeLessonSession(studentId, created.lessonId, db);
    const activityId = session.activeActivity!.id;

    generator.calls.length = 0; // Clear opening calls

    await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      activityId,
      "Can we count by 1 step at a time? user@example.com",
      undefined,
      db,
      deps,
    );

    expect(generator.calls).toHaveLength(1);
    const call = generator.calls[0]!;
    expect(call.purpose).toBe("tutor");
    // Context verifies topic and learning goal
    expect(call.input).toContain("TOPIC: Moving Right from -3 (maths, Class 7)");
    expect(call.input).toContain("LEARNING GOAL: Add a positive integer to a negative integer");
    expect(call.input).toContain("CURRENT ACTIVITY:");
    expect(call.input).toContain("Moving Right on the Number Line");
    // PII scrubbing verified
    expect(call.input).toContain(
      "<student_text>Can we count by 1 step at a time? [removed]</student_text>",
    );
    expect(call.input).not.toContain("user@example.com");
  });

  it("Answer protection: prevents answer leaks on unanswered assessments, marks assistance, and never establishes mastery", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    if (created.status !== "ready") return;

    // Advance past step 1 (intro) to step 2 (independent_check)
    const session = await startOrResumeLessonSession(studentId, created.lessonId, db);
    const step2Response = await respondToOpenLesson(
      studentId,
      created.lessonId,
      session.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );

    const step2 = step2Response.activeActivity!;
    expect(step2.type).toBe("independent_check");
    expect(step2.title).toBe("Start at -3, Move 5 Right");

    // Configure generator to attempt leaking the numeric answer "2"
    generator.setHandler(() => ({
      message: "The correct answer is 2.",
      actionType: "hint",
    }));

    // Learner asks a question before submitting the answer
    const askResult = await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      step2.id,
      "What is the answer?",
      undefined,
      db,
      deps,
    );

    // Leak was blocked! Safe conceptual guidance returned
    expect(askResult.answer).not.toContain("The correct answer is 2");
    expect(askResult.answer).toContain("Think carefully about the direction");

    // Assessment is marked as assisted!
    expect(askResult.assistanceStatus?.[step2.id]).toBe("assisted");

    // Answering correctly now does not establish mastery (provisional practice only)
    generator.setHandler(undefined);
    const answerResult = await respondToOpenLesson(
      studentId,
      created.lessonId,
      step2.id,
      { answer: "2" },
      db,
      deps,
    );

    expect(answerResult.isCorrect).toBe(true);
    expect(answerResult.sparksAwarded).toBe(0);

    const repo = createStudentRepo(studentId, db);
    const beliefs = await repo.getConceptBeliefs();
    expect(beliefs).toHaveLength(0); // Never updates belief reducer
  });

  it("Refresh and idempotency: preserves question and response across reload, and reuses clientMessageId", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    if (created.status !== "ready") return;

    const session = await startOrResumeLessonSession(studentId, created.lessonId, db);
    const activityId = session.activeActivity!.id;
    const clientMessageId = "a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d";

    const ask1 = await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      activityId,
      "Why do we cross zero?",
      clientMessageId,
      db,
      deps,
    );
    expect(ask1.qa).toHaveLength(1);

    // Replay with same clientMessageId -> idempotent, does not call generator again
    const callsBefore = generator.calls.length;
    const ask2 = await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      activityId,
      "Why do we cross zero?",
      clientMessageId,
      db,
      deps,
    );
    expect(generator.calls.length).toBe(callsBefore);
    expect(ask2.answer).toBe(ask1.answer);

    // Simulated refresh (startOrResumeOpenLesson)
    const refreshed = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);
    expect(refreshed.qa).toHaveLength(1);
    expect(refreshed.qa?.[0]?.question).toBe("Why do we cross zero?");
    expect(refreshed.qa?.[0]?.activityId).toBe(activityId);
  });

  it("Failure recovery: handles provider failure with clear retry, and preserves learner progress", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    if (created.status !== "ready") return;

    const session = await startOrResumeLessonSession(studentId, created.lessonId, db);
    const activityId = session.activeActivity!.id;

    // Simulate provider failure
    generator.setHandler(() => ({ fail: "timeout" }));

    await expect(
      askOpenLessonQuestion(
        studentId,
        created.lessonId,
        activityId,
        "Why do we cross zero?",
        undefined,
        db,
        deps,
      ),
    ).rejects.toThrow("We could not get an answer just now. Please try asking again.");

    // Progress is completely preserved: same step, no partial writes
    const intactSession = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);
    expect(intactSession.adaptive?.stepNumber).toBe(1);
    expect(intactSession.activeActivity?.id).toBe(activityId);
    expect(intactSession.qa ?? []).toHaveLength(0);

    // Retry succeeds
    generator.setHandler(undefined);
    const retryResult = await askOpenLessonQuestion(
      studentId,
      created.lessonId,
      activityId,
      "Why do we cross zero?",
      undefined,
      db,
      deps,
    );
    expect(retryResult.answer).toContain("Zero sits right between");
    expect(retryResult.qa).toHaveLength(1);
  });

  it("Privacy and consent controls: refuses questions without ai_free_text consent or when kill switch is on", async () => {
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("AI_ZDR_CONFIRMED", "true");

    try {
      // 1. No consent
      const studentNoConsent = await createStudent("core_only");
      const generator = new ScriptedGenerator();
      const deps = depsFor(generator);

      const created1 = await createOpenLesson(
        studentNoConsent,
        { topic: "Moving right from -3", level: 7 },
        db,
        deps,
      );
      if (created1.status !== "ready") return;

      const session1 = await startOrResumeLessonSession(studentNoConsent, created1.lessonId, db);

      await expect(
        askOpenLessonQuestion(
          studentNoConsent,
          created1.lessonId,
          session1.activeActivity!.id,
          "Why do we cross zero?",
          undefined,
          db,
          // Using real gateway permissions
          {},
        ),
      ).rejects.toThrow(/permission from your parent/);

      // 2. Kill switch active
      const studentFull = await createStudent("full");
      const created2 = await createOpenLesson(
        studentFull,
        { topic: "Moving right from -3", level: 7 },
        db,
        deps,
      );
      if (created2.status !== "ready") return;

      const session2 = await startOrResumeLessonSession(studentFull, created2.lessonId, db);

      await db
        .insert(featureFlags)
        .values({
          key: "llm_kill_switch",
          value: { enabled: true },
          updatedBy: "usr_01J00000000000000000000001",
        })
        .onConflictDoUpdate({
          target: featureFlags.key,
          set: { value: { enabled: true } },
        });

      try {
        await expect(
          askOpenLessonQuestion(
            studentFull,
            created2.lessonId,
            session2.activeActivity!.id,
            "Why do we cross zero?",
            undefined,
            db,
            {},
          ),
        ).rejects.toThrow(/switched off/);
      } finally {
        await db
          .update(featureFlags)
          .set({ value: { enabled: false } })
          .where(eq(featureFlags.key, "llm_kill_switch"));
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("POST /api/v1/lessons/[lessonId]/ask route guard: rejects unauthenticated callers and invalid payloads", async () => {
    const studentId = await createStudent("full");
    const generator = new ScriptedGenerator();
    const deps = depsFor(generator);

    const created = await createOpenLesson(
      studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    if (created.status !== "ready") return;

    // Unauthenticated
    const unauthReq = new Request("http://localhost:3000/api/v1/lessons/open-123/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activityId: "act_1", question: "Why?" }),
    });
    const unauthRes = await askRouteHandler(unauthReq, {
      params: Promise.resolve({ lessonId: created.lessonId }),
    });
    expect(unauthRes.status).toBe(401);

    // Authenticated student session
    const authSession = await createAuthSession(studentId, "personal", db);
    const studentReq = new Request("http://localhost:3000/api/v1/lessons/open-123/ask", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `gaps_session=${authSession.token}`,
      },
      body: JSON.stringify({ activityId: "act_1", question: "" }), // empty question -> validation error
    });
    const valRes = await askRouteHandler(studentReq, {
      params: Promise.resolve({ lessonId: created.lessonId }),
    });
    expect(valRes.status).toBe(400);
  });
});
