import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  and,
  classMemberships,
  cohorts,
  consentRecords,
  eq,
  events,
  getDb,
  inArray,
  isNull,
  studentState,
  users,
} from "@gaps/db";
import { createAuthSession } from "../server/auth/session";

// Staff sign-in itself is covered by staff-signin.spec.ts; these tests sign staff in with a
// session cookie so they do not spend the shared server's staff-login allowance.
const DEMO_TEACHER_ID = "usr_01J00000000000000000000001";
const DEMO_ADMIN_ID = "usr_01J00000000000000000000002";

async function signInWithCookie(page: Page, userId: string) {
  const { token } = await createAuthSession(userId, "personal", getDb());
  await page
    .context()
    .addCookies([{ name: "gaps_session", value: token, url: test.info().project.use.baseURL! }]);
}

/**
 * Class join (Part 2): a learner who signed up with email joins a class from a teacher's link,
 * from Profile, and sees the one-time notice after being removed. Production build, no AI.
 */

const ORG_ID = "org_01J00000000000000000000001";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const NOT_FOUND = "We couldn't find a class with that code. Check it with your teacher.";
const NOTICE =
  "Your teacher will see how you're doing in school subjects like the ones your class learns. They won't see the topics you explore on your own. You can leave the class anytime in Profile.";

const createdEmails: string[] = [];
const cohortIds: string[] = [];

function randomCode(): string {
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

async function makeClass(): Promise<{ id: string; code: string; name: string }> {
  const suffix = `${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e4)}`;
  const id = `coh_E2EJOIN${suffix}`.slice(0, 30);
  const name = `Join 9 ${suffix.slice(-4)}`;
  for (;;) {
    const code = randomCode();
    try {
      await getDb()
        .insert(cohorts)
        .values({
          id,
          orgId: ORG_ID,
          name,
          grade: 9,
          joinCode: `J${suffix}`.slice(0, 12),
          inviteCode: code,
          selfJoinEnabled: true,
        });
      cohortIds.push(id);
      return { id, code, name };
    } catch (err) {
      if (!String(err).includes("cohorts_invite_code_idx")) throw err;
    }
  }
}

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    severe,
    `Axe serious/critical on ${label}:\n${severe.map((v) => `${v.id}: ${v.help}`).join("\n")}`,
  ).toEqual([]);
}

async function expectTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, "target visible").not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
}

async function signUpWithEmail(page: Page, name: string): Promise<string> {
  const email = `e2e.classjoin.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
  createdEmails.push(email);
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await page.selectOption("#birthDay", "10");
  await page.selectOption("#birthMonth", "8");
  await page.selectOption("#birthYear", String(new Date().getFullYear() - 20));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator("#agree").check();
  await page.fill("#displayName", name);
  await page.fill("#email", email);
  await page.fill("#password", "password-1234");
  await page.locator("form button[type='submit']").click();
  return email;
}

async function userIdFor(email: string): Promise<string> {
  const [row] = await getDb().select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!row) throw new Error("learner missing");
  return row.id;
}

test.afterAll(async () => {
  const db = getDb();
  if (createdEmails.length > 0) {
    const ids = (
      await db.select({ id: users.id }).from(users).where(inArray(users.email, createdEmails))
    ).map((r) => r.id);
    if (ids.length > 0) {
      await db.delete(events).where(inArray(events.studentId, ids));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, ids));
      await db.delete(studentState).where(inArray(studentState.studentId, ids));
      for (const id of ids) await db.delete(users).where(eq(users.id, id));
    }
  }
  if (cohortIds.length > 0) await db.delete(cohorts).where(inArray(cohorts.id, cohortIds));
});

test.describe("Class join: link, sign-up, first run and Profile (email learner)", () => {
  test("a /join link survives sign-up, joins only on the tap, and preselects the class grade", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const klass = await makeClass();

    await page.goto(`/join/${klass.code.toLowerCase()}`);
    await expect(page.getByTestId("join-signed-out")).toBeVisible();
    await axe(page, "/join signed out");
    await expectTarget(page.getByTestId("join-sign-up"));
    await page.getByTestId("join-sign-up").click();

    await expect(page).toHaveURL(/\/signup/);
    await expect(page.getByTestId("signup-class-code-input")).toHaveValue(klass.code);
    const email = await signUpWithEmail(page, "Asha Join");

    // /welcome sends the learner to the confirm card; nothing is joined yet.
    await expect(page).toHaveURL(new RegExp(`/join/${klass.code}`));
    const card = page.getByTestId("class-confirm-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("class-confirm-name")).toHaveText(klass.name);
    await expect(page.getByTestId("class-join-notice")).toHaveText(NOTICE);
    const learnerId = await userIdFor(email);
    const before = await getDb()
      .select()
      .from(classMemberships)
      .where(eq(classMemberships.studentId, learnerId));
    expect(before).toHaveLength(0);
    await axe(page, "class confirm card");
    await expectTarget(page.getByTestId("class-join-button"));
    await expectTarget(page.getByTestId("class-not-now"));

    await page.getByTestId("class-join-button").click();
    await expect(page).toHaveURL(/\/welcome/);
    await expect(page.getByTestId("welcome-level-option-9")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("welcome-have-class-code")).toHaveCount(0);
    await axe(page, "/welcome after joining");

    const active = await getDb()
      .select()
      .from(classMemberships)
      .where(and(eq(classMemberships.studentId, learnerId), isNull(classMemberships.endedAt)));
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({ cohortId: klass.id, source: "self_join" });
  });

  test("first run offers a class code; Profile joins, leaves and rejoins; Home tells a removed learner once", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const klass = await makeClass();

    await page.goto("/signup");
    await expect(page.getByTestId("signup-class-code-link")).toBeVisible();
    await expectTarget(page.getByTestId("signup-class-code-link"));
    const email = await signUpWithEmail(page, "Ravi Join");
    await expect(page).toHaveURL(/\/welcome/);
    const learnerId = await userIdFor(email);

    // Optional first-run step: an unknown code gets the calm not-found copy; "Not now" goes back.
    await page.getByTestId("welcome-have-class-code").click();
    await expect(page.getByTestId("class-code-entry")).toBeVisible();
    await page.getByTestId("class-code-input").fill("zz zz9z");
    await expect(page.getByTestId("class-code-input")).toHaveValue("ZZZZ9Z");
    await page.getByTestId("class-code-find").click();
    await expect(page.getByTestId("class-code-message")).toHaveText(NOT_FOUND);
    await axe(page, "/welcome class step");
    await expectTarget(page.getByTestId("class-code-find"));
    await page.getByTestId("class-not-now").click();
    await expect(page.getByTestId("welcome-step-level")).toBeVisible();
    await page.getByTestId("welcome-skip").click();
    await expect(page).toHaveURL(/\/home/);

    // Profile: join with the code.
    await page.goto("/profile");
    const classCard = page.getByTestId("profile-class-card");
    await expect(classCard).toBeVisible();
    await page.getByTestId("profile-join-class").click();
    await page.getByTestId("class-code-input").fill(klass.code);
    await page.getByTestId("class-code-find").click();
    await expect(page.getByTestId("class-confirm-name")).toHaveText(klass.name);
    await page.getByTestId("class-join-button").click();
    await expect(page.getByTestId("profile-class-name")).toHaveText(klass.name);
    await axe(page, "/profile in a class");

    // Leave, with the confirm.
    await page.getByTestId("profile-leave-class").click();
    await expect(page.getByTestId("profile-leave-confirm")).toContainText(
      "Your progress stays with you",
    );
    await axe(page, "/profile leave confirm");
    await expectTarget(page.getByTestId("profile-leave-confirm-button"));
    await page.getByTestId("profile-leave-confirm-button").click();
    await expect(page.getByTestId("profile-join-class")).toBeVisible();
    await expect(page.getByTestId("profile-class-name")).toHaveCount(0);

    // Rejoin, then the class removes them (as the membership service does).
    await page.getByTestId("profile-join-class").click();
    await page.getByTestId("class-code-input").fill(klass.code);
    await page.getByTestId("class-code-find").click();
    await page.getByTestId("class-join-button").click();
    await expect(page.getByTestId("profile-class-name")).toHaveText(klass.name);

    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .update(classMemberships)
        .set({ endedAt: new Date(), endReason: "removed" })
        .where(and(eq(classMemberships.studentId, learnerId), isNull(classMemberships.endedAt)));
      await tx.update(users).set({ cohortId: null }).where(eq(users.id, learnerId));
    });

    await page.goto("/home");
    const notice = page.getByTestId("class-removed-notice");
    await expect(notice).toHaveText(
      new RegExp(
        `You're no longer in ${klass.name}\\. Your worlds and progress are all still here\\.`,
      ),
    );
    await axe(page, "/home removal notice");
    await page.reload();
    await expect(
      page.getByTestId("home-continue-card").or(page.getByTestId("home-empty-shelf")),
    ).toBeVisible();
    await expect(page.getByTestId("class-removed-notice")).toHaveCount(0);
  });

  test("the link tells a PIN-card student and a teacher it is for learners who signed up themselves", async ({
    page,
  }) => {
    const klass = await makeClass();

    await page.goto("/login?tab=class");
    await page.fill("#joinCode", "DEMO7A");
    await page.fill("#username", "aarav");
    await page.fill("#pin", "121212");
    await page.click("button[type='submit']");
    await expect(page).toHaveURL(/\/home/);
    await page.goto(`/join/${klass.code}`);
    await expect(page.getByTestId("join-not-for-you")).toContainText(
      "This link is for learners who signed up themselves.",
    );
    await expect(page.getByTestId("class-join-button")).toHaveCount(0);
    await axe(page, "/join for a PIN-card student");
    await page.context().clearCookies();

    await signInWithCookie(page, DEMO_TEACHER_ID);
    await page.goto(`/join/${klass.code}`);
    await expect(page.getByTestId("join-not-for-you")).toContainText(
      "This link is for learners who signed up themselves.",
    );
  });

  test("Pilot Console > Classes: staff manage the invite code and remove a provisioned student", async ({
    page,
  }) => {
    test.setTimeout(90000);
    const klass = await makeClass();
    const db = getDb();
    const email = `e2e.classjoin.pin.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.test`;
    createdEmails.push(email);
    const studentId = `stu_E2EPIN${Date.now().toString(36).toUpperCase()}`.slice(0, 30);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: ORG_ID,
      cohortId: klass.id,
      displayName: "Pin Card Learner",
      username: `pin${Date.now().toString(36)}`,
      email,
      pinHash: "not-used",
      status: "active",
    });
    await db.insert(classMemberships).values({
      id: `cmb_${Date.now().toString(36).toUpperCase().padEnd(26, "0")}`.slice(0, 30),
      studentId,
      cohortId: klass.id,
      source: "provisioned",
    });

    await signInWithCookie(page, DEMO_ADMIN_ID);
    await page.goto("/console/classes");
    const row = page.getByTestId(`console-class-${klass.id}`);
    await expect(row).toBeVisible();
    await row.getByRole("button").click();
    const detail = page.getByTestId("console-class-detail");
    await expect(detail.getByTestId("invite-code")).toHaveText(klass.code);
    await axe(page, "/console/classes");

    await detail.getByTestId("invite-rotate").click();
    await expect(detail.getByTestId("invite-rotate-confirm")).toContainText(
      "Printed PIN cards are not affected.",
    );
    await expectTarget(detail.getByTestId("invite-rotate-confirm-button"));
    await detail.getByTestId("invite-rotate-confirm-button").click();
    await expect(detail.getByTestId("invite-code")).not.toHaveText(klass.code);

    const member = detail.getByTestId(`console-member-${studentId}`);
    await member.getByTestId("remove-student").click();
    await member.getByTestId("remove-student-confirm-button").click();
    await expect(detail.getByTestId(`console-member-${studentId}`)).toHaveCount(0);
    const [ended] = await db
      .select()
      .from(classMemberships)
      .where(eq(classMemberships.studentId, studentId));
    expect(ended).toMatchObject({ endReason: "removed" });
    expect(ended!.endedAt).not.toBeNull();
  });
});
