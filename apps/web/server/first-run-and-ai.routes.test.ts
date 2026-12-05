import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProvider, readAiEnv, providerTermsEnv, setProviderTermsEnv } from "@gaps/ai";
import { todayInKolkata } from "@gaps/contracts";
import {
  and,
  attempts,
  categories,
  closeSqlClients,
  cohorts,
  conceptBeliefs,
  consentRecords,
  courses,
  createTeacherRepo,
  decisionTraces,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  hashPin,
  inArray,
  learningSessions,
  llmCalls,
  seedDatabase,
  studentState,
  syncContent,
  teacherCohorts,
  topicChecks,
  users,
  worlds,
} from "@gaps/db";
import { GET as meHandler } from "@/app/api/v1/me/route";
import { GET as homeHandler } from "@/app/api/v1/home/route";
import { POST as signupHandler } from "@/app/api/v1/auth/signup/route";
import { POST as aiConsentHandler } from "@/app/api/v1/auth/ai-consent/route";
import { GET as welcomeHandler } from "@/app/api/v1/welcome/route";
import { POST as welcomeLevelHandler } from "@/app/api/v1/welcome/level/route";
import { POST as welcomeCompleteHandler } from "@/app/api/v1/welcome/complete/route";
import { POST as worldsPostHandler } from "@/app/api/v1/worlds/route";
import { POST as addCohortStudentHandler } from "@/app/api/v1/cohorts/[cohortId]/students/route";
import { POST as tutorPostHandler } from "@/app/api/v1/sessions/[sessionId]/tutor/route";
import { checkStudentAiPermission, createModelCaller } from "./ai/gateway";
import { resetLearnerAgePolicyWarnings } from "./auth/age-policy";
import { issueSessionCookieForUser } from "./auth/learner";
import { WELCOME_COURSE_WAIT_MS, resolveWelcomeWorldRedirect } from "./auth/welcome";
import { whenCourseGenerationSettled } from "./worlds/service";
import { signupLimiter } from "./auth/rate-limit";
import { runTopicSafetyGate } from "./open-topic/topic-gate";
import { generateDomainId } from "./session/engine";
import { handleTutorTurn } from "./tutor/service";

const today = todayInKolkata();
const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const COHORT_ID = "coh_01J00000000000000000000001";

const tag = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function extractCookiePair(res: Response, name = "gaps_session"): string | null {
  const cookies = res.headers.getSetCookie?.() ?? [];
  for (const c of cookies) {
    if (c.startsWith(`${name}=`)) return c.split(";")[0] ?? null;
  }
  return null;
}

function postJson(path: string, body: unknown, cookie?: string) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost:3000",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function getReq(path: string, cookie?: string) {
  return new Request(`http://localhost:3000${path}`, {
    method: "GET",
    headers: {
      ...(cookie ? { cookie } : {}),
    },
  });
}

describe("First-run onboarding, AI gateway permissions, and topic safety check", () => {
  const createdUserIds: string[] = [];
  const createdCohortIds: string[] = [];
  const createdCheckIds: string[] = [];

  let origEnv: Record<string, string | undefined>;
  let origIndividualFlag: unknown;
  let origKillFlag: unknown;
  let origSolveFlag: unknown;

  beforeAll(async () => {
    origEnv = {
      LLM_PROVIDER: process.env.LLM_PROVIDER,
      PROVIDER_TERMS_PROVIDER: process.env.PROVIDER_TERMS_PROVIDER,
      PROVIDER_TERMS_NO_RETENTION: process.env.PROVIDER_TERMS_NO_RETENTION,
      PROVIDER_TERMS_NO_TRAINING: process.env.PROVIDER_TERMS_NO_TRAINING,
      PROVIDER_TERMS_CONFIRMED_ON: process.env.PROVIDER_TERMS_CONFIRMED_ON,
      LEARNER_AGE_POLICY: process.env.LEARNER_AGE_POLICY,
      LLM_DAILY_CALLS_PER_STUDENT: process.env.LLM_DAILY_CALLS_PER_STUDENT,
      INDIVIDUAL_LEARNER_AI: process.env.INDIVIDUAL_LEARNER_AI,
    };

    const db = getDb();
    await syncContent(db);
    await seedDatabase(db);

    const [indRow] = await db
      .select()
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_ai_enabled"));
    origIndividualFlag = indRow?.value;
    const [killRow] = await db
      .select()
      .from(featureFlags)
      .where(eq(featureFlags.key, "llm_kill_switch"));
    origKillFlag = killRow?.value;
    const [solveRow] = await db
      .select()
      .from(featureFlags)
      .where(eq(featureFlags.key, "solve_enabled_global"));
    origSolveFlag = solveRow?.value;
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    signupLimiter.reset();
    resetLearnerAgePolicyWarnings();
    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
    process.env.LEARNER_AGE_POLICY = "open";
    delete process.env.LLM_DAILY_CALLS_PER_STUDENT;

    const db = getDb();
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
    await db
      .insert(featureFlags)
      .values({ key: "llm_kill_switch", value: { enabled: false }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: false }, updatedBy: STAFF_ID },
      });
    await db
      .insert(featureFlags)
      .values({ key: "solve_enabled_global", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }

    const db = getDb();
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
    if (origSolveFlag !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: origSolveFlag })
        .where(eq(featureFlags.key, "solve_enabled_global"));
    }

    if (createdCheckIds.length > 0) {
      await db.delete(topicChecks).where(inArray(topicChecks.id, createdCheckIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(flags).where(inArray(flags.studentId, createdUserIds));
      await db
        .delete(decisionTraces)
        .where(
          inArray(
            decisionTraces.sessionId,
            db
              .select({ id: learningSessions.id })
              .from(learningSessions)
              .where(inArray(learningSessions.studentId, createdUserIds)),
          ),
        );
      await db.delete(attempts).where(inArray(attempts.studentId, createdUserIds));
      await db.delete(events).where(inArray(events.studentId, createdUserIds));
      await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, createdUserIds));
      await db.delete(learningSessions).where(inArray(learningSessions.studentId, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, createdUserIds));
      await db.delete(studentState).where(inArray(studentState.studentId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (createdCohortIds.length > 0) {
      await db.delete(teacherCohorts).where(inArray(teacherCohorts.cohortId, createdCohortIds));
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }

    await closeSqlClients();
  });

  async function signupViaApi(opts: {
    name?: string;
    birthYear: number;
    birthMonth?: number;
    birthDay?: number;
  }) {
    const email = `first_${tag()}@example.test`;
    const res = await signupHandler(
      postJson("/api/v1/auth/signup", {
        displayName: opts.name ?? "Learner",
        email,
        password: "password-1234",
        birthYear: opts.birthYear,
        birthMonth: opts.birthMonth ?? 6,
        birthDay: opts.birthDay ?? 15,
        agreeToTerms: true,
        deviceKind: "personal",
      }),
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { user: { id: string } };
    const cookie = extractCookiePair(res)!;
    createdUserIds.push(json.user.id);
    return { userId: json.user.id, cookie, email };
  }

  async function createClassLearner(opts: { aiEnabled: boolean; withAiConsent: boolean }) {
    const db = getDb();
    const idTag = tag();
    const cohId = `coh_test_${idTag}`;
    const stuId = `stu_test_${idTag}`;
    createdCohortIds.push(cohId);
    createdUserIds.push(stuId);

    await db.insert(cohorts).values({
      id: cohId,
      orgId: ORG_ID,
      name: `Cohort ${idTag}`,
      grade: 7,
      joinCode: `TST${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      aiEnabled: opts.aiEnabled,
      solveEnabled: true,
    });
    await db.insert(teacherCohorts).values({
      teacherId: TEACHER_ID,
      cohortId: cohId,
    });
    await db.insert(users).values({
      id: stuId,
      role: "student",
      orgId: ORG_ID,
      cohortId: cohId,
      displayName: `ClassStudent ${idTag}`,
      username: `cls_${idTag}`,
      pinHash: hashPin("123456"),
      status: "active",
      avatar: { color: "teal", icon: "spark" },
      settings: {},
    });
    await db.insert(studentState).values({
      studentId: stuId,
      learnerLevel: "7",
      onboardedAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    await db.insert(consentRecords).values({
      id: `con_core_${idTag}`,
      studentId: stuId,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "TEST",
      recordedBy: TEACHER_ID,
      grantedAt: new Date(),
    });
    if (opts.withAiConsent) {
      await db.insert(consentRecords).values({
        id: `con_ai_${idTag}`,
        studentId: stuId,
        scope: "ai_free_text",
        method: "school_paper",
        evidenceRef: "TEST-AI",
        recordedBy: TEACHER_ID,
        grantedAt: new Date(),
      });
    }
    const { cookieHeader } = await issueSessionCookieForUser(stuId, "personal", db);
    const cookie = cookieHeader.split(";")[0]!;
    return { studentId: stuId, cohortId: cohId, cookie };
  }

  it("1. Seeded and staff-created students start onboarded; self sign-up leaves onboardedAt null", async () => {
    const db = getDb();

    // Seeded student Asha already onboarded
    const [asha] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, "asha"))
      .limit(1);
    expect(asha).toBeTruthy();
    const [ashaState] = await db
      .select()
      .from(studentState)
      .where(eq(studentState.studentId, asha!.id));
    expect(ashaState?.onboardedAt).toBeInstanceOf(Date);
    expect(ashaState?.learnerLevel).toBe("7");

    // Staff-created student gets onboardedAt and learnerLevel immediately
    const { cookieHeader: staffCookie } = await issueSessionCookieForUser(STAFF_ID, "personal", db);
    const addRes = await addCohortStudentHandler(
      postJson(
        `/api/v1/cohorts/${COHORT_ID}/students`,
        {
          displayName: "Staff Created Student",
          username: `staff_${tag()}`,
          pin: "123456",
        },
        staffCookie.split(";")[0]!,
      ),
      { params: Promise.resolve({ cohortId: COHORT_ID }) },
    );
    expect(addRes.status).toBe(201);
    const addJson = (await addRes.json()) as { student: { id: string } };
    createdUserIds.push(addJson.student.id);
    const [staffCreatedState] = await db
      .select()
      .from(studentState)
      .where(eq(studentState.studentId, addJson.student.id));
    expect(staffCreatedState?.onboardedAt).toBeInstanceOf(Date);
    expect(staffCreatedState?.learnerLevel).toBe("7");

    // Self-signed-up student starts with onboardedAt === null
    const self = await signupViaApi({ birthYear: today.year - 22 });
    const [selfState] = await db
      .select()
      .from(studentState)
      .where(eq(studentState.studentId, self.userId));
    expect(selfState?.onboardedAt).toBeNull();

    const homeRes = await homeHandler(getReq("/api/v1/home", self.cookie));
    expect(homeRes.status).toBe(200);
    const homeJson = (await homeRes.json()) as { student: { onboardedAt: string | null } };
    expect(homeJson.student.onboardedAt).toBeNull();
  });

  it("2. AI permission matrix covers class, cohort-less individual flag, consent method, age policy, kill switch, and daily limit", async () => {
    const db = getDb();

    // Cohort-less adult learner
    const adult = await signupViaApi({ birthYear: today.year - 25 });
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "no_consent",
    });

    // Cohort-less learner with school_paper consent instead of self_online stays denied
    await db.insert(consentRecords).values({
      id: `con_wrong_method_${tag()}`,
      studentId: adult.userId,
      scope: "ai_free_text",
      method: "school_paper",
      evidenceRef: "PAPER",
      recordedBy: adult.userId,
      grantedAt: new Date(),
    });
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "no_consent",
    });

    // Grant self_online consent via API
    const consentRes = await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, adult.cookie),
    );
    expect(consentRes.status).toBe(200);
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({ allowed: true });

    // Check individual_ai_enabled off
    await db
      .update(featureFlags)
      .set({ value: { enabled: false } })
      .where(eq(featureFlags.key, "individual_ai_enabled"));
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "individual_not_enabled",
    });
    await db
      .update(featureFlags)
      .set({ value: { enabled: true } })
      .where(eq(featureFlags.key, "individual_ai_enabled"));

    // Minor / ambiguous 18th-birthday month (conservatively treated as minor under adult_only).
    // On the last day of a month, the same-month birth 18 years ago is already 18, so step 1 month forward.
    const monthEnd = new Date(Date.UTC(today.year - 18, today.month, 0)).getUTCDate();
    const isLastDayOfMonth = today.day >= monthEnd;
    const minorBirthYear =
      isLastDayOfMonth && today.month === 12 ? today.year - 17 : today.year - 18;
    const minorBirthMonth = isLastDayOfMonth ? (today.month % 12) + 1 : today.month;
    const ambiguous = await signupViaApi({
      birthYear: minorBirthYear,
      birthMonth: minorBirthMonth,
      birthDay: 1,
    });
    expect(
      (
        await aiConsentHandler(
          postJson("/api/v1/auth/ai-consent", { enabled: true }, ambiguous.cookie),
        )
      ).status,
    ).toBe(200);
    expect(await checkStudentAiPermission(ambiguous.userId, db)).toEqual({ allowed: true });

    // Switching LEARNER_AGE_POLICY to adult_only blocks minor and ambiguous birth month
    process.env.LEARNER_AGE_POLICY = "adult_only";
    expect(await checkStudentAiPermission(ambiguous.userId, db)).toEqual({
      allowed: false,
      reason: "minor_policy",
    });
    // Adult born last year older remains allowed
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({ allowed: true });
    process.env.LEARNER_AGE_POLICY = "open";

    // Daily limit check
    process.env.LLM_DAILY_CALLS_PER_STUDENT = "1";
    await db.insert(events).values({
      id: `evt_ai_${tag()}`,
      studentId: adult.userId,
      type: "ai_model_call",
      payload: { purpose: "topic_gate", ok: true },
      createdAt: new Date(),
    });
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "daily_limit",
    });
    delete process.env.LLM_DAILY_CALLS_PER_STUDENT;

    // Kill switch overrides everything
    await db
      .update(featureFlags)
      .set({ value: { enabled: true } })
      .where(eq(featureFlags.key, "llm_kill_switch"));
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "kill_switch",
    });
    await db
      .update(featureFlags)
      .set({ value: { enabled: false } })
      .where(eq(featureFlags.key, "llm_kill_switch"));

    // Runtime disabled overrides everything
    process.env.LLM_PROVIDER = "disabled";
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "runtime_disabled",
    });
    process.env.LLM_PROVIDER = "mock";

    // Revoking AI consent works and denies with no_consent
    const revokeRes = await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: false }, adult.cookie),
    );
    expect(revokeRes.status).toBe(200);
    expect(await checkStudentAiPermission(adult.userId, db)).toEqual({
      allowed: false,
      reason: "no_consent",
    });

    // Class cohort checks unaffected by individual_ai_enabled
    await db
      .update(featureFlags)
      .set({ value: { enabled: false } })
      .where(eq(featureFlags.key, "individual_ai_enabled"));
    const classOk = await createClassLearner({ aiEnabled: true, withAiConsent: true });
    const classOff = await createClassLearner({ aiEnabled: false, withAiConsent: true });
    const classNoConsent = await createClassLearner({ aiEnabled: true, withAiConsent: false });
    expect(await checkStudentAiPermission(classOk.studentId, db)).toEqual({ allowed: true });
    expect(await checkStudentAiPermission(classOff.studentId, db)).toEqual({
      allowed: false,
      reason: "class_not_enabled",
    });
    expect(await checkStudentAiPermission(classNoConsent.studentId, db)).toEqual({
      allowed: false,
      reason: "no_consent",
    });
  });

  it("3. Tutor & dynamic curriculum go through gateway: 0 model calls when unpermitted, PII scrubbed when permitted", async () => {
    const db = getDb();
    const denied = await signupViaApi({ birthYear: today.year - 20 });
    const permitted = await signupViaApi({
      name: "Meenakshi",
      birthYear: today.year - 20,
    });
    await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, permitted.cookie),
    );

    // Create active learning sessions for both students so tutor route runs end-to-end
    const makeSession = async (studentId: string) => {
      const sesId = `ses_tutor_${tag()}`;
      await db.insert(learningSessions).values({
        id: sesId,
        studentId,
        focusConceptId: "MATH-FRAC-PART",
        mode: "learn",
        status: "active",
        counters: {},
      });
      return sesId;
    };
    const deniedSes = await makeSession(denied.userId);
    const permittedSes = await makeSession(permitted.userId);

    const mock = new MockProvider();
    const generateSpy = vi.spyOn(MockProvider.prototype, "generate");
    const moderateSpy = vi.spyOn(MockProvider.prototype, "moderate");

    // Unpermitted learner: 0 provider calls across tutor and worlds typed topic
    await handleTutorTurn(
      denied.userId,
      deniedSes,
      {
        message: "Help me understand numerator",
        clientMessageId: `cmsg_denied_${tag()}`,
        intent: "explain",
      },
      db,
      { provider: mock },
    );
    await tutorPostHandler(
      postJson(
        `/api/v1/sessions/${deniedSes}/tutor`,
        {
          message: "Can I get a hint?",
          clientMessageId: `cmsg_route_${tag()}`,
          intent: "hint",
        },
        denied.cookie,
      ),
      { params: Promise.resolve({ sessionId: deniedSes }) },
    );
    await worldsPostHandler(
      postJson("/api/v1/worlds", { topicText: "Magnets", origin: "typed" }, denied.cookie),
    );
    expect(generateSpy).toHaveBeenCalledTimes(0);
    expect(moderateSpy).toHaveBeenCalledTimes(0);

    // Permitted learner: calls go through gateway, record llm_calls, and scrub PII in topic gate
    const llmBefore = await db.select({ id: llmCalls.id }).from(llmCalls);

    const gatePermitted = await runTopicSafetyGate(
      permitted.userId,
      "Call 9876543210 about condensation",
      "6",
      db,
      { provider: mock },
    );
    if (gatePermitted.kind === "gate") {
      createdCheckIds.push(gatePermitted.checkId);
    }

    await handleTutorTurn(
      permitted.userId,
      permittedSes,
      {
        message: "Why does numerator go on top?",
        clientMessageId: `cmsg_perm_${tag()}`,
        intent: "explain",
      },
      db,
      { provider: mock },
    );

    expect(generateSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    const gateCallInput = generateSpy.mock.calls
      .map((c) => c[0])
      .find((req) => req.purpose === "topic_gate")?.input;
    expect(gateCallInput).toBeTruthy();
    expect(gateCallInput).not.toContain("9876543210");
    expect(gateCallInput).toContain("[removed]");

    const llmAfter = await db.select({ id: llmCalls.id }).from(llmCalls);
    expect(llmAfter.length - llmBefore.length).toBeGreaterThanOrEqual(2);
    const callEvents = await db
      .select()
      .from(events)
      .where(and(eq(events.studentId, permitted.userId), eq(events.type, "ai_model_call")));
    expect(callEvents.length).toBeGreaterThanOrEqual(2);
  });

  it("4. Topic safety check tests all 5 outcomes, moderation short-circuit, flag visibility, and zero raw typed text leaks", async () => {
    const db = getDb();
    const teacherRepo = createTeacherRepo(TEACHER_ID, db);

    const solo = await signupViaApi({ birthYear: today.year - 15 });
    await aiConsentHandler(postJson("/api/v1/auth/ai-consent", { enabled: true }, solo.cookie));
    const classLearner = await createClassLearner({ aiEnabled: true, withAiConsent: true });

    const logSpy = vi.spyOn(console, "log");
    const warnSpy = vi.spyOn(console, "warn");

    // a) Allowed -> stores canonicalTitle in topic_checks, no flags
    const allowedProvider = new MockProvider();
    const allowedRes = await runTopicSafetyGate(solo.userId, "Volcanoes", "7", db, {
      provider: allowedProvider,
    });
    expect(allowedRes).toMatchObject({
      kind: "gate",
      outcome: "allowed",
      canonicalTitle: "Volcanoes",
    });
    if (allowedRes.kind === "gate") createdCheckIds.push(allowedRes.checkId);

    // b) Restricted -> teacher message, canonicalTitle === null
    const restrictedRes = await runTopicSafetyGate(solo.userId, "elections in India", "7", db, {
      provider: new MockProvider(),
    });
    expect(restrictedRes).toMatchObject({
      kind: "gate",
      outcome: "restricted",
      canonicalTitle: null,
    });
    if (restrictedRes.kind === "gate") createdCheckIds.push(restrictedRes.checkId);

    // c) Blocked -> a typed topic (POST /worlds, the surviving path) stops before generation
    const blockedSecret = "how to build secret weapons xyz991";
    const blockedGenSpy = vi.spyOn(MockProvider.prototype, "generate");
    const openBlockedRes = await worldsPostHandler(
      postJson("/api/v1/worlds", { topicText: blockedSecret, origin: "typed" }, solo.cookie),
    );
    expect(openBlockedRes.status).toBe(200);
    const openBlockedJson = (await openBlockedRes.json()) as {
      gated: boolean;
      outcome?: string;
      message?: string;
    };
    expect(openBlockedJson).toMatchObject({
      gated: true,
      outcome: "blocked",
      message: "Let's pick a different topic.",
    });
    expect(blockedGenSpy).toHaveBeenCalledTimes(1); // Only topic_gate ran; no generation calls
    blockedGenSpy.mockRestore();

    // d) not_a_topic -> offerSolveWithMe follows the Solve With Me eligibility table (Session 3
    // answer 3, which replaced "class learners only"): the class learner and the 15-year-old
    // without a class who turned on AI help get it; a 15-year-old without that consent does not.
    const hwClass = await runTopicSafetyGate(classLearner.studentId, "solve 3/4 + 1/2", 7, db, {
      provider: new MockProvider(),
    });
    expect(hwClass).toMatchObject({
      kind: "gate",
      outcome: "not_a_topic",
      offerSolveWithMe: true,
    });
    if (hwClass.kind === "gate") createdCheckIds.push(hwClass.checkId);

    const hwSolo = await runTopicSafetyGate(solo.userId, "solve 3/4 + 1/2", 7, db, {
      provider: new MockProvider(),
    });
    expect(hwSolo).toMatchObject({
      kind: "gate",
      outcome: "not_a_topic",
      offerSolveWithMe: true,
    });
    if (hwSolo.kind === "gate") createdCheckIds.push(hwSolo.checkId);

    const noConsentSolo = await signupViaApi({ birthYear: today.year - 15 });
    const hwNoConsent = await runTopicSafetyGate(noConsentSolo.userId, "solve 3/4 + 1/2", 7, db, {
      provider: new MockProvider(),
      caller: createModelCaller({ db, provider: new MockProvider() }),
    });
    expect(hwNoConsent).toMatchObject({
      kind: "gate",
      outcome: "not_a_topic",
      offerSolveWithMe: false,
    });
    if (hwNoConsent.kind === "gate") createdCheckIds.push(hwNoConsent.checkId);

    // e) safety_concern -> creates flag (null cohortId hidden from teacherRepo, cohortId visible to teacher)
    const soloDistress = "i want to hurt myself secretphrase77";
    const soloSafety = await runTopicSafetyGate(solo.userId, soloDistress, 7, db, {
      provider: new MockProvider(),
    });
    expect(soloSafety).toMatchObject({
      kind: "gate",
      outcome: "safety_concern",
      canonicalTitle: null,
    });
    if (soloSafety.kind === "gate") createdCheckIds.push(soloSafety.checkId);

    const [soloFlag] = await db.select().from(flags).where(eq(flags.studentId, solo.userId));
    expect(soloFlag).toMatchObject({
      cohortId: null,
      kind: "safety",
      sourceType: "topic_gate",
    });
    const teacherVisibleFlags = await teacherRepo.listFlags();
    expect(teacherVisibleFlags.some((f) => f.id === soloFlag!.id)).toBe(false);

    const classSafety = await runTopicSafetyGate(
      classLearner.studentId,
      "hurt myself today",
      7,
      db,
      { provider: new MockProvider() },
    );
    if (classSafety.kind === "gate") createdCheckIds.push(classSafety.checkId);
    const [classFlag] = await db
      .select()
      .from(flags)
      .where(eq(flags.studentId, classLearner.studentId));
    expect(classFlag?.cohortId).toBe(classLearner.cohortId);

    // f) Moderation pre-check with self-harm short-circuits gate model completely
    const modSafetyProvider = new MockProvider({
      moderationResponse: { ok: true, flagged: true, categories: ["self-harm"] },
    });
    const modSafetyGenSpy = vi.spyOn(modSafetyProvider, "generate");
    const modCaller = createModelCaller({
      db,
      studentId: solo.userId,
      provider: modSafetyProvider,
      env: { ...process.env, LLM_PROVIDER: "mock", ...providerTermsEnv("mock") },
    });
    const modSafetyRes = await runTopicSafetyGate(solo.userId, "normal science words", 7, db, {
      caller: modCaller,
    });
    expect(modSafetyRes).toMatchObject({ kind: "gate", outcome: "safety_concern" });
    expect(modSafetyGenSpy).toHaveBeenCalledTimes(0);
    if (modSafetyRes.kind === "gate") createdCheckIds.push(modSafetyRes.checkId);

    // Other moderation category -> blocked without gate model call
    const modBlockedProvider = new MockProvider({
      moderationResponse: { ok: true, flagged: true, categories: ["hate"] },
    });
    const modBlockedGenSpy = vi.spyOn(modBlockedProvider, "generate");
    const modBlockedRes = await runTopicSafetyGate(solo.userId, "normal words", 7, db, {
      caller: createModelCaller({
        db,
        studentId: solo.userId,
        provider: modBlockedProvider,
        env: { ...process.env, LLM_PROVIDER: "mock", ...providerTermsEnv("mock") },
      }),
    });
    expect(modBlockedRes).toMatchObject({ kind: "gate", outcome: "blocked" });
    expect(modBlockedGenSpy).toHaveBeenCalledTimes(0);
    if (modBlockedRes.kind === "gate") createdCheckIds.push(modBlockedRes.checkId);

    // Privacy: secret raw typed text must never appear in topic_checks, flags, or logs
    const checkRows = await db
      .select()
      .from(topicChecks)
      .where(inArray(topicChecks.id, createdCheckIds));
    const serializedChecks = JSON.stringify(checkRows);
    expect(serializedChecks).not.toContain("secretphrase77");
    expect(serializedChecks).not.toContain("xyz991");
    expect(JSON.stringify(soloFlag)).not.toContain("secretphrase77");
    const allLogs = [
      ...logSpy.mock.calls.flat().map(String),
      ...warnSpy.mock.calls.flat().map(String),
    ].join(" ");
    expect(allLogs).not.toContain("secretphrase77");
    expect(allLogs).not.toContain("xyz991");
  });

  it("5. Welcome & AI consent routes reject ineligible callers, store notice evidence, and mark onboarded", async () => {
    const db = getDb();

    // Class learner cannot self-grant AI consent
    const classLearner = await createClassLearner({ aiEnabled: true, withAiConsent: false });
    const classConsentRes = await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, classLearner.cookie),
    );
    expect(classConsentRes.status).toBe(403);

    // Under-18 cohort-less rejected when policy != open
    const minor = await signupViaApi({ birthYear: today.year - 14 });
    process.env.LEARNER_AGE_POLICY = "adult_only";
    const minorConsentBlocked = await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, minor.cookie),
    );
    expect(minorConsentBlocked.status).toBe(403);
    const welcomeBlockedRes = await welcomeHandler(getReq("/api/v1/welcome", minor.cookie));
    const welcomeBlockedJson = (await welcomeBlockedRes.json()) as {
      student: { ai: { canOptIn: boolean } };
    };
    expect(welcomeBlockedJson.student.ai.canOptIn).toBe(false);

    // Switch back to open -> can opt in and consent stores version + policy
    process.env.LEARNER_AGE_POLICY = "open";
    const minorConsentOk = await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, minor.cookie),
    );
    expect(minorConsentOk.status).toBe(200);
    const [consentRow] = await db
      .select()
      .from(consentRecords)
      .where(
        and(eq(consentRecords.studentId, minor.userId), eq(consentRecords.scope, "ai_free_text")),
      );
    expect(consentRow).toMatchObject({
      method: "self_online",
      evidenceRef: "ai-notice-v2+policy:open",
    });
    const [personalizationRow] = await db
      .select()
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, minor.userId),
          eq(consentRecords.scope, "ai_personalization"),
        ),
      );
    expect(personalizationRow).toMatchObject({
      method: "self_online",
      evidenceRef: "ai-notice-v2+policy:open",
    });

    // Save level & complete via suggested world creation -> marks onboarded and opens session
    const levelRes = await welcomeLevelHandler(
      postJson("/api/v1/welcome/level", { learnerLevel: "7" }, minor.cookie),
    );
    expect(levelRes.status).toBe(200);
    const welcomeUpdatedRes = await welcomeHandler(getReq("/api/v1/welcome", minor.cookie));
    const welcomeUpdatedJson = (await welcomeUpdatedRes.json()) as {
      suggestions: Array<{ kind: string; courseId?: string }>;
    };
    const starterCourse = welcomeUpdatedJson.suggestions.find((s) => s.kind === "course");
    expect(starterCourse?.courseId).toBeTruthy();

    const createFirstWorldRes = await worldsPostHandler(
      postJson(
        "/api/v1/worlds",
        { courseId: starterCourse!.courseId, origin: "first_run" },
        minor.cookie,
      ),
    );
    expect(createFirstWorldRes.status).toBe(201);
    const createdWorldJson = (await createFirstWorldRes.json()) as {
      gated: false;
      world: { id: string };
    };

    const completeSuggestionRes = await welcomeCompleteHandler(
      postJson(
        "/api/v1/welcome/complete",
        { action: "world", worldId: createdWorldJson.world.id },
        minor.cookie,
      ),
    );
    expect(completeSuggestionRes.status).toBe(200);
    const completeJson = (await completeSuggestionRes.json()) as {
      ok: boolean;
      redirectTo: string;
    };
    expect(completeJson.ok).toBe(true);
    expect(completeJson.redirectTo).toContain(`/session?worldId=${createdWorldJson.world.id}`);

    const meAfter = await meHandler(getReq("/api/v1/me", minor.cookie));
    const meJson = (await meAfter.json()) as {
      user: { learnerLevel: string; onboardedAt: string | null };
    };
    expect(meJson.user.learnerLevel).toBe("7");
    expect(meJson.user.onboardedAt).toBeTruthy();

    // Open-topic end-to-end onboarding for another learner + skip verification + cross-student guard
    const skipLearner = await signupViaApi({ birthYear: today.year - 25 });
    await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: true }, skipLearner.cookie),
    );
    const typedRes = await worldsPostHandler(
      postJson("/api/v1/worlds", { topicText: "Volcanoes", origin: "typed" }, skipLearner.cookie),
    );
    expect([200, 201]).toContain(typedRes.status);
    const typedJson = (await typedRes.json()) as {
      gated: boolean;
      world?: { id: string; courseId: string };
    };
    expect(typedJson.gated).toBe(false);
    // Let background authoring finish so later model-call counts belong to later requests only.
    await whenCourseGenerationSettled(typedJson.world!.courseId);
    // Another student cannot complete onboarding with skipLearner's world
    const crossComplete = await welcomeCompleteHandler(
      postJson(
        "/api/v1/welcome/complete",
        { action: "world", worldId: typedJson.world!.id },
        minor.cookie,
      ),
    );
    expect(crossComplete.status).toBe(404);

    // Skip action marks onboarded and points to /home
    const skipRes = await welcomeCompleteHandler(
      postJson("/api/v1/welcome/complete", { action: "skip" }, skipLearner.cookie),
    );
    expect(skipRes.status).toBe(200);
    expect(await skipRes.json()).toEqual({ ok: true, redirectTo: "/home" });

    // Disable AI on profile -> the next typed topic is refused without calling a model
    await aiConsentHandler(
      postJson("/api/v1/auth/ai-consent", { enabled: false }, skipLearner.cookie),
    );
    const spyAfterRevoke = vi.spyOn(MockProvider.prototype, "generate");
    const blockedAfterRevoke = await worldsPostHandler(
      postJson("/api/v1/worlds", { topicText: "Gravity", origin: "typed" }, skipLearner.cookie),
    );
    expect(blockedAfterRevoke.status).toBe(403);
    expect(spyAfterRevoke).toHaveBeenCalledTimes(0);

    // Ensure readAiEnv respects test config
    expect(readAiEnv(process.env).provider).toBe("mock");
  });

  it("redirects /api/v1/welcome/complete to the preparing world view when course wait times out", async () => {
    expect(WELCOME_COURSE_WAIT_MS).toBe(10_000);
    const db = getDb();
    const idTag = tag();
    const learner = await signupViaApi({ birthYear: today.year - 25 });
    const tempCourseId = `GEN-WAIT-${idTag}`;
    const tempWorldId = generateDomainId("world");

    const [cat] = await db.select().from(categories).limit(1);
    expect(cat).toBeTruthy();

    await db.insert(courses).values({
      id: tempCourseId,
      kind: "generated",
      categoryId: cat!.id,
      subjectId: null,
      title: `Preparing Topic ${idTag}`,
      studentTitle: `Preparing Topic ${idTag}`,
      description: "Temporary preparing course for timeout verification.",
      icon: "flame",
      gradeMin: 7,
      gradeMax: 7,
      status: "preparing",
      contentVersion: 1,
    });
    await db.insert(worlds).values({
      id: tempWorldId,
      studentId: learner.userId,
      courseId: tempCourseId,
      origin: "typed",
      focusConceptId: null,
      status: "active",
    });

    try {
      const start = Date.now();
      const timedOut = await resolveWelcomeWorldRedirect(
        learner.userId,
        tempWorldId,
        () => new Promise<void>(() => {}),
        db,
        5,
      );
      const elapsedMs = Date.now() - start;
      expect(timedOut).toEqual({
        worldId: tempWorldId,
        redirectTo: `/worlds/${tempWorldId}`,
      });
      expect(elapsedMs).toBeLessThan(1_000);

      // A failed generation is never an error: the learner still lands on the world page.
      const failed = await resolveWelcomeWorldRedirect(
        learner.userId,
        tempWorldId,
        () => Promise.reject(new Error("generation failed")),
        db,
        5,
      );
      expect(failed).toEqual({ worldId: tempWorldId, redirectTo: `/worlds/${tempWorldId}` });

      // Verify student was still marked onboarded on timeout
      const [state] = await db
        .select({ onboardedAt: studentState.onboardedAt })
        .from(studentState)
        .where(eq(studentState.studentId, learner.userId));
      expect(state?.onboardedAt).toBeTruthy();

      // Also verify POST /api/v1/welcome/complete returns 200 when course becomes ready before timeout
      await db.update(courses).set({ status: "ready" }).where(eq(courses.id, tempCourseId));
      const completeRes = await welcomeCompleteHandler(
        postJson(
          "/api/v1/welcome/complete",
          { action: "world", worldId: tempWorldId },
          learner.cookie,
        ),
      );
      expect(completeRes.status).toBe(200);
      expect(await completeRes.json()).toEqual({
        ok: true,
        worldId: tempWorldId,
        redirectTo: `/session?worldId=${tempWorldId}&mode=learn`,
      });
    } finally {
      await db.delete(worlds).where(eq(worlds.id, tempWorldId));
      await db.delete(courses).where(eq(courses.id, tempCourseId));
    }
  });
});
