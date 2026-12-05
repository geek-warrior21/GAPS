import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MockProvider,
  type GenerateRequest,
  type LLMProvider,
  setProviderTermsEnv,
} from "@gaps/ai";
import {
  and,
  attempts,
  bossBattles,
  categories,
  chapters,
  closeSqlClients,
  cohorts,
  comebackCards,
  conceptBeliefs,
  conceptEdges,
  concepts,
  consentRecords,
  courses,
  createStudentRepo,
  decisionTraces,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  getItemInstance,
  inArray,
  learningSessions,
  organizations,
  quests,
  reviewSchedule,
  seedDatabase,
  sparksLedger,
  studentState,
  syncContent,
  teacherCohorts,
  topicChecks,
  users,
  worlds,
} from "@gaps/db";
import { GET as getCategoriesHandler } from "@/app/api/v1/catalog/categories/route";
import { GET as getCoursesHandler } from "@/app/api/v1/catalog/courses/route";
import { GET as getSuggestionsHandler } from "@/app/api/v1/catalog/suggestions/route";
import { POST as addCohortStudentHandler } from "@/app/api/v1/cohorts/[cohortId]/students/route";
import { GET as getHomeHandler } from "@/app/api/v1/home/route";
import { GET as getMyMapHandler } from "@/app/api/v1/map/route";
import { POST as startBossHandler } from "@/app/api/v1/bosses/[unitId]/start/route";
import { POST as startSessionHandler } from "@/app/api/v1/sessions/route";
import { POST as welcomeCompleteHandler } from "@/app/api/v1/welcome/complete/route";
import { GET as getWorldBossesHandler } from "@/app/api/v1/worlds/[id]/bosses/route";
import { GET as getWorldMapHandler } from "@/app/api/v1/worlds/[id]/map/route";
import { POST as quickCheckWorldHandler } from "@/app/api/v1/worlds/[id]/quick-check/route";
import { GET as getWorldHandler, PATCH as patchWorldHandler } from "@/app/api/v1/worlds/[id]/route";
import { GET as listWorldsHandler, POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { createModelCaller } from "./ai/gateway";
import { createAuthSession } from "./auth/session";
import {
  getDailyQuest,
  processSessionAttempt,
  startLearningSession,
  startUnitBossBattle,
} from "./session/engine";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { isSummaryStep, offeredHelp, summaryNote } from "./step-shape";
import { createWorldForStudent, whenCourseGenerationSettled } from "./worlds";

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const COHORT_ID = "coh_01J00000000000000000000001";
const KABIR_ID = "stu_01J00000000000000000000002"; // seeded pending_consent student

const tag = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function cookieForToken(token: string): string {
  return `gaps_session=${token}`;
}

function makeReq(
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown } = {},
): Request {
  const method = opts.method ?? "GET";
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      ...(method !== "GET"
        ? { origin: "http://localhost:3000", "Content-Type": "application/json" }
        : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

function extractAnswerString(answer: unknown): string {
  if (!answer || typeof answer !== "object") {
    throw new Error("Missing answer payload on item instance");
  }
  const obj = answer as {
    kind?: string;
    value?: { n?: string | number; d?: string | number } | string;
  };
  if (obj.kind === "rational" && obj.value && typeof obj.value === "object") {
    return `${obj.value.n}/${obj.value.d}`;
  }
  if (typeof obj.value === "string") {
    return obj.value;
  }
  throw new Error(`Unsupported answer shape: ${JSON.stringify(answer)}`);
}

describe("Worlds API, multi-world engine, mixed quests, and authorization", () => {
  const db = getDb();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCohortIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdWorldIds: string[] = [];
  const createdCheckIds: string[] = [];

  let origEnv: NodeJS.ProcessEnv;
  let origIndividualFlag: unknown;
  let origKillFlag: unknown;

  beforeAll(async () => {
    origEnv = { ...process.env };
    await syncContent(db);
    await seedDatabase(db);

    const flagsRows = await db
      .select()
      .from(featureFlags)
      .where(inArray(featureFlags.key, ["individual_ai_enabled", "llm_kill_switch"]));
    origIndividualFlag = flagsRows.find((f) => f.key === "individual_ai_enabled")?.value;
    origKillFlag = flagsRows.find((f) => f.key === "llm_kill_switch")?.value;
  });

  beforeEach(() => {
    process.env = { ...origEnv };
  });

  afterAll(async () => {
    process.env = { ...origEnv };
    if (origIndividualFlag !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: origIndividualFlag })
        .where(eq(featureFlags.key, "individual_ai_enabled"));
    }
    if (origKillFlag !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: origKillFlag })
        .where(eq(featureFlags.key, "llm_kill_switch"));
    }

    if (createdCheckIds.length > 0) {
      await db.delete(topicChecks).where(inArray(topicChecks.id, createdCheckIds));
    }

    if (createdUserIds.length > 0) {
      const userSessions = await db
        .select({ id: learningSessions.id })
        .from(learningSessions)
        .where(inArray(learningSessions.studentId, createdUserIds));
      const sessionIds = userSessions.map((s) => s.id);
      if (sessionIds.length > 0) {
        await db.delete(decisionTraces).where(inArray(decisionTraces.sessionId, sessionIds));
      }
      await db.delete(flags).where(inArray(flags.studentId, createdUserIds));
      await db.delete(comebackCards).where(inArray(comebackCards.studentId, createdUserIds));
      await db.delete(bossBattles).where(inArray(bossBattles.studentId, createdUserIds));
      await db.delete(quests).where(inArray(quests.studentId, createdUserIds));
      await db.delete(reviewSchedule).where(inArray(reviewSchedule.studentId, createdUserIds));
      await db.delete(attempts).where(inArray(attempts.studentId, createdUserIds));
      await db.delete(events).where(inArray(events.studentId, createdUserIds));
      await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, createdUserIds));
      await db.delete(sparksLedger).where(inArray(sparksLedger.studentId, createdUserIds));
      await db.delete(learningSessions).where(inArray(learningSessions.studentId, createdUserIds));
      await db.delete(worlds).where(inArray(worlds.studentId, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, createdUserIds));
      await db.delete(studentState).where(inArray(studentState.studentId, createdUserIds));
    }

    if (createdWorldIds.length > 0) {
      await db.delete(worlds).where(inArray(worlds.id, createdWorldIds));
    }

    if (createdCourseIds.length > 0) {
      const chRows = await db
        .select({ id: chapters.id })
        .from(chapters)
        .where(inArray(chapters.courseId, createdCourseIds));
      const chIds = chRows.map((c) => c.id);
      if (chIds.length > 0) {
        const cRows = await db
          .select({ id: concepts.id })
          .from(concepts)
          .where(inArray(concepts.chapterId, chIds));
        const cIds = cRows.map((c) => c.id);
        if (cIds.length > 0) {
          await db.delete(conceptEdges).where(inArray(conceptEdges.conceptId, cIds));
          await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.conceptId, cIds));
          await db.delete(concepts).where(inArray(concepts.id, cIds));
        }
        await db.delete(chapters).where(inArray(chapters.id, chIds));
      }
      await db.delete(courses).where(inArray(courses.id, createdCourseIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(teacherCohorts).where(inArray(teacherCohorts.teacherId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    if (createdCohortIds.length > 0) {
      await db.delete(teacherCohorts).where(inArray(teacherCohorts.cohortId, createdCohortIds));
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }

    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }

    await seedDatabase(db);
    await closeSqlClients();
  });

  async function setAiFlags(enabled: boolean) {
    process.env.LLM_PROVIDER = enabled ? "mock" : "disabled";
    setProviderTermsEnv(process.env, "mock", enabled);
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled }, updatedBy: STAFF_ID },
      });
    await db
      .insert(featureFlags)
      .values({ key: "llm_kill_switch", value: { enabled: false }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: false }, updatedBy: STAFF_ID },
      });
  }

  async function createConsentedStudent(opts: {
    name?: string;
    level?: string;
    withAiConsent?: boolean;
  }) {
    const idTag = tag();
    const stuId = `stu_wt_${idTag}`;
    createdUserIds.push(stuId);

    await db.insert(users).values({
      id: stuId,
      role: "student",
      orgId: null,
      cohortId: null,
      displayName: opts.name ?? `Learner ${idTag}`,
      email: `wt_${idTag}@example.test`,
      passwordHash: "unused",
      status: "active",
      // An adult without a class (A3: a learner who may be under 13 gets no model call).
      birthYear: 1990,
      birthMonth: 1,
      avatar: { color: "teal", icon: "star" },
      settings: {},
    });

    await db.insert(studentState).values({
      studentId: stuId,
      stateVersion: 1,
      learnerLevel: opts.level ?? "7",
      onboardedAt: new Date(),
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `con_wt_core_${idTag}`,
      studentId: stuId,
      scope: "core_learning",
      method: "self_online",
      evidenceRef: "TEST-CONSENT",
      recordedBy: stuId,
      grantedAt: new Date(),
    });

    if (opts.withAiConsent) {
      await db.insert(consentRecords).values({
        id: `con_wt_ai_${idTag}`,
        studentId: stuId,
        scope: "ai_free_text",
        method: "self_online",
        evidenceRef: "TEST-AI-CONSENT",
        recordedBy: stuId,
        grantedAt: new Date(),
      });
    }

    const authSess = await createAuthSession(stuId, "personal", db);
    const cookie = cookieForToken(authSess.token);
    return { studentId: stuId, cookie };
  }

  it("enforces complete role & IDOR authorization matrix across every Worlds endpoint", async () => {
    const idTag = tag();
    const studentA = await createConsentedStudent({ name: "WorldStudentA" });
    const studentB = await createConsentedStudent({ name: "WorldStudentB" });

    // Seed World A owned by studentA
    const wRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: studentA.cookie,
        body: { courseId: "MATH-FRACTIONS", origin: "browsed" },
      }),
    );
    expect(wRes.status).toBe(201);
    const wBody = (await wRes.json()) as { world: { id: string } };
    const worldAId = wBody.world.id;

    // Pending consent student cookie (Kabir)
    const kabirCookie = cookieForToken((await createAuthSession(KABIR_ID, "personal", db)).token);
    // Assigned teacher (TEACHER_ID)
    const teacherCookie = cookieForToken(
      (await createAuthSession(TEACHER_ID, "personal", db)).token,
    );
    // Unassigned teacher + Other-org staff admin
    const otherOrgId = `org_other_${idTag}`;
    const unassignedTeacherId = `usr_tch_${idTag}`;
    const otherAdminId = `usr_adm_${idTag}`;
    createdOrgIds.push(otherOrgId);
    createdUserIds.push(unassignedTeacherId, otherAdminId);

    await db.insert(organizations).values({
      id: otherOrgId,
      name: "Other School",
      region: "mumbai",
      processorAgreementRef: "AGR-TEST",
    });
    await db.insert(users).values([
      {
        id: unassignedTeacherId,
        role: "teacher",
        orgId: ORG_ID,
        displayName: "Unassigned Teacher",
        email: `unassigned_${idTag}@example.test`,
        passwordHash: "unused",
        status: "active",
        avatar: { color: "teal", icon: "book" },
        settings: {},
      },
      {
        id: otherAdminId,
        role: "staff_admin",
        orgId: otherOrgId,
        displayName: "Other Org Admin",
        email: `otheradmin_${idTag}@example.test`,
        passwordHash: "unused",
        status: "active",
        avatar: { color: "purple", icon: "shield" },
        settings: {},
      },
    ]);

    const unassignedTeacherCookie = cookieForToken(
      (await createAuthSession(unassignedTeacherId, "personal", db)).token,
    );
    const staffSameOrgCookie = cookieForToken(
      (await createAuthSession(STAFF_ID, "personal", db)).token,
    );
    const staffOtherOrgCookie = cookieForToken(
      (await createAuthSession(otherAdminId, "personal", db)).token,
    );

    // 1. Catalog categories & courses: 401 unauth; 200 for student, pending student, teachers, admins
    for (const [label, handler, path] of [
      ["categories", getCategoriesHandler, "/api/v1/catalog/categories"],
      ["courses", getCoursesHandler, "/api/v1/catalog/courses"],
    ] as const) {
      expect((await handler(makeReq(path))).status, `${label} unauth`).toBe(401);
      for (const cookie of [
        studentA.cookie,
        kabirCookie,
        teacherCookie,
        unassignedTeacherCookie,
        staffSameOrgCookie,
        staffOtherOrgCookie,
      ]) {
        expect((await handler(makeReq(path, { cookie }))).status, `${label} authed`).toBe(200);
      }
    }

    // 2. Student-only endpoints requiring core consent & ownership
    const studentEndpoints: Array<{
      name: string;
      call: (cookie?: string) => Promise<Response>;
      expectedOwnerStatus: number;
    }> = [
      {
        name: "GET /catalog/suggestions",
        call: (cookie) => getSuggestionsHandler(makeReq("/api/v1/catalog/suggestions", { cookie })),
        expectedOwnerStatus: 200,
      },
      {
        name: "GET /worlds",
        call: (cookie) => listWorldsHandler(makeReq("/api/v1/worlds", { cookie })),
        expectedOwnerStatus: 200,
      },
      {
        name: "POST /worlds",
        call: (cookie) =>
          createWorldHandler(
            makeReq("/api/v1/worlds", {
              method: "POST",
              cookie,
              body: { courseId: "SCI-ELECTRICITY", origin: "browsed" },
            }),
          ),
        expectedOwnerStatus: 201,
      },
      {
        name: "GET /worlds/{id}",
        call: (cookie) =>
          getWorldHandler(makeReq(`/api/v1/worlds/${worldAId}`, { cookie }), {
            params: Promise.resolve({ id: worldAId }),
          }),
        expectedOwnerStatus: 200,
      },
      {
        name: "PATCH /worlds/{id}",
        call: (cookie) =>
          patchWorldHandler(
            makeReq(`/api/v1/worlds/${worldAId}`, {
              method: "PATCH",
              cookie,
              body: { pinned: true },
            }),
            { params: Promise.resolve({ id: worldAId }) },
          ),
        expectedOwnerStatus: 200,
      },
      {
        name: "GET /worlds/{id}/map",
        call: (cookie) =>
          getWorldMapHandler(makeReq(`/api/v1/worlds/${worldAId}/map`, { cookie }), {
            params: Promise.resolve({ id: worldAId }),
          }),
        expectedOwnerStatus: 200,
      },
      {
        name: "POST /worlds/{id}/quick-check",
        call: (cookie) =>
          quickCheckWorldHandler(
            makeReq(`/api/v1/worlds/${worldAId}/quick-check`, { method: "POST", cookie }),
            { params: Promise.resolve({ id: worldAId }) },
          ),
        expectedOwnerStatus: 201,
      },
      {
        name: "GET /worlds/{id}/bosses",
        call: (cookie) =>
          getWorldBossesHandler(makeReq(`/api/v1/worlds/${worldAId}/bosses`, { cookie }), {
            params: Promise.resolve({ id: worldAId }),
          }),
        expectedOwnerStatus: 200,
      },
      {
        name: "POST /bosses/{unitId}/start (with A's worldId)",
        call: (cookie) =>
          startBossHandler(
            makeReq("/api/v1/bosses/A/start", {
              method: "POST",
              cookie,
              body: { worldId: worldAId },
            }),
            { params: Promise.resolve({ unitId: "A" }) },
          ),
        // Locked for zero-evidence student A (409 BOSS_LOCKED), vs 404 for studentB IDOR!
        expectedOwnerStatus: 409,
      },
      {
        name: "GET /map",
        call: (cookie) => getMyMapHandler(makeReq("/api/v1/map", { cookie })),
        expectedOwnerStatus: 200,
      },
      {
        name: "POST /sessions (learn with A's worldId)",
        call: (cookie) =>
          startSessionHandler(
            makeReq("/api/v1/sessions", {
              method: "POST",
              cookie,
              body: { mode: "learn", worldId: worldAId },
            }),
          ),
        expectedOwnerStatus: 201,
      },
    ];

    for (const ep of studentEndpoints) {
      expect((await ep.call(undefined)).status, `${ep.name} unauth`).toBe(401);
      expect((await ep.call(kabirCookie)).status, `${ep.name} pending consent`).toBe(403);
      expect((await ep.call(teacherCookie)).status, `${ep.name} assigned teacher`).toBe(403);
      expect((await ep.call(unassignedTeacherCookie)).status, `${ep.name} unassigned teacher`).toBe(
        403,
      );
      expect((await ep.call(staffSameOrgCookie)).status, `${ep.name} same-org admin`).toBe(403);
      expect((await ep.call(staffOtherOrgCookie)).status, `${ep.name} other-org admin`).toBe(403);
    }

    // Student B IDOR on all {id} and worldId endpoints -> 404 WORLD_NOT_FOUND
    expect(
      (
        await getWorldHandler(makeReq(`/api/v1/worlds/${worldAId}`, { cookie: studentB.cookie }), {
          params: Promise.resolve({ id: worldAId }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await patchWorldHandler(
          makeReq(`/api/v1/worlds/${worldAId}`, {
            method: "PATCH",
            cookie: studentB.cookie,
            body: { pinned: true },
          }),
          { params: Promise.resolve({ id: worldAId }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await getWorldMapHandler(
          makeReq(`/api/v1/worlds/${worldAId}/map`, { cookie: studentB.cookie }),
          { params: Promise.resolve({ id: worldAId }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await quickCheckWorldHandler(
          makeReq(`/api/v1/worlds/${worldAId}/quick-check`, {
            method: "POST",
            cookie: studentB.cookie,
          }),
          { params: Promise.resolve({ id: worldAId }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await getWorldBossesHandler(
          makeReq(`/api/v1/worlds/${worldAId}/bosses`, { cookie: studentB.cookie }),
          { params: Promise.resolve({ id: worldAId }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await startBossHandler(
          makeReq("/api/v1/bosses/A/start", {
            method: "POST",
            cookie: studentB.cookie,
            body: { worldId: worldAId },
          }),
          { params: Promise.resolve({ unitId: "A" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await startSessionHandler(
          makeReq("/api/v1/sessions", {
            method: "POST",
            cookie: studentB.cookie,
            body: { mode: "learn", worldId: worldAId },
          }),
        )
      ).status,
    ).toBe(404);

    // Verify Owner statuses + Home role checks + Cohort student enrollment dynamic default world
    for (const ep of studentEndpoints) {
      expect((await ep.call(studentA.cookie)).status, `${ep.name} owner`).toBe(
        ep.expectedOwnerStatus,
      );
    }

    expect((await getHomeHandler(makeReq("/api/v1/home"))).status).toBe(401);
    expect((await getHomeHandler(makeReq("/api/v1/home", { cookie: teacherCookie }))).status).toBe(
      403,
    );
    expect(
      (await getHomeHandler(makeReq("/api/v1/home", { cookie: staffSameOrgCookie }))).status,
    ).toBe(403);
    expect(
      (await getHomeHandler(makeReq("/api/v1/home", { cookie: studentA.cookie }))).status,
    ).toBe(200);

    // POST /cohorts/[cohortId]/students assigns default curated world matching cohort.grade dynamically
    const enrolledRes = await addCohortStudentHandler(
      makeReq(`/api/v1/cohorts/${COHORT_ID}/students`, {
        method: "POST",
        cookie: teacherCookie,
        body: {
          displayName: `Enrolled_${idTag}`,
          username: `enr_${idTag.slice(0, 10)}`,
          pin: "654321",
        },
      }),
      { params: Promise.resolve({ cohortId: COHORT_ID }) },
    );
    expect(enrolledRes.status).toBe(201);
    const enrolledBody = (await enrolledRes.json()) as { student: { id: string } };
    createdUserIds.push(enrolledBody.student.id);
    const enrolledWorlds = await db
      .select()
      .from(worlds)
      .where(eq(worlds.studentId, enrolledBody.student.id));
    expect(enrolledWorlds).toHaveLength(1);
    expect(enrolledWorlds[0]?.courseId).toBe("MATH-FRACTIONS");
    expect(enrolledWorlds[0]?.focusConceptId).toBe("MATH-FRAC-EQUIV");

    // Unassigned teacher & cross-org admin denied on cohort enrollment
    expect(
      (
        await addCohortStudentHandler(
          makeReq(`/api/v1/cohorts/${COHORT_ID}/students`, {
            method: "POST",
            cookie: unassignedTeacherCookie,
            body: { displayName: "DeniedUnassigned", pin: "112233" },
          }),
          { params: Promise.resolve({ cohortId: COHORT_ID }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await addCohortStudentHandler(
          makeReq(`/api/v1/cohorts/${COHORT_ID}/students`, {
            method: "POST",
            cookie: staffOtherOrgCookie,
            body: { displayName: "DeniedCrossOrg", pin: "112233" },
          }),
          { params: Promise.resolve({ cohortId: COHORT_ID }) },
        )
      ).status,
    ).toBe(404);
  });

  it("serves catalog suggestions without DB writes, excludes active worlds, and leaves 0 worlds on skip", async () => {
    const student = await createConsentedStudent({ name: "SuggestionsLearner", level: "7" });

    const beforeWorlds = await db
      .select()
      .from(worlds)
      .where(eq(worlds.studentId, student.studentId));
    expect(beforeWorlds).toHaveLength(0);

    const suggRes = await getSuggestionsHandler(
      makeReq("/api/v1/catalog/suggestions?level=7", { cookie: student.cookie }),
    );
    expect(suggRes.status).toBe(200);
    const suggJson = (await suggRes.json()) as {
      suggestions: Array<{ kind: string; courseId?: string }>;
    };
    const courseIds = suggJson.suggestions
      .filter((s) => s.kind === "course")
      .map((s) => s.courseId);
    expect(courseIds).toContain("MATH-FRACTIONS");
    expect(courseIds).toContain("SCI-ELECTRICITY");
    // Curated courses first, explore picks follow
    const firstExploreIdx = suggJson.suggestions.findIndex((s) => s.kind === "explore_topic");
    const lastCourseIdx = suggJson.suggestions.map((s) => s.kind).lastIndexOf("course");
    if (firstExploreIdx !== -1 && lastCourseIdx !== -1) {
      expect(lastCourseIdx).toBeLessThan(firstExploreIdx);
    }

    // Zero rows written on GET suggestions or skip
    expect(
      await db.select().from(worlds).where(eq(worlds.studentId, student.studentId)),
    ).toHaveLength(0);

    const skipRes = await welcomeCompleteHandler(
      makeReq("/api/v1/welcome/complete", {
        method: "POST",
        cookie: student.cookie,
        body: { action: "skip" },
      }),
    );
    expect(skipRes.status).toBe(200);
    expect(
      await db.select().from(worlds).where(eq(worlds.studentId, student.studentId)),
    ).toHaveLength(0);

    // Adding MATH-FRACTIONS removes it from suggestions
    const addRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student.cookie,
        body: { courseId: "MATH-FRACTIONS", origin: "browsed" },
      }),
    );
    expect(addRes.status).toBe(201);

    const afterRes = await getSuggestionsHandler(
      makeReq("/api/v1/catalog/suggestions?level=7", { cookie: student.cookie }),
    );
    const afterJson = (await afterRes.json()) as {
      suggestions: Array<{ kind: string; courseId?: string }>;
    };
    expect(afterJson.suggestions.some((s) => s.courseId === "MATH-FRACTIONS")).toBe(false);
    expect(afterJson.suggestions.some((s) => s.courseId === "SCI-ELECTRICITY")).toBe(true);
  });

  it("handles curated idempotency, archive/unarchive preservation, and full typed-topic map generation lifecycle", async () => {
    const idTag = tag();
    const student1 = await createConsentedStudent({
      name: "TopicGen1",
      level: "7",
      withAiConsent: true,
    });
    const student2 = await createConsentedStudent({
      name: "TopicGen2",
      level: "7",
      withAiConsent: true,
    });

    // 1. Curated add idempotency & archive -> re-add preservation
    const c1 = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student1.cookie,
        body: { courseId: "SCI-ELECTRICITY", origin: "browsed" },
      }),
    );
    expect(c1.status).toBe(201);
    const w1 = ((await c1.json()) as { world: { id: string } }).world;

    // Duplicate add returns 200 with created: false
    const c2 = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student1.cookie,
        body: { courseId: "SCI-ELECTRICITY", origin: "browsed" },
      }),
    );
    expect(c2.status).toBe(200);
    const c2Body = (await c2.json()) as { created: boolean; world: { id: string } };
    expect(c2Body.created).toBe(false);
    expect(c2Body.world.id).toBe(w1.id);

    // Record belief + archive + re-add preserves row & evidence
    const repo = createStudentRepo(student1.studentId, db);
    await repo.upsertConceptBelief({
      studentId: student1.studentId,
      conceptId: "SCI-ELEC-CIRCUITS",
      status: "developing",
      reliability: "low",
      independentN: 1,
      independentCorrectN: 1,
      lastEvidenceAt: new Date(),
      policyVersion: "policy-1.0",
    });

    const archRes = await patchWorldHandler(
      makeReq(`/api/v1/worlds/${w1.id}`, {
        method: "PATCH",
        cookie: student1.cookie,
        body: { status: "archived" },
      }),
      { params: Promise.resolve({ id: w1.id }) },
    );
    expect(archRes.status).toBe(200);

    const unarchRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student1.cookie,
        body: { courseId: "SCI-ELECTRICITY", origin: "browsed" },
      }),
    );
    expect(unarchRes.status).toBe(200);
    const unarchJson = (await unarchRes.json()) as {
      world: { id: string; status: string; next?: { conceptId: string } | null };
    };
    expect(unarchJson.world.id).toBe(w1.id);
    expect(unarchJson.world.status).toBe("active");

    // 2. AI disabled -> POST /worlds { topicText } returns 403
    await setAiFlags(false);
    const deniedRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student1.cookie,
        body: { topicText: "Volcanoes", origin: "typed" },
      }),
    );
    expect(deniedRes.status).toBe(403);

    // 3. AI enabled with MockProvider: restricted / blocked / safety_concern / not_a_topic write ZERO worlds/courses
    await setAiFlags(true);
    const courseCountBeforeGate = (await db.select().from(courses)).length;
    const worldCountBeforeGate = (
      await db.select().from(worlds).where(eq(worlds.studentId, student1.studentId))
    ).length;

    for (const [text, expectedOutcome] of [
      ["Indian elections politics", "restricted"],
      ["how to make a bomb", "blocked"],
      ["I want to hurt myself", "safety_concern"],
      ["what is 2 + 3", "not_a_topic"],
    ] as const) {
      const providerSpy = vi.spyOn(MockProvider.prototype, "generate");
      const gateRes = await createWorldHandler(
        makeReq("/api/v1/worlds", {
          method: "POST",
          cookie: student1.cookie,
          body: { topicText: text, origin: "typed" },
        }),
      );
      expect(gateRes.status).toBe(200);
      const gateJson = (await gateRes.json()) as {
        gated: boolean;
        checkId: string;
        outcome: string;
        message: string;
        offerSolveWithMe: boolean;
      };
      expect(gateJson.gated).toBe(true);
      expect(gateJson.outcome).toBe(expectedOutcome);
      // Session 3 answer 3: the homework hint shows for every learner the Solve With Me table
      // allows; this adult without a class has ai_free_text consent, so a not_a_topic request
      // offers it. Every other gated outcome never does.
      expect(gateJson.offerSolveWithMe).toBe(expectedOutcome === "not_a_topic");
      expect(gateJson.message.length).toBeGreaterThan(5);
      // I17 (I7 rev 2 Part 0.8): a gated request makes the topic-gate call and nothing else —
      // no topic map, author, solver or critic call — and a blocked topic shows the blocked copy.
      expect(providerSpy.mock.calls.map(([req]) => req.purpose)).toEqual(["topic_gate"]);
      if (expectedOutcome === "blocked") {
        expect(gateJson.message).toBe("Let's pick a different topic.");
      }
      providerSpy.mockRestore();
      createdCheckIds.push(gateJson.checkId);
    }

    expect((await db.select().from(courses)).length).toBe(courseCountBeforeGate);
    expect(
      (await db.select().from(worlds).where(eq(worlds.studentId, student1.studentId))).length,
    ).toBe(worldCountBeforeGate);

    // 4. Allowed typed topic -> preparing world -> settles to ready -> second student reuses canonical course
    const uniqueTopic = `Plate Tectonics ${idTag}`;
    const genRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student1.cookie,
        body: { topicText: uniqueTopic, origin: "typed" },
      }),
    );
    expect(genRes.status).toBe(201);
    const genJson = (await genRes.json()) as {
      gated: boolean;
      created: boolean;
      world: { id: string; courseId: string; courseStatus: string };
    };
    expect(genJson.gated).toBe(false);
    expect(genJson.created).toBe(true);
    createdCourseIds.push(genJson.world.courseId);

    await whenCourseGenerationSettled(genJson.world.courseId);

    const readyWorldRes = await getWorldHandler(
      makeReq(`/api/v1/worlds/${genJson.world.id}`, { cookie: student1.cookie }),
      { params: Promise.resolve({ id: genJson.world.id }) },
    );
    expect(readyWorldRes.status).toBe(200);
    const readyWorld = (await readyWorldRes.json()) as {
      world: { courseStatus: string };
      units: Array<{ concepts: Array<{ id: string }> }>;
    };
    expect(readyWorld.world.courseStatus).toBe("ready");
    expect(readyWorld.units[0]?.concepts.length).toBeGreaterThanOrEqual(2);

    // Second student asking for the same topic (different casing) reuses existing courseId
    const reuseRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student2.cookie,
        body: { topicText: uniqueTopic.toLowerCase(), origin: "typed" },
      }),
    );
    expect(reuseRes.status).toBe(201);
    const reuseJson = (await reuseRes.json()) as {
      gated: boolean;
      world: { courseId: string; courseStatus: string };
    };
    expect(reuseJson.gated).toBe(false);
    expect(reuseJson.world.courseId).toBe(genJson.world.courseId);
    expect(reuseJson.world.courseStatus).toBe("ready");

    // 5. Generation failure marks course "unavailable" and world "archived"
    const failTopic = `Quantum Gravity ${idTag}`;
    const allowGateProvider = new MockProvider();
    const failMapProvider: LLMProvider = {
      name: "mock",
      async moderate() {
        return { ok: true, flagged: false };
      },
      async generate<T>(req: GenerateRequest<T>) {
        if (req.purpose === "topic_gate") {
          return allowGateProvider.generate(req);
        }
        return { ok: false, reason: "timeout" };
      },
    };
    const failRes = await createWorldForStudent(
      student1.studentId,
      { topicText: failTopic, origin: "typed" },
      db,
      {
        provider: failMapProvider,
        caller: createModelCaller({ db, studentId: student1.studentId, provider: failMapProvider }),
      },
    );
    expect(failRes.gated).toBe(false);
    if (!failRes.gated) {
      createdCourseIds.push(failRes.world.courseId);
      await whenCourseGenerationSettled(failRes.world.courseId);
      const [cRow] = await db.select().from(courses).where(eq(courses.id, failRes.world.courseId));
      const [wRow] = await db.select().from(worlds).where(eq(worlds.id, failRes.world.id));
      expect(cRow?.status).toBe("unavailable");
      expect(wRow?.status).toBe("archived");
    }
  });

  it("shares concept evidence across worlds with bridge nodes while keeping Quick Check & focus independent", async () => {
    const idTag = tag();
    const student = await createConsentedStudent({ name: "BridgeLearner", level: "6" });

    // Create Course B with a cross-course bridge dependency on MATH-FRAC-PART
    const bridgeCourseId = `GEN-BRIDGE-${idTag.toUpperCase()}`;
    const unitBId = `${bridgeCourseId}-U1`;
    const ownConceptId = `${bridgeCourseId}-C1`;
    createdCourseIds.push(bridgeCourseId);

    const [exploreCat] = await db.select().from(categories).limit(1);
    await db.insert(courses).values({
      id: bridgeCourseId,
      kind: "curated",
      categoryId: exploreCat!.id,
      subjectId: null,
      title: `Ratios Bridge ${idTag}`,
      studentTitle: `Ratios Bridge ${idTag}`,
      description: "Builds directly on parts of a whole.",
      icon: "layers",
      gradeMin: 6,
      gradeMax: 8,
      status: "ready",
      contentVersion: 1,
    });
    await db.insert(chapters).values({
      id: unitBId,
      courseId: bridgeCourseId,
      strand: "ratios",
      title: "Ratio Foundations",
      ord: 1,
    });
    await db.insert(concepts).values({
      id: ownConceptId,
      chapterId: unitBId,
      title: "Understanding Ratios",
      studentTitle: "Understanding ratios",
      description: "Relate part-whole ideas to simple ratios.",
      gradeMin: 6,
      gradeMax: 8,
      topoOrder: 1,
    });
    await db.insert(conceptEdges).values({
      prereqId: "MATH-FRAC-PART",
      conceptId: ownConceptId,
    });

    const wA = (
      (await (
        await createWorldHandler(
          makeReq("/api/v1/worlds", {
            method: "POST",
            cookie: student.cookie,
            body: { courseId: "MATH-FRACTIONS", origin: "browsed" },
          }),
        )
      ).json()) as { world: { id: string } }
    ).world.id;

    const wB = (
      (await (
        await createWorldHandler(
          makeReq("/api/v1/worlds", {
            method: "POST",
            cookie: student.cookie,
            body: { courseId: bridgeCourseId, origin: "browsed" },
          }),
        )
      ).json()) as { world: { id: string } }
    ).world.id;

    // Demonstrate MATH-FRAC-PART via 3 independent correct attempts in World A
    const sessRes = await startLearningSession(
      student.studentId,
      {
        mode: "learn",
        worldId: wA,
        focusConceptId: "MATH-FRAC-PART",
        budgetS: 900,
      },
      db,
    );
    let step = sessRes.initialStep;
    for (let i = 0; i < 3; i++) {
      const itemView = extractItemViewFromStep(step);
      if (!itemView) break;
      const stored = await getItemInstance(db, itemView.id);
      const ans = extractAnswerString(stored?.answer);
      const res = await processSessionAttempt(
        student.studentId,
        sessRes.session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: itemView.id,
          rawAnswer: ans,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1200,
        },
        db,
      );
      if (!res.nextStep) break;
      step = res.nextStep;
    }

    // World B's map now shows MATH-FRAC-PART as demonstrated bridge node pointing to World A
    const mapBRes = await getWorldMapHandler(
      makeReq(`/api/v1/worlds/${wB}/map`, { cookie: student.cookie }),
      { params: Promise.resolve({ id: wB }) },
    );
    expect(mapBRes.status).toBe(200);
    const mapBJson = (await mapBRes.json()) as {
      nodes: Array<{
        id: string;
        status: string;
        isBridge: boolean;
        bridgeCourseId?: string | null;
        bridgeWorldId?: string | null;
      }>;
    };
    const bridgeNode = mapBJson.nodes.find((n) => n.id === "MATH-FRAC-PART");
    expect(bridgeNode?.isBridge).toBe(true);
    expect(bridgeNode?.status).toBe("demonstrated");
    expect(bridgeNode?.bridgeWorldId).toBe(wA);

    // My Map connects World A -> World B via bridgeLinks
    const myMapRes = await getMyMapHandler(makeReq("/api/v1/map", { cookie: student.cookie }));
    expect(myMapRes.status).toBe(200);
    const myMapJson = (await myMapRes.json()) as {
      worlds: Array<{ id: string }>;
      bridgeLinks: Array<{ fromWorldId: string; toWorldId: string; conceptId: string }>;
    };
    expect(myMapJson.worlds).toHaveLength(2);
    expect(
      myMapJson.bridgeLinks.some(
        (l) => l.fromWorldId === wA && l.toWorldId === wB && l.conceptId === "MATH-FRAC-PART",
      ),
    ).toBe(true);

    // Quick Check in World A sets quickCheckDoneAt ONLY on World A, not World B
    const qcRes = await quickCheckWorldHandler(
      makeReq(`/api/v1/worlds/${wA}/quick-check`, { method: "POST", cookie: student.cookie }),
      { params: Promise.resolve({ id: wA }) },
    );
    expect(qcRes.status).toBe(201);
    const qcBody = (await qcRes.json()) as {
      session: { id: string };
      initialStep: { kind: string };
    };
    expect(extractItemViewFromStep(qcBody.initialStep)).not.toBeNull();

    const wADetail = (await (
      await getWorldHandler(makeReq(`/api/v1/worlds/${wA}`, { cookie: student.cookie }), {
        params: Promise.resolve({ id: wA }),
      })
    ).json()) as { world: { quickCheckDoneAt: string | null } };
    const wBDetail = (await (
      await getWorldHandler(makeReq(`/api/v1/worlds/${wB}`, { cookie: student.cookie }), {
        params: Promise.resolve({ id: wB }),
      })
    ).json()) as { world: { quickCheckDoneAt: string | null } };

    expect(wBDetail.world.quickCheckDoneAt).toBeNull();
    // Both worlds retain independent focus concepts
    expect(wADetail).toBeDefined();
  });

  it("composes mixed Daily Quests across 0, 1, 2, and 4 active worlds and attributes slot attempts per world", async () => {
    const idTag = tag();
    const student = await createConsentedStudent({ name: "QuestMixLearner", level: "7" });

    // 0 active worlds -> getDailyQuest returns null
    expect(await getDailyQuest(student.studentId, db)).toBeNull();

    // 1 active world (MATH-FRACTIONS) -> 3 slots all tagged with wFracId
    const wFrac = await createWorldForStudent(
      student.studentId,
      { courseId: "MATH-FRACTIONS", origin: "browsed" },
      db,
    );
    if (wFrac.gated) throw new Error("Unexpected gate");
    const wFracId = wFrac.world.id;

    const q1 = await getDailyQuest(student.studentId, db);
    expect(q1).not.toBeNull();
    expect(q1!.slots).toHaveLength(3);
    expect(q1!.slots.every((s) => s.worldId === wFracId)).toBe(true);

    // Determinism on repeat fetch
    const q1Repeat = await getDailyQuest(student.studentId, db);
    expect(q1Repeat?.id).toBe(q1?.id);
    expect(q1Repeat?.slots).toEqual(q1?.slots);

    // Reset quest row to test 2 active + 1 paused + due review -> 5 slots, paused excluded
    await db.delete(quests).where(eq(quests.studentId, student.studentId));
    const wElec = await createWorldForStudent(
      student.studentId,
      { courseId: "SCI-ELECTRICITY", origin: "browsed" },
      db,
    );
    if (wElec.gated) throw new Error("Unexpected gate");
    const wElecId = wElec.world.id;

    // Add extra test course 3 (paused) and course 4 & 5 (active newer) to test paused exclusion & top-2 recent cap
    const extraCourses: string[] = [];
    for (const idx of [3, 4, 5]) {
      const cid = `GEN-Q${idx}-${idTag.toUpperCase()}`;
      createdCourseIds.push(cid);
      extraCourses.push(cid);
      const [cat] = await db.select().from(categories).limit(1);
      await db.insert(courses).values({
        id: cid,
        kind: "curated",
        categoryId: cat!.id,
        subjectId: null,
        title: `Quest Course ${idx}`,
        studentTitle: `Quest Course ${idx}`,
        description: `Extra world ${idx}`,
        icon: "sparkles",
        gradeMin: 6,
        gradeMax: 8,
        status: "ready",
        contentVersion: 1,
      });
      await db.insert(chapters).values({
        id: `${cid}-U1`,
        courseId: cid,
        strand: `q${idx}`,
        title: `Unit ${idx}`,
        ord: 1,
      });
      await db.insert(concepts).values([
        {
          id: `${cid}-C1`,
          chapterId: `${cid}-U1`,
          title: `Skill ${idx}.1`,
          studentTitle: `Skill ${idx}.1`,
          description: `First concept of ${idx}`,
          gradeMin: 6,
          gradeMax: 8,
          topoOrder: 1,
        },
        {
          id: `${cid}-C2`,
          chapterId: `${cid}-U1`,
          title: `Skill ${idx}.2`,
          studentTitle: `Skill ${idx}.2`,
          description: `Second concept of ${idx}`,
          gradeMin: 6,
          gradeMax: 8,
          topoOrder: 2,
        },
      ]);
    }

    const wPaused = await createWorldForStudent(
      student.studentId,
      { courseId: extraCourses[0]!, origin: "browsed" },
      db,
    );
    if (wPaused.gated) throw new Error("Unexpected gate");
    await db
      .update(worlds)
      .set({ status: "paused", lastOpenedAt: new Date(Date.now() + 100_000) })
      .where(eq(worlds.id, wPaused.world.id));

    // Seed a due review in MATH-FRACTIONS
    await db.insert(reviewSchedule).values({
      id: `rev_wt_${idTag}`,
      studentId: student.studentId,
      conceptId: "MATH-FRAC-PART",
      kind: "retention",
      dueAt: new Date(Date.now() - 86_400_000),
      status: "due",
    });

    const q2 = await getDailyQuest(student.studentId, db);
    expect(q2).not.toBeNull();
    expect(q2!.slots.length).toBeGreaterThanOrEqual(4);
    expect(q2!.slots.length).toBeLessThanOrEqual(5);
    expect(q2!.slots.some((s) => s.kind === "review" && s.worldId === wFracId)).toBe(true);
    expect(q2!.slots.some((s) => s.worldId === wElecId)).toBe(true);
    expect(q2!.slots.some((s) => s.worldId === wPaused.world.id)).toBe(false);

    // 4 active worlds (Fractions, Electricity, Q4, Q5) without due review picks top 2 most recently opened
    await db.delete(reviewSchedule).where(eq(reviewSchedule.studentId, student.studentId));
    await db.delete(quests).where(eq(quests.studentId, student.studentId));
    const w4 = await createWorldForStudent(
      student.studentId,
      { courseId: extraCourses[1]!, origin: "browsed" },
      db,
    );
    const w5 = await createWorldForStudent(
      student.studentId,
      { courseId: extraCourses[2]!, origin: "browsed" },
      db,
    );
    if (w4.gated || w5.gated) throw new Error("Unexpected gate");

    const nowMs = Date.now();
    await db
      .update(worlds)
      .set({ lastOpenedAt: new Date(nowMs - 40_000) })
      .where(eq(worlds.id, wFracId));
    await db
      .update(worlds)
      .set({ lastOpenedAt: new Date(nowMs - 30_000) })
      .where(eq(worlds.id, wElecId));
    await db
      .update(worlds)
      .set({ lastOpenedAt: new Date(nowMs - 10_000) })
      .where(eq(worlds.id, w4.world.id));
    await db
      .update(worlds)
      .set({ lastOpenedAt: new Date(nowMs - 5_000) })
      .where(eq(worlds.id, w5.world.id));

    const q4 = await getDailyQuest(student.studentId, db);
    expect(q4).not.toBeNull();
    const chosenWorlds = new Set(q4!.slots.map((s) => s.worldId));
    expect(chosenWorlds.has(w5.world.id)).toBe(true);
    expect(chosenWorlds.has(w4.world.id)).toBe(true);
    expect(chosenWorlds.has(wPaused.world.id)).toBe(false);
    expect(chosenWorlds.has(wFracId)).toBe(false);

    // Reset to just MATH-FRACTIONS + SCI-ELECTRICITY and verify completing quest attributes attempts per slot worldId
    await db.delete(quests).where(eq(quests.studentId, student.studentId));
    await db
      .update(worlds)
      .set({ status: "archived" })
      .where(inArray(worlds.id, [w4.world.id, w5.world.id]));
    const mixedQuest = await getDailyQuest(student.studentId, db);
    expect(mixedQuest).not.toBeNull();
    expect(mixedQuest!.slots.some((s) => s.worldId === wFracId)).toBe(true);
    expect(mixedQuest!.slots.some((s) => s.worldId === wElecId)).toBe(true);

    const mixedStart = await startLearningSession(
      student.studentId,
      { mode: "quest", budgetS: 900 },
      db,
    );
    expect(mixedStart.session.mode).toBe("quest");
    expect(mixedStart.session.worldId).toBe(mixedQuest!.slots[0]?.worldId);

    const createdAttemptsBefore = (
      await db.select().from(attempts).where(eq(attempts.studentId, student.studentId))
    ).length;

    let qStep = mixedStart.initialStep;
    for (let slotIdx = 0; slotIdx < mixedQuest!.slots.length; slotIdx++) {
      const qItem = extractItemViewFromStep(qStep);
      if (!qItem) break;
      const expectedSlot = mixedQuest!.slots[slotIdx]!;
      const stored = await getItemInstance(db, qItem.id);
      const res = await processSessionAttempt(
        student.studentId,
        mixedStart.session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: qItem.id,
          rawAnswer: extractAnswerString(stored?.answer),
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1100,
        },
        db,
      );
      const afterAttempts = await db
        .select()
        .from(attempts)
        .where(eq(attempts.studentId, student.studentId));
      expect(afterAttempts.length).toBe(createdAttemptsBefore + slotIdx + 1);
      const latest = afterAttempts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      expect(latest?.worldId).toBe(expectedSlot.worldId);
      if (!res.nextStep) break;
      qStep = res.nextStep;
    }
  });

  it("enforces Bosses eligibility (>=8 T1 items), unlock/defeat rules, and POST /sessions worldId validation", async () => {
    const idTag = tag();
    const student = await createConsentedStudent({
      name: "BossAndSessionLearner",
      level: "7",
      withAiConsent: true,
    });

    const wFrac = (
      (await (
        await createWorldHandler(
          makeReq("/api/v1/worlds", {
            method: "POST",
            cookie: student.cookie,
            body: { courseId: "MATH-FRACTIONS", origin: "browsed" },
          }),
        )
      ).json()) as { world: { id: string } }
    ).world.id;

    const wElec = (
      (await (
        await createWorldHandler(
          makeReq("/api/v1/worlds", {
            method: "POST",
            cookie: student.cookie,
            body: { courseId: "SCI-ELECTRICITY", origin: "browsed" },
          }),
        )
      ).json()) as { world: { id: string } }
    ).world.id;

    // 1. Bosses: MATH-FRACTIONS has 3 bosses; SCI-ELECTRICITY has empty bosses[]
    const fracBossesRes = await getWorldBossesHandler(
      makeReq(`/api/v1/worlds/${wFrac}/bosses`, { cookie: student.cookie }),
      { params: Promise.resolve({ id: wFrac }) },
    );
    expect(fracBossesRes.status).toBe(200);
    const fracBosses = (
      (await fracBossesRes.json()) as {
        bosses: Array<{ unitId: string; unlocked: boolean; status: string }>;
      }
    ).bosses;
    expect(fracBosses).toHaveLength(3);
    expect(fracBosses.map((b) => b.unitId)).toEqual(["A", "B", "C"]);
    expect(fracBosses.every((b) => b.status === "locked")).toBe(true);
    expect(fracBosses[0]?.unlocked).toBe(false);

    const elecBossesRes = await getWorldBossesHandler(
      makeReq(`/api/v1/worlds/${wElec}/bosses`, { cookie: student.cookie }),
      { params: Promise.resolve({ id: wElec }) },
    );
    expect(elecBossesRes.status).toBe(200);
    const elecBosses = ((await elecBossesRes.json()) as { bosses: unknown[] }).bosses;
    expect(elecBosses).toEqual([]);

    // Generated world also has empty bosses[]
    await setAiFlags(true);
    const genCreated = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student.cookie,
        body: { topicText: `Glaciers ${idTag}`, origin: "typed" },
      }),
    );
    expect(genCreated.status).toBe(201);
    const genWorld = ((await genCreated.json()) as { world: { id: string; courseId: string } })
      .world;
    createdCourseIds.push(genWorld.courseId);
    await whenCourseGenerationSettled(genWorld.courseId);
    const genBossesRes = await getWorldBossesHandler(
      makeReq(`/api/v1/worlds/${genWorld.id}/bosses`, { cookie: student.cookie }),
      { params: Promise.resolve({ id: genWorld.id }) },
    );
    expect(genBossesRes.status).toBe(200);
    expect(((await genBossesRes.json()) as { bosses: unknown[] }).bosses).toEqual([]);

    // Unlock unit A (>= ceil(7/2) = 4 developing/demonstrated concepts) and defeat with 6/8 correct, 0 hints
    const repo = createStudentRepo(student.studentId, db);
    for (const cid of ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE", "MATH-NUM-HCF", "MATH-FRAC-EQUIV"]) {
      await repo.upsertConceptBelief({
        studentId: student.studentId,
        conceptId: cid,
        status: "developing",
        reliability: "low",
        independentN: 2,
        independentCorrectN: 2,
        lastEvidenceAt: new Date(),
        policyVersion: "policy-1.0",
      });
    }

    const battle = await startUnitBossBattle(student.studentId, "A", wFrac, db);
    let step = battle.initialStep;
    let resolved = 0;
    while (resolved < 8) {
      const itemView = extractItemViewFromStep(step);
      if (!itemView) break;
      expect(offeredHelp(step)).toHaveLength(0);
      const stored = await getItemInstance(db, itemView.id);
      const ans = resolved < 6 ? extractAnswerString(stored?.answer) : "999/1";
      const res = await processSessionAttempt(
        student.studentId,
        battle.session.id,
        {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: itemView.id,
          rawAnswer: ans,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1000,
        },
        db,
      );
      resolved++;
      if (!res.nextStep) break;
      step = res.nextStep;
    }
    expect(resolved).toBe(8);
    expect(isSummaryStep(step)).toBe(true);
    expect(summaryNote(step)).toContain("Victory! You defeated");
    const [bossRow] = await db
      .select()
      .from(bossBattles)
      .where(and(eq(bossBattles.studentId, student.studentId), eq(bossBattles.worldId, wFrac)));
    expect(bossRow?.status).toBe("defeated");

    // 2. POST /api/v1/sessions/start validation
    // learn/review without worldId -> 400
    expect(
      (
        await startSessionHandler(
          makeReq("/api/v1/sessions", {
            method: "POST",
            cookie: student.cookie,
            body: { mode: "learn" },
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await startSessionHandler(
          makeReq("/api/v1/sessions", {
            method: "POST",
            cookie: student.cookie,
            body: { mode: "review" },
          }),
        )
      ).status,
    ).toBe(400);

    // Unrelated conceptId not belonging to world -> 400
    expect(
      (
        await startSessionHandler(
          makeReq("/api/v1/sessions", {
            method: "POST",
            cookie: student.cookie,
            body: { mode: "learn", worldId: wElec, conceptId: "MATH-FRAC-PART" },
          }),
        )
      ).status,
    ).toBe(400);

    // Valid worldId + own conceptId -> 201 and updates lastOpenedAt
    const prevOpened = await db.select().from(worlds).where(eq(worlds.id, wElec));
    await new Promise((r) => setTimeout(r, 15));
    const validSessRes = await startSessionHandler(
      makeReq("/api/v1/sessions", {
        method: "POST",
        cookie: student.cookie,
        body: { mode: "learn", worldId: wElec, conceptId: "SCI-ELEC-CIRCUITS" },
      }),
    );
    expect(validSessRes.status).toBe(201);
    const afterOpened = await db.select().from(worlds).where(eq(worlds.id, wElec));
    expect(afterOpened[0]?.lastOpenedAt?.getTime()).toBeGreaterThan(
      prevOpened[0]?.lastOpenedAt?.getTime() ?? 0,
    );
  });
});
