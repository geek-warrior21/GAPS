import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  consentRecords,
  decisionTraces,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  inArray,
  learningSessions,
  studentState,
  users,
  worlds,
} from "@gaps/db";

const STAFF_ID = "usr_01J00000000000000000000002";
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

async function signupLearnerViaUi(
  page: Page,
  opts: { name: string; birthYear: number },
): Promise<string> {
  const email = `e2e.ai.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.test`;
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

test.describe("First-run AI opt-in, topic gate, and Profile toggle (dev mock AI)", () => {
  let prevIndividualAi: unknown;

  test.beforeAll(async () => {
    const db = getDb();
    const [existing] = await db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, "individual_ai_enabled"))
      .limit(1);
    prevIndividualAi = existing?.value;

    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
  });

  test.afterAll(async () => {
    const db = getDb();
    if (prevIndividualAi !== undefined) {
      await db
        .update(featureFlags)
        .set({ value: prevIndividualAi, updatedBy: STAFF_ID })
        .where(eq(featureFlags.key, "individual_ai_enabled"));
    }

    if (createdEmails.length > 0) {
      const rows = await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.email, createdEmails));
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        await db.delete(flags).where(inArray(flags.studentId, ids));
        await db
          .delete(decisionTraces)
          .where(
            inArray(
              decisionTraces.sessionId,
              db
                .select({ id: learningSessions.id })
                .from(learningSessions)
                .where(inArray(learningSessions.studentId, ids)),
            ),
          );
        await db.delete(events).where(inArray(events.studentId, ids));
        await db.delete(learningSessions).where(inArray(learningSessions.studentId, ids));
        await db.delete(worlds).where(inArray(worlds.studentId, ids));
        await db.delete(consentRecords).where(inArray(consentRecords.studentId, ids));
        await db.delete(studentState).where(inArray(studentState.studentId, ids));
        for (const id of ids) {
          await db.delete(users).where(eq(users.id, id));
        }
      }
    }
  });

  test("15-year-old enables AI help on /welcome and starts an allowed custom topic", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const nowYear = new Date().getFullYear();
    await signupLearnerViaUi(page, { name: "Neha", birthYear: nowYear - 15 });

    // Step 1 -> Class 9
    await page.getByTestId("welcome-level-option-9").click();
    await page.getByTestId("welcome-level-continue").click();
    await expect(page.getByTestId("welcome-step-topic")).toBeVisible();

    // Open Step 3 ("Use AI help?")
    await page.getByTestId("welcome-open-ai-step").click();
    await expect(page.getByTestId("welcome-step-ai")).toBeVisible();
    await expect(page.getByText(/Your name, email, and birth date are never sent/i)).toBeVisible();
    await expect(page.getByText(/AI steps a day/i)).toBeVisible();
    await assertNoSeriousOrCriticalAxe(page, "Welcome Step 3 (AI help consent)");

    await page.getByTestId("welcome-ai-yes").click();
    await expect(page.getByTestId("welcome-topic-input")).toBeVisible();

    await page.getByTestId("welcome-topic-input").fill("Volcanoes");
    await page.getByTestId("welcome-topic-submit").click();
    await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
    await expect(page).toHaveURL(/sessionId=ses_/);
  });

  test("blocked topic shows gentle redirect + suggestions, and Profile toggles AI consent off/on", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const nowYear = new Date().getFullYear();
    await signupLearnerViaUi(page, { name: "Karan", birthYear: nowYear - 24 });

    await page.getByTestId("welcome-level-option-college").click();
    await page.getByTestId("welcome-level-continue").click();
    await page.getByTestId("welcome-open-ai-step").click();
    await page.getByTestId("welcome-ai-yes").click();

    await page.getByTestId("welcome-topic-input").fill("How to make weapons");
    await page.getByTestId("welcome-topic-submit").click();

    await expect(page.getByTestId("welcome-topic-message")).toContainText(
      "Let's pick a different topic.",
    );
    await expect(page.getByTestId("welcome-suggestion-pick-col-linear-alg")).toBeVisible();

    await page.getByTestId("welcome-suggestion-pick-col-linear-alg").click();
    await expect(page).toHaveURL(/\/session\?worldId=.*mode=learn/);
    await expect(page).toHaveURL(/sessionId=ses_/);

    // Go to /profile -> toggle AI help off and back on
    await page.goto("/profile");
    await expect(page.getByTestId("profile-ai-card")).toBeVisible();
    await expect(page.getByTestId("profile-ai-status")).toContainText("AI help is on");
    await assertNoSeriousOrCriticalAxe(page, "Profile with AI toggle");

    await page.getByTestId("profile-ai-toggle").click();
    await expect(page.getByTestId("profile-ai-status")).toContainText("AI help is off");
    await expect(page.getByTestId("profile-ai-toggle")).toContainText("Turn on AI help");

    await page.getByTestId("profile-ai-toggle").click();
    await expect(page.getByTestId("profile-ai-status")).toContainText("AI help is on");
    await expect(page.getByTestId("profile-ai-toggle")).toContainText("Turn off AI help");
  });
});
