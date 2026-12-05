import { expect, test, type Page } from "@playwright/test";
import {
  classMemberships,
  cohorts,
  consentRecords,
  eq,
  getDb,
  studentState,
  teacherCohorts,
  users,
} from "@gaps/db";
import { createAuthSession } from "../server/auth/session";
import { DEMO_TEACHER, signInStaffViaUi } from "./staff-auth";

/**
 * ★ E5 (founder decision I6): a teacher signs in at /staff-login, assigns a world to their class,
 * and a learner in that class sees it with the "From your teacher" chip. Production build, no AI.
 */

const ORG_ID = "org_01J00000000000000000000001";
const DEMO_TEACHER_ID = "usr_01J00000000000000000000001";
const COURSE_ID = "MATH-FRACTIONS";

const run = `${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e4)}`;
const COHORT_ID = `coh_E2EASG${run}`.slice(0, 30);
const STUDENT_ID = `stu_E2EASG${run}`.slice(0, 30);

async function signInWithCookie(page: Page, userId: string) {
  const { token } = await createAuthSession(userId, "personal", getDb());
  await page
    .context()
    .addCookies([{ name: "gaps_session", value: token, url: test.info().project.use.baseURL! }]);
}

test.beforeAll(async () => {
  const db = getDb();
  await db.insert(cohorts).values({
    id: COHORT_ID,
    orgId: ORG_ID,
    name: `Assign ${run.slice(-4)}`,
    grade: 6,
    joinCode: `A${run}`.slice(0, 12),
  });
  await db.insert(teacherCohorts).values({ teacherId: DEMO_TEACHER_ID, cohortId: COHORT_ID });
  await db.insert(users).values({
    id: STUDENT_ID,
    role: "student",
    orgId: ORG_ID,
    cohortId: COHORT_ID,
    displayName: `Assigned ${run.slice(-4)}`,
    username: `asg${run}`.slice(0, 30).toLowerCase(),
    pinHash: "unused",
    status: "active",
  });
  await db.insert(classMemberships).values({
    id: `cmb_E2EASG${run}`.slice(0, 30),
    studentId: STUDENT_ID,
    cohortId: COHORT_ID,
    source: "provisioned",
    joinedAt: new Date(),
  });
  await db
    .insert(studentState)
    .values({ studentId: STUDENT_ID, stateVersion: 0, sparksTotal: 0, onboardedAt: new Date() });
  await db.insert(consentRecords).values({
    id: `con_E2EASG${run}`.slice(0, 30),
    studentId: STUDENT_ID,
    scope: "core_learning",
    method: "school_paper",
    evidenceRef: "E2E-ASSIGN",
    recordedBy: DEMO_TEACHER_ID,
    grantedAt: new Date(),
  });
});

test.afterAll(async () => {
  const db = getDb();
  await db.delete(users).where(eq(users.id, STUDENT_ID));
  await db.delete(cohorts).where(eq(cohorts.id, COHORT_ID));
});

test("★ a teacher assigns a world and a learner in the class sees it from their teacher", async ({
  browser,
}) => {
  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await signInStaffViaUi(teacher, DEMO_TEACHER);
  await teacher.goto(`/teacher/cohorts/${COHORT_ID}`);
  const panel = teacher.getByTestId("assign-panel");
  await expect(panel).toBeVisible();
  await panel.getByTestId("assign-course").selectOption(COURSE_ID);
  await panel.getByTestId("assign-submit").click();
  const assigned = teacher.getByTestId(`assignment-${COURSE_ID}`);
  await expect(assigned).toBeVisible({ timeout: 10_000 });
  await expect(assigned.getByRole("cell", { name: `Assigned ${run.slice(-4)}` })).toBeVisible();
  await teacherContext.close();

  const learnerContext = await browser.newContext();
  const learner = await learnerContext.newPage();
  await signInWithCookie(learner, STUDENT_ID);
  await learner.goto("/worlds");
  const chip = learner.getByTestId("world-from-teacher").first();
  await expect(chip).toBeVisible({ timeout: 10_000 });
  await expect(chip).toHaveText("From your teacher");
  await learnerContext.close();
});
