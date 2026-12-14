import { beforeAll, describe, expect, it } from "vitest";
import {
  catalogTopics,
  createStudentRepo,
  deterministicWorldId,
  eq,
  getDb,
  getItemInstance,
  listStudentWorlds,
  users,
} from "@gaps/db";
import { GET as getTeacherCohorts } from "@/app/api/v1/teacher/cohorts/route";
import { GET as getTeacherOverview } from "@/app/api/v1/teacher/cohorts/[id]/overview/route";
import { GET as getTeacherStudent } from "@/app/api/v1/teacher/cohorts/[id]/students/[studentId]/route";
import { GET as getTeacherFlags } from "@/app/api/v1/teacher/flags/route";
import { buildSessionCookie } from "@/server/auth/service";
import { createAuthSession } from "@/server/auth/session";
import { catalogCourseId } from "@/server/catalog/names";
import { extractItemViewFromStep } from "@/server/intel/runtime-helper";
import {
  advanceLearningSessionStep,
  processSessionAttempt,
  startLearningSession,
} from "@/server/session/engine";
import { getWorldDetail } from "@/server/worlds/service";
import { seedDemoCatalog } from "../../../scripts/seed-demo-catalog";

const COHORT_7A_ID = "coh_01J00000000000000000000001";
const MEERA_ID = "stu_01J00000000000000000000001";
const KABIR_ID = "stu_01J00000000000000000000002";
const ASHA_ID = "stu_01J00000000000000000000007";
const RAVI_ID = "stu_01J00000000000000000000008";

const DEMO_SLUGS = [
  "class-7-physical-and-chemical-changes",
  "class-7-heat",
  "class-7-motion-and-time",
  "class-7-our-solar-system",
  "class-7-money-basics-budgets-and-saving",
] as const;

function answerFor(answer: unknown): string {
  const a = answer as Record<string, unknown>;
  if (a.kind === "choice" && typeof a.key === "string") return a.key;
  if (a.kind === "multi_select" && Array.isArray(a.key)) return JSON.stringify(a.key);
  if (a.kind === "order" && Array.isArray(a.key)) return JSON.stringify(a.key);
  if (a.kind === "match" && a.key && typeof a.key === "object") return JSON.stringify(a.key);
  if (a.kind === "cloze" && Array.isArray(a.blanks)) {
    const firsts = (a.blanks as string[][]).map((b) => b[0] ?? "");
    return firsts.length === 1 ? (firsts[0] ?? "") : JSON.stringify(firsts);
  }
  if (a.kind === "quantity" && typeof a.value === "string") {
    const units = Array.isArray(a.acceptedUnits) ? (a.acceptedUnits as string[]) : [];
    return units.length > 0 ? `${a.value} ${units[0]}` : a.value;
  }
  return "opt_a";
}

describe("15 Dec school demo premade library topics", () => {
  beforeAll(async () => {
    await seedDemoCatalog(getDb());
  });

  it("seeds all 5 demo topics as draft built catalog topics, with Ravi, Meera, Asha and Kabir in expected states", async () => {
    const db = getDb();
    for (const slug of DEMO_SLUGS) {
      const [row] = await db
        .select()
        .from(catalogTopics)
        .where(eq(catalogTopics.slug, slug))
        .limit(1);
      expect(row, `${slug} should be synced in catalog_topics`).toBeDefined();
      expect(row!.buildStatus).toBe("built");
      expect(row!.planStatus).toBe("draft");
      expect(row!.courseId).toBe(catalogCourseId(slug));
    }

    // Ravi: Heat in progress (1 concept demonstrated)
    const raviHeatWorldId = deterministicWorldId(`${RAVI_ID}:${catalogCourseId("class-7-heat")}`);
    const raviHeat = await getWorldDetail(RAVI_ID, raviHeatWorldId, db);
    expect(raviHeat.world.progress.done).toBeGreaterThanOrEqual(1);
    expect(raviHeat.world.progress.done).toBeLessThan(raviHeat.world.progress.total);

    // Meera: Physical and Chemical Changes done (all 3 demonstrated) + Our Solar System active
    const meeraPccWorldId = deterministicWorldId(
      `${MEERA_ID}:${catalogCourseId("class-7-physical-and-chemical-changes")}`,
    );
    const meeraPcc = await getWorldDetail(MEERA_ID, meeraPccWorldId, db);
    expect(meeraPcc.world.progress.done).toBe(meeraPcc.world.progress.total);
    expect(meeraPcc.world.progress.total).toBe(3);

    const meeraWorlds = await listStudentWorlds(db, MEERA_ID);
    expect(
      meeraWorlds.some((w) => w.course.id === catalogCourseId("class-7-our-solar-system")),
    ).toBe(true);

    // Asha: cold start (no worlds beyond default) and Kabir: pending consent
    const [kabir] = await db.select().from(users).where(eq(users.id, KABIR_ID)).limit(1);
    expect(kabir?.status).toBe("pending_consent");
    const ashaRepo = createStudentRepo(ASHA_ID, db);
    expect((await ashaRepo.getConceptBeliefs()).length).toBe(0);
  });

  it("plays a Heat session with LLM_PROVIDER=disabled and advances progress cleanly", async () => {
    const db = getDb();
    const prev = process.env.LLM_PROVIDER;
    process.env.LLM_PROVIDER = "disabled";
    try {
      const raviHeatWorldId = deterministicWorldId(`${RAVI_ID}:${catalogCourseId("class-7-heat")}`);
      const started = await startLearningSession(
        RAVI_ID,
        { mode: "learn", worldId: raviHeatWorldId, budgetS: 600 },
        db,
      );
      let step = started.initialStep;
      let view = extractItemViewFromStep(step);
      while (!view) {
        const adv = await advanceLearningSessionStep(RAVI_ID, started.session.id, db);
        if (!adv.step) break;
        step = adv.step;
        view = extractItemViewFromStep(step);
      }
      expect(view).not.toBeNull();
      const instance = await getItemInstance(db, view!.id);
      expect(instance).not.toBeNull();

      const res = await processSessionAttempt(
        RAVI_ID,
        started.session.id,
        {
          clientAttemptId: "de000000-e2e1-4000-8000-000000000001",
          itemInstanceId: view!.id,
          rawAnswer: answerFor(instance!.answer),
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1500,
        },
        db,
      );
      expect(res.outcome).toBe("correct");
      const repo = createStudentRepo(RAVI_ID, db);
      await repo.abandonActiveSessions();
    } finally {
      if (prev === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prev;
    }
  });

  it("teacher scope never exposes Meera's Our Solar System world in any teacher endpoint", async () => {
    const db = getDb();
    const [teacher] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "teacher@demo.gaps"))
      .limit(1);
    expect(teacher).toBeDefined();
    const sess = await createAuthSession(teacher!.id, "personal", db);
    const cookie = buildSessionCookie(sess.token, 3600).split(";")[0]!;

    const makeReq = (url: string) => new Request(url, { headers: { cookie } });

    const cohortsRes = await getTeacherCohorts(makeReq("http://localhost/api/v1/teacher/cohorts"));
    expect(cohortsRes.status).toBe(200);
    const cohortsText = await cohortsRes.text();

    const overviewRes = await getTeacherOverview(
      makeReq(`http://localhost/api/v1/teacher/cohorts/${COHORT_7A_ID}/overview`),
      { params: Promise.resolve({ id: COHORT_7A_ID }) },
    );
    expect(overviewRes.status).toBe(200);
    const overviewText = await overviewRes.text();

    const studentRes = await getTeacherStudent(
      makeReq(`http://localhost/api/v1/teacher/cohorts/${COHORT_7A_ID}/students/${MEERA_ID}`),
      { params: Promise.resolve({ id: COHORT_7A_ID, studentId: MEERA_ID }) },
    );
    expect(studentRes.status).toBe(200);
    const studentText = await studentRes.text();

    const flagsRes = await getTeacherFlags(
      makeReq(`http://localhost/api/v1/teacher/flags?cohortId=${COHORT_7A_ID}`),
    );
    expect(flagsRes.status).toBe(200);
    const flagsText = await flagsRes.text();

    const combined = [cohortsText, overviewText, studentText, flagsText].join("\n");
    expect(combined).not.toContain("Our Solar System");
    expect(combined).not.toContain("class-7-our-solar-system");
    expect(combined).not.toContain("SUN-AND-PLANETS");
    expect(combined).not.toContain(catalogCourseId("class-7-our-solar-system"));
    // School subject (Physical and Chemical Changes) IS visible to the teacher on Meera's detail
    expect(studentText).toContain("CAT-CLASS-7-PHYSICAL-AND-CHEMICAL-CHANGES");
  });
});
