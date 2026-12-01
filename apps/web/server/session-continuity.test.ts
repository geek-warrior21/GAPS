import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  and,
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  getDb,
  learningSessions,
  seedDatabase,
  studentState,
  syncContent,
  users,
} from "@gaps/db";
import { SCI_CONDUCTORS_LESSON } from "@gaps/content";
import { MockProvider } from "@gaps/ai";
import { createAuthSession } from "./auth/session";
import {
  generateDomainId,
  getWorldsHome,
  startDailyQuestSession,
  startLearningSession,
  startWorldQuickCheck,
} from "./session/engine";
import { startOrResumeLessonSession, submitLessonActivityResponse } from "./lesson/service";
import { OpenTopicEngine } from "./open-topic/engine";
import {
  createOpenLesson,
  respondToOpenLesson,
  startOrResumeOpenLesson,
} from "./open-topic/session";
import { GET as getSessionHandler } from "@/app/api/v1/sessions/[sessionId]/route";
import { POST as attemptHandler } from "@/app/api/v1/sessions/[sessionId]/attempt/route";
import { extractItemViewFromStep } from "./intel/runtime-helper";

describe("Batch 3 Regressions: Session Continuity (R5–R9)", () => {
  const db = getDb();
  const createdStudentIds: string[] = [];
  let seq = 0;

  async function createFreshStudent(
    label: string,
  ): Promise<{ studentId: string; worldId: string }> {
    seq += 1;
    const id = `stu_cont_${label}_${Date.now()}_${seq}`;
    const worldId = `wld_cont_${label}_${Date.now()}_${seq}`;
    createdStudentIds.push(id);

    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Continuity ${label}`,
      username: `cont_${label}_${Date.now()}_${seq}`,
      pinHash: "hash",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId: id,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_cont_${label}_${Date.now()}_${seq}`,
      studentId: id,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "CONT-TEST",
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

    return { studentId: id, worldId };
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

  it("R5: Starting practice, quest, or quick check does not abandon in-progress lessons", async () => {
    const { studentId, worldId } = await createFreshStudent("r5");

    // Start both a fixed lesson and an adaptive lesson, advancing each by 1 step
    const fixed = await startOrResumeLessonSession(studentId, SCI_CONDUCTORS_LESSON.lessonId, db);
    await submitLessonActivityResponse(
      studentId,
      SCI_CONDUCTORS_LESSON.lessonId,
      fixed.activeActivity!.id,
      { completed: true },
      db,
    );

    const adaptive = await startOrResumeLessonSession(
      studentId,
      "lesson-maths-frac-part-adaptive",
      db,
    );
    await submitLessonActivityResponse(
      studentId,
      "lesson-maths-frac-part-adaptive",
      adaptive.activeActivity!.id,
      { completed: true },
      db,
    );

    // Now start practice, daily quest, and quick check
    await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: "MATH-FRAC-PART", budgetS: 900 },
      db,
    );
    await startDailyQuestSession(studentId, db);
    await startWorldQuickCheck(studentId, worldId, db);

    // Both lessons must still be active and resume with their saved progress
    const repo = createStudentRepo(studentId, db);
    const fixedRow = await repo.getSession(fixed.session.id);
    const adaptiveRow = await repo.getSession(adaptive.session.id);

    expect(fixedRow?.status).toBe("active");
    expect(adaptiveRow?.status).toBe("active");

    const resumedFixed = await startOrResumeLessonSession(
      studentId,
      SCI_CONDUCTORS_LESSON.lessonId,
      db,
    );
    expect(resumedFixed.session.id).toBe(fixed.session.id);
    expect(resumedFixed.currentActivityIndex).toBe(1);

    const resumedAdaptive = await startOrResumeLessonSession(
      studentId,
      "lesson-maths-frac-part-adaptive",
      db,
    );
    expect(resumedAdaptive.session.id).toBe(adaptive.session.id);
    expect(resumedAdaptive.completedActivities.length).toBeGreaterThanOrEqual(1);
  });

  it("R6: Home activeSession exposes lessonId for lessons and GET /sessions/[id] reopens the exact practice session", async () => {
    const { studentId, worldId } = await createFreshStudent("r6");
    const auth = await createAuthSession(studentId, "personal", db);

    // 1. Practice session resume via GET /api/v1/sessions/[sessionId]
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: "MATH-FRAC-PART", budgetS: 900 },
      db,
    );

    const home1 = await getWorldsHome(studentId, db);
    expect(home1.continue?.activeSession?.id).toBe(started.session.id);
    expect(home1.continue?.activeSession?.mode).toBe("learn");
    expect(home1.continue?.activeSession?.lessonId).toBeNull();

    const resumeRes = await getSessionHandler(
      new Request(`http://localhost/api/v1/sessions/${started.session.id}`, {
        headers: { Cookie: `gaps_session=${auth.token}` },
      }),
      { params: Promise.resolve({ sessionId: started.session.id }) },
    );
    expect(resumeRes.status).toBe(200);
    const resumedBody = await resumeRes.json();
    expect(resumedBody.session.id).toBe(started.session.id);
    expect(resumedBody.session.status).toBe("active");
    expect(resumedBody.step).toEqual(started.initialStep);

    // Confirm no duplicate session was created and original was not abandoned
    const practiceSessions = await db
      .select()
      .from(learningSessions)
      .where(and(eq(learningSessions.studentId, studentId), eq(learningSessions.mode, "learn")));
    expect(practiceSessions).toHaveLength(1);
    expect(practiceSessions[0]!.status).toBe("active");

    // 2. Lesson session active on Home exposes its lessonId so Home routes to /lesson/<lessonId>
    const lesson = await startOrResumeLessonSession(
      studentId,
      "lesson-maths-frac-part-adaptive",
      db,
    );
    const home2 = await getWorldsHome(studentId, db);
    expect(home2.continue?.activeSession?.id).toBe(lesson.session.id);
    expect(home2.continue?.activeSession?.mode).toBe("lesson");
    expect(home2.continue?.activeSession?.lessonId).toBe("lesson-maths-frac-part-adaptive");
  });

  it("R7: Concurrent and repeated lesson starts never create duplicate active sessions", async () => {
    const { studentId } = await createFreshStudent("r7");

    // 1. Concurrent fixed-lesson starts
    const fixedStarts = await Promise.all(
      Array.from({ length: 5 }, () =>
        startOrResumeLessonSession(studentId, SCI_CONDUCTORS_LESSON.lessonId, db),
      ),
    );
    const fixedIds = new Set(fixedStarts.map((r) => r.session.id));
    expect(fixedIds.size).toBe(1);

    // Repeated refresh also returns same session
    const fixedRefresh = await startOrResumeLessonSession(
      studentId,
      SCI_CONDUCTORS_LESSON.lessonId,
      db,
    );
    expect(fixedRefresh.session.id).toBe(fixedStarts[0]!.session.id);

    // 2. Concurrent adaptive-lesson starts
    const adaptiveStarts = await Promise.all(
      Array.from({ length: 5 }, () =>
        startOrResumeLessonSession(studentId, "lesson-maths-frac-part-adaptive", db),
      ),
    );
    const adaptiveIds = new Set(adaptiveStarts.map((r) => r.session.id));
    expect(adaptiveIds.size).toBe(1);

    // Verify DB has strictly 2 active lesson rows total (1 fixed + 1 adaptive)
    const activeLessonRows = await db
      .select()
      .from(learningSessions)
      .where(
        and(
          eq(learningSessions.studentId, studentId),
          eq(learningSessions.mode, "lesson"),
          eq(learningSessions.status, "active"),
        ),
      );
    expect(activeLessonRows).toHaveLength(2);
  });

  it("R8: Fixed and adaptive lesson sessions are found by exact lessonId beyond 5 and 20 newer sessions", async () => {
    const { studentId } = await createFreshStudent("r8");
    const repo = createStudentRepo(studentId, db);

    // Start both a fixed lesson and an adaptive lesson first
    const fixed = await startOrResumeLessonSession(studentId, SCI_CONDUCTORS_LESSON.lessonId, db);
    const adaptive = await startOrResumeLessonSession(
      studentId,
      "lesson-maths-frac-part-adaptive",
      db,
    );

    // Insert 25 newer active lesson sessions with other lessonIds
    const baseTime = Date.now() + 60_000;
    for (let i = 0; i < 25; i++) {
      await repo.createSession({
        id: generateDomainId("session"),
        mode: "lesson",
        focusConceptId: null,
        status: "active",
        budgetS: 1200,
        stepSeq: 1,
        startedAt: new Date(baseTime + i * 1000),
        counters: { lessonId: `open-dummy-${i}` },
        plan: {},
      });
    }

    // Both original sessions must still be resumed and accept submissions without 404
    const resumedFixed = await startOrResumeLessonSession(
      studentId,
      SCI_CONDUCTORS_LESSON.lessonId,
      db,
    );
    expect(resumedFixed.session.id).toBe(fixed.session.id);

    const fixedResp = await submitLessonActivityResponse(
      studentId,
      SCI_CONDUCTORS_LESSON.lessonId,
      fixed.activeActivity!.id,
      { completed: true },
      db,
    );
    expect(fixedResp.accepted).toBe(true);

    const resumedAdaptive = await startOrResumeLessonSession(
      studentId,
      "lesson-maths-frac-part-adaptive",
      db,
    );
    expect(resumedAdaptive.session.id).toBe(adaptive.session.id);

    const adaptiveResp = await submitLessonActivityResponse(
      studentId,
      "lesson-maths-frac-part-adaptive",
      adaptive.activeActivity!.id,
      { completed: true },
      db,
    );
    expect(adaptiveResp.accepted).toBe(true);
  });

  it("R9: Abandoned open-topic sessions return no activeActivity and reject submissions with 409 SESSION_ABANDONED", async () => {
    const { studentId } = await createFreshStudent("r9");
    const mockEngine = new OpenTopicEngine(
      {
        providerName: "mock",
        model: "mock-v1",
        generate: (req) => new MockProvider().generate(req),
      },
      5000,
    );
    const deps = { resolveEngine: async () => ({ engine: mockEngine }) };

    const created = await createOpenLesson(
      studentId,
      { topic: "photosynthesis", level: 6 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);
    expect(started.activeActivity).toBeDefined();
    const firstActivityId = started.activeActivity!.id;

    // Answer step 1 so it is resolved, then abandon the session
    const step1Res = await respondToOpenLesson(
      studentId,
      created.lessonId,
      firstActivityId,
      { completed: true },
      db,
      deps,
    );
    expect(step1Res.accepted).toBe(true);
    const secondActivityId = step1Res.activeActivity!.id;

    // Mark session abandoned
    await createStudentRepo(studentId, db).updateSession(started.session.id, {
      status: "abandoned",
      endedAt: new Date(),
    });

    // Resuming an abandoned session returns status "abandoned" and activeActivity undefined
    const afterAbandon = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);
    expect(afterAbandon.session.status).toBe("abandoned");
    expect(afterAbandon.isCompleted).toBe(false);
    expect(afterAbandon.activeActivity).toBeUndefined();

    // Submitting either the already-answered step or the unresolved step returns 409 SESSION_ABANDONED (never loops)
    await expect(
      respondToOpenLesson(
        studentId,
        created.lessonId,
        firstActivityId,
        { completed: true },
        db,
        deps,
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: "SESSION_ABANDONED" });

    await expect(
      respondToOpenLesson(
        studentId,
        created.lessonId,
        secondActivityId,
        { completed: true },
        db,
        deps,
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: "SESSION_ABANDONED" });
  });

  it("R23: Session attempt reproduces 'Learning session not found' on switched accounts/missing session, rejects unauthenticated calls with 401, and resumes valid quest session", async () => {
    const { studentId: studentAId } = await createFreshStudent("r23_a");
    const { studentId: studentBId } = await createFreshStudent("r23_b");
    const authA = await createAuthSession(studentAId, "personal", db);
    const authB = await createAuthSession(studentBId, "personal", db);

    // 1. Student A starts a daily quest session
    const questSessionA = await startDailyQuestSession(studentAId, db);
    expect(questSessionA.session.mode).toBe("quest");
    const questItemA = extractItemViewFromStep(questSessionA.initialStep);
    expect(questItemA).not.toBeNull();
    const questItemId = questItemA!.id;

    // 2. Expired / missing authentication leads to 401 UNAUTHORIZED
    const unauthAttemptRes = await attemptHandler(
      new Request(`http://localhost/api/v1/sessions/${questSessionA.session.id}/attempt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
          itemInstanceId: questItemId,
          rawAnswer: "1/2",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        }),
      }),
      { params: Promise.resolve({ sessionId: questSessionA.session.id }) },
    );
    expect(unauthAttemptRes.status).toBe(401);
    const unauthBody = await unauthAttemptRes.json();
    expect(unauthBody.error?.code).toBe("UNAUTHORIZED");

    // 3. Reproduce "Learning session not found" (404 SESSION_NOT_FOUND) when account switched to Student B
    // Student B's auth token submits against Student A's quest session.
    // Principal scoping ensures Student B cannot see Student A's session.
    const crossStudentRes = await attemptHandler(
      new Request(`http://localhost/api/v1/sessions/${questSessionA.session.id}/attempt`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `gaps_session=${authB.token}`,
        },
        body: JSON.stringify({
          clientAttemptId: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
          itemInstanceId: questItemId,
          rawAnswer: "1/2",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        }),
      }),
      { params: Promise.resolve({ sessionId: questSessionA.session.id }) },
    );
    expect(crossStudentRes.status).toBe(404);
    const crossStudentBody = await crossStudentRes.json();
    expect(crossStudentBody.error?.code).toBe("SESSION_NOT_FOUND");
    expect(crossStudentBody.error?.message).toBe("Learning session not found");

    // 4. Also reproduces 404 SESSION_NOT_FOUND on non-existent/stale session ID
    const staleSessionRes = await attemptHandler(
      new Request("http://localhost/api/v1/sessions/ses_nonexistent_01/attempt", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `gaps_session=${authA.token}`,
        },
        body: JSON.stringify({
          clientAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
          itemInstanceId: questItemId,
          rawAnswer: "1/2",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        }),
      }),
      { params: Promise.resolve({ sessionId: "ses_nonexistent_01" }) },
    );
    expect(staleSessionRes.status).toBe(404);
    const staleSessionBody = await staleSessionRes.json();
    expect(staleSessionBody.error?.code).toBe("SESSION_NOT_FOUND");
    expect(staleSessionBody.error?.message).toBe("Learning session not found");

    // 5. Valid session resumes: calling startDailyQuestSession returns existing active quest session
    const resumedQuestSession = await startDailyQuestSession(studentAId, db);
    expect(resumedQuestSession.session.id).toBe(questSessionA.session.id);
    expect(resumedQuestSession.session.status).toBe("active");
    expect(resumedQuestSession.initialStep).toEqual(questSessionA.initialStep);

    // 6. Submitting with valid student owner accepts answer (200 OK)
    const validAttemptRes = await attemptHandler(
      new Request(`http://localhost/api/v1/sessions/${questSessionA.session.id}/attempt`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `gaps_session=${authA.token}`,
        },
        body: JSON.stringify({
          clientAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000003",
          itemInstanceId: questItemId,
          rawAnswer: "1/2",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        }),
      }),
      { params: Promise.resolve({ sessionId: questSessionA.session.id }) },
    );
    expect(validAttemptRes.status).toBe(200);
    const validAttemptBody = await validAttemptRes.json();
    expect(validAttemptBody.outcome).toBeDefined();
  });
});
