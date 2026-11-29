import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  closeSqlClients,
  cohorts,
  eq,
  featureFlags,
  getDb,
  listStudentWorlds,
  organizations,
  seedDatabase,
  studentState,
  syncContent,
  users,
} from "@gaps/db";
import { SCI_CONDUCTORS_LESSON } from "@gaps/content";
import { errorResponse, sanitizeErrorForLog } from "./api";
import { createAuthSession } from "./auth/session";
import {
  AuthoredLessonPlanner,
  LlmLessonPlanner,
  getLessonPlanner,
  setLessonPlanner,
} from "./lesson/planner";
import { startOrResumeLessonSession } from "./lesson/service";
import { EngineError, initSolveWithMe } from "./session/engine";
import { GET as myMapHandler } from "@/app/api/v1/map/route";
import { GET as evidenceHandler } from "@/app/api/v1/gapmap/[conceptId]/evidence/route";
import { GET as rosterHandler } from "@/app/api/v1/cohorts/[cohortId]/roster/route";
import { POST as addStudentHandler } from "@/app/api/v1/cohorts/[cohortId]/students/route";
import { POST as consentHandler } from "@/app/api/v1/students/[studentId]/consent/route";
import { POST as resetPinHandler } from "@/app/api/v1/students/[studentId]/reset-pin/route";
import { POST as worldQuickCheckHandler } from "@/app/api/v1/worlds/[id]/quick-check/route";
import { POST as questStartHandler } from "@/app/api/v1/quests/today/start/route";
import { POST as bossStartHandler } from "@/app/api/v1/bosses/[unitId]/start/route";
import { POST as solveHandler } from "@/app/api/v1/solve/route";
import { GET as lessonGetHandler } from "@/app/api/v1/lessons/[lessonId]/route";
import { POST as lessonStartHandler } from "@/app/api/v1/lessons/[lessonId]/start/route";
import { POST as lessonRespondHandler } from "@/app/api/v1/lessons/[lessonId]/respond/route";

describe("Batch 1 Regressions: Access, Consent, and Error Handling (R12–R15, R17)", () => {
  const db = getDb();
  const meeraId = "stu_01J00000000000000000000001";
  const kabirId = "stu_01J00000000000000000000002";
  const aaravId = "stu_01J00000000000000000000003";
  const teacherAId = "usr_01J00000000000000000000001";
  const adminAId = "usr_01J00000000000000000000002";
  const cohortAId = "coh_01J00000000000000000000001";

  const suffix = `${Date.now()}`;
  const orgBId = `org_other_${suffix}`;
  const cohortBId = `coh_other_${suffix}`;
  const cohortNoSolveId = `coh_nosolve_${suffix}`;
  const teacherBId = `usr_teacher_b_${suffix}`;
  const adminBId = `usr_admin_b_${suffix}`;
  const studentNoSolveId = `stu_nosolve_${suffix}`;

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);

    await db.insert(organizations).values({
      id: orgBId,
      name: "Other School Org",
      region: "IN",
    });

    await db.insert(cohorts).values([
      {
        id: cohortBId,
        orgId: orgBId,
        name: "Other 7B",
        grade: 7,
        joinCode: `OB${suffix.slice(-4)}`,
        aiEnabled: false,
        solveEnabled: true,
      },
      {
        id: cohortNoSolveId,
        orgId: "org_01J00000000000000000000001",
        name: "NoSolve 7C",
        grade: 7,
        joinCode: `NS${suffix.slice(-4)}`,
        aiEnabled: false,
        solveEnabled: false,
      },
    ]);

    await db.insert(users).values([
      {
        id: teacherBId,
        role: "teacher",
        orgId: orgBId,
        displayName: "Unassigned Teacher",
        email: `teacher_b_${suffix}@demo.gaps`,
        passwordHash: "hash",
        status: "active",
      },
      {
        id: adminBId,
        role: "staff_admin",
        orgId: orgBId,
        displayName: "Other Org Admin",
        email: `admin_b_${suffix}@demo.gaps`,
        passwordHash: "hash",
        status: "active",
      },
      {
        id: studentNoSolveId,
        role: "student",
        orgId: "org_01J00000000000000000000001",
        cohortId: cohortNoSolveId,
        displayName: "NoSolve Student",
        username: `nosolve_${suffix}`,
        pinHash: "hash",
        status: "active",
      },
    ]);

    await db.insert(studentState).values({
      studentId: studentNoSolveId,
      stateVersion: 1,
      sparksTotal: 0,
    });
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, studentNoSolveId));
    await db.delete(users).where(eq(users.id, teacherBId));
    await db.delete(users).where(eq(users.id, adminBId));
    await db.delete(cohorts).where(eq(cohorts.id, cohortNoSolveId));
    await db.delete(cohorts).where(eq(cohorts.id, cohortBId));
    await db.delete(organizations).where(eq(organizations.id, orgBId));
    await closeSqlClients();
  });

  async function cookieFor(userId: string): Promise<string> {
    const auth = await createAuthSession(userId, "personal", db);
    return `gaps_session=${auth.token}`;
  }

  describe("R12: Fixed-lesson planning never bypasses AI consent or substitutes generated plans", () => {
    it("defaults active lesson planner to AuthoredLessonPlanner", () => {
      expect(getLessonPlanner()).toBeInstanceOf(AuthoredLessonPlanner);
    });

    it("serves the exact authored fixed lesson even when LLM_PROVIDER=mock and AI_ZDR_CONFIRMED=true", async () => {
      const prevProvider = process.env.LLM_PROVIDER;
      const prevZdr = process.env.AI_ZDR_CONFIRMED;
      const prevPlanner = getLessonPlanner();

      try {
        process.env.LLM_PROVIDER = "mock";
        process.env.AI_ZDR_CONFIRMED = "true";
        setLessonPlanner(new LlmLessonPlanner());

        const session = await startOrResumeLessonSession(
          aaravId,
          SCI_CONDUCTORS_LESSON.lessonId,
          db,
        );

        expect(session.lesson.lessonId).toBe(SCI_CONDUCTORS_LESSON.lessonId);
        expect(session.lesson.title).toContain("Conductors");
        expect(session.contentStatus?.generatedPreview).toBe(false);
      } finally {
        setLessonPlanner(prevPlanner);
        if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
        else process.env.LLM_PROVIDER = prevProvider;
        if (prevZdr === undefined) delete process.env.AI_ZDR_CONFIRMED;
        else process.env.AI_ZDR_CONFIRMED = prevZdr;
      }
    });

    it("LlmLessonPlanner refuses LLM/fixture generation when studentId is supplied", async () => {
      const prevProvider = process.env.LLM_PROVIDER;
      const prevZdr = process.env.AI_ZDR_CONFIRMED;

      try {
        process.env.LLM_PROVIDER = "mock";
        process.env.AI_ZDR_CONFIRMED = "true";
        const planner = new LlmLessonPlanner();
        const res = await planner.planLessonWithDetails({
          subject: "science",
          topicId: SCI_CONDUCTORS_LESSON.topicId,
          lessonId: SCI_CONDUCTORS_LESSON.lessonId,
          level: 6,
          studentId: meeraId,
        });

        expect(res.isFallback).toBe(true);
        expect(res.fallbackReason).toBe("STUDENT_CONSENT_REQUIRED");
        expect(res.plan.lessonId).toBe(SCI_CONDUCTORS_LESSON.lessonId);
      } finally {
        if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
        else process.env.LLM_PROVIDER = prevProvider;
        if (prevZdr === undefined) delete process.env.AI_ZDR_CONFIRMED;
        else process.env.AI_ZDR_CONFIRMED = prevZdr;
      }
    });
  });

  describe("R13 & R14: EngineError HTTP statuses and safe 500 error handling/logging", () => {
    it("maps EngineError 4xx statuses and codes accurately instead of HTTP 500", async () => {
      const res404 = errorResponse(new EngineError("Session not found", 404, "SESSION_NOT_FOUND"));
      expect(res404.status).toBe(404);
      expect(await res404.json()).toEqual({
        error: { code: "SESSION_NOT_FOUND", message: "Session not found" },
      });

      const res409 = errorResponse(new EngineError("Boss locked", 409, "BOSS_LOCKED"));
      expect(res409.status).toBe(409);
      expect(await res409.json()).toEqual({
        error: { code: "BOSS_LOCKED", message: "Boss locked" },
      });

      const res400 = errorResponse(new EngineError("Session inactive", 400, "SESSION_INACTIVE"));
      expect(res400.status).toBe(400);
      expect(await res400.json()).toEqual({
        error: { code: "SESSION_INACTIVE", message: "Session inactive" },
      });
    });

    it("returns HTTP 409 (not 500) from boss start route when unit boss is locked", async () => {
      const aaravWorldId = (await listStudentWorlds(db, aaravId))[0]!.world.id;
      const cookie = await cookieFor(aaravId);
      const req = new Request("http://localhost/api/v1/bosses/B/start", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ worldId: aaravWorldId }),
      });
      const res = await bossStartHandler(req, { params: Promise.resolve({ unitId: "B" }) });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error.code).toBe("BOSS_LOCKED");
    });

    it("returns safe 500 message and logs redacted diagnostics without SQL, params, or secrets", async () => {
      const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        const sqlErr = Object.assign(
          new Error(
            'Failed query: insert into "attempts" ("student_id", "raw_answer") values ($1, $2) params: stu_secret_child,3/4',
          ),
          {
            code: "23505",
            query: 'insert into "attempts" values ($1, $2)',
            params: ["stu_secret_child", "3/4"],
          },
        );

        const res = errorResponse(sqlErr);
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body).toEqual({
          error: { code: "INTERNAL_ERROR", message: "Internal server error" },
        });
        expect(JSON.stringify(body)).not.toContain("insert into");
        expect(JSON.stringify(body)).not.toContain("stu_secret_child");

        expect(stderrSpy).toHaveBeenCalled();
        const logged = stderrSpy.mock.calls.map((c) => String(c[0])).join("\n");
        expect(logged).toContain("api.unhandled_error");
        expect(logged).toContain("23505");
        expect(logged).not.toContain("insert into");
        expect(logged).not.toContain("stu_secret_child");
        expect(logged).not.toContain("params:");

        // Also check secret URLs are redacted in diagnostics
        const secretErr = new Error(
          "Connection failed to postgres://gaps:supersecret@db:5432/gaps",
        );
        const diag = sanitizeErrorForLog(secretErr);
        expect(JSON.stringify(diag)).not.toContain("supersecret");
        expect(JSON.stringify(diag)).not.toContain("postgres://");
      } finally {
        stderrSpy.mockRestore();
      }
    });
  });

  describe("R15: Class and organisation authorization on student evidence, cohorts, and student routes", () => {
    it("blocks unassigned teachers and cross-org admins from My Map and evidence", async () => {
      const teacherBCookie = await cookieFor(teacherBId);
      const adminBCookie = await cookieFor(adminBId);
      const teacherACookie = await cookieFor(teacherAId);
      const adminACookie = await cookieFor(adminAId);
      const aaravCookie = await cookieFor(aaravId);

      // Unassigned teacher -> 403 on student-only map and cross-cohort evidence
      const tMapRes = await myMapHandler(
        new Request(`http://localhost/api/v1/map`, {
          headers: { Cookie: teacherBCookie },
        }),
      );
      expect(tMapRes.status).toBe(403);

      const tEvRes = await evidenceHandler(
        new Request(`http://localhost/api/v1/gapmap/MATH-FRAC-PART/evidence?studentId=${meeraId}`, {
          headers: { Cookie: teacherBCookie },
        }),
        { params: Promise.resolve({ conceptId: "MATH-FRAC-PART" }) },
      );
      expect(tEvRes.status).toBe(403);

      // Cross-org staff admin -> 403
      const aMapRes = await myMapHandler(
        new Request(`http://localhost/api/v1/map`, {
          headers: { Cookie: adminBCookie },
        }),
      );
      expect(aMapRes.status).toBe(403);

      const aEvRes = await evidenceHandler(
        new Request(`http://localhost/api/v1/gapmap/MATH-FRAC-PART/evidence?studentId=${meeraId}`, {
          headers: { Cookie: adminBCookie },
        }),
        { params: Promise.resolve({ conceptId: "MATH-FRAC-PART" }) },
      );
      expect(aEvRes.status).toBe(403);

      // Another student -> 403 on querying another student's evidence
      const sEvRes = await evidenceHandler(
        new Request(`http://localhost/api/v1/gapmap/MATH-FRAC-PART/evidence?studentId=${meeraId}`, {
          headers: { Cookie: aaravCookie },
        }),
        { params: Promise.resolve({ conceptId: "MATH-FRAC-PART" }) },
      );
      expect(sEvRes.status).toBe(403);

      // Assigned teacher & same-org admin -> 200 on evidence
      const okTeacherRes = await evidenceHandler(
        new Request(`http://localhost/api/v1/gapmap/MATH-FRAC-PART/evidence?studentId=${meeraId}`, {
          headers: { Cookie: teacherACookie },
        }),
        { params: Promise.resolve({ conceptId: "MATH-FRAC-PART" }) },
      );
      expect(okTeacherRes.status).toBe(200);

      const okAdminRes = await evidenceHandler(
        new Request(`http://localhost/api/v1/gapmap/MATH-FRAC-PART/evidence?studentId=${meeraId}`, {
          headers: { Cookie: adminACookie },
        }),
        { params: Promise.resolve({ conceptId: "MATH-FRAC-PART" }) },
      );
      expect(okAdminRes.status).toBe(200);
    });

    it("scopes staff_admin to their own organisation on cohort and student routes", async () => {
      const adminBCookie = await cookieFor(adminBId);

      const rosterRes = await rosterHandler(
        new Request(`http://localhost/api/v1/cohorts/${cohortAId}/roster`, {
          headers: { Cookie: adminBCookie },
        }),
        { params: Promise.resolve({ cohortId: cohortAId }) },
      );
      expect(rosterRes.status).toBe(403);

      const addRes = await addStudentHandler(
        new Request(`http://localhost/api/v1/cohorts/${cohortAId}/students`, {
          method: "POST",
          headers: { Cookie: adminBCookie, "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: "Cross Org", username: "crossorg1", pin: "123456" }),
        }),
        { params: Promise.resolve({ cohortId: cohortAId }) },
      );
      expect(addRes.status).toBe(403);

      const consentRes = await consentHandler(
        new Request(`http://localhost/api/v1/students/${meeraId}/consent`, {
          method: "POST",
          headers: { Cookie: adminBCookie, "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: "ai_free_text",
            method: "school_paper",
            evidenceRef: "REF-1",
          }),
        }),
        { params: Promise.resolve({ studentId: meeraId }) },
      );
      expect(consentRes.status).toBe(403);

      const pinRes = await resetPinHandler(
        new Request(`http://localhost/api/v1/students/${meeraId}/reset-pin`, {
          method: "POST",
          headers: { Cookie: adminBCookie, "Content-Type": "application/json" },
          body: JSON.stringify({ newPin: "999999" }),
        }),
        { params: Promise.resolve({ studentId: meeraId }) },
      );
      expect(pinRes.status).toBe(403);
    });
  });

  describe("R17: Core consent and Solve With Me feature controls", () => {
    it("blocks a student missing core_learning consent on quick check, quest, boss, solve, and lesson routes", async () => {
      const kabirCookie = await cookieFor(kabirId);
      const aaravWorldId = (await listStudentWorlds(db, aaravId))[0]!.world.id;

      const checks: Array<{ name: string; res: Response }> = [
        {
          name: "quick-check",
          res: await worldQuickCheckHandler(
            new Request(`http://localhost/api/v1/worlds/${aaravWorldId}/quick-check`, {
              method: "POST",
              headers: { Cookie: kabirCookie },
            }),
            { params: Promise.resolve({ id: aaravWorldId }) },
          ),
        },
        {
          name: "quest-start",
          res: await questStartHandler(
            new Request("http://localhost/api/v1/quests/today/start", {
              method: "POST",
              headers: { Cookie: kabirCookie },
            }),
          ),
        },
        {
          name: "boss-start",
          res: await bossStartHandler(
            new Request("http://localhost/api/v1/bosses/A/start", {
              method: "POST",
              headers: { Cookie: kabirCookie, "Content-Type": "application/json" },
              body: JSON.stringify({ worldId: aaravWorldId }),
            }),
            { params: Promise.resolve({ unitId: "A" }) },
          ),
        },
        {
          name: "solve",
          res: await solveHandler(
            new Request("http://localhost/api/v1/solve", {
              method: "POST",
              headers: { Cookie: kabirCookie, "Content-Type": "application/json" },
              body: JSON.stringify({ text: "1/2 + 1/3", problemType: "arithmetic" }),
            }),
          ),
        },
        {
          name: "lesson-start",
          res: await lessonStartHandler(
            new Request("http://localhost/api/v1/lessons/lesson-maths-frac-part-1/start", {
              method: "POST",
              headers: { Cookie: kabirCookie },
            }),
            { params: Promise.resolve({ lessonId: "lesson-maths-frac-part-1" }) },
          ),
        },
        {
          name: "lesson-get",
          res: await lessonGetHandler(
            new Request("http://localhost/api/v1/lessons/lesson-maths-frac-part-1", {
              headers: { Cookie: kabirCookie },
            }),
            { params: Promise.resolve({ lessonId: "lesson-maths-frac-part-1" }) },
          ),
        },
        {
          name: "lesson-respond",
          res: await lessonRespondHandler(
            new Request("http://localhost/api/v1/lessons/lesson-maths-frac-part-1/respond", {
              method: "POST",
              headers: { Cookie: kabirCookie, "Content-Type": "application/json" },
              body: JSON.stringify({ activityId: "act-1", response: "ok" }),
            }),
            { params: Promise.resolve({ lessonId: "lesson-maths-frac-part-1" }) },
          ),
        },
      ];

      for (const { name, res } of checks) {
        expect(res.status, `${name} should return 403`).toBe(403);
        const body = await res.json();
        expect(body.error.code, `${name} should return CONSENT_REQUIRED`).toBe("CONSENT_REQUIRED");
      }
    });

    it("enforces FEATURE_SOLVE_WITH_ME, solve_enabled_global, and cohorts.solve_enabled", async () => {
      // 1. FEATURE_SOLVE_WITH_ME=false
      await expect(
        initSolveWithMe(meeraId, { text: "1/2 + 1/3", problemType: "arithmetic" }, db, {
          ...process.env,
          FEATURE_SOLVE_WITH_ME: "false",
        }),
      ).rejects.toMatchObject({ statusCode: 403, code: "FEATURE_DISABLED" });

      // 2. cohorts.solve_enabled=false
      await expect(
        initSolveWithMe(studentNoSolveId, { text: "1/2 + 1/3", problemType: "arithmetic" }, db),
      ).rejects.toMatchObject({ statusCode: 403, code: "CLASS_SOLVE_DISABLED" });

      // 3. feature_flags.solve_enabled_global = { enabled: false }
      const [origFlag] = await db
        .select()
        .from(featureFlags)
        .where(eq(featureFlags.key, "solve_enabled_global"))
        .limit(1);
      try {
        await db
          .insert(featureFlags)
          .values({
            key: "solve_enabled_global",
            value: { enabled: false },
            updatedBy: adminAId,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: featureFlags.key,
            set: { value: { enabled: false }, updatedAt: new Date() },
          });

        const meeraCookie = await cookieFor(meeraId);
        const res = await solveHandler(
          new Request("http://localhost/api/v1/solve", {
            method: "POST",
            headers: { Cookie: meeraCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ text: "1/2 + 1/3", problemType: "arithmetic" }),
          }),
        );
        expect(res.status).toBe(403);
        expect((await res.json()).error.code).toBe("FEATURE_DISABLED");
      } finally {
        await db
          .insert(featureFlags)
          .values({
            key: "solve_enabled_global",
            value: origFlag?.value ?? { enabled: true },
            updatedBy: adminAId,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: featureFlags.key,
            set: { value: origFlag?.value ?? { enabled: true }, updatedAt: new Date() },
          });
      }
    });
  });
});
