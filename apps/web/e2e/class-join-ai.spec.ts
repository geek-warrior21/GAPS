import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  and,
  attempts,
  classMemberships,
  cohorts,
  consentRecords,
  courses,
  eq,
  eraseLearner,
  featureFlags,
  getDb,
  hashPin,
  inArray,
  isNull,
  itemInstances,
  learningSessions,
  sparksLedger,
  studentState,
  teacherCohorts,
  users,
  worlds,
} from "@gaps/db";
import { provisionMembership } from "../server/classes/membership";
import { DEMO_TEACHER, ownAddressHeaders, signInStaffViaUi } from "./staff-auth";
import { chooseSomethingElseIfOffered } from "./ready-now";

const DEMO_TEACHER_ID = "usr_01J00000000000000000000001";

/**
 * Class join (Part 3) through the real UI on the one production E2E server (F5): the teacher
 * signs in at /staff-login; a Google learner (mock Google sign-in) joins from the teacher's link
 * and taps real answer pads in a school world and a typed explore world (mock model); the
 * teacher sees the school side only; rotate, leave and remove all behave. The mock model and
 * mock Google sign-in are honoured in a production build only on this loopback harness (F1).
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const DEMO_COHORT = "coh_01J00000000000000000000001";
// The journey runs in its own class (in the demo school), so it never depends on how many
// learners other tests have left in the seeded class (classes hold at most CLASS_MAX_LEARNERS).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomCode = (n: number) =>
  Array.from(
    { length: n },
    () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
  ).join("");
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulidTail = () =>
  Array.from({ length: 23 }, () => CROCKFORD[Math.floor(Math.random() * 32)]).join("");
const RUN = randomCode(8).toLowerCase();
const CLASS_ID = `coh_01K${ulidTail()}`;
const CLASS_JOIN_CODE = randomCode(6);
const PIN_STUDENT_ID = `usr_01K${ulidTail()}`;
const PIN_USERNAME = `pin_${RUN}`;
const PIN = "135791";
const NOT_FOUND = "We couldn't find a class with that code. Check it with your teacher.";
const EXPLORE_TOPIC = "volcanoes";
const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

const createdEmails: string[] = [];

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    severe.map((v) => `${v.id} ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`),
    `Axe serious/critical on ${label}`,
  ).toEqual([]);
}

/** Stands in for Google's consent page: sends the browser back with a mock code (see mock-oidc.ts). */
async function mockGoogle(page: Page, who: { sub: string; email: string; name: string }) {
  await page.route("https://accounts.google.com/**", async (route) => {
    const auth = new URL(route.request().url());
    const code = `e2e.${Buffer.from(
      JSON.stringify({ ...who, nonce: auth.searchParams.get("nonce") }),
      "utf8",
    ).toString("base64url")}`;
    const origin = new URL(page.url()).origin;
    const back = new URL("/api/v1/auth/google/callback", origin);
    back.searchParams.set("code", code);
    back.searchParams.set("state", auth.searchParams.get("state") ?? "");
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
}

interface Item {
  readonly itemId: string;
  readonly inputKind: string;
  readonly choices: ReadonlyArray<{ id: string; label: unknown }>;
  readonly leftItems: ReadonlyArray<{ id: string }>;
  readonly rightOptions: ReadonlyArray<{ id: string }>;
  readonly blankCount: number;
  readonly wordBank: readonly string[];
  readonly units: readonly string[];
}

async function currentItem(sessionId: string): Promise<Item> {
  const [sess] = await getDb()
    .select({ currentStep: learningSessions.currentStep })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId));
  const step = sess?.currentStep as Record<string, unknown> | null;
  type Raw = {
    id: string;
    input?: {
      kind?: string;
      choices?: Item["choices"];
      leftItems?: Item["leftItems"];
      rightOptions?: Item["rightOptions"];
      blankCount?: number;
      wordBank?: Item["wordBank"];
      units?: Item["units"];
    };
  };
  const comps = ((step?.screen as { components?: Array<{ c: string; content?: { item?: Raw } }> })
    ?.components ?? []) as Array<{ c: string; content?: { item?: Raw } }>;
  const item = comps.find((c) => c.c === "item.card")?.content?.item;
  expect(item?.id, "an item is on screen").toBeTruthy();
  return {
    itemId: item!.id,
    inputKind: String(item!.input?.kind ?? ""),
    choices: item!.input?.choices ?? [],
    leftItems: item!.input?.leftItems ?? [],
    rightOptions: item!.input?.rightOptions ?? [],
    blankCount: item!.input?.blankCount ?? 1,
    wordBank: item!.input?.wordBank ?? [],
    units: item!.input?.units ?? [],
  };
}

const FEEDBACK =
  "[data-testid='feedback-correct'], [data-testid='feedback-not-yet'], " +
  "[data-testid='feedback-not-simplified'], [data-testid='feedback-clarify'], " +
  "[data-testid='celebrate-lit-up']";

/**
 * Taps an answer into a generated (explore) item through the real answer pad, by the stable
 * option ids the pad gives its controls (F5), and presses Check. Mock items come in several
 * kinds (choice, multi-select, order, match, cloze, quantity) in no fixed order; any complete
 * answer will do, the journey checks the wiring, not the learner's score.
 */
async function tapGeneratedItem(page: Page, sessionId: string) {
  const item = await currentItem(sessionId);
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  switch (item.inputKind) {
    case "choice":
    case "multi_select":
      await page.getByTestId(`answer-option-${item.choices[0]!.id}`).click();
      break;
    case "order":
      await page.getByTestId(`answer-order-down-${item.choices[0]!.id}`).click();
      break;
    case "match":
      for (const left of item.leftItems) {
        await page.getByTestId(`answer-match-${left.id}`).selectOption(item.rightOptions[0]!.id);
      }
      break;
    case "cloze":
      for (let i = 0; i < item.blankCount; i++) {
        if (item.wordBank.length > 0) await page.getByTestId("answer-word-0").click();
        else await page.getByTestId(`answer-blank-${i}`).fill("pattern");
      }
      break;
    case "quantity": {
      await page.getByTestId("answer-quantity-value").fill("1");
      const unit = page.getByTestId("answer-quantity-unit");
      if (item.units.length > 0) await unit.selectOption(item.units[0]!);
      else await unit.fill("units");
      break;
    }
    default:
      throw new Error(`No pad taps for a generated ${item.inputKind} item`);
  }
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(FEEDBACK).first()).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(
      async () =>
        (
          await getDb()
            .select({ id: attempts.id })
            .from(attempts)
            .where(eq(attempts.sessionId, sessionId))
        ).length,
    )
    .toBeGreaterThan(0);
}

/** Answers the item on screen through the real answer pad and presses Check. */
async function answerItem(page: Page, sessionId: string) {
  const item = await currentItem(sessionId);
  const [inst] = await getDb()
    .select({ answer: itemInstances.answer })
    .from(itemInstances)
    .where(eq(itemInstances.id, item.itemId));
  const ans = (inst?.answer ?? null) as { kind?: string; form?: string; value?: unknown } | null;
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeVisible();
  if (ans?.kind === "comparison") {
    const v = String(ans.value);
    await page.getByTestId(`answer-compare-${v === "<" ? "lt" : v === "=" ? "eq" : "gt"}`).click();
  } else if (ans?.kind === "choice" || (!ans && item.choices.length > 0)) {
    const choice = item.choices.find((c) => c.id === String(ans?.value)) ?? item.choices[0];
    await page.getByTestId(`answer-option-${choice!.id}`).click();
  } else if (ans?.kind === "integer") {
    for (const ch of String(ans.value)) await page.keyboard.press(ch);
  } else if (ans && typeof ans.value === "object" && ans.value !== null) {
    const val = ans.value as { n: string | number; d: string | number };
    for (const ch of String(BigInt(val.n))) await page.keyboard.press(ch);
    await page.keyboard.press("/");
    for (const ch of String(BigInt(val.d))) await page.keyboard.press(ch);
  } else {
    await page.keyboard.press("1");
  }
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(FEEDBACK).first()).toBeVisible({ timeout: 30_000 });
}

/** The teacher signs in through /staff-login (from the test's own address, see staff-auth.ts). */
async function teacherPage(browser: Browser, vp: (typeof VIEWPORTS)[number]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  await signInStaffViaUi(page, DEMO_TEACHER);
  await expect(page).toHaveURL(/\/teacher\/cohorts\/coh_/);
  await page.goto(`/teacher/cohorts/${CLASS_ID}`);
  await expect(page.getByTestId("invite-panel")).toBeVisible();
  return { ctx, page };
}

async function learnerSnapshot(studentId: string) {
  const db = getDb();
  const w = await db
    .select({ id: worlds.id, status: worlds.status })
    .from(worlds)
    .where(eq(worlds.studentId, studentId))
    .orderBy(worlds.id);
  const s = await db
    .select({ id: sparksLedger.id })
    .from(sparksLedger)
    .where(eq(sparksLedger.studentId, studentId))
    .orderBy(sparksLedger.id);
  return { worlds: w, sparks: s.map((r) => r.id) };
}

test.describe("Class join with a class code (mock Google, mock model)", () => {
  const savedFlags = new Map<string, unknown>();

  test.beforeAll(async () => {
    const db = getDb();
    for (const r of await db
      .select()
      .from(featureFlags)
      .where(inArray(featureFlags.key, ["individual_ai_enabled", "individual_intel_mode"]))) {
      savedFlags.set(r.key, r.value);
    }
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
    const [demo] = await db.select().from(cohorts).where(eq(cohorts.id, DEMO_COHORT));
    // A grade 7 class that allows AI and typed topics for this journey; joining starts off.
    await db.insert(cohorts).values({
      id: CLASS_ID,
      orgId: demo!.orgId,
      name: `7J ${RUN}`,
      grade: 7,
      joinCode: CLASS_JOIN_CODE,
      aiEnabled: true,
      exploreEnabled: true,
      exploreRequestsEnabled: true,
      selfJoinEnabled: false,
    });
    await db.insert(teacherCohorts).values({ teacherId: DEMO_TEACHER_ID, cohortId: CLASS_ID });
    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: PIN_STUDENT_ID,
        role: "student",
        orgId: demo!.orgId,
        displayName: `PIN ${RUN}`,
        username: PIN_USERNAME,
        pinHash: hashPin(PIN),
        status: "active",
      });
      await provisionMembership(tx, {
        studentId: PIN_STUDENT_ID,
        cohortId: CLASS_ID,
        actorId: STAFF_ID,
      });
    });
    await db
      .insert(studentState)
      // A PIN-card student who already finished first run, like the seeded class students.
      .values({
        studentId: PIN_STUDENT_ID,
        stateVersion: 0,
        sparksTotal: 0,
        learnerLevel: "7",
        onboardedAt: new Date(),
      });
    await db.insert(consentRecords).values({
      id: `con_01K${ulidTail()}`,
      studentId: PIN_STUDENT_ID,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "E2E",
      recordedBy: STAFF_ID,
      grantedAt: new Date(),
    });
  });

  test.afterAll(async () => {
    const db = getDb();
    for (const key of ["individual_ai_enabled", "individual_intel_mode"]) {
      if (savedFlags.has(key)) {
        await db
          .update(featureFlags)
          .set({ value: savedFlags.get(key) as Record<string, unknown> })
          .where(eq(featureFlags.key, key));
      } else {
        await db.delete(featureFlags).where(eq(featureFlags.key, key));
      }
    }
    // Learners who joined by email stay for the replay audit; the fixed PIN learner and class are
    // erased so the next project can create them again.
    await db.delete(consentRecords).where(eq(consentRecords.studentId, PIN_STUDENT_ID));
    await eraseLearner(db, PIN_STUDENT_ID);
    await db.delete(teacherCohorts).where(eq(teacherCohorts.cohortId, CLASS_ID));
    await db.delete(cohorts).where(eq(cohorts.id, CLASS_ID));
  });

  for (const vp of VIEWPORTS) {
    test(`join from a link, learn, teacher scope, rotate, leave and remove (${vp.name})`, async ({
      browser,
    }) => {
      test.setTimeout(300_000);
      const db = getDb();

      // Teacher turns joining on and reads the code.
      await test.step("Teacher turns joining on and reads the code.", async () => {});
      const teacher = await teacherPage(browser, vp);
      const sw = teacher.page.getByTestId("invite-switch");
      if (!(await sw.isChecked())) await sw.click();
      await expect(teacher.page.getByTestId("invite-code")).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
      const code = (await teacher.page.getByTestId("invite-code").textContent())!.trim();
      await expect(teacher.page.getByTestId("invite-link")).toContainText(`/join/${code}`);
      await axe(teacher.page, "teacher class overview with invite panel");

      // A Google learner signs up from the link.
      await test.step("A Google learner signs up from the link.", async () => {});
      const learnerCtx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        extraHTTPHeaders: ownAddressHeaders(),
      });
      const page = await learnerCtx.newPage();
      const email = `e2e.classjoin.g.${Date.now()}.${vp.name}@example.test`;
      createdEmails.push(email);
      await mockGoogle(page, {
        sub: `g-${Date.now()}-${vp.name}`,
        email,
        name: `Kiran ${vp.name}`,
      });

      await page.goto(`/join/${code}`);
      await page.getByTestId("join-sign-up").click();
      await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
      await page.selectOption("#birthDay", "10");
      await page.selectOption("#birthMonth", "8");
      await page.selectOption("#birthYear", String(new Date().getFullYear() - 15));
      await page.getByRole("button", { name: "Continue" }).click();
      await page.locator("#agree").check();
      if (
        await page
          .locator("#parentAck")
          .isVisible()
          .catch(() => false)
      ) {
        await page.locator("#parentAck").check();
      }
      await page.getByTestId("google-signup-button").click();

      await expect(page).toHaveURL(new RegExp(`/join/${code}`), { timeout: 60_000 });
      await expect(page.getByTestId("class-confirm-card")).toBeVisible({ timeout: 30_000 });
      await axe(page, "class confirm card (Google learner)");
      await page.getByTestId("class-join-button").click();
      await expect(page).toHaveURL(/\/welcome/);
      await expect(page.getByTestId("welcome-level-option-7")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      const [learner] = await db.select().from(users).where(eq(users.email, email));
      expect(learner?.username ?? null).toBeNull();
      const studentId = learner!.id;

      // School world, with a lesson.
      await test.step("School world, with a lesson.", async () => {});
      await page.getByTestId("welcome-level-continue").click();
      await page.getByTestId("welcome-open-ai-step").click();
      await page.getByTestId("welcome-ai-yes").click();
      await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
      await page.getByTestId("welcome-start-learning").click();
      await expect(page).toHaveURL(/sessionId=ses_/, { timeout: 60_000 });
      await answerItem(page, new URL(page.url()).searchParams.get("sessionId")!);

      // Typed explore world, with a lesson.
      await test.step("Typed explore world, with a lesson.", async () => {});
      await page.goto("/worlds/new");
      await page.fill("[data-testid='new-world-topic-input']", EXPLORE_TOPIC);
      await page.getByTestId("new-world-topic-submit").click();
      await chooseSomethingElseIfOffered(page, /\/worlds\/wld_/);
      await expect(page).toHaveURL(/\/worlds\/wld_/, { timeout: 60_000 });
      const exploreWorldId = new URL(page.url()).pathname.split("/").pop()!;
      const [exploreWorld] = await db
        .select({ courseId: worlds.courseId, origin: worlds.origin })
        .from(worlds)
        .where(eq(worlds.id, exploreWorldId));
      expect(exploreWorld?.origin).toBe("typed");
      // A new topic is generated in the background (mock model); the session opens once its course
      // is ready. (On a fresh test database nothing is generated yet; the dev database used to
      // hold this topic from earlier runs.)
      await expect
        .poll(
          async () =>
            (
              await db
                .select({ status: courses.status })
                .from(courses)
                .where(eq(courses.id, exploreWorld!.courseId))
            )[0]?.status,
          { timeout: 60_000 },
        )
        .toBe("ready");
      await page.goto(`/session?worldId=${exploreWorldId}&mode=learn`);
      await expect(page).toHaveURL(/sessionId=ses_/, { timeout: 60_000 });
      await expect(page.getByTestId("label-ai-made")).toBeVisible({ timeout: 60_000 });
      await tapGeneratedItem(page, new URL(page.url()).searchParams.get("sessionId")!);

      // Teacher: "New" chip, school concept states, no sign of the explore world.
      await test.step('Teacher: "New" chip, school concept states, no sign of the explore world.', async () => {});
      await teacher.page.reload();
      await expect(teacher.page.getByTestId(`teacher-new-${studentId}`)).toBeVisible();
      await teacher.page.getByTestId(`teacher-student-${studentId}`).click();
      await expect(teacher.page).toHaveURL(new RegExp(`/students/${studentId}`));
      await expect(
        teacher.page.locator("[data-testid^='teacher-skill-MATH-']").first(),
      ).toBeVisible();
      const detailText = (await teacher.page.locator("main").innerText()).toLowerCase();
      expect(detailText).not.toContain("volcan");
      expect(detailText).not.toContain(exploreWorldId.toLowerCase());
      expect(detailText).not.toContain(exploreWorld!.courseId.toLowerCase());
      await axe(teacher.page, "teacher student detail");
      await teacher.page.goto(`/teacher/cohorts/${CLASS_ID}`);
      expect((await teacher.page.locator("main").innerText()).toLowerCase()).not.toContain(
        "volcan",
      );

      // The learner leaves from Profile; the teacher no longer lists them; nothing is lost.
      await test.step("The learner leaves from Profile; the teacher no longer lists them; nothing is lost.", async () => {});
      const before = await learnerSnapshot(studentId);
      expect(before.worlds.length).toBe(2);
      expect(before.sparks.length).toBeGreaterThan(0);
      await page.goto("/profile");
      await page.getByTestId("profile-leave-class").click();
      await page.getByTestId("profile-leave-confirm-button").click();
      await expect(page.getByTestId("profile-join-class")).toBeVisible();
      await teacher.page.reload();
      await expect(teacher.page.getByTestId(`teacher-student-${studentId}`)).toHaveCount(0);
      expect(await learnerSnapshot(studentId)).toEqual(before);
      await page.goto("/worlds");
      await expect(page.getByTestId(`world-card-${exploreWorldId}`)).toBeVisible();

      // Rotate: the old link no longer finds the class; a PIN card still works.
      await test.step("Rotate: the old link no longer finds the class; a PIN card still works.", async () => {});
      await teacher.page.getByTestId("invite-rotate").click();
      await expect(teacher.page.getByTestId("invite-rotate-confirm")).toContainText(
        "Printed PIN cards are not affected.",
      );
      await teacher.page.getByTestId("invite-rotate-confirm-button").click();
      await expect(teacher.page.getByTestId("invite-code")).not.toHaveText(code);
      const newCode = (await teacher.page.getByTestId("invite-code").textContent())!.trim();
      await page.goto(`/join/${code}`);
      await expect(page.getByTestId("class-code-message")).toHaveText(NOT_FOUND);
      await axe(page, "/join with a rotated code");

      const pinCtx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        extraHTTPHeaders: ownAddressHeaders(),
      });
      const pinPage = await pinCtx.newPage();
      await pinPage.goto("/login?tab=class");
      await pinPage.fill("#joinCode", CLASS_JOIN_CODE);
      await pinPage.fill("#username", PIN_USERNAME);
      await pinPage.fill("#pin", PIN);
      await pinPage.click("button[type='submit']");
      await expect(pinPage).toHaveURL(/\/home/, { timeout: 60_000 });
      await pinCtx.close();

      // Rejoin with the new link; the teacher removes them; Home says so once.
      await test.step("Rejoin with the new link; the teacher removes them; Home says so once.", async () => {});
      await page.goto(`/join/${newCode}`);
      await page.getByTestId("class-join-button").click();
      await expect(page).toHaveURL(/\/home/);
      await teacher.page.reload();
      const row = teacher.page.getByTestId(`teacher-row-${studentId}`);
      await row.getByTestId("remove-student").click();
      await row.getByTestId("remove-student-confirm-button").click();
      await expect(teacher.page.getByTestId(`teacher-student-${studentId}`)).toHaveCount(0);
      const active = await db
        .select()
        .from(classMemberships)
        .where(and(eq(classMemberships.studentId, studentId), isNull(classMemberships.endedAt)));
      expect(active).toHaveLength(0);

      await page.goto("/home");
      await expect(page.getByTestId("class-removed-notice")).toContainText(
        "Your worlds and progress are all still here.",
      );
      await axe(page, "/home removal notice (Google learner)");
      expect(await learnerSnapshot(studentId)).toEqual(before);

      // Leave joining on for the other viewport, with a fresh state.
      await test.step("Leave joining on for the other viewport, with a fresh state.", async () => {});
      await teacher.page.getByTestId("invite-switch").click();
      await expect(teacher.page.getByTestId("invite-switch")).not.toBeChecked();
      await teacher.ctx.close();
      await learnerCtx.close();
    });
  }
});
