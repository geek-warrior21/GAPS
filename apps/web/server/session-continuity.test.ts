import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  and,
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  getDb,
  learningSessions,
  seedDatabase,
  studentState,
  syncContent,
  users,
} from "@gaps/db";
import { createAuthSession } from "./auth/session";
import {
  getWorldsHome,
  processSessionAttempt,
  requestSessionHelp,
  startDailyQuestSession,
  startLearningSession,
} from "./session/engine";
import { createStudentRepo } from "@gaps/db";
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

  it("R6: Home activeSession and GET /sessions/[id] reopen the exact practice session", async () => {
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
  });

  // Ported from R7 ("Concurrent and repeated lesson starts never create duplicate active
  // sessions"): lessons are learn sessions now, so the rule applies to them.
  it("R7: concurrent and repeated learn-session starts never create duplicate active sessions", async () => {
    const { studentId, worldId } = await createFreshStudent("r7");
    const starts = await Promise.all(
      Array.from({ length: 5 }, () =>
        startLearningSession(
          studentId,
          { mode: "learn", worldId, focusConceptId: "MATH-FRAC-PART", budgetS: 900 },
          db,
        ),
      ),
    );
    const active = await db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(and(eq(learningSessions.studentId, studentId), eq(learningSessions.status, "active")));
    expect(active).toHaveLength(1);
    expect(starts.map((s) => s.session.id)).toContain(active[0]!.id);

    // A repeated start (a refresh) leaves exactly one active session as well.
    await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: "MATH-FRAC-PART", budgetS: 900 },
      db,
    );
    const after = await db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(and(eq(learningSessions.studentId, studentId), eq(learningSessions.status, "active")));
    expect(after).toHaveLength(1);
  });

  // Ported from R9 ("Abandoned open-topic sessions … reject submissions"): an abandoned session
  // refuses new answers and help, records nothing, and never loops.
  it("R9: an abandoned session rejects new answers and help with SESSION_INACTIVE and records no attempt", async () => {
    const { studentId, worldId } = await createFreshStudent("r9");
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: "MATH-FRAC-PART", budgetS: 900 },
      db,
    );
    const view = extractItemViewFromStep(started.initialStep);
    expect(view).not.toBeNull();
    await createStudentRepo(studentId, db).updateSession(started.session.id, {
      status: "abandoned",
      endedAt: new Date(),
    });

    for (const clientAttemptId of [
      "99999999-9999-4999-8999-000000000001",
      "99999999-9999-4999-8999-000000000002",
    ]) {
      await expect(
        processSessionAttempt(
          studentId,
          started.session.id,
          {
            clientAttemptId,
            itemInstanceId: view!.id,
            rawAnswer: "1/2",
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 900,
          },
          db,
        ),
      ).rejects.toMatchObject({ statusCode: 400, code: "SESSION_INACTIVE" });
    }
    await expect(
      requestSessionHelp(studentId, started.session.id, { kind: "hint" }, db),
    ).rejects.toBeDefined();
    expect(
      await createStudentRepo(studentId, db).getAttemptsForSession(started.session.id),
    ).toEqual([]);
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
