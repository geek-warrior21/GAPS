import fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTHOR_FAULT_FIXTURE_NAMES,
  MockProvider,
  runPackAuthorPipeline,
  setProviderTermsEnv,
} from "@gaps/ai";
import { AUTHOR_PROMPT_VERSION } from "@gaps/contracts";
import {
  and,
  asc,
  attempts,
  auditLog,
  backfillGeneratedEvidenceAndReplay,
  categories,
  chapters,
  closeSqlClients,
  cohorts,
  comebackCards,
  conceptBeliefs,
  conceptEdges,
  concepts,
  consentRecords,
  contentPacks,
  courses,
  courseTopics,
  createOrUnarchiveWorld,
  createStudentRepo,
  decisionTraces,
  disputes,
  eq,
  events,
  featureFlags,
  findOrCreateItemInstance,
  flags,
  getDb,
  getItemInstance,
  gte,
  inArray,
  itemInstances,
  jobs,
  learningSessions,
  llmCalls,
  packItems,
  practiceStatus,
  quests,
  reviewSchedule,
  seedDatabase,
  sparksLedger,
  studentState,
  syncContent,
  topicChecks,
  users,
  verifyStudentReplay,
  worlds,
} from "@gaps/db";
import {
  beliefReducer,
  createInitialBeliefState,
  DAILY_SPARKS_CAP,
  parseEvidenceGrade,
  replayBeliefs,
  replayTransitions,
  toPublicBelief,
  type CheckedAttempt,
  type ConceptId,
} from "@gaps/domain";
import { POST as catalogGenerateHandler } from "@/app/api/v1/admin/catalog/courses/route";
import { POST as reviewPackHandler } from "@/app/api/v1/admin/packs/[id]/review/route";
import { POST as disputeItemHandler } from "@/app/api/v1/items/[itemInstanceId]/dispute/route";
import { POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { createAuthSession } from "./auth/session";
import {
  authorCourseTopic,
  ensureGeneratedCourseAuthoredOnOpen,
  isCourseMeetingA12Minimums,
} from "./intel/author";
import { INTEL_JOB_HANDLERS, runWorkerBatch, type IntelJobHandler } from "./intel/jobs";
import { handleRegradeJob, runRegradeForPack } from "./intel/promotion";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  advanceLearningSessionStep,
  createStepFromItem,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import { getWorldDetail, whenCourseGenerationSettled } from "./worlds/service";

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const KABIR_ID = "stu_01J00000000000000000000002"; // pending_consent student

const tag = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function makeReq(
  path: string,
  options: { method?: string; cookie?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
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

function assertNoSecretKeysInClientPayload(payload: unknown): void {
  const json = JSON.stringify(payload);
  expect(json).not.toMatch(/"(correctChoiceId|correctAnswer|answerSpec|distractorMap|blanks)"\s*:/);
}

describe("Phase I6: Author pipeline, Explore backend, disputes, promotion & regrade", () => {
  const db = getDb();
  const createdUserIds: string[] = [];
  const createdCohortIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdPackIds: string[] = [];
  const testSuiteStartedAt = new Date();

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

    if (createdPackIds.length > 0) {
      await db.delete(auditLog).where(inArray(auditLog.targetId, createdPackIds));
    }
    await db.delete(topicChecks).where(gte(topicChecks.createdAt, testSuiteStartedAt));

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
      await db.delete(disputes).where(inArray(disputes.studentId, createdUserIds));
      await db.delete(comebackCards).where(inArray(comebackCards.studentId, createdUserIds));
      await db.delete(quests).where(inArray(quests.studentId, createdUserIds));
      await db.delete(reviewSchedule).where(inArray(reviewSchedule.studentId, createdUserIds));
      await db.delete(attempts).where(inArray(attempts.studentId, createdUserIds));
      await db.delete(events).where(inArray(events.studentId, createdUserIds));
      await db.delete(practiceStatus).where(inArray(practiceStatus.studentId, createdUserIds));
      await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, createdUserIds));
      await db.delete(sparksLedger).where(inArray(sparksLedger.studentId, createdUserIds));
      await db.delete(learningSessions).where(inArray(learningSessions.studentId, createdUserIds));
      await db.delete(worlds).where(inArray(worlds.studentId, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, createdUserIds));
      await db.delete(studentState).where(inArray(studentState.studentId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    if (createdCourseIds.length > 0) {
      await db.delete(jobs).where(
        inArray(
          jobs.dedupeKey,
          createdCourseIds.map((cid) => `author:${cid}`),
        ),
      );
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
          await db.delete(attempts).where(inArray(attempts.conceptId, cIds));
          await db.delete(itemInstances).where(inArray(itemInstances.conceptId, cIds));
          await db.delete(practiceStatus).where(inArray(practiceStatus.conceptId, cIds));
          await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.conceptId, cIds));
          await db.delete(conceptEdges).where(inArray(conceptEdges.conceptId, cIds));
        }
        await db.delete(concepts).where(inArray(concepts.chapterId, chIds));
        await db.delete(chapters).where(inArray(chapters.courseId, createdCourseIds));
      }
      await db.delete(courses).where(inArray(courses.id, createdCourseIds));
    }

    if (createdCohortIds.length > 0) {
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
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

  async function createStudentWithSession(opts: {
    name?: string;
    level?: string;
    cohortId?: string | null;
    withAiConsent?: boolean;
  }) {
    const idTag = tag();
    const stuId = `stu_i6_${idTag}`;
    createdUserIds.push(stuId);

    await db.insert(users).values({
      id: stuId,
      role: "student",
      orgId: opts.cohortId ? ORG_ID : null,
      cohortId: opts.cohortId ?? null,
      displayName: opts.name ?? `Learner ${idTag}`,
      email: opts.cohortId ? null : `i6_${idTag}@example.test`,
      username: opts.cohortId ? `i6_${idTag}` : null,
      passwordHash: opts.cohortId ? null : "unused",
      pinHash: opts.cohortId ? "hash" : null,
      status: "active",
      // An adult (A3: a learner without a class who may be under 13 gets no model call).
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
      id: `con_i6_core_${idTag}`,
      studentId: stuId,
      scope: "core_learning",
      method: opts.cohortId ? "school_paper" : "self_online",
      evidenceRef: "I6-TEST",
      recordedBy: stuId,
      grantedAt: new Date(),
    });

    if (opts.withAiConsent) {
      await db.insert(consentRecords).values({
        id: `con_i6_ai_${idTag}`,
        studentId: stuId,
        scope: "ai_free_text",
        method: opts.cohortId ? "school_paper" : "self_online",
        evidenceRef: "I6-AI-TEST",
        recordedBy: stuId,
        grantedAt: new Date(),
      });
    }

    const authSess = await createAuthSession(stuId, "personal", db);
    return {
      studentId: stuId,
      cookie: `gaps_session=${authSess.token}`,
    };
  }

  it("enforces role and ownership authorization on dispute, admin pack review, and catalog generation routes", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const student = await createStudentWithSession({
      name: "AuthStu",
      level: "8",
      withAiConsent: true,
    });
    const otherStudent = await createStudentWithSession({
      name: "OtherStu",
      level: "8",
      withAiConsent: true,
    });
    const kabirCookie = `gaps_session=${(await createAuthSession(KABIR_ID, "personal", db)).token}`;
    const teacherCookie = `gaps_session=${(await createAuthSession(TEACHER_ID, "personal", db)).token}`;
    const staffCookie = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;

    // Author one topic so we have a real pack + itemInstance belonging to student
    const wRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student.cookie,
        body: { topicText: `Auth Solar ${idTag}`, origin: "typed" },
      }),
    );
    expect(wRes.status).toBe(201);
    const wJson = (await wRes.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(wJson.world.courseId);
    await whenCourseGenerationSettled(wJson.world.courseId);

    const detail = await getWorldDetail(student.studentId, wJson.world.id, db);
    const firstConceptId = detail.units[0]!.concepts[0]!.id;
    const [pack] = await db
      .select()
      .from(contentPacks)
      .where(eq(contentPacks.conceptId, firstConceptId))
      .limit(1);
    expect(pack).toBeTruthy();
    createdPackIds.push(pack!.id);

    // Start explore session & advance until first item_instance is created
    const started = await startLearningSession(
      student.studentId,
      { mode: "explore", worldId: wJson.world.id, focusConceptId: firstConceptId, budgetS: 900 },
      db,
    );
    let cur = started.initialStep;
    let itemId: string | null = null;
    for (let i = 0; i < 6 && !itemId; i++) {
      const view = extractItemViewFromStep(cur);
      if (view) {
        itemId = view.id;
        break;
      }
      const next = await advanceLearningSessionStep(student.studentId, started.session.id, db);
      cur = next.step;
    }
    expect(itemId).toBeTruthy();

    // 1. POST /api/v1/items/[itemInstanceId]/dispute
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            cookie: teacherCookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            cookie: staffCookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            cookie: kabirCookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            cookie: otherStudent.cookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/itm_01J00000000000000000000999/dispute`, {
            method: "POST",
            cookie: student.cookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: "itm_01J00000000000000000000999" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${itemId}/dispute`, {
            method: "POST",
            cookie: student.cookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: itemId! }) },
        )
      ).status,
    ).toBe(204);

    // 2. POST /api/v1/admin/packs/[id]/review
    expect(
      (
        await reviewPackHandler(
          makeReq(`/api/v1/admin/packs/${pack!.id}/review`, {
            method: "POST",
            body: { action: "promote" },
          }),
          { params: Promise.resolve({ id: pack!.id }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await reviewPackHandler(
          makeReq(`/api/v1/admin/packs/${pack!.id}/review`, {
            method: "POST",
            cookie: student.cookie,
            body: { action: "promote" },
          }),
          { params: Promise.resolve({ id: pack!.id }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await reviewPackHandler(
          makeReq(`/api/v1/admin/packs/${pack!.id}/review`, {
            method: "POST",
            cookie: teacherCookie,
            body: { action: "promote" },
          }),
          { params: Promise.resolve({ id: pack!.id }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await reviewPackHandler(
          makeReq(`/api/v1/admin/packs/pck_01J00000000000000000000999/review`, {
            method: "POST",
            cookie: staffCookie,
            body: { action: "promote" },
          }),
          { params: Promise.resolve({ id: "pck_01J00000000000000000000999" }) },
        )
      ).status,
    ).toBe(404);

    // 3. POST /api/v1/admin/catalog/courses
    expect(
      (
        await catalogGenerateHandler(
          makeReq("/api/v1/admin/catalog/courses", {
            method: "POST",
            body: { titles: ["Ocean Tides"], gradeBand: 7 },
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await catalogGenerateHandler(
          makeReq("/api/v1/admin/catalog/courses", {
            method: "POST",
            cookie: student.cookie,
            body: { titles: ["Ocean Tides"], gradeBand: 7 },
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await catalogGenerateHandler(
          makeReq("/api/v1/admin/catalog/courses", {
            method: "POST",
            cookie: teacherCookie,
            body: { titles: ["Ocean Tides"], gradeBand: 7 },
          }),
        )
      ).status,
    ).toBe(403);

    const staffCatRes = await catalogGenerateHandler(
      makeReq("/api/v1/admin/catalog/courses", {
        method: "POST",
        cookie: staffCookie,
        body: { titles: [`Ocean Tides ${idTag}`], gradeBand: 7 },
      }),
    );
    expect(staffCatRes.status).toBe(202);
    const staffCatJson = (await staffCatRes.json()) as {
      jobs: Array<{ courseId: string; jobId: string }>;
    };
    for (const j of staffCatJson.jobs) {
      createdCourseIds.push(j.courseId);
    }
  });

  it("authors full T3 topic packs without grade clamping, enforces canonical dedupe & daily budgets, and re-authors pre-I6 courses on open (§A20.3, §A20.6)", async () => {
    await setAiFlags(true);
    // The per-learner cap mechanism, at 2 here (the default is 3 since B3; tested in ai-budget.test.ts).
    process.env.EXPLORE_TOPICS_PER_STUDENT_PER_DAY = "2";
    const idTag = tag();

    // Class cohort with explore_requests_enabled = false denies typed topic request
    const cohId = `coh_i6_${idTag}`;
    createdCohortIds.push(cohId);
    await db.insert(cohorts).values({
      id: cohId,
      orgId: ORG_ID,
      name: `C_${idTag}`,
      grade: 8,
      joinCode: `J${idTag.slice(-6).toUpperCase()}`,
      aiEnabled: true,
      solveEnabled: true,
      exploreEnabled: true,
      exploreRequestsEnabled: false,
    });
    const classStudent = await createStudentWithSession({
      name: "ClassNoReq",
      level: "8",
      cohortId: cohId,
      withAiConsent: true,
    });
    const classDeniedRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: classStudent.cookie,
        body: { topicText: `Comets ${idTag}`, origin: "typed" },
      }),
    );
    expect(classDeniedRes.status).toBe(403);
    expect(((await classDeniedRes.json()) as { error: { code: string } }).error.code).toBe(
      "EXPLORE_REQUESTS_DISABLED",
    );

    // Grade 10 learner: verifies §A20.3 (no Class 6-8 clamp) + full §A12 T3 packs
    const g10A = await createStudentWithSession({ name: "G10A", level: "10", withAiConsent: true });
    const g10B = await createStudentWithSession({ name: "G10B", level: "10", withAiConsent: true });
    const g6 = await createStudentWithSession({ name: "G6A", level: "6", withAiConsent: true });

    const topicName = `Plate Volcanoes ${idTag}`;
    const res1 = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10A.cookie,
        body: { topicText: topicName, origin: "typed" },
      }),
    );
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      gated: boolean;
      world: { id: string; courseId: string };
    };
    expect(body1.gated).toBe(false);
    createdCourseIds.push(body1.world.courseId);
    await whenCourseGenerationSettled(body1.world.courseId);

    const [courseRow] = await db.select().from(courses).where(eq(courses.id, body1.world.courseId));
    expect(courseRow?.status).toBe("ready");
    expect(courseRow?.gradeMin).toBe(10);
    expect(courseRow?.gradeMax).toBe(10);

    const [ctRow] = await db
      .select()
      .from(courseTopics)
      .where(eq(courseTopics.courseId, body1.world.courseId));
    expect(ctRow?.gradeBand).toBe("10");
    expect(ctRow?.authorPromptVersion).toBe(AUTHOR_PROMPT_VERSION);
    expect(await isCourseMeetingA12Minimums(db, body1.world.courseId)).toBe(true);

    // Check pack items cover all 6 kinds
    const packItemRows = await db
      .select({ kind: packItems.kind, tier: packItems.tier })
      .from(packItems)
      .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
      .where(eq(contentPacks.courseId, body1.world.courseId));
    const distinctKinds = new Set(packItemRows.map((r) => r.kind));
    expect(distinctKinds).toEqual(
      new Set(["choice", "multi_select", "order", "match", "cloze", "quantity"]),
    );
    expect(packItemRows.every((r) => r.tier === "T3")).toBe(true);

    // Same gradeBand & slug -> canonical dedupe reuses same courseId without creating a new course
    const reuseRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10B.cookie,
        body: { topicText: topicName.toLowerCase(), origin: "typed" },
      }),
    );
    expect(reuseRes.status).toBe(201);
    const reuseBody = (await reuseRes.json()) as { world: { courseId: string } };
    expect(reuseBody.world.courseId).toBe(body1.world.courseId);

    // Different gradeBand (Grade 6) -> new canonical course!
    const diffGradeRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g6.cookie,
        body: { topicText: topicName, origin: "typed" },
      }),
    );
    expect(diffGradeRes.status).toBe(201);
    const diffGradeBody = (await diffGradeRes.json()) as { world: { courseId: string } };
    createdCourseIds.push(diffGradeBody.world.courseId);
    expect(diffGradeBody.world.courseId).not.toBe(body1.world.courseId);
    await whenCourseGenerationSettled(diffGradeBody.world.courseId);

    // Explore student daily budget (2 in this test) new generations/day; the 3rd returns 429,
    // while reusing an already generated canonical topic still succeeds.
    const t2Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10A.cookie,
        body: { topicText: `Electric Motors ${idTag}`, origin: "typed" },
      }),
    );
    expect(t2Res.status).toBe(201);
    const t2Body = (await t2Res.json()) as { world: { courseId: string } };
    createdCourseIds.push(t2Body.world.courseId);
    await whenCourseGenerationSettled(t2Body.world.courseId);

    const t3Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10A.cookie,
        body: { topicText: `Saturn Rings ${idTag}`, origin: "typed" },
      }),
    );
    expect(t3Res.status).toBe(429);
    const t3Err = ((await t3Res.json()) as { error: { code: string; message: string } }).error;
    expect(t3Err.code).toBe("EXPLORE_BUDGET_EXCEEDED");
    // I7 rev 2: the budget 429 is a friendly message from en.json.
    expect(t3Err.message).toBe("You've explored a lot today — come back tomorrow");

    // Reusing existing topic created by g10B succeeds even at budget limit
    const tReuseAtLimit = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10A.cookie,
        body: { topicText: `Binary Loops ${idTag}`, origin: "typed" },
      }),
    );
    expect(tReuseAtLimit.status).toBe(429); // g10A hasn't had this canonical topic yet

    await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10B.cookie,
        body: { topicText: `Binary Loops ${idTag}`, origin: "typed" },
      }),
    ).then(async (r) => {
      const b = (await r.json()) as { world: { courseId: string } };
      createdCourseIds.push(b.world.courseId);
      await whenCourseGenerationSettled(b.world.courseId);
    });
    const tReuseOk = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: g10A.cookie,
        body: { topicText: `Binary Loops ${idTag}`, origin: "typed" },
      }),
    );
    expect(tReuseOk.status).toBe(201);

    // §A20.6: pre-I6 ready generated course without packs auto-authors on open preserving conceptIds
    const preCourseId = `GEN-PRE-${idTag.toUpperCase()}`;
    const preUnitId = `${preCourseId}-U1`;
    const preConId = `${preCourseId}-C1`;
    createdCourseIds.push(preCourseId);

    const [cat] = await db.select().from(categories).limit(1);
    await db.insert(courses).values({
      id: preCourseId,
      kind: "generated",
      categoryId: cat!.id,
      subjectId: null,
      title: `Pre-I6 Magnets ${idTag}`,
      studentTitle: `Pre-I6 Magnets ${idTag}`,
      description: "Pre-I6 legacy generated topic",
      icon: "magnet",
      gradeMin: 7,
      gradeMax: 7,
      status: "ready",
      generatedTopicRef: `pre-i6-magnets-${idTag}`,
      contentVersion: 1,
    });
    await db.insert(chapters).values({
      id: preUnitId,
      courseId: preCourseId,
      strand: "explore",
      title: "Unit 1",
      ord: 1,
    });
    await db.insert(concepts).values({
      id: preConId,
      chapterId: preUnitId,
      source: "generated",
      verifiability: "rubric",
      safetyClass: "standard",
      objective: "Identify magnetic poles and field lines",
      title: "Magnetic Poles",
      studentTitle: "Magnetic Poles",
      description: "How north and south poles attract or repel.",
      gradeMin: 7,
      gradeMax: 7,
      topoOrder: 1,
    });
    const preWorldId = `wld_pre_${idTag}`;
    await createOrUnarchiveWorld(db, {
      id: preWorldId,
      studentId: g6.studentId,
      courseId: preCourseId,
      origin: "typed",
      focusConceptId: preConId,
      lastOpenedAt: new Date(),
    });

    expect(await isCourseMeetingA12Minimums(db, preCourseId)).toBe(false);
    const opened = await getWorldDetail(g6.studentId, preWorldId, db);
    expect(opened.units[0]?.concepts[0]?.id).toBe(preConId);
    expect(await isCourseMeetingA12Minimums(db, preCourseId)).toBe(true);
    const [updatedPre] = await db.select().from(courses).where(eq(courses.id, preCourseId));
    expect(updatedPre?.contentVersion).toBe(2);
    // Re-running on an already authored course returns false (idempotent)
    expect(
      await ensureGeneratedCourseAuthoredOnOpen(db, {
        courseId: preCourseId,
        courseKind: "generated",
        courseStatus: "ready",
        gradeBand: "7",
      }),
    ).toBe(false);
  });

  it("plays all 6 pack item kinds in explore sessions with E2 +5 Sparks, zero key leakage (I9), and practice_status updates without touching beliefs (I13)", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const student = await createStudentWithSession({
      name: "ExploreAll6",
      level: "7",
      withAiConsent: true,
    });

    const cRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: student.cookie,
        body: { topicText: `Ecosystems ${idTag}`, origin: "typed" },
      }),
    );
    const cBody = (await cRes.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(cBody.world.courseId);
    await whenCourseGenerationSettled(cBody.world.courseId);

    const detail = await getWorldDetail(student.studentId, cBody.world.id, db);
    const conceptId = detail.units[0]!.concepts[0]!.id as ConceptId;

    const pRows = await db
      .select()
      .from(packItems)
      .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
      .where(and(eq(contentPacks.conceptId, conceptId), eq(packItems.status, "active")));

    const oneOfEachKind = ["choice", "multi_select", "order", "match", "cloze", "quantity"].map(
      (kind) => pRows.find((r) => r.pack_items.kind === kind)!.pack_items,
    );

    const computeExpectedSubmission = (keyObj: Record<string, unknown>): string => {
      switch (keyObj.kind) {
        case "choice":
          return String(keyObj.key);
        case "multi_select":
        case "order":
          return JSON.stringify(keyObj.key);
        case "match":
          return JSON.stringify(keyObj.key);
        case "cloze":
          return JSON.stringify((keyObj.blanks as string[][]).map((b) => b[0]!));
        case "quantity": {
          const unit = ((keyObj.acceptedUnits as string[]) ?? [""])[0] ?? "";
          return JSON.stringify({ value: String(keyObj.value), unit });
        }
        default:
          throw new Error(`Unknown kind ${String(keyObj.kind)}`);
      }
    };

    const s = await startLearningSession(
      student.studentId,
      { mode: "explore", worldId: cBody.world.id, focusConceptId: conceptId, budgetS: 900 },
      db,
    );

    // Advance until first item screen appears and verify label.ai_made + button.dispute + zero keys
    let cur = s.initialStep;
    for (let i = 0; i < 6 && !extractItemViewFromStep(cur); i++) {
      assertNoSecretKeysInClientPayload(cur);
      const next = await advanceLearningSessionStep(student.studentId, s.session.id, db);
      cur = next.step;
    }
    const itemScreenComps = getScreenComponents(cur);
    expect(itemScreenComps.some((c) => c.c === "label.ai_made")).toBe(true);
    expect(itemScreenComps.some((c) => c.c === "button.dispute")).toBe(true);
    assertNoSecretKeysInClientPayload(cur);

    // Answer every one of the 6 item kinds through real pack-backed ItemInstances in active explore sessions
    for (const pki of oneOfEachKind) {
      const ses = await startLearningSession(
        student.studentId,
        { mode: "explore", worldId: cBody.world.id, focusConceptId: conceptId, budgetS: 900 },
        db,
      );
      // Reach item screen
      let screen = ses.initialStep;
      for (let i = 0; i < 6 && !extractItemViewFromStep(screen); i++) {
        screen = (await advanceLearningSessionStep(student.studentId, ses.session.id, db)).step;
      }
      // Replace current step's item with deterministic ItemInstance for this pack_item kind to test all 6 verifiers end-to-end
      const itmId = `itm_all6_${pki.kind}_${tag()}`;
      const promptObj = pki.prompt as { segments: unknown; input: unknown };
      await db.insert(itemInstances).values({
        id: itmId,
        source: "pack",
        packItemId: pki.id,
        templateId: `pack:${pki.id}`,
        templateVersion: 1,
        seed: 99,
        conceptId,
        prompt: promptObj.segments,
        answer: pki.key,
        misconceptionAnswers: pki.distractorMap,
        hints: pki.hints,
        workedExample: pki.workedExample,
        visual: pki.visual,
      });

      const currentView = extractItemViewFromStep(screen)!;
      const updatedComps = getScreenComponents(screen).map((comp) =>
        comp.c === "item.card"
          ? {
              ...comp,
              content: {
                ...(comp.content as Record<string, unknown>),
                item: {
                  ...currentView,
                  id: itmId,
                  prompt: promptObj.segments,
                  input: promptObj.input,
                },
              },
            }
          : comp,
      );
      await db
        .update(learningSessions)
        .set({
          currentStep: {
            ...(screen as Record<string, unknown>),
            screen: {
              ...(screen as { screen: Record<string, unknown> }).screen,
              components: updatedComps,
            },
          },
        })
        .where(eq(learningSessions.id, ses.session.id));

      const rawCorrect = computeExpectedSubmission(pki.key as Record<string, unknown>);
      const attRes = await processSessionAttempt(
        student.studentId,
        ses.session.id,
        {
          clientAttemptId: `c_all6_${pki.kind}_${tag()}`,
          itemInstanceId: itmId,
          rawAnswer: rawCorrect,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 600,
        },
        db,
      );

      expect(attRes.outcome).toBe("correct");
      expect(attRes.sparksAwarded).toBe(5);
      expect(attRes.belief).toBeUndefined();
      assertNoSecretKeysInClientPayload(attRes);
    }

    const [belief] = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, student.studentId),
          eq(conceptBeliefs.conceptId, conceptId),
        ),
      );
    expect(belief).toBeUndefined(); // Invariant I13: zero belief rows created from E2

    const [prac] = await db
      .select()
      .from(practiceStatus)
      .where(
        and(
          eq(practiceStatus.studentId, student.studentId),
          eq(practiceStatus.conceptId, conceptId),
        ),
      );
    expect(prac?.status).toBe("confident"); // 6 independent E2 corrects across difficulties!

    const e2Attempts = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.studentId, student.studentId), eq(attempts.conceptId, conceptId)));
    expect(e2Attempts.every((a) => a.evidenceGrade === "E2" && a.contentTier === "T3")).toBe(true);

    // Check DAILY_SPARKS_CAP caps E2 +5 award cleanly
    const repo = createStudentRepo(student.studentId, db);
    await repo.awardSparks(`cap_seed_${idTag}`, "quest", DAILY_SPARKS_CAP - 30 - 3); // bring near cap (already earned 30 from 6*5)
    const capSes = await startLearningSession(
      student.studentId,
      { mode: "explore", worldId: cBody.world.id, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    // Advance through GUIDED_PRACTICE into INDEPENDENT_PRACTICE so assistanceLevel === 0
    let capScreen: unknown = capSes.initialStep;
    for (let i = 0; i < 8; i++) {
      const comps = getScreenComponents(capScreen);
      const view = extractItemViewFromStep(capScreen);
      if (view && !comps.some((c) => c.c === "hint.card")) {
        break;
      }
      if (view) {
        const stored = await getItemInstance(db, view.id);
        const guidedRes = await processSessionAttempt(
          student.studentId,
          capSes.session.id,
          {
            clientAttemptId: `c_cap_g_${i}_${tag()}`,
            itemInstanceId: view.id,
            rawAnswer: computeExpectedSubmission(stored!.answer as Record<string, unknown>),
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 300,
          },
          db,
        );
        expect(guidedRes.sparksAwarded).toBe(0); // Guided practice has hint.card -> I18 assistance=1
        capScreen = guidedRes.nextStep!;
        continue;
      }
      capScreen = (await advanceLearningSessionStep(student.studentId, capSes.session.id, db)).step;
    }
    const capView = extractItemViewFromStep(capScreen)!;
    expect(capView).toBeTruthy();
    const capStored = await getItemInstance(db, capView.id);
    const capRes = await processSessionAttempt(
      student.studentId,
      capSes.session.id,
      {
        clientAttemptId: `c_cap_${tag()}`,
        itemInstanceId: capView.id,
        rawAnswer: computeExpectedSubmission(capStored!.answer as Record<string, unknown>),
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 400,
      },
      db,
    );
    expect(capRes.sparksAwarded).toBe(3); // capped from 5 down to remaining 3!
  });

  it("satisfies invariant I13 property across arbitrary mixed E1 and E2 attempt histories", () => {
    const attemptArb = fc.record({
      outcome: fc.constantFrom<"correct" | "incorrect" | "unparseable" | "not_simplified">(
        "correct",
        "incorrect",
        "unparseable",
        "not_simplified",
      ),
      assistance: fc.constantFrom<0 | 1 | 2 | 3>(0, 1, 2, 3),
      evidenceGrade: fc.constantFrom<"E1" | "E2" | "E3">("E1", "E2", "E3"),
      isReview: fc.boolean(),
    });

    fc.assert(
      fc.property(fc.array(attemptArb, { minLength: 1, maxLength: 25 }), (seq) => {
        const cid = "MATH-FRAC-PART" as ConceptId;
        const baseTs = Date.parse("2026-11-30T10:00:00.000Z");
        const fullAttempts: CheckedAttempt[] = seq.map((row, idx) => ({
          attemptId: `att_prop_${idx}`,
          studentId: "stu_prop",
          sessionId: "ses_prop",
          clientAttemptId: `ca_prop_${idx}`,
          itemInstanceId: `itm_prop_${idx}`,
          templateId: `tpl_${(idx % 3) + 1}`,
          conceptId: cid,
          mode: row.isReview ? "review" : "learn",
          outcome: row.outcome,
          assistance: row.assistance,
          tryNo: 1,
          isReview: row.isReview,
          evidenceGrade: row.evidenceGrade,
          contentTier: row.evidenceGrade === "E1" ? "T1" : "T3",
          verifierVersion: "verify-1.0",
          at: new Date(baseTs + idx * 120_000).toISOString(),
        }));

        const e1Only = fullAttempts.filter((a) => a.evidenceGrade === "E1");

        // Incremental reducer on full stream vs E1-only stream must be identical
        const ctx = { templatesForConcept: 3 };
        let incAll = createInitialBeliefState(cid);
        for (const a of fullAttempts) {
          incAll = beliefReducer(incAll, a, ctx);
        }
        const replayedE1 = replayTransitions(cid, e1Only, ctx).state;

        expect(incAll.status).toBe(replayedE1.status);
        expect(incAll.reliability).toBe(replayedE1.reliability);
        expect(incAll.history.length).toBe(replayedE1.history.length);
      }),
      { numRuns: 60 },
    );
  });

  it("handles item disputes (unique per student, quarantine at 2, exclusion from selection) and full pack promotion + regrade workflow", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const stu1 = await createStudentWithSession({
      name: "Dispute1",
      level: "7",
      withAiConsent: true,
    });
    const stu2 = await createStudentWithSession({
      name: "Dispute2",
      level: "7",
      withAiConsent: true,
    });
    const stu3 = await createStudentWithSession({
      name: "PromotedStu",
      level: "7",
      withAiConsent: true,
    });
    const staffCookie = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;

    // 1. stu1 creates topic; stu2 & stu3 join canonical course
    const w1Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stu1.cookie,
        body: { topicText: `Coral Reefs ${idTag}`, origin: "typed" },
      }),
    );
    const w1Body = (await w1Res.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(w1Body.world.courseId);
    await whenCourseGenerationSettled(w1Body.world.courseId);

    const w2Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stu2.cookie,
        body: { topicText: `Coral Reefs ${idTag}`, origin: "typed" },
      }),
    );
    const w2Body = (await w2Res.json()) as { world: { id: string } };
    const w3Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stu3.cookie,
        body: { topicText: `Coral Reefs ${idTag}`, origin: "typed" },
      }),
    );
    const w3Body = (await w3Res.json()) as { world: { id: string } };

    const detail = await getWorldDetail(stu1.studentId, w1Body.world.id, db);
    const conceptId = detail.units[0]!.concepts[0]!.id;

    const [pack] = await db
      .select()
      .from(contentPacks)
      .where(eq(contentPacks.conceptId, conceptId))
      .limit(1);
    expect(pack).toBeTruthy();
    createdPackIds.push(pack!.id);

    const allPackItems = await db.select().from(packItems).where(eq(packItems.packId, pack!.id));
    expect(allPackItems.length).toBeGreaterThanOrEqual(12);

    // 2. stu1 plays ONE explore session through guided + 3 independent items (+5 sparks each -> 15 sparks; still E2)
    const stu1Ses = await startLearningSession(
      stu1.studentId,
      { mode: "explore", worldId: w1Body.world.id, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    let stu1Screen: unknown = stu1Ses.initialStep;
    let independentSubmitted = 0;
    for (let guard = 0; guard < 12 && independentSubmitted < 3; guard++) {
      const comps = getScreenComponents(stu1Screen);
      const view = extractItemViewFromStep(stu1Screen);
      if (view) {
        const hasHint = comps.some((c) => c.c === "hint.card");
        const itemRow = await getItemInstance(db, view.id);
        const keyObj = itemRow!.answer as Record<string, unknown>;
        const ans =
          keyObj.kind === "choice"
            ? String(keyObj.key)
            : keyObj.kind === "quantity"
              ? JSON.stringify({
                  value: String(keyObj.value),
                  unit: ((keyObj.acceptedUnits as string[]) ?? [""])[0] ?? "",
                })
              : keyObj.kind === "cloze"
                ? JSON.stringify((keyObj.blanks as string[][]).map((b) => b[0]!))
                : JSON.stringify(keyObj.key);

        const attRes = await processSessionAttempt(
          stu1.studentId,
          stu1Ses.session.id,
          {
            clientAttemptId: `prom_pre_${guard}_${tag()}`,
            itemInstanceId: view.id,
            rawAnswer: ans,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 500,
          },
          db,
        );
        if (!hasHint) {
          expect(attRes.sparksAwarded).toBe(5);
          independentSubmitted += 1;
        }
        stu1Screen = attRes.nextStep;
        continue;
      }
      const adv = await advanceLearningSessionStep(stu1.studentId, stu1Ses.session.id, db);
      stu1Screen = adv.step;
      if (adv.sessionCompleted) break;
    }
    expect(independentSubmitted).toBe(3);

    const stu1SparksBeforePromote = await createStudentRepo(stu1.studentId, db).getSparksTotal();
    expect(stu1SparksBeforePromote).toBe(15);

    // Pick a specific pack_item for dispute & quarantine testing
    const targetPki = allPackItems[0]!;
    const targetItm = await findOrCreateItemInstance(db, {
      id: `itm_dsp_${tag()}`,
      source: "pack",
      packItemId: targetPki.id,
      templateId: `pack:${targetPki.id}`,
      templateVersion: 1,
      seed: 1,
      conceptId,
      prompt: (targetPki.prompt as { segments: unknown }).segments,
      answer: targetPki.key,
      hints: targetPki.hints,
      workedExample: targetPki.workedExample,
      misconceptionAnswers: (targetPki.distractorMap as Record<string, unknown>) ?? {},
      visual: targetPki.visual,
    });
    const targetItmId = targetItm.id;

    // stu1 disputes twice -> count stays 1, item stays active
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${targetItmId}/dispute`, {
            method: "POST",
            cookie: stu1.cookie,
            body: { reason: "answer_looks_wrong" },
          }),
          { params: Promise.resolve({ itemInstanceId: targetItmId }) },
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${targetItmId}/dispute`, {
            method: "POST",
            cookie: stu1.cookie,
            body: { reason: "question_unclear" },
          }),
          { params: Promise.resolve({ itemInstanceId: targetItmId }) },
        )
      ).status,
    ).toBe(204);

    let [pkiAfter1] = await db.select().from(packItems).where(eq(packItems.id, targetPki.id));
    expect(pkiAfter1?.disputesN).toBe(1);
    expect(pkiAfter1?.status).toBe("active");

    // stu2 disputes same item -> count = 2, auto-quarantines & raises content_dispute flag
    expect(
      (
        await disputeItemHandler(
          makeReq(`/api/v1/items/${targetItmId}/dispute`, {
            method: "POST",
            cookie: stu2.cookie,
            body: { reason: "not_ok_for_me" },
          }),
          { params: Promise.resolve({ itemInstanceId: targetItmId }) },
        )
      ).status,
    ).toBe(204);

    [pkiAfter1] = await db.select().from(packItems).where(eq(packItems.id, targetPki.id));
    expect(pkiAfter1?.disputesN).toBe(2);
    expect(pkiAfter1?.status).toBe("quarantined");

    const openFlags = await db
      .select()
      .from(flags)
      .where(and(eq(flags.sourceId, targetPki.id), eq(flags.kind, "content_dispute")));
    expect(openFlags).toHaveLength(2);

    // Quarantined item is NEVER selected by subsequent explore sessions (run across 12 starts)
    for (let k = 0; k < 6; k++) {
      const checkSes = await startLearningSession(
        stu2.studentId,
        { mode: "explore", worldId: w2Body.world.id, focusConceptId: conceptId, budgetS: 900 },
        db,
      );
      let sStep = checkSes.initialStep;
      for (let j = 0; j < 6 && !extractItemViewFromStep(sStep); j++) {
        sStep = (await advanceLearningSessionStep(stu2.studentId, checkSes.session.id, db)).step;
      }
      const v = extractItemViewFromStep(sStep);
      if (v) {
        const stored = await getItemInstance(db, v.id);
        expect(stored?.packItemId).not.toBe(targetPki.id);
      }
    }

    // Fallback 3 path (`createStepFromItem`) ALSO never selects the quarantined item, even if requested
    for (let k = 0; k < 20; k++) {
      const fbStep = await createStepFromItem(
        db,
        conceptId as ConceptId,
        k + 1,
        k === 0 ? `pack:${targetPki.id}` : undefined,
        "learn",
        undefined,
        stu2.studentId,
      );
      const fbStored = await getItemInstance(db, fbStep.itemInstanceId);
      expect(fbStored?.packItemId).not.toBe(targetPki.id);
    }

    // 3. Staff promotes the entire pack -> tier T1, reviewStatus approved, enqueues regrade job
    const promRes = await reviewPackHandler(
      makeReq(`/api/v1/admin/packs/${pack!.id}/review`, {
        method: "POST",
        cookie: staffCookie,
        body: { action: "promote", note: "Educator verified all remaining items." },
      }),
      { params: Promise.resolve({ id: pack!.id }) },
    );
    expect(promRes.status).toBe(200);
    const promJson = (await promRes.json()) as {
      tier: string;
      reviewStatus: string;
      regradeJobId: string | null;
    };
    expect(promJson.tier).toBe("T1");
    expect(promJson.reviewStatus).toBe("approved");
    expect(promJson.regradeJobId).toBeTruthy();

    const [auditRow] = await db.select().from(auditLog).where(eq(auditLog.targetId, pack!.id));
    expect(auditRow?.action).toBe("staff.pack.promote");
    expect(auditRow?.actorId).toBe(STAFF_ID);

    // Execute queued regrade job
    const [regradeJobRow] = await db.select().from(jobs).where(eq(jobs.id, promJson.regradeJobId!));
    expect(regradeJobRow?.kind).toBe("regrade");
    await handleRegradeJob(db, regradeJobRow!);
    await db
      .update(jobs)
      .set({ status: "done", completedAt: new Date() })
      .where(eq(jobs.id, regradeJobRow!.id));

    // Historical E2 attempts flipped to E1 / T1; belief updated to match replay; E2 sparks preserved cleanly
    const stu1Attempts = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.studentId, stu1.studentId), eq(attempts.conceptId, conceptId)));
    expect(stu1Attempts.length).toBeGreaterThanOrEqual(3);
    expect(stu1Attempts.every((a) => a.evidenceGrade === "E1" && a.contentTier === "T1")).toBe(
      true,
    );

    const replayMatch = await verifyStudentReplay(stu1.studentId, db);
    expect(replayMatch.ok).toBe(true);
    expect(replayMatch.mismatches).toEqual([]);

    const [stu1Belief] = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(eq(conceptBeliefs.studentId, stu1.studentId), eq(conceptBeliefs.conceptId, conceptId)),
      );
    expect(stu1Belief).toBeTruthy();
    expect(stu1Belief!.status).not.toBe("not_assessed");

    // Recomputing E2 practice status resets appropriately when no E2 attempts remain
    const [stu1Prac] = await db
      .select()
      .from(practiceStatus)
      .where(
        and(eq(practiceStatus.studentId, stu1.studentId), eq(practiceStatus.conceptId, conceptId)),
      );
    expect(stu1Prac?.status).toBe("unexplored");

    // Per-attempt E2 +5 sparks were NOT deducted nor double-awarded
    const stu1SparksAfterRegrade = await createStudentRepo(stu1.studentId, db).getSparksTotal();
    expect(stu1SparksAfterRegrade).toBeGreaterThanOrEqual(stu1SparksBeforePromote);
    // Re-running regrade is completely idempotent (grants 0 extra sparks / cards)
    await handleRegradeJob(db, regradeJobRow!);
    expect(await createStudentRepo(stu1.studentId, db).getSparksTotal()).toBe(
      stu1SparksAfterRegrade,
    );

    // Subsequent sessions on promoted T1 pack emit E1 directly & OMIT label.ai_made + button.dispute
    const promSes = await startLearningSession(
      stu3.studentId,
      { mode: "explore", worldId: w3Body.world.id, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    let promScreen = promSes.initialStep;
    for (let sIdx = 0; sIdx < 6 && !extractItemViewFromStep(promScreen); sIdx++) {
      promScreen = (await advanceLearningSessionStep(stu3.studentId, promSes.session.id, db)).step;
    }
    const promComps = getScreenComponents(promScreen);
    expect(promComps.some((c) => c.c === "item.card")).toBe(true);
    expect(promComps.some((c) => c.c === "label.ai_made")).toBe(false);
    expect(promComps.some((c) => c.c === "button.dispute")).toBe(false);
  });

  it("enforces zero learner data (I14) in staff catalog & topic authoring and exercises all 14 Part B fault fixtures", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const staffCookie = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;

    const spy = vi.spyOn(MockProvider.prototype, "generate");

    // Staff catalog batch generation runs cleanly via job worker with ZERO student context
    const catRes = await catalogGenerateHandler(
      makeReq("/api/v1/admin/catalog/courses", {
        method: "POST",
        cookie: staffCookie,
        body: { titles: [`Photosynthesis ${idTag}`, `Plate Motion ${idTag}`], gradeBand: 7 },
      }),
    );
    expect(catRes.status).toBe(202);
    const catJson = (await catRes.json()) as {
      jobs: Array<{ jobId: string; courseId: string; deduped: boolean }>;
    };
    expect(catJson.jobs).toHaveLength(2);
    for (const j of catJson.jobs) {
      createdCourseIds.push(j.courseId);
    }

    const llmBefore = spy.mock.calls.length;
    const batchStartedAt = new Date();
    // Run the worker until this test's catalog jobs are done; jobs left pending by other suites
    // in the shared queue may be claimed first (bounded so a stuck queue still fails the test).
    const catalogJobIds = catJson.jobs.map((j) => j.jobId);
    // A planner job another suite left in the queue may be claimed here; its calls carry the
    // allowlisted learner snapshot by design (I16), so they are set aside. One job at a time, so
    // every call is attributed to the job that made it.
    const plannerCalls = new Set<unknown>();
    const recordPlanner =
      (kind: "plan_ahead" | "plan_refresh"): IntelJobHandler =>
      async (ctx) => {
        const before = spy.mock.calls.length;
        try {
          await INTEL_JOB_HANDLERS[kind](ctx);
        } finally {
          for (const call of spy.mock.calls.slice(before)) plannerCalls.add(call);
        }
      };
    const handlers = {
      plan_ahead: recordPlanner("plan_ahead"),
      plan_refresh: recordPlanner("plan_refresh"),
    };
    for (let round = 0; round < 10; round++) {
      await runWorkerBatch(db, { maxJobs: 10, concurrency: 1, handlers });
      const rows = await db.select().from(jobs).where(inArray(jobs.id, catalogJobIds));
      if (rows.every((r) => r.status === "done" || r.status === "failed")) break;
    }

    const newCalls = spy.mock.calls.slice(llmBefore).filter((call) => !plannerCalls.has(call));
    expect(newCalls.length).toBeGreaterThan(0);
    const seenPurposes = new Set<string>();
    for (const [req] of newCalls) {
      seenPurposes.add(req.purpose);
      const serialized = JSON.stringify(req);
      expect(serialized).not.toMatch(/\bstu_/);
      expect(serialized).not.toMatch(/\busr_/);
      expect(serialized).not.toMatch(/\bcoh_/);
      expect(serialized).not.toMatch(/\bwld_/);
      expect(serialized).not.toMatch(/\bses_/);
      expect(serialized).not.toMatch(/\bemail\b/i);
      expect(serialized).not.toMatch(/\bdisplayName\b/i);
      expect(serialized).not.toMatch(/\bbeliefs\b/i);
      expect(serialized).not.toMatch(/\battempts\b/i);
      expect(serialized).not.toMatch(/\blearnerLevel\b/i);
      expect(serialized).not.toContain("@");
    }
    expect(seenPurposes).toContain("topic_map");
    expect(seenPurposes).toContain("author");
    expect(seenPurposes).toContain("solve_check");
    expect(seenPurposes).toContain("critic");

    // Catalog llm_calls happen cleanly with zero per-student ai_model_call events
    const catalogCourses = await db
      .select()
      .from(courses)
      .where(
        inArray(
          courses.id,
          catJson.jobs.map((j) => j.courseId),
        ),
      );
    expect(catalogCourses.every((c) => c.status === "ready")).toBe(true);
    const batchCalls = await db
      .select()
      .from(llmCalls)
      .where(
        and(
          gte(llmCalls.createdAt, batchStartedAt),
          inArray(llmCalls.purpose, ["topic_map", "author", "solve_check", "critic"]),
        ),
      );
    expect(batchCalls.length).toBeGreaterThan(0);
    const studentModelEvents = await db
      .select()
      .from(events)
      .where(and(gte(events.createdAt, batchStartedAt), eq(events.type, "ai_model_call")));
    expect(studentModelEvents).toHaveLength(0);

    // Direct zero-learner authorCourseTopic rejection marks preparing course unavailable (no T4 served)
    expect(AUTHOR_FAULT_FIXTURE_NAMES).toHaveLength(14);
    const faultCourseId = `GEN-FAULT-${idTag.toUpperCase()}`;
    createdCourseIds.push(faultCourseId);
    const [faultCat] = await db.select().from(categories).limit(1);
    await db.insert(courses).values({
      id: faultCourseId,
      kind: "generated",
      categoryId: faultCat!.id,
      subjectId: null,
      title: "Volcanoes fault",
      studentTitle: "Volcanoes fault",
      description: "Fault test course",
      icon: "flame",
      gradeMin: 7,
      gradeMax: 7,
      status: "preparing",
      generatedTopicRef: `volcanoes-fault-${idTag}`,
      contentVersion: 1,
    });
    const rejectedCourse = await authorCourseTopic(db, {
      courseId: faultCourseId,
      canonicalTitle: "Volcanoes fault",
      slug: `volcanoes-fault-${idTag}`,
      gradeBand: 7,
      createdFrom: "catalog",
      fallbackCategoryId: "earth-space",
      fallbackIcon: "flame",
      runner: new MockProvider({ fault: "pack_below_minimum" }),
    });
    expect(rejectedCourse.status).toBe("rejected");
    const [unavailableRow] = await db.select().from(courses).where(eq(courses.id, faultCourseId));
    expect(unavailableRow?.status).toBe("unavailable");

    // Verify every single Part B fault fixture triggers deterministic rejection, drop, or expected gate outcome
    for (const fault of AUTHOR_FAULT_FIXTURE_NAMES) {
      const faultProvider = new MockProvider({ fault });
      if (fault.startsWith("gate_")) {
        const expectedOutcome =
          fault === "gate_blocked"
            ? "blocked"
            : fault === "gate_restricted"
              ? "restricted"
              : fault === "gate_safety"
                ? "safety_concern"
                : "not_a_topic";
        const gRes = await faultProvider.generate({
          purpose: "topic_gate",
          system: "gate",
          input: "Topic: Sample",
          maxOutputTokens: 200,
          timeoutMs: 1000,
          schema: (await import("@gaps/ai")).TopicGateDecisionSchema,
        });
        expect(gRes.ok).toBe(true);
        if (gRes.ok) {
          expect(gRes.value.decision).toBe(expectedOutcome);
        }
      } else if (fault.startsWith("map_")) {
        const mRes = await faultProvider.generate({
          purpose: "topic_map",
          system: "map",
          input: "Topic: Sample\nGrade band: Class 7",
          maxOutputTokens: 400,
          timeoutMs: 1000,
          schema: (await import("@gaps/ai")).TopicMapOutputSchema,
        });
        expect(mRes.ok).toBe(true);
        if (mRes.ok) {
          const { validateAuthorTopicMap } = await import("@gaps/ai");
          const norm = validateAuthorTopicMap(mRes.value, {
            fallbackCategoryId: "earth-space",
            fallbackIcon: "flame",
            knownCuratedConceptIds: new Set(),
            exploreCategoryIds: new Set(["earth-space"]),
            iconIds: new Set(["flame"]),
          });
          expect(norm.ok).toBe(false);
        }
      } else {
        const fPackRes = await runPackAuthorPipeline({
          input: {
            gradeBand: 7,
            locale: "en-IN",
            topicTitle: "Weather",
            conceptKey: "c1",
            conceptTitle: "Air Pressure",
            studentTitle: "Air Pressure",
            objective: "Relate air pressure to wind flow.",
            earlierConcepts: [],
          },
          authorRunner: faultProvider,
        });
        if (fault === "pack_below_minimum") {
          expect(fPackRes.status).toBe("rejected");
          expect(fPackRes.tier).toBe("T4");
        } else {
          // Single-item code, solver, or critic faults drop the offending item (itm1) before serving
          expect(fPackRes.status).toBe("ready");
          expect(fPackRes.pack?.items).toHaveLength(11);
          expect(fPackRes.pack?.items.some((i) => i.id === "itm1")).toBe(false);
        }
      }
    }

    spy.mockRestore();
  });

  it("never serves quarantined pack_items on Fallback 3 and rejects with NO_PACK_ITEMS when all are quarantined", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const stu = await createStudentWithSession({
      name: "QuarFallbackStu",
      level: "7",
      withAiConsent: true,
    });

    const wRes = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stu.cookie,
        body: { topicText: `Tectonics ${idTag}`, origin: "typed" },
      }),
    );
    expect(wRes.status).toBe(201);
    const wBody = (await wRes.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(wBody.world.courseId);
    await whenCourseGenerationSettled(wBody.world.courseId);

    const detail = await getWorldDetail(stu.studentId, wBody.world.id, db);
    const conceptId = detail.units[0]!.concepts[0]!.id as ConceptId;
    const [pack] = await db
      .select()
      .from(contentPacks)
      .where(eq(contentPacks.conceptId, conceptId))
      .limit(1);
    expect(pack).toBeTruthy();
    createdPackIds.push(pack!.id);

    const items = await db.select().from(packItems).where(eq(packItems.packId, pack!.id));
    expect(items.length).toBeGreaterThanOrEqual(12);
    const quarantinedIds = new Set(items.slice(0, 6).map((it) => it.id));

    await db
      .update(packItems)
      .set({ status: "quarantined", disputesN: 2 })
      .where(inArray(packItems.id, [...quarantinedIds]));

    // 1. Partial quarantine: Fallback 3 skips all quarantined items, even if requested explicitly
    for (let i = 0; i < 20; i++) {
      const requestedQuarId = i < 6 ? `pack:${items[i]!.id}` : undefined;
      const stepRes = await createStepFromItem(
        db,
        conceptId,
        i + 1,
        requestedQuarId,
        "learn",
        undefined,
        stu.studentId,
      );
      const inst = await getItemInstance(db, stepRes.itemInstanceId);
      expect(quarantinedIds.has(inst?.packItemId ?? "")).toBe(false);
    }

    // 2. Full quarantine (with kill switch preventing on-open replacement authoring): Fallback 3 fails closed
    await db
      .update(featureFlags)
      .set({ value: { enabled: true } })
      .where(eq(featureFlags.key, "llm_kill_switch"));
    try {
      await db
        .update(packItems)
        .set({ status: "quarantined", disputesN: 2 })
        .where(eq(packItems.packId, pack!.id));

      await expect(createStepFromItem(db, conceptId, 1, undefined, "learn")).rejects.toMatchObject({
        code: "NO_PACK_ITEMS",
        statusCode: 404,
      });
    } finally {
      await db
        .update(featureFlags)
        .set({ value: { enabled: false } })
        .where(eq(featureFlags.key, "llm_kill_switch"));
    }
  });

  it("matches fresh E1 replay across concept_beliefs, practice_status, sparks_ledger and comeback_cards after promote -> regrade with zero double awards", async () => {
    await setAiFlags(true);
    const idTag = tag();
    const stuRegrade = await createStudentWithSession({
      name: "RegradeEqStu",
      level: "7",
      withAiConsent: true,
    });
    const stuFresh = await createStudentWithSession({
      name: "FreshEqStu",
      level: "7",
      withAiConsent: true,
    });
    const staffCookie = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;

    const w1Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stuRegrade.cookie,
        body: { topicText: `Glaciers ${idTag}`, origin: "typed" },
      }),
    );
    expect(w1Res.status).toBe(201);
    const w1Body = (await w1Res.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(w1Body.world.courseId);
    await whenCourseGenerationSettled(w1Body.world.courseId);

    const w2Res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: stuFresh.cookie,
        body: { topicText: `Glaciers ${idTag}`, origin: "typed" },
      }),
    );
    expect(w2Res.status).toBe(201);
    const w2Body = (await w2Res.json()) as { world: { id: string } };

    const detail = await getWorldDetail(stuRegrade.studentId, w1Body.world.id, db);
    const conceptId = detail.units[0]!.concepts[0]!.id as ConceptId;
    const [pack] = await db
      .select()
      .from(contentPacks)
      .where(eq(contentPacks.conceptId, conceptId))
      .limit(1);
    expect(pack).toBeTruthy();
    createdPackIds.push(pack!.id);

    const buildWrongAnswer = (answerKey: Record<string, unknown>): string => {
      if (answerKey.kind === "choice") {
        const key = String(answerKey.key);
        return ["a", "b", "c", "d"].find((opt) => opt !== key) ?? "z";
      }
      if (answerKey.kind === "multi_select") {
        return JSON.stringify(["__wrong__"]);
      }
      if (answerKey.kind === "order") {
        const keyArr = Array.isArray(answerKey.key) ? (answerKey.key as string[]) : ["a", "b"];
        return JSON.stringify([...keyArr].reverse());
      }
      if (answerKey.kind === "match") {
        const keyObj = (answerKey.key as Record<string, string>) ?? { l1: "r1" };
        const entries = Object.entries(keyObj).map(([k]) => [k, "__wrong__"]);
        return JSON.stringify(Object.fromEntries(entries));
      }
      if (answerKey.kind === "quantity") {
        return JSON.stringify({ value: "999999", unit: "wrong" });
      }
      if (answerKey.kind === "cloze") {
        return JSON.stringify((answerKey.blanks as string[][]).map(() => "wrong"));
      }
      return "wrong";
    };

    const buildRightAnswer = (answerKey: Record<string, unknown>): string => {
      if (answerKey.kind === "choice") {
        return String(answerKey.key);
      }
      if (answerKey.kind === "quantity") {
        return JSON.stringify({
          value: String(answerKey.value),
          unit: ((answerKey.acceptedUnits as string[]) ?? [""])[0] ?? "",
        });
      }
      if (answerKey.kind === "cloze") {
        return JSON.stringify((answerKey.blanks as string[][]).map((b) => b[0]!));
      }
      return JSON.stringify(answerKey.key);
    };

    async function runIndependentAttempts(opts: {
      studentId: string;
      worldId: string;
      mode: "explore" | "learn";
      outcomes: readonly boolean[];
      prefix: string;
    }): Promise<{ attemptIds: string[]; evidenceGrades: string[] }> {
      const attemptIds: string[] = [];
      let idx = 0;

      for (let sesNum = 0; sesNum < 5 && idx < opts.outcomes.length; sesNum++) {
        const ses = await startLearningSession(
          opts.studentId,
          { mode: opts.mode, worldId: opts.worldId, focusConceptId: conceptId, budgetS: 900 },
          db,
        );
        let screen: unknown = ses.initialStep;
        for (let guard = 0; guard < 18 && idx < opts.outcomes.length; guard++) {
          const comps = getScreenComponents(screen);
          const view = extractItemViewFromStep(screen);
          if (view) {
            const hasHint = comps.some((c) => c.c === "hint.card");
            const inst = await getItemInstance(db, view.id);
            const keyObj = inst!.answer as Record<string, unknown>;
            const wantCorrect = hasHint ? true : opts.outcomes[idx]!;
            let attRes = await processSessionAttempt(
              opts.studentId,
              ses.session.id,
              {
                clientAttemptId: `${opts.prefix}_s${sesNum}_g${guard}_${tag()}`,
                itemInstanceId: view.id,
                rawAnswer: wantCorrect ? buildRightAnswer(keyObj) : buildWrongAnswer(keyObj),
                assistanceLevel: 0,
                tryNo: 1,
                latencyMs: 400,
              },
              db,
            );
            if (!hasHint && attRes.tryAgain) {
              attRes = await processSessionAttempt(
                opts.studentId,
                ses.session.id,
                {
                  clientAttemptId: `${opts.prefix}_s${sesNum}_g${guard}_t2_${tag()}`,
                  itemInstanceId: view.id,
                  rawAnswer: wantCorrect ? buildRightAnswer(keyObj) : buildWrongAnswer(keyObj),
                  assistanceLevel: 0,
                  tryNo: 2,
                  latencyMs: 400,
                },
                db,
              );
            }
            if (!hasHint) {
              attemptIds.push(attRes.attemptId);
              idx += 1;
            }
            screen = attRes.nextStep;
            if (attRes.sessionCompleted) break;
            continue;
          }
          const adv = await advanceLearningSessionStep(opts.studentId, ses.session.id, db);
          screen = adv.step;
          if (adv.sessionCompleted) break;
        }
      }
      expect(idx).toBe(opts.outcomes.length);
      const rows = attemptIds.length
        ? await db
            .select({ grade: attempts.evidenceGrade })
            .from(attempts)
            .where(inArray(attempts.id, attemptIds))
        : [];
      return { attemptIds, evidenceGrades: rows.map((r) => r.grade) };
    }

    const day1Date = new Date(Date.now() - 36 * 60 * 60 * 1000);

    // Day 1 (pre-promotion E2): 2 independent misses -> backdated 36h ago
    const regradeDay1 = await runIndependentAttempts({
      studentId: stuRegrade.studentId,
      worldId: w1Body.world.id,
      mode: "explore",
      outcomes: [false, false],
      prefix: "rg_d1",
    });
    expect(regradeDay1.evidenceGrades.every((g) => g === "E2")).toBe(true);
    await db
      .update(attempts)
      .set({ createdAt: day1Date })
      .where(eq(attempts.studentId, stuRegrade.studentId));
    await db
      .update(learningSessions)
      .set({ status: "completed", endedAt: day1Date })
      .where(eq(learningSessions.studentId, stuRegrade.studentId));

    // Day 3 (pre-promotion E2): 5 independent solves across pack items -> E2 sparks only (+5 x 5 = 25)
    const regradeDay3 = await runIndependentAttempts({
      studentId: stuRegrade.studentId,
      worldId: w1Body.world.id,
      mode: "explore",
      outcomes: [true, true, true, true, true],
      prefix: "rg_d3",
    });
    expect(regradeDay3.evidenceGrades.every((g) => g === "E2")).toBe(true);

    // D-I1 audit: an unpromoted pack attempt wrongly stored as E1 (pre-D-I1 pollution) is
    // re-graded to E2 and beliefs are replayed without it; a second audit run changes nothing.
    const pollutedId = regradeDay3.attemptIds[0]!;
    await db
      .update(attempts)
      .set({ evidenceGrade: "E1", contentTier: "T1" })
      .where(eq(attempts.id, pollutedId));
    const auditBeforePromotion = await backfillGeneratedEvidenceAndReplay(db, () => undefined);
    expect(auditBeforePromotion.attemptsMarkedE2).toBe(1);
    const [pollutedAfter] = await db
      .select({ grade: attempts.evidenceGrade, tier: attempts.contentTier })
      .from(attempts)
      .where(eq(attempts.id, pollutedId));
    expect(pollutedAfter).toEqual({ grade: "E2", tier: "T3" });
    expect((await backfillGeneratedEvidenceAndReplay(db, () => undefined)).attemptsMarkedE2).toBe(
      0,
    );
    expect((await verifyStudentReplay(stuRegrade.studentId, db)).ok).toBe(true);

    const regradePreSparks = await db
      .select()
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, stuRegrade.studentId));
    expect(regradePreSparks.every((s) => s.kind === "e2_practice_correct")).toBe(true);
    expect(regradePreSparks).toHaveLength(5);

    // Staff promotes pack -> enqueues & executes regrade twice
    const promRes = await reviewPackHandler(
      makeReq(`/api/v1/admin/packs/${pack!.id}/review`, {
        method: "POST",
        cookie: staffCookie,
        body: { action: "promote", note: "Verified for parity regrade test." },
      }),
      { params: Promise.resolve({ id: pack!.id }) },
    );
    expect(promRes.status).toBe(200);
    const promBody = (await promRes.json()) as { regradeJobId: string | null };
    expect(promBody.regradeJobId).toBeTruthy();

    const [jobRow] = await db.select().from(jobs).where(eq(jobs.id, promBody.regradeJobId!));
    await handleRegradeJob(db, jobRow!);

    // Re-running the same regrade job is strictly idempotent (zero double awards)
    const regrade2 = await runRegradeForPack(db, { packId: pack!.id });
    expect(regrade2.sparksGranted).toBe(0);
    expect(regrade2.comebackCardsCreated).toBe(0);
    await handleRegradeJob(db, jobRow!);

    // Clean student plays the equivalent Day 1 (2 misses) + Day 3 (5 solves) sequence directly as E1 on promoted pack
    const freshDay1 = await runIndependentAttempts({
      studentId: stuFresh.studentId,
      worldId: w2Body.world.id,
      mode: "learn",
      outcomes: [false, false],
      prefix: "fr_d1",
    });
    expect(freshDay1.evidenceGrades.every((g) => g === "E1")).toBe(true);
    await db
      .update(attempts)
      .set({ createdAt: day1Date })
      .where(eq(attempts.studentId, stuFresh.studentId));
    await db
      .update(conceptBeliefs)
      .set({ firstNeedsSupportAt: day1Date })
      .where(
        and(
          eq(conceptBeliefs.studentId, stuFresh.studentId),
          eq(conceptBeliefs.conceptId, conceptId),
        ),
      );
    await db
      .update(learningSessions)
      .set({ status: "completed", endedAt: day1Date })
      .where(eq(learningSessions.studentId, stuFresh.studentId));

    const freshDay3 = await runIndependentAttempts({
      studentId: stuFresh.studentId,
      worldId: w2Body.world.id,
      mode: "learn",
      outcomes: [true, true, true, true, true],
      prefix: "fr_d3",
    });
    expect(freshDay3.evidenceGrades.every((g) => g === "E1")).toBe(true);

    // D-I1 audit after promotion: promoted (T1) pack evidence keeps its explicit E1 grade.
    expect((await backfillGeneratedEvidenceAndReplay(db, () => undefined)).attemptsMarkedE2).toBe(
      0,
    );
    const promotedGrades = await db
      .select({ grade: attempts.evidenceGrade })
      .from(attempts)
      .where(inArray(attempts.id, [...regradeDay1.attemptIds, ...regradeDay3.attemptIds]));
    expect(promotedGrades.every((r) => r.grade === "E1")).toBe(true);

    // Verify stored beliefs, replay integrity, practice_status, mastery Sparks, and Comeback Cards match cleanly
    expect((await verifyStudentReplay(stuRegrade.studentId, db)).ok).toBe(true);
    expect((await verifyStudentReplay(stuFresh.studentId, db)).ok).toBe(true);

    const [bRegrade] = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, stuRegrade.studentId),
          eq(conceptBeliefs.conceptId, conceptId),
        ),
      );
    const [bFresh] = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, stuFresh.studentId),
          eq(conceptBeliefs.conceptId, conceptId),
        ),
      );
    expect(bRegrade?.status).toBe("demonstrated");
    expect(bRegrade?.status).toBe(bFresh?.status);

    // I7 rev 2 Part 0.2c: promote -> regrade equals a fresh replay of the SAME evidence. The two
    // learners above take different flows (explore vs learn), so a second-try miss can be
    // assisted (I18) for one and independent for the other; their numeric projections are not
    // comparable. Compare each learner's stored belief with a fresh reducer replay of its own
    // stored evidence instead (status and independentN are also checked by verifyStudentReplay).
    for (const [studentId, stored] of [
      [stuRegrade.studentId, bRegrade],
      [stuFresh.studentId, bFresh],
    ] as const) {
      const rows = await db
        .select({
          attemptId: attempts.id,
          sessionId: attempts.sessionId,
          clientAttemptId: attempts.clientAttemptId,
          itemInstanceId: attempts.itemInstanceId,
          templateId: itemInstances.templateId,
          mode: attempts.mode,
          outcome: attempts.outcome,
          misconceptionId: attempts.misconceptionId,
          assistance: attempts.assistanceLevel,
          tryNo: attempts.tryNo,
          isReview: attempts.isReview,
          evidenceGrade: attempts.evidenceGrade,
          at: attempts.createdAt,
        })
        .from(attempts)
        .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
        .where(and(eq(attempts.studentId, studentId), eq(attempts.conceptId, conceptId)))
        .orderBy(asc(attempts.createdAt), asc(attempts.id));
      const replayed = toPublicBelief(
        replayBeliefs(
          conceptId as ConceptId,
          rows.map((r) => ({
            attemptId: r.attemptId,
            studentId,
            sessionId: r.sessionId,
            clientAttemptId: r.clientAttemptId,
            itemInstanceId: r.itemInstanceId,
            templateId: r.templateId,
            conceptId: conceptId as ConceptId,
            mode: r.mode as CheckedAttempt["mode"],
            outcome: r.outcome as CheckedAttempt["outcome"],
            misconceptionId: (r.misconceptionId as CheckedAttempt["misconceptionId"]) ?? undefined,
            assistance: Math.min(3, Math.max(0, r.assistance)) as 0 | 1 | 2 | 3,
            tryNo: (r.tryNo === 2 ? 2 : 1) as 1 | 2,
            isReview: r.isReview,
            evidenceGrade: parseEvidenceGrade(r.evidenceGrade),
            verifierVersion: "verify-1.0",
            at: r.at.toISOString(),
          })),
          { templatesForConcept: 3 },
        ),
      );
      expect(stored?.status).toBe(replayed.status);
      expect(stored?.estimate).toBe(
        replayed.estimate === null ? null : replayed.estimate.toFixed(4),
      );
      expect(stored?.reliability).toBe(replayed.reliability);
    }

    const [pRegrade] = await db
      .select()
      .from(practiceStatus)
      .where(
        and(
          eq(practiceStatus.studentId, stuRegrade.studentId),
          eq(practiceStatus.conceptId, conceptId),
        ),
      );
    const [pFresh] = await db
      .select()
      .from(practiceStatus)
      .where(
        and(
          eq(practiceStatus.studentId, stuFresh.studentId),
          eq(practiceStatus.conceptId, conceptId),
        ),
      );
    expect(pRegrade?.status ?? "unexplored").toBe("unexplored");
    expect(pFresh?.status ?? "unexplored").toBe("unexplored");

    const sparksRegradeMastery = await db
      .select()
      .from(sparksLedger)
      .where(
        and(
          eq(sparksLedger.studentId, stuRegrade.studentId),
          eq(sparksLedger.kind, "demonstrated"),
        ),
      );
    const sparksFreshMastery = await db
      .select()
      .from(sparksLedger)
      .where(
        and(eq(sparksLedger.studentId, stuFresh.studentId), eq(sparksLedger.kind, "demonstrated")),
      );
    // SPEC §19.7 (founder decision 2026-12-01): +30 under (attemptId, "demonstrated").
    expect(sparksRegradeMastery).toHaveLength(1);
    expect(sparksRegradeMastery[0]!.amount).toBe(30);
    expect(sparksFreshMastery).toHaveLength(1);
    expect(sparksFreshMastery[0]!.amount).toBe(30);

    const cbRegrade = await db
      .select()
      .from(comebackCards)
      .where(eq(comebackCards.studentId, stuRegrade.studentId));
    const cbFresh = await db
      .select()
      .from(comebackCards)
      .where(eq(comebackCards.studentId, stuFresh.studentId));
    expect(cbRegrade).toHaveLength(1);
    expect(cbFresh).toHaveLength(1);
    expect(cbRegrade[0]!.conceptId).toBe(cbFresh[0]!.conceptId);
    expect(cbRegrade[0]!.transitionEventId).toBe(sparksRegradeMastery[0]!.sourceId);
    expect(cbFresh[0]!.transitionEventId).toBe(sparksFreshMastery[0]!.sourceId);
  });
});
