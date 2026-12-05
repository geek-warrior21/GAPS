import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { DEMO_ADMIN, DEMO_TEACHER, demoAdminTotp, signInStaffViaUi } from "./staff-auth";
import AxeBuilder from "@axe-core/playwright";
import { MockProvider, providerTermsEnv } from "@gaps/ai";
import {
  and,
  asc,
  cohorts,
  consentRecords,
  createOrUnarchiveWorld,
  decisionTraces,
  eq,
  eraseLearner,
  featureFlags,
  getDb,
  getItemInstance,
  inArray,
  jobs,
  learningSessions,
  lessonPlans,
  packItems,
  practiceStatus,
  studentState,
  teacherCohorts,
  users,
} from "@gaps/db";
import { createAuthSession } from "../server/auth/session";
import { planForStudentWorld } from "../server/intel/planner";
import { handleRegradeJob } from "../server/intel/promotion";
import { extractItemViewFromStep } from "../server/intel/runtime-helper";
import { processSessionAttempt, startLearningSession } from "../server/session/engine";
import {
  createWorldForStudent,
  getWorldDetail,
  whenCourseGenerationSettled,
} from "../server/worlds/service";

/**
 * I7 rev 2 Part 1 ★ journeys on the production build (mobile 390×844 and desktop):
 *   (1) a learn session in a world with intel_mode on and a stored mock plan shows the planned
 *       screens in order;
 *   (3) a teacher sees the plan intent in the learner's timeline ("Why this lesson?");
 *   (4) staff promote a pack in /console/packs → regrade → the learner's ConceptMap changes from a
 *       practice state to a mastery state.
 * Journeys (2) and (5) need a live mock provider and run on the dev server (intel-ai.spec.ts).
 * Plans and packs are produced the way jobs produce them (mock provider, in the test process);
 * the regrade job is run by the test, standing in for the job worker.
 */

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BASE = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3100";

function ulid(): string {
  let out = "0";
  for (let i = 1; i < 26; i++) out += CROCKFORD[Math.floor(Math.random() * 32)];
  return out;
}

async function signInAs(context: BrowserContext, userId: string) {
  const { token } = await createAuthSession(userId, "personal", getDb());
  await context.addCookies([{ name: "gaps_session", value: token, url: BASE }]);
}

async function expectNoSeriousAxe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id} ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`),
    label,
  ).toEqual([]);
}

async function makeCohort(opts: { intelMode: "off" | "on"; ai: boolean }) {
  const id = `coh_${ulid()}`;
  await getDb()
    .insert(cohorts)
    .values({
      id,
      orgId: ORG_ID,
      name: `Journey ${id.slice(-4)}`,
      grade: 7,
      joinCode: `J${id.slice(-6)}`,
      intelMode: opts.intelMode,
      aiEnabled: opts.ai,
      exploreEnabled: opts.ai,
      exploreRequestsEnabled: opts.ai,
      solveEnabled: true,
    });
  await getDb().insert(teacherCohorts).values({ teacherId: TEACHER_ID, cohortId: id });
  return id;
}

async function makeLearner(cohortId: string, scopes: readonly string[]) {
  const db = getDb();
  const id = `stu_${ulid()}`;
  await db.insert(users).values({
    id,
    role: "student",
    orgId: ORG_ID,
    cohortId,
    displayName: `Journey Learner ${id.slice(-4)}`,
    username: `jl${id.slice(-10).toLowerCase()}`,
    pinHash: "hash",
    status: "active",
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0, onboardedAt: new Date() });
  for (const scope of ["core_learning", ...scopes]) {
    await db.insert(consentRecords).values({
      id: `con_${ulid()}`,
      studentId: id,
      scope: scope as "core_learning",
      method: "school_digital",
      evidenceRef: "E2E-JOURNEY",
      recordedBy: TEACHER_ID,
      grantedAt: new Date(),
    });
  }
  return id;
}

async function cleanup(studentIds: string[], cohortIds: string[]) {
  const db = getDb();
  // Erase like production (learner lock first), so a plan job still writing cannot deadlock it.
  for (const id of studentIds) await eraseLearner(db, id);
  if (cohortIds.length) {
    await db.delete(teacherCohorts).where(inArray(teacherCohorts.cohortId, cohortIds));
    await db.delete(cohorts).where(inArray(cohorts.id, cohortIds));
  }
}

const MOCK_ENV = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };

test.describe("I7 ★ journeys (production build)", () => {
  test("(1) a learn session in a world with intel_mode on and the mock planner shows the planned screens in order", async ({
    page,
    context,
  }) => {
    const cohortId = await makeCohort({ intelMode: "on", ai: false });
    const studentId = await makeLearner(cohortId, ["ai_personalization"]);
    try {
      const worldId = `wld_${ulid()}`;
      await createOrUnarchiveWorld(getDb(), {
        id: worldId,
        studentId,
        courseId: "MATH-FRACTIONS",
        origin: "suggested",
        lastOpenedAt: new Date(),
      });
      const planned = await planForStudentWorld(getDb(), {
        studentId,
        worldId,
        conceptId: "MATH-FRAC-EQUIV",
        trigger: "plan_ahead",
        provider: new MockProvider({ tagMock: true }),
        env: MOCK_ENV,
      });
      expect(planned.planStatus).toBe("ready");

      await signInAs(context, studentId);
      await page.goto(`/session?worldId=${worldId}&mode=learn&conceptId=MATH-FRAC-EQUIV`);
      await expect(page).toHaveURL(/sessionId=ses_/);
      const sessionId = new URL(page.url()).searchParams.get("sessionId")!;
      await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();

      const readStep = async () => {
        const [sess] = await getDb()
          .select({ currentStep: learningSessions.currentStep })
          .from(learningSessions)
          .where(eq(learningSessions.id, sessionId));
        return sess!.currentStep as { source?: string; stepSeq?: number };
      };
      const first = await readStep();
      expect(first.source).toBe("plan");

      // Answer the planned item through the real AnswerPad, then continue: the next step is still
      // served from the stored plan.
      const view = extractItemViewFromStep(first);
      const inst = await getItemInstance(getDb(), view!.id);
      const answer = inst!.answer as { kind?: string; value?: unknown };
      const typed =
        answer.kind === "integer"
          ? String(answer.value)
          : answer.kind === "rational"
            ? `${(answer.value as { n: string }).n}/${(answer.value as { d: string }).d}`
            : null;
      if (typed) {
        for (const ch of typed) await page.keyboard.press(ch);
        await page.getByRole("button", { name: "Check", exact: true }).click();
        await expect(page.getByTestId("feedback-correct")).toBeVisible();
        await page.getByTestId("correct-next-btn").click();
        await expect.poll(async () => (await readStep()).stepSeq).toBeGreaterThan(first.stepSeq!);
        expect((await readStep()).source).toBe("plan");
      }

      // Planned beats are served in the plan's arc order.
      const [planRow] = await getDb()
        .select({ plan: lessonPlans.plan })
        .from(lessonPlans)
        .where(and(eq(lessonPlans.studentId, studentId), eq(lessonPlans.status, "active")));
      const arcIds = ((planRow!.plan as { arc: Array<{ id: string }> }).arc ?? []).map((b) => b.id);
      expect(arcIds.length).toBeGreaterThanOrEqual(2);
      const traces = await getDb()
        .select({ beatId: decisionTraces.beatId, source: decisionTraces.source })
        .from(decisionTraces)
        .where(eq(decisionTraces.sessionId, sessionId))
        // Served order: without an ORDER BY, Postgres may return the rows in any order.
        .orderBy(asc(decisionTraces.createdAt), asc(decisionTraces.id));
      const servedBeats = traces.map((t) => t.beatId).filter((b): b is string => Boolean(b));
      expect(servedBeats.length).toBeGreaterThan(0);
      const positions = servedBeats.map((b) => arcIds.indexOf(b));
      expect(positions.every((p) => p >= 0)).toBe(true);
      expect([...positions].sort((a, b) => a - b)).toEqual(positions);
      await expectNoSeriousAxe(page, "planned session screen");
    } finally {
      await cleanup([studentId], [cohortId]);
    }
  });

  test("(3) a teacher sees the plan intent in the learner's timeline", async ({ page }) => {
    const cohortId = await makeCohort({ intelMode: "on", ai: false });
    const studentId = await makeLearner(cohortId, ["ai_personalization"]);
    try {
      const worldId = `wld_${ulid()}`;
      await createOrUnarchiveWorld(getDb(), {
        id: worldId,
        studentId,
        courseId: "MATH-FRACTIONS",
        origin: "suggested",
        lastOpenedAt: new Date(),
      });
      await planForStudentWorld(getDb(), {
        studentId,
        worldId,
        conceptId: "MATH-FRAC-EQUIV",
        trigger: "plan_ahead",
        provider: new MockProvider({ tagMock: true }),
        env: MOCK_ENV,
      });
      await startLearningSession(
        studentId,
        { mode: "learn", worldId, focusConceptId: "MATH-FRAC-EQUIV", budgetS: 900 },
        getDb(),
      );
      const [planRow] = await getDb()
        .select({ plan: lessonPlans.plan })
        .from(lessonPlans)
        .where(and(eq(lessonPlans.studentId, studentId), eq(lessonPlans.status, "active")));
      const intent = (planRow?.plan as { intent?: string } | undefined)?.intent;
      expect(intent).toBeTruthy();

      // A4: the teacher signs in through the /staff-login form, not an injected cookie.
      await signInStaffViaUi(page, DEMO_TEACHER);
      await page.goto(`/teacher/cohorts/${cohortId}`);
      await page.getByTestId(`teacher-student-${studentId}`).click();
      await expect(page.getByTestId("teacher-timeline")).toBeVisible();
      await expect(page.getByText("Why this lesson?").first()).toBeVisible();
      await expect(page.getByTestId("teacher-plan-intent").first()).toContainText(intent!);
      await expectNoSeriousAxe(page, "teacher learner timeline");

      await page.goto(`/teacher/cohorts/${cohortId}`);
      await expect(page.getByTestId("teacher-review-queue")).toBeVisible();
      await expectNoSeriousAxe(page, "teacher class overview");
    } finally {
      await cleanup([studentId], [cohortId]);
    }
  });

  test("(4) staff promote a pack in /console/packs, regrade runs, and the learner's ConceptMap moves from a practice state to mastery", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const db = getDb();
    const cohortId = await makeCohort({ intelMode: "off", ai: true });
    const studentId = await makeLearner(cohortId, ["ai_free_text"]);
    const prevEnv = {
      LLM_PROVIDER: process.env.LLM_PROVIDER,
      TERMS: Object.fromEntries(
        Object.keys(providerTermsEnv("mock")).map((k) => [k, process.env[k]]),
      ),
    };
    try {
      process.env.LLM_PROVIDER = "mock";
      Object.assign(process.env, providerTermsEnv("mock"));
      await db
        .insert(featureFlags)
        .values({ key: "llm_kill_switch", value: { enabled: false }, updatedBy: STAFF_ID })
        .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: false } } });

      // A generated world (mock author pipeline, as the author_topic job would run it).
      const created = await createWorldForStudent(
        studentId,
        { topicText: `Rainbows ${ulid().slice(-6)}`, origin: "typed" },
        db,
      );
      if (created.gated) throw new Error("topic unexpectedly gated");
      await whenCourseGenerationSettled(created.world.courseId);
      const detail = await getWorldDetail(studentId, created.world.id, db);
      const conceptId = detail.units[0]!.concepts[0]!.id;

      // Practice to "confident" on AI-checked (E2) items.
      const { session, initialStep } = await startLearningSession(
        studentId,
        { mode: "learn", worldId: created.world.id, focusConceptId: conceptId, budgetS: 900 },
        db,
      );
      let step: unknown = initialStep;
      for (let i = 0; i < 14; i++) {
        const [ps] = await db
          .select({ status: practiceStatus.status })
          .from(practiceStatus)
          .where(
            and(eq(practiceStatus.studentId, studentId), eq(practiceStatus.conceptId, conceptId)),
          );
        if (ps?.status === "confident") break;
        const view = extractItemViewFromStep(step);
        if (!view) break;
        const inst = await getItemInstance(db, view.id);
        const key = inst!.answer as Record<string, unknown>;
        const raw =
          key.kind === "choice"
            ? String(key.key)
            : key.kind === "quantity"
              ? JSON.stringify({
                  value: String(key.value),
                  unit: (key.acceptedUnits as string[])[0],
                })
              : key.kind === "cloze"
                ? JSON.stringify((key.blanks as string[][]).map((b) => b[0]!))
                : JSON.stringify(key.key);
        const res = await processSessionAttempt(
          studentId,
          session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: view.id,
            rawAnswer: raw,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 800,
          },
          db,
        );
        if (!res.nextStep) break;
        step = res.nextStep;
      }

      await signInAs(context, studentId);
      await page.goto(`/worlds/${created.world.id}`);
      const node = page.getByTestId(`concept-node-${conceptId}`).first();
      await expect(node.getByTestId("practice-state")).toContainText("AI-checked");

      // Staff promote the pack in the Pilot Console.
      const [item] = await db
        .select({ packId: packItems.packId })
        .from(packItems)
        .where(eq(packItems.conceptId, conceptId))
        .limit(1);
      await context.clearCookies();
      // A4: staff sign in through the /staff-login form with a TOTP code.
      await signInStaffViaUi(page, DEMO_ADMIN, await demoAdminTotp());
      await page.goto("/console/packs");
      await expectNoSeriousAxe(page, "console packs");
      await page.goto(`/console/packs/${item!.packId}`);
      await expect(page.getByTestId("pack-detail")).toBeVisible();
      await expectNoSeriousAxe(page, "console pack detail");
      await page.getByTestId("pack-promote").click();
      await expect(page.getByTestId("pack-review-done")).toBeVisible();
      await expect(page.getByTestId("pack-tier")).toHaveText("T1");

      // The regrade job (run here, standing in for the job worker).
      const regrades = await db
        .select()
        .from(jobs)
        .where(and(eq(jobs.kind, "regrade"), eq(jobs.status, "pending")));
      const mine = regrades.filter(
        (j) => (j.payload as { packId?: string }).packId === item!.packId,
      );
      expect(mine.length).toBeGreaterThan(0);
      for (const job of mine) await handleRegradeJob(db, job);

      // The learner's ConceptMap now shows mastery for that concept.
      await context.clearCookies();
      await signInAs(context, studentId);
      await page.goto(`/worlds/${created.world.id}`);
      const after = page.getByTestId(`concept-node-${conceptId}`).first();
      await expect(after.getByTestId("practice-state")).toHaveCount(0);
      await expect(after).toContainText(/You can do this|Locked in|Getting there/);
      await expectNoSeriousAxe(page, "world page after promotion");
    } finally {
      process.env.LLM_PROVIDER = prevEnv.LLM_PROVIDER;
      for (const [k, v] of Object.entries(prevEnv.TERMS)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await cleanup([studentId], [cohortId]);
    }
  });

  test("Pilot Console plans and intelligence pages are staff-only and accessible", async ({
    page,
    context,
  }) => {
    const res = await page.goto("/console/plans");
    expect(res?.status()).toBe(404);
    await signInAs(context, STAFF_ID);
    for (const path of ["/console/plans", "/console/intel"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoSeriousAxe(page, path);
    }
  });
});
