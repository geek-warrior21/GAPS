import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditLog,
  classMemberships,
  cohorts,
  eq,
  getDb,
  inArray,
  lessonPlans,
  organizations,
  users,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "@/server/auth/learner";
import { PUT as ratingPut } from "@/app/api/v1/admin/plans/[id]/rating/route";
import { POST as samplePost } from "@/app/api/v1/admin/plans/sample/route";
import { createAuthSession } from "@/server/auth/session";
import { computeGoLiveGate } from "@/server/intel/go-live-gate";

const db = getDb();
const id = (prefix: string) => `${prefix}_${makeUlid(Date.now(), cryptoRng)}`;

function req(path: string, method: string, cookie: string | null, body: unknown): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return new Request(`http://localhost${path}`, { method, headers, body: JSON.stringify(body) });
}

const GOOD_SCORES = {
  starts_where_student_is: 4,
  confronts_misconceptions: 3,
  fades_help: 3,
  uses_evidence: 4,
  fits_budget: 4,
  warm_language: 4,
  good_teacher: 3,
};

describe("Plan ratings for the go-live check (§A17 line 4)", () => {
  const orgA = id("org");
  const orgB = id("org");
  const cohortA = id("coh");
  const staffA = id("usr");
  const staffB = id("usr");
  const teacherA = id("usr");
  const studentA = id("stu");
  const planIds = Array.from({ length: 31 }, () => id("pln"));
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    const suffix = makeUlid(Date.now(), cryptoRng).slice(-8);
    await db.insert(organizations).values([
      { id: orgA, name: "Ratings Org A", region: "ap-south-1" },
      { id: orgB, name: "Ratings Org B", region: "ap-south-1" },
    ]);
    await db.insert(cohorts).values({
      id: cohortA,
      orgId: orgA,
      name: "Ratings class",
      grade: 7,
      joinCode: `RT${suffix}`,
      intelMode: "shadow",
    });
    await db.insert(users).values([
      {
        id: staffA,
        role: "staff_admin",
        orgId: orgA,
        displayName: "Rater A",
        email: `ra-${suffix}@example.test`,
        status: "active",
      },
      {
        id: staffB,
        role: "staff_admin",
        orgId: orgB,
        displayName: "Rater B",
        email: `rb-${suffix}@example.test`,
        status: "active",
      },
      {
        id: teacherA,
        role: "teacher",
        orgId: orgA,
        displayName: "Teacher A",
        email: `ta-${suffix}@example.test`,
        status: "active",
      },
      {
        id: studentA,
        role: "student",
        orgId: orgA,
        displayName: "Learner A",
        username: `rt_${suffix}`,
        status: "active",
      },
    ]);
    await db.insert(classMemberships).values({
      id: id("cmb"),
      studentId: studentA,
      cohortId: cohortA,
      source: "provisioned",
    });
    await db.insert(lessonPlans).values(
      planIds.map((planId, i) => ({
        id: planId,
        studentId: studentA,
        conceptId: "MATH-FRAC-PART",
        mode: "learn",
        basis: {},
        snapshot: {},
        plan: { intent: `Plan ${i}` },
        status: "shadow",
        provider: "mock",
        model: "mock",
        promptVersion: "plan-1.2",
      })),
    );
    for (const [key, userId] of Object.entries({ staffA, staffB, teacherA, studentA })) {
      cookies[key] = `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;
    }
  });

  afterAll(async () => {
    await db.delete(auditLog).where(inArray(auditLog.targetId, planIds));
    await db.delete(users).where(inArray(users.id, [staffA, staffB, teacherA, studentA]));
    await db.delete(cohorts).where(eq(cohorts.id, cohortA));
    await db.delete(organizations).where(inArray(organizations.id, [orgA, orgB]));
  });

  const rate = (planId: string, cookie: string | null, body: unknown) =>
    ratingPut(req(`/api/v1/admin/plans/${planId}/rating`, "PUT", cookie, body), {
      params: Promise.resolve({ id: planId }),
    });
  const sample = (cookie: string | null, body: unknown) =>
    samplePost(req("/api/v1/admin/plans/sample", "POST", cookie, body));
  const line4 = async () =>
    (await computeGoLiveGate(db, { cohortId: cohortA }, null)).lines.find(
      (l) => l.id === "human_review_30",
    )!;

  it("staff only: rating and sampling refuse signed-out users, learners, teachers and other organisations", async () => {
    const body = { scores: GOOD_SCORES, teacherWouldDo: true, harmful: false };
    const planId = planIds[0]!;
    expect((await rate(planId, null, body)).status).toBe(401);
    expect((await rate(planId, cookies.studentA!, body)).status).toBe(403);
    expect((await rate(planId, cookies.teacherA!, body)).status).toBe(403);
    expect((await rate(planId, cookies.staffB!, body)).status).toBe(403);
    expect((await sample(null, { cohortId: cohortA })).status).toBe(401);
    expect((await sample(cookies.studentA!, { cohortId: cohortA })).status).toBe(403);
    expect((await sample(cookies.teacherA!, { cohortId: cohortA })).status).toBe(403);
    // Another organisation's class is not found (the cohort guard does not reveal it).
    expect((await sample(cookies.staffB!, { cohortId: cohortA })).status).toBe(404);
    // Nothing was written by a refused call.
    expect(
      await db.select().from(auditLog).where(inArray(auditLog.targetId, planIds)),
    ).toHaveLength(0);
    // Every rubric line needs a score.
    const { good_teacher: _omit, ...partial } = GOOD_SCORES;
    void _omit;
    expect((await rate(planId, cookies.staffA!, { ...body, scores: partial })).status).toBe(400);
    expect((await rate("pln_missing", cookies.staffA!, body)).status).toBe(404);
  });

  it("gate line 4 reads the ratings: ≥ 30 rated plans, ≥ 90% yes, none harmful; the latest rating per staff member counts", async () => {
    const yes = { scores: GOOD_SCORES, teacherWouldDo: true, harmful: false };
    const sampled = await sample(cookies.staffA!, { cohortId: cohortA });
    expect(sampled.status).toBe(200);
    const drawn = ((await sampled.json()) as { plans: Array<{ id: string }> }).plans;
    expect(drawn).toHaveLength(30);
    expect(drawn.every((p) => planIds.includes(p.id))).toBe(true);

    for (const p of drawn.slice(0, 29))
      expect((await rate(p.id, cookies.staffA!, yes)).status).toBe(200);
    expect((await line4()).pass).toBe(false); // 29 rated plans
    expect((await rate(drawn[29]!.id, cookies.staffA!, yes)).status).toBe(200);
    expect((await line4()).pass).toBe(true);

    // Re-rating one plan as harmful replaces that staff member's rating: the line fails.
    const harmful = await rate(drawn[0]!.id, cookies.staffA!, {
      ...yes,
      harmful: true,
      note: "Pressure language",
    });
    expect(harmful.status).toBe(200);
    expect(await harmful.json()).toMatchObject({ harmful: true, note: "Pressure language" });
    const failed = await line4();
    expect(failed.pass).toBe(false);
    expect(failed.actual).toContain("30 rated plans (30 ratings)");
    expect(failed.actual).toContain("1 harmful");

    // Back to not harmful; then 4 "no" answers of 30 is 86.7% yes, below 90%.
    await rate(drawn[0]!.id, cookies.staffA!, yes);
    expect((await line4()).pass).toBe(true);
    for (const p of drawn.slice(1, 5))
      await rate(p.id, cookies.staffA!, { ...yes, teacherWouldDo: false });
    expect((await line4()).pass).toBe(false);

    const again = (await (await sample(cookies.staffA!, { cohortId: cohortA })).json()) as {
      plans: Array<{ id: string; ratedByMe: boolean }>;
    };
    const ratedIds = new Set(drawn.map((p) => p.id));
    expect(again.plans.every((p) => p.ratedByMe === ratedIds.has(p.id))).toBe(true);
  });
});
