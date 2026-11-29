import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  consentRecords,
  eq,
  events,
  getDb,
  inArray,
  learningSessions,
  studentState,
  users,
  worlds,
} from "@gaps/db";

const createdEmails: string[] = [];

async function assertNoSeriousOrCriticalAxe(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  const summary = severe
    .map(
      (v) =>
        `[${v.impact}] ${v.id}: ${v.help}\n` +
        v.nodes.map((n) => `  - target=${JSON.stringify(n.target)} html=${n.html}`).join("\n"),
    )
    .join("\n");
  expect(severe, `Axe serious/critical violations on ${contextLabel}:\n${summary}`).toEqual([]);
}

async function signupNewEmailLearner(
  page: Page,
  opts: { name: string; birthYear: number },
): Promise<string> {
  const email = `e2e.welcome.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.test`;
  createdEmails.push(email);

  await page.goto("/signup");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await page.selectOption("#birthDay", "15");
  await page.selectOption("#birthMonth", "6");
  await page.selectOption("#birthYear", String(opts.birthYear));
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator("#agree").check();
  await page.fill("#displayName", opts.name);
  await page.fill("#email", email);
  await page.fill("#password", "password-1234");
  await page.locator("form button[type='submit']").click();
  await expect(page).toHaveURL(/\/welcome/);
  return email;
}

test.describe("First-run onboarding (/welcome) with AI disabled", () => {
  test.afterAll(async () => {
    if (createdEmails.length === 0) return;
    const db = getDb();
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.email, createdEmails));
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return;
    await db.delete(events).where(inArray(events.studentId, ids));
    await db.delete(learningSessions).where(inArray(learningSessions.studentId, ids));
    await db.delete(worlds).where(inArray(worlds.studentId, ids));
    await db.delete(consentRecords).where(inArray(consentRecords.studentId, ids));
    await db.delete(studentState).where(inArray(studentState.studentId, ids));
    for (const id of ids) {
      await db.delete(users).where(eq(users.id, id));
    }
  });

  test("seeded class student skips /welcome and goes straight to /home", async ({ page }, info) => {
    const isDesktop = info.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    const loginRes = await page.request.post("/api/v1/auth/student-login", {
      data: { joinCode: "DEMO7A", username: "asha", pin: "111111" },
    });
    expect(loginRes.status()).toBe(200);

    await page.goto("/home");
    await expect(page).toHaveURL(/\/home/);
    await expect(page.locator("main")).toBeVisible();

    // Visiting /welcome directly when already onboarded redirects back to /home
    await page.goto("/welcome");
    await expect(page).toHaveURL(/\/home/);
    await expect(page.locator("main")).toBeVisible();
  });

  test("new email learner redirects to /welcome except /profile, picks level + authored starter, and opens lesson", async ({
    page,
  }, info) => {
    const isDesktop = info.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    const nowYear = new Date().getFullYear();
    await signupNewEmailLearner(page, { name: "Riya", birthYear: nowYear - 15 });

    // Student routes redirect back to /welcome until onboarded
    await page.goto("/home");
    await expect(page).toHaveURL(/\/welcome/);
    await page.goto("/learn");
    await expect(page).toHaveURL(/\/welcome/);

    // /profile remains accessible for sign-out and AI settings even before onboarding
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByTestId("profile-sign-out-btn")).toBeVisible();

    // Return to /welcome -> Step 1 level -> Step 2 authored starter chips
    await page.goto("/welcome");
    await expect(page.getByTestId("welcome-step-level")).toBeVisible();
    await expect(page.getByRole("heading", { name: "What are you learning at?" })).toBeVisible();
    await assertNoSeriousOrCriticalAxe(page, "Welcome Step 1 (level)");

    await page.getByTestId("welcome-level-option-8").click();
    await page.getByTestId("welcome-level-continue").click();

    await expect(page.getByTestId("welcome-step-topic")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "What do you want to learn first?" }),
    ).toBeVisible();
    await expect(page.getByTestId("welcome-topic-input")).toHaveCount(0);
    await expect(page.getByTestId("welcome-step-ai")).toHaveCount(0);
    await assertNoSeriousOrCriticalAxe(page, "Welcome Step 2 (authored suggestions)");

    await page.getByTestId("welcome-suggestion-SCI-ELECTRICITY").click();
    await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
    await expect(page).toHaveURL(/sessionId=ses_/);

    // Once onboarded, /home works cleanly without redirecting back to /welcome
    await page.goto("/home");
    await expect(page).toHaveURL(/\/home/);
  });

  test("new email learner can skip onboarding straight to /home", async ({ page }, info) => {
    const isDesktop = info.project.name === "Desktop Chrome";
    await page.setViewportSize(
      isDesktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    );

    const nowYear = new Date().getFullYear();
    await signupNewEmailLearner(page, { name: "Arav", birthYear: nowYear - 22 });

    await expect(page.getByTestId("welcome-skip")).toBeVisible();
    await page.getByTestId("welcome-skip").click();
    await expect(page).toHaveURL(/\/home/);

    await page.reload();
    await expect(page).toHaveURL(/\/home/);
  });
});
