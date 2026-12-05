import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { providerTermsEnv } from "@gaps/ai";
import {
  asc,
  attempts,
  auditLog,
  categories,
  chapters,
  cohorts,
  concepts,
  consentRecords,
  contentPacks,
  courses,
  decisionTraces,
  DEMO_ADMIN_TOTP_SECRET,
  disputes,
  eq,
  featureFlags,
  flags,
  getDb,
  hashPasswordSalted,
  inArray,
  itemInstances,
  learnerPrefs,
  learningSessions,
  lessonPlans,
  organizations,
  packItems,
  practiceStatus,
  studentState,
  teacherCohorts,
  totpCodeForStep,
  totpStepAt,
  users,
  worlds,
} from "@gaps/db";
import { GET as meHandler } from "@/app/api/v1/me/route";
import { POST as aiConsentHandler } from "@/app/api/v1/auth/ai-consent/route";
import { POST as staffLoginHandler } from "@/app/api/v1/auth/staff-login/route";
import {
  GET as learningPrefsGet,
  PATCH as learningPrefsPatch,
} from "@/app/api/v1/profile/learning/route";
import { GET as evidenceHandler } from "@/app/api/v1/gapmap/[conceptId]/evidence/route";
import { GET as myMapHandler } from "@/app/api/v1/map/route";
import { GET as worldMapHandler } from "@/app/api/v1/worlds/[id]/map/route";
import { GET as worldDetailHandler } from "@/app/api/v1/worlds/[id]/route";
import { GET as teacherCohortsHandler } from "@/app/api/v1/teacher/cohorts/route";
import { GET as teacherOverviewHandler } from "@/app/api/v1/teacher/cohorts/[id]/overview/route";
import { GET as teacherStudentDetailHandler } from "@/app/api/v1/teacher/cohorts/[id]/students/[studentId]/route";
import { GET as teacherFlagsHandler } from "@/app/api/v1/teacher/flags/route";
import { POST as teacherFlagResolveHandler } from "@/app/api/v1/teacher/flags/[id]/resolve/route";
import { GET as adminPlansHandler } from "@/app/api/v1/admin/plans/route";
import { GET as adminPlanDetailHandler } from "@/app/api/v1/admin/plans/[id]/route";
import { GET as adminPacksHandler } from "@/app/api/v1/admin/packs/route";
import { GET as adminPackDetailHandler } from "@/app/api/v1/admin/packs/[id]/route";
import {
  GET as adminCohortIntelGet,
  PUT as adminCohortIntelPut,
} from "@/app/api/v1/admin/cohorts/[id]/intel/route";
import { GET as adminMetricsHandler } from "@/app/api/v1/admin/intel/metrics/route";
import { GET as adminGateHandler } from "@/app/api/v1/admin/intel/gate/route";
import { PUT as adminIndividualIntelPut } from "@/app/api/v1/admin/intel/individual/route";
import { makeUlid } from "@gaps/domain";
import { createAuthSession } from "@/server/auth/session";
import { cryptoRng, signupLearner } from "@/server/auth/learner";

function makeTestId(prefix: string): string {
  return `${prefix}_${makeUlid(Date.now(), cryptoRng)}`;
}

const db = getDb();

const SEED_COHORT_ID = "coh_01J00000000000000000000001";
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_MEERA_ID = "stu_01J00000000000000000000001";
const STAFF_TOTP_SECRET = "JBSWY3DPEHPK3PXP";

function makeReq(
  urlPath: string,
  options: {
    readonly method?: string;
    readonly cookie?: string;
    readonly body?: unknown;
  } = {},
): Request {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`http://localhost${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

describe("Intelligence Phase I7 APIs, E2 separation, v2 consent & RBAC", () => {
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCohortIds: string[] = [];
  const createdSessionIds: string[] = [];
  const createdPlanIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdFlagIds: string[] = [];
  const createdWorldIds: string[] = [];

  let prevKillSwitch: unknown = { enabled: false };
  let prevIndivAi: unknown = { enabled: true };
  let cohortConfigBefore: {
    intelMode: string;
    exploreEnabled: boolean;
    exploreRequestsEnabled: boolean;
    allowBetaComponents: boolean;
    aiEnabled: boolean;
  } | null = null;

  beforeAll(async () => {
    const [ks] = await db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, "llm_kill_switch"))
      .limit(1);
    prevKillSwitch = ks?.value ?? { enabled: false };

    const [ind] = await db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_ai_enabled"))
      .limit(1);
    prevIndivAi = ind?.value ?? { enabled: true };

    await db
      .insert(featureFlags)
      .values({ key: "llm_kill_switch", value: { enabled: false }, updatedBy: SEED_STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: false }, updatedBy: SEED_STAFF_ID },
      });
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: SEED_STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: SEED_STAFF_ID },
      });

    const [coh] = await db.select().from(cohorts).where(eq(cohorts.id, SEED_COHORT_ID)).limit(1);
    if (coh) {
      cohortConfigBefore = {
        intelMode: coh.intelMode,
        exploreEnabled: coh.exploreEnabled,
        exploreRequestsEnabled: coh.exploreRequestsEnabled,
        allowBetaComponents: coh.allowBetaComponents,
        aiEnabled: coh.aiEnabled,
      };
    }
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (cohortConfigBefore) {
      await db.update(cohorts).set(cohortConfigBefore).where(eq(cohorts.id, SEED_COHORT_ID));
    }
    await db
      .update(featureFlags)
      .set({ value: prevKillSwitch })
      .where(eq(featureFlags.key, "llm_kill_switch"));
    await db
      .update(featureFlags)
      .set({ value: prevIndivAi })
      .where(eq(featureFlags.key, "individual_ai_enabled"));

    if (createdFlagIds.length > 0) {
      await db.delete(flags).where(inArray(flags.id, createdFlagIds));
    }
    if (createdSessionIds.length > 0) {
      await db.delete(learningSessions).where(inArray(learningSessions.id, createdSessionIds));
    }
    if (createdPlanIds.length > 0) {
      await db.delete(lessonPlans).where(inArray(lessonPlans.id, createdPlanIds));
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
          await db.delete(practiceStatus).where(inArray(practiceStatus.conceptId, cIds));
          await db.delete(itemInstances).where(inArray(itemInstances.conceptId, cIds));
          await db.delete(contentPacks).where(inArray(contentPacks.conceptId, cIds));
          await db.delete(concepts).where(inArray(concepts.id, cIds));
        }
        await db.delete(chapters).where(inArray(chapters.id, chIds));
      }
      await db.delete(courses).where(inArray(courses.id, createdCourseIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(flags).where(inArray(flags.resolvedBy, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.recordedBy, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, createdUserIds));
      await db.delete(disputes).where(inArray(disputes.studentId, createdUserIds));
      await db.delete(attempts).where(inArray(attempts.studentId, createdUserIds));
      await db.delete(auditLog).where(inArray(auditLog.actorId, createdUserIds));
      await db.delete(learnerPrefs).where(inArray(learnerPrefs.studentId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (createdCohortIds.length > 0) {
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }
    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
  });

  it("Pilot Console APIs are staff-only: 401 anonymous, 403 for learners and teachers, 200 for staff_admin", async () => {
    const teacherCookie = `gaps_session=${(await createAuthSession(SEED_TEACHER_ID, "personal", db)).token}`;
    const studentCookie = `gaps_session=${(await createAuthSession(SEED_STUDENT_MEERA_ID, "personal", db)).token}`;
    // Staff admins sign in with a TOTP code (A4); start from a clean last-used step.
    await db.update(users).set({ totpLastStep: null }).where(eq(users.id, SEED_STAFF_ID));
    const loginRes = await staffLoginHandler(
      makeReq("/api/v1/auth/staff-login", {
        method: "POST",
        body: {
          email: "admin@demo.gaps",
          password: "AdminDemo2026!",
          totp: totpCodeForStep(DEMO_ADMIN_TOTP_SECRET, totpStepAt(Date.now())),
        },
      }),
    );
    expect(loginRes.status).toBe(200);
    const staffCookie = `gaps_session=${((await loginRes.json()) as { sessionToken: string }).sessionToken}`;

    // Staff TOTP is a logged follow-up (I7 rev 2): console routes use today's staff_admin role check.
    const consoleCalls: Array<[string, (cookie?: string) => Promise<Response>]> = [
      ["GET /admin/plans", (c) => adminPlansHandler(makeReq("/api/v1/admin/plans", { cookie: c }))],
      ["GET /admin/packs", (c) => adminPacksHandler(makeReq("/api/v1/admin/packs", { cookie: c }))],
      [
        "GET /admin/intel/metrics",
        (c) => adminMetricsHandler(makeReq("/api/v1/admin/intel/metrics", { cookie: c })),
      ],
      [
        "GET /admin/intel/gate",
        (c) =>
          adminGateHandler(
            makeReq(`/api/v1/admin/intel/gate?cohortId=${SEED_COHORT_ID}`, { cookie: c }),
          ),
      ],
      [
        "GET /admin/cohorts/:id/intel",
        (c) =>
          adminCohortIntelGet(
            makeReq(`/api/v1/admin/cohorts/${SEED_COHORT_ID}/intel`, { cookie: c }),
            {
              params: Promise.resolve({ id: SEED_COHORT_ID }),
            },
          ),
      ],
    ];
    consoleCalls.push([
      "PUT /admin/intel/individual",
      (c) =>
        adminIndividualIntelPut(
          makeReq("/api/v1/admin/intel/individual", {
            method: "PUT",
            cookie: c,
            body: { mode: "off" },
          }),
        ),
    ]);
    for (const [label, call] of consoleCalls) {
      expect((await call()).status, `${label} anonymous`).toBe(401);
      expect((await call(studentCookie)).status, `${label} learner`).toBe(403);
      expect((await call(teacherCookie)).status, `${label} teacher`).toBe(403);
      expect((await call(staffCookie)).status, `${label} staff_admin`).toBe(200);
    }
  });

  it("handles ai-notice-v2 consent upgrades, dismissUpgrade, dual revocation & /profile/learning caps", async () => {
    vi.stubEnv("LLM_PROVIDER", "mock");
    for (const [k, v] of Object.entries(providerTermsEnv("mock"))) vi.stubEnv(k, v);
    vi.stubEnv("LEARNER_AGE_POLICY", "open");
    const suffix = Date.now().toString(36);
    const signup = await signupLearner(
      {
        displayName: "I7 Learner",
        email: `i7-learner-${suffix}@example.test`,
        password: "Password2026!",
        birthYear: 2002,
        birthMonth: 5,
        birthDay: 10,
        deviceKind: "personal",
        agreeToTerms: true,
      },
      db,
    );
    createdUserIds.push(signup.user.id);
    const studentCookie = `gaps_session=${signup.sessionToken}`;

    // Seed a legacy v1 ai_free_text consent ONLY (no ai_personalization)
    await db.insert(consentRecords).values({
      id: makeTestId("con"),
      studentId: signup.user.id,
      scope: "ai_free_text",
      method: "self_online",
      evidenceRef: "ai-notice-v1+policy:open",
      recordedBy: signup.user.id,
      grantedAt: new Date(),
    });

    const meBefore = (await (
      await meHandler(makeReq("/api/v1/me", { cookie: studentCookie }))
    ).json()) as {
      user: {
        ai?: {
          allowed: boolean;
          personalizationAllowed?: boolean;
          noticeVersionAccepted?: string | null;
          aiNoticeUpgradePending?: boolean;
        };
      };
    };
    expect(meBefore.user.ai?.allowed).toBe(true);
    expect(meBefore.user.ai?.personalizationAllowed).toBe(false);
    expect(meBefore.user.ai?.noticeVersionAccepted).toBe("v1");
    expect(meBefore.user.ai?.aiNoticeUpgradePending).toBe(true);

    // Dismissing one-time upgrade hides banner WITHOUT granting ai_personalization
    const dismissRes = await aiConsentHandler(
      makeReq("/api/v1/auth/ai-consent", {
        method: "POST",
        cookie: studentCookie,
        body: { enabled: false, dismissUpgrade: true },
      }),
    );
    expect(dismissRes.status).toBe(200);
    const dismissJson = (await dismissRes.json()) as {
      status: {
        ai: {
          allowed: boolean;
          personalizationAllowed: boolean;
          aiNoticeUpgradePending: boolean;
        };
      };
    };
    expect(dismissJson.status.ai.allowed).toBe(true);
    expect(dismissJson.status.ai.personalizationAllowed).toBe(false);
    expect(dismissJson.status.ai.aiNoticeUpgradePending).toBe(false);

    // Accepting v2 grants BOTH ai_free_text & ai_personalization with ai-notice-v2+policy:open
    const acceptV2Res = await aiConsentHandler(
      makeReq("/api/v1/auth/ai-consent", {
        method: "POST",
        cookie: studentCookie,
        body: { enabled: true },
      }),
    );
    expect(acceptV2Res.status).toBe(200);
    const acceptV2Json = (await acceptV2Res.json()) as {
      status: {
        ai: {
          personalizationAllowed: boolean;
          noticeVersionAccepted: string | null;
          aiNoticeUpgradePending: boolean;
        };
      };
    };
    expect(acceptV2Json.status.ai.personalizationAllowed).toBe(true);
    expect(acceptV2Json.status.ai.noticeVersionAccepted).toBe("v2");
    expect(acceptV2Json.status.ai.aiNoticeUpgradePending).toBe(false);

    const activeConsents = await db
      .select()
      .from(consentRecords)
      .where(eq(consentRecords.studentId, signup.user.id));
    const activeV2Scopes = activeConsents
      .filter((c) => c.revokedAt === null && c.evidenceRef === "ai-notice-v2+policy:open")
      .map((c) => c.scope)
      .sort();
    expect(activeV2Scopes).toEqual(["ai_free_text", "ai_personalization"]);

    // Revoking revokes BOTH
    const revokeRes = await aiConsentHandler(
      makeReq("/api/v1/auth/ai-consent", {
        method: "POST",
        cookie: studentCookie,
        body: { enabled: false },
      }),
    );
    expect(revokeRes.status).toBe(200);
    const postRevokeRows = await db
      .select()
      .from(consentRecords)
      .where(eq(consentRecords.studentId, signup.user.id));
    expect(
      postRevokeRows.filter(
        (c) =>
          c.revokedAt === null && (c.scope === "ai_free_text" || c.scope === "ai_personalization"),
      ),
    ).toHaveLength(0);

    // /api/v1/profile/learning: defaults, updates <=3 interests + readingLevel, rejects >3
    const prefsGet1 = await learningPrefsGet(
      makeReq("/api/v1/profile/learning", { cookie: studentCookie }),
    );
    expect(prefsGet1.status).toBe(200);
    const prefs1Json = (await prefsGet1.json()) as {
      interests: string[];
      readingLevel: string;
      interestOptions: unknown[];
    };
    expect(prefs1Json.interests).toEqual([]);
    expect(prefs1Json.readingLevel).toBe("standard");
    expect(prefs1Json.interestOptions).toHaveLength(15);

    const prefsTooMany = await learningPrefsPatch(
      makeReq("/api/v1/profile/learning", {
        method: "PATCH",
        cookie: studentCookie,
        body: {
          interests: ["cricket", "music", "space", "games"],
          readingLevel: "simpler",
        },
      }),
    );
    expect(prefsTooMany.status).toBe(400);

    const prefsOk = await learningPrefsPatch(
      makeReq("/api/v1/profile/learning", {
        method: "PATCH",
        cookie: studentCookie,
        body: {
          interests: ["cricket", "space", "stories"],
          readingLevel: "simpler",
        },
      }),
    );
    expect(prefsOk.status).toBe(200);
    expect((await prefsOk.json()) as { interests: string[]; readingLevel: string }).toMatchObject({
      interests: ["cricket", "space", "stories"],
      readingLevel: "simpler",
    });

    const teacherCookie = `gaps_session=${(await createAuthSession(SEED_TEACHER_ID, "personal", db)).token}`;
    expect(
      (await learningPrefsGet(makeReq("/api/v1/profile/learning", { cookie: teacherCookie })))
        .status,
    ).toBe(403);
  });

  it("separates E2 practice status from E1 mastery in worlds/map/evidence and serves teacher & console surfaces cleanly", async () => {
    const suffix = Date.now().toString(36);
    const orgId = makeTestId("org");
    const otherOrgId = makeTestId("org");
    const cohortId = makeTestId("coh");
    const otherCohortId = makeTestId("coh");
    const teacherId = makeTestId("usr");
    const otherTeacherId = makeTestId("usr");
    const sameOrgStaffId = makeTestId("usr");
    const otherStaffId = makeTestId("usr");
    const stuId = makeTestId("stu");
    const courseId = makeTestId("crs");
    const chapterId = makeTestId("chp");
    const conceptId = `EXPLORE-I7-${suffix}`;
    const packId = makeTestId("pck");
    const packItemId = makeTestId("pki");
    const itemInstanceId = makeTestId("itm");
    const worldId = makeTestId("wld");
    const planId = makeTestId("pln");
    const sessionId = makeTestId("ses");
    const attemptId = makeTestId("att");
    const flagId = makeTestId("flg");
    const traceId = makeTestId("dec");

    createdOrgIds.push(orgId, otherOrgId);
    createdCohortIds.push(cohortId, otherCohortId);
    createdUserIds.push(teacherId, otherTeacherId, sameOrgStaffId, otherStaffId, stuId);
    createdCourseIds.push(courseId);
    createdWorldIds.push(worldId);
    createdPlanIds.push(planId);
    createdSessionIds.push(sessionId);
    createdFlagIds.push(flagId);

    const pwHash = await hashPasswordSalted("TeacherDemo2026!");
    await db.insert(organizations).values([
      { id: orgId, name: "Test Org", region: "ap-south-1" },
      { id: otherOrgId, name: "Other Org", region: "ap-south-1" },
    ]);
    await db.insert(cohorts).values([
      {
        id: cohortId,
        orgId,
        name: "Class 7 I7",
        grade: 7,
        joinCode: `I7C${suffix}`,
        aiEnabled: true,
        solveEnabled: true,
        intelMode: "shadow",
        exploreEnabled: true,
        exploreRequestsEnabled: true,
        allowBetaComponents: false,
      },
      {
        id: otherCohortId,
        orgId: otherOrgId,
        name: "Other Class 8",
        grade: 8,
        joinCode: `I7O${suffix}`,
        aiEnabled: false,
        solveEnabled: true,
      },
    ]);
    await db.insert(users).values([
      {
        id: teacherId,
        role: "teacher",
        orgId,
        displayName: "I7 Teacher",
        email: `t1-${suffix}@example.test`,
        passwordHash: pwHash,
        status: "active",
      },
      {
        id: otherTeacherId,
        role: "teacher",
        orgId: otherOrgId,
        displayName: "Other Teacher",
        email: `t2-${suffix}@example.test`,
        passwordHash: pwHash,
        status: "active",
      },
      {
        id: sameOrgStaffId,
        role: "staff_admin",
        orgId,
        displayName: "Same Org Admin",
        email: `a1-${suffix}@example.test`,
        passwordHash: pwHash,
        totpSecretEnc: STAFF_TOTP_SECRET,
        status: "active",
      },
      {
        id: otherStaffId,
        role: "staff_admin",
        orgId: otherOrgId,
        displayName: "Other Admin",
        email: `a2-${suffix}@example.test`,
        passwordHash: pwHash,
        totpSecretEnc: STAFF_TOTP_SECRET,
        status: "active",
      },
      {
        id: stuId,
        role: "student",
        orgId,
        cohortId,
        displayName: "I7 Student",
        username: `i7stu_${suffix}`,
        status: "active",
      },
    ]);
    await db.insert(teacherCohorts).values([
      { teacherId, cohortId },
      { teacherId: otherTeacherId, cohortId: otherCohortId },
    ]);
    await db.insert(studentState).values({ studentId: stuId, learnerLevel: "7", sparksTotal: 10 });
    await db.insert(consentRecords).values([
      {
        id: makeTestId("con"),
        studentId: stuId,
        scope: "core_learning",
        method: "school_digital",
        evidenceRef: "test",
        recordedBy: teacherId,
        grantedAt: new Date(),
      },
      {
        id: makeTestId("con"),
        studentId: stuId,
        scope: "ai_free_text",
        method: "school_digital",
        evidenceRef: "test",
        recordedBy: teacherId,
        grantedAt: new Date(),
      },
    ]);

    // A school-subject category: the dispute below must sit in the teacher's school-only scope
    // (class join amendment). An unordered pick made this depend on row order.
    const [seedCategory] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.group, "school"))
      .orderBy(asc(categories.ord))
      .limit(1);
    await db.insert(courses).values({
      id: courseId,
      kind: "generated",
      categoryId: seedCategory!.id,
      title: `Heat Transfer ${suffix}`,
      studentTitle: `Heat Transfer ${suffix}`,
      description: "Generated explore topic for I7 verification.",
      icon: "flame",
      gradeMin: 7,
      gradeMax: 7,
      status: "ready",
    });
    await db.insert(chapters).values({
      id: chapterId,
      courseId,
      strand: "explore",
      title: "Unit 1",
      ord: 1,
    });
    await db.insert(concepts).values({
      id: conceptId,
      chapterId,
      source: "generated",
      verifiability: "open",
      safetyClass: "general",
      title: "Thermal Conduction",
      studentTitle: "Thermal Conduction",
      description: "How energy passes along a solid.",
      objective: "Identify materials that pass heat easily",
      gradeMin: 7,
      gradeMax: 7,
      topoOrder: 1,
    });
    await db.insert(contentPacks).values({
      id: packId,
      courseId,
      conceptId,
      version: 1,
      gradeBand: "7",
      locale: "en-IN",
      tier: "T3",
      reviewStatus: "pending",
      critic: { packLevel: { pass: true, codes: [], note: "ok" } },
    });
    await db.insert(packItems).values({
      id: packItemId,
      packId,
      conceptId,
      itemRefId: "item_1",
      kind: "choice",
      difficulty: 1,
      prompt: [{ t: "text", v: "Which spoon warms up faster?" }],
      key: { kind: "choice", choiceId: "metal" },
      hints: [[{ t: "text", v: "Compare spoon materials." }]],
      workedExample: {
        steps: [[{ t: "text", v: "Metal conducts well." }]],
        result: [{ t: "text", v: "metal" }],
      },
      solver: { agreed: true, votes: ["metal", "metal"] },
      critic: { pass: true, codes: [] },
      tier: "T3",
      status: "active",
      disputesN: 1,
    });
    await db.insert(itemInstances).values({
      id: itemInstanceId,
      templateId: packId,
      templateVersion: 1,
      seed: 1,
      conceptId,
      source: "pack",
      packItemId,
      prompt: [{ t: "text", v: "Which spoon warms up faster?" }],
      answer: { kind: "choice", choiceId: "metal" },
      hints: [[{ t: "text", v: "Compare spoon materials." }]],
      workedExample: {
        steps: [[{ t: "text", v: "Metal conducts well." }]],
        result: [{ t: "text", v: "metal" }],
      },
    });
    await db.insert(disputes).values({
      id: makeTestId("dsp"),
      packItemId,
      studentId: stuId,
      itemInstanceId,
      reason: "question_unclear",
    });
    await db.insert(worlds).values({
      id: worldId,
      studentId: stuId,
      courseId,
      status: "active",
      origin: "typed",
      focusConceptId: conceptId,
      lastOpenedAt: new Date(),
    });
    await db.insert(practiceStatus).values({
      studentId: stuId,
      conceptId,
      status: "practising",
    });

    const snapshotPayload = {
      schemaVersion: "1.0",
      student: {
        id: stuId,
        grade: 7,
        readingLevel: "standard",
        interests: ["space"],
        accessibility: { reducedMotion: false, screenReader: false },
        selfReportHelpfulMove: null,
        sessionAgo: "today",
      },
      world: { id: worldId, courseId, courseKind: "generated", contentVersion: 1 },
      focus: {
        conceptId,
        studentTitle: "Thermal Conduction",
        objective: "Identify materials that pass heat easily",
        belief: {
          status: "not_assessed",
          reliability: "missing",
          independentN: 0,
          independentCorrectN: 0,
          activeMisconceptionIds: [],
          lastEvidenceAgo: null,
        },
        practice: "practising",
      },
      prerequisites: [],
      dueReviews: [],
      session: {
        mode: "explore",
        entry: "explore",
        budgetSeconds: 600,
        replansLeft: 2,
        lastFrustrationExit: false,
      },
      content: {
        availableTemplates: [],
        availablePackItemIds: [packItemId],
        availableExplanations: ["everyday", "steps", "picture"],
        availableMisconceptionIds: [],
        availableMediaIds: [],
        aiRephraseAllowed: false,
      },
      pedagogyEvidence: [],
      cohortPrior: [],
      recentAttempts: [],
      signals: { consecutiveMisses: 0, avgSecondsBand: "30-60", idleCount: 0 },
    };
    const planPayload = {
      schemaVersion: "1.0",
      intent: "Start with an everyday picture before guided practice on conduction.",
      studentGoal: "See how heat moves cleanly through solids.",
      voice: { mood: "calm", theme: "space", readingLevel: "standard", feedback: "brief" },
      reflection: { askEveryItems: 5, kind: "none" },
      arc: [
        {
          id: "b1",
          purpose: "preview",
          action: "PREVIEW",
          params: { conceptId },
          screen: {
            mood: "calm",
            components: [
              { c: "goal.banner" },
              { c: "explain.card", props: { route: "everyday" }, ref: "$explanation.everyday" },
            ],
          },
          until: { type: "steps", maxSteps: 1 },
        },
        {
          id: "b2",
          purpose: "practice",
          action: "GUIDED_PRACTICE",
          params: { conceptId, difficulty: 1 },
          screen: { mood: "calm", components: [{ c: "item.card", ref: "$item" }] },
          until: { type: "items", count: 1 },
        },
      ],
      moves: {},
      presentation: {},
    };

    await db.insert(lessonPlans).values({
      id: planId,
      studentId: stuId,
      worldId,
      conceptId,
      mode: "explore",
      basis: { worldId, courseId, contentVersion: 1 },
      snapshot: snapshotPayload,
      plan: planPayload,
      status: "active",
      provider: "mock",
      model: "mock",
      promptVersion: "plan-1.0",
      validation: { ok: true, errors: [] },
      repairCount: 0,
      latencyMs: 120,
      costMicroInr: "100",
      activatedAt: new Date(),
    });
    await db.insert(learningSessions).values({
      id: sessionId,
      studentId: stuId,
      worldId,
      mode: "explore",
      focusConceptId: conceptId,
      planId,
      status: "completed",
      stepSeq: 2,
      moveUses: { EXPLAIN_EVERYDAY: 1 },
      plan: planPayload,
      startedAt: new Date(),
      endedAt: new Date(),
    });
    await db.insert(decisionTraces).values({
      id: traceId,
      studentId: stuId,
      sessionId,
      situation: "session_start",
      source: "plan",
      planId,
      beatId: "b1",
      moveId: "PREVIEW_HOOK",
      context: { mode: "explore" },
      result: { action: "PREVIEW", moveFamily: "PREVIEW_HOOK", exploratory: true },
      policyVersion: "plan-1.0",
      provider: "mock",
      fallbackUsed: false,
      latencyMs: 4,
    });
    await db.insert(attempts).values({
      id: attemptId,
      sessionId,
      studentId: stuId,
      worldId,
      clientAttemptId: "ca_i7_1",
      stepSeq: 1,
      itemInstanceId,
      conceptId,
      rawAnswer: "metal",
      outcome: "correct",
      assistanceLevel: 0,
      assistanceSource: [],
      evidenceGrade: "E2",
      contentTier: "T3",
      tryNo: 1,
      isReview: false,
      mode: "explore",
    });
    await db.insert(flags).values({
      id: flagId,
      cohortId,
      studentId: stuId,
      kind: "content_dispute",
      sourceType: "pack_item",
      sourceId: packItemId,
      summary: "Student reported unclear wording",
      status: "open",
    });

    const stuCookie = `gaps_session=${(await createAuthSession(stuId, "personal", db)).token}`;
    const tCookie = `gaps_session=${(await createAuthSession(teacherId, "personal", db)).token}`;
    const otherTCookie = `gaps_session=${(await createAuthSession(otherTeacherId, "personal", db)).token}`;
    const otherStaffCookie = `gaps_session=${(await createAuthSession(otherStaffId, "personal", db)).token}`;
    const sameOrgAdminCookie = `gaps_session=${(await createAuthSession(sameOrgStaffId, "personal", db)).token}`;

    // Student views show practiceStatus="practising" WITHOUT touching mastery status="not_assessed"
    const detailRes = await worldDetailHandler(
      makeReq(`/api/v1/worlds/${worldId}`, { cookie: stuCookie }),
      {
        params: Promise.resolve({ id: worldId }),
      },
    );
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as {
      units: Array<{
        concepts: Array<{ status: string; practiceStatus?: string; conceptSource?: string }>;
      }>;
    };
    expect(detailJson.units[0]?.concepts[0]).toMatchObject({
      status: "not_assessed",
      practiceStatus: "practising",
      conceptSource: "generated",
    });

    const wMapRes = await worldMapHandler(
      makeReq(`/api/v1/worlds/${worldId}/map`, { cookie: stuCookie }),
      { params: Promise.resolve({ id: worldId }) },
    );
    expect(wMapRes.status).toBe(200);
    const wMapJson = (await wMapRes.json()) as {
      nodes: Array<{ status: string; practiceStatus?: string; conceptSource?: string }>;
    };
    expect(wMapJson.nodes[0]).toMatchObject({
      status: "not_assessed",
      practiceStatus: "practising",
      conceptSource: "generated",
    });

    const myMapRes = await myMapHandler(makeReq("/api/v1/map", { cookie: stuCookie }));
    expect(myMapRes.status).toBe(200);
    const myMapJson = (await myMapRes.json()) as {
      worlds: Array<{
        id: string;
        kind?: string;
        counts: { notAssessed: number };
        practiceCounts?: { practising: number; explored: number; confident: number };
      }>;
    };
    expect(myMapJson.worlds[0]).toMatchObject({
      id: worldId,
      kind: "generated",
      counts: { notAssessed: 1 },
      practiceCounts: { practising: 1, explored: 0, confident: 0 },
    });

    // Evidence API partitions E1 attempts from E2 practiceAttempts + exact B9 note
    const evRes = await evidenceHandler(
      makeReq(`/api/v1/gapmap/${conceptId}/evidence`, { cookie: stuCookie }),
      { params: Promise.resolve({ conceptId }) },
    );
    expect(evRes.status).toBe(200);
    const evJson = (await evRes.json()) as {
      status: string;
      attempts: unknown[];
      practiceStatus: string;
      practiceNotice: string;
      practiceAttempts: Array<{ id: string; evidenceGrade: string }>;
    };
    expect(evJson.status).toBe("not_assessed");
    expect(evJson.attempts).toHaveLength(0);
    expect(evJson.practiceStatus).toBe("practising");
    expect(evJson.practiceNotice).toBe("Checked by AI, not yet by a teacher.");
    expect(evJson.practiceAttempts).toHaveLength(1);
    expect(evJson.practiceAttempts[0]?.evidenceGrade).toBe("E2");

    // Teacher APIs: scoped access, intent + movesUsed visible, content_dispute flag visible & resolvable
    expect(
      (await teacherCohortsHandler(makeReq("/api/v1/teacher/cohorts", { cookie: stuCookie })))
        .status,
    ).toBe(403);
    const tCohortsRes = await teacherCohortsHandler(
      makeReq("/api/v1/teacher/cohorts", { cookie: tCookie }),
    );
    expect(tCohortsRes.status).toBe(200);
    expect(
      ((await tCohortsRes.json()) as { cohorts: Array<{ id: string; openFlagsCount: number }> })
        .cohorts[0],
    ).toMatchObject({ id: cohortId, openFlagsCount: 1 });

    // Unassigned teacher -> 404 (SPEC §26 S10)
    expect(
      (
        await teacherOverviewHandler(
          makeReq(`/api/v1/teacher/cohorts/${cohortId}/overview`, { cookie: otherTCookie }),
          { params: Promise.resolve({ id: cohortId }) },
        )
      ).status,
    ).toBe(404);

    const overviewRes = await teacherOverviewHandler(
      makeReq(`/api/v1/teacher/cohorts/${cohortId}/overview`, { cookie: tCookie }),
      { params: Promise.resolve({ id: cohortId }) },
    );
    expect(overviewRes.status).toBe(200);

    const stuDetailRes = await teacherStudentDetailHandler(
      makeReq(`/api/v1/teacher/cohorts/${cohortId}/students/${stuId}`, { cookie: tCookie }),
      { params: Promise.resolve({ id: cohortId, studentId: stuId }) },
    );
    expect(stuDetailRes.status).toBe(200);
    const stuDetailJson = (await stuDetailRes.json()) as {
      sessions: Array<{ plan: { intent: string | null; movesUsed: string[]; source: string } }>;
    };
    expect(stuDetailJson.sessions[0]?.plan.intent).toBe(planPayload.intent);
    expect(stuDetailJson.sessions[0]?.plan.movesUsed).toContain("PREVIEW_HOOK");
    expect(stuDetailJson.sessions[0]?.plan.movesUsed).toContain("EXPLAIN_EVERYDAY");

    const tFlagsRes = await teacherFlagsHandler(
      makeReq("/api/v1/teacher/flags?status=open&kind=content_dispute", { cookie: tCookie }),
    );
    expect(tFlagsRes.status).toBe(200);
    const tFlagsJson = (await tFlagsRes.json()) as {
      flags: Array<{
        id: string;
        kind: string;
        packItemContext?: { packItemId: string; promptPreview: string } | null;
      }>;
    };
    expect(tFlagsJson.flags).toHaveLength(1);
    expect(tFlagsJson.flags[0]?.packItemContext?.packItemId).toBe(packItemId);
    expect(JSON.stringify(tFlagsJson)).not.toContain('"key"');

    // Cross-cohort teacher cannot resolve flag
    expect(
      (
        await teacherFlagResolveHandler(
          makeReq(`/api/v1/teacher/flags/${flagId}/resolve`, {
            method: "POST",
            cookie: otherTCookie,
            body: { resolutionNote: "nope" },
          }),
          { params: Promise.resolve({ id: flagId }) },
        )
      ).status,
    ).toBe(403);

    const resolveRes = await teacherFlagResolveHandler(
      makeReq(`/api/v1/teacher/flags/${flagId}/resolve`, {
        method: "POST",
        cookie: tCookie,
        body: { resolutionNote: "Reviewed with class." },
      }),
      { params: Promise.resolve({ id: flagId }) },
    );
    expect(resolveRes.status).toBe(200);

    // Pilot Console admin endpoints (same-org vs cross-org)
    expect(
      (
        await adminPlanDetailHandler(
          makeReq(`/api/v1/admin/plans/${planId}`, { cookie: otherStaffCookie }),
          { params: Promise.resolve({ id: planId }) },
        )
      ).status,
    ).toBe(403);

    const planDetailRes = await adminPlanDetailHandler(
      makeReq(`/api/v1/admin/plans/${planId}`, { cookie: sameOrgAdminCookie }),
      { params: Promise.resolve({ id: planId }) },
    );
    expect(planDetailRes.status).toBe(200);
    const planDetailJson = (await planDetailRes.json()) as {
      renderedScreens: Array<{ beatId: string; screen: unknown }>;
      traces: Array<{ id: string }>;
    };
    expect(planDetailJson.renderedScreens).toHaveLength(2);
    expect(planDetailJson.renderedScreens[0]?.screen).toBeTruthy();
    expect(planDetailJson.traces).toHaveLength(1);

    const packsRes = await adminPacksHandler(
      makeReq("/api/v1/admin/packs", { cookie: sameOrgAdminCookie }),
    );
    expect(packsRes.status).toBe(200);

    const packDetailRes = await adminPackDetailHandler(
      makeReq(`/api/v1/admin/packs/${packId}`, { cookie: sameOrgAdminCookie }),
      { params: Promise.resolve({ id: packId }) },
    );
    expect(packDetailRes.status).toBe(200);
    const packDetailText = await packDetailRes.text();
    expect(() => JSON.parse(packDetailText) as unknown).not.toThrow();
    expect(packDetailText).not.toContain('"choiceId":"metal"'); // no answer key leaked
    expect(packDetailText).toContain("question_unclear");

    const updateIntelRes = await adminCohortIntelPut(
      makeReq(`/api/v1/admin/cohorts/${cohortId}/intel`, {
        method: "PUT",
        cookie: sameOrgAdminCookie,
        body: {
          intelMode: "on",
          exploreEnabled: true,
          exploreRequestsEnabled: false,
          allowBetaComponents: true,
        },
      }),
      { params: Promise.resolve({ id: cohortId }) },
    );
    expect(updateIntelRes.status).toBe(200);
    expect(
      (
        (await updateIntelRes.json()) as {
          cohort: { intelMode: string; allowBetaComponents: boolean };
        }
      ).cohort,
    ).toMatchObject({ intelMode: "on", allowBetaComponents: true });

    const metricsRes = await adminMetricsHandler(
      makeReq("/api/v1/admin/intel/metrics", { cookie: sameOrgAdminCookie }),
    );
    expect(metricsRes.status).toBe(200);
    const metricsJson = (await metricsRes.json()) as {
      plans: { total: number; explorationRate: number | null };
      explore: { disputesPer100Served: number | null };
      cohorts: Array<{ id: string }>;
    };
    expect(metricsJson.plans.total).toBeGreaterThanOrEqual(1);

    const gateRes = await adminGateHandler(
      makeReq(`/api/v1/admin/intel/gate?cohortId=${cohortId}`, { cookie: sameOrgAdminCookie }),
    );
    expect(gateRes.status).toBe(200);
    const gateJson = (await gateRes.json()) as {
      cohortId: string;
      overallPass: boolean;
      checks: Array<{ id: string }>;
    };
    expect(gateJson.cohortId).toBe(cohortId);
    expect(gateJson.checks).toHaveLength(6);
  });
});
