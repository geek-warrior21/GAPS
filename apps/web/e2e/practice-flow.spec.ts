import { test, expect, type Page } from "@playwright/test";
import { eq, getDb, learningSessions, quests } from "@gaps/db";

const AARAV_ID = "stu_01J00000000000000000000003";

async function clearAaravSessionsAndQuest() {
  const db = getDb();
  await db.delete(quests).where(eq(quests.studentId, AARAV_ID));
  await db.delete(learningSessions).where(eq(learningSessions.studentId, AARAV_ID));
}

async function signInAsAarav(page: Page) {
  await page.goto("/login");
  await page.fill("#joinCode", "DEMO7A");
  await page.fill("#username", "aarav");
  await page.fill("#pin", "121212");
  await page.click("button[type='submit']");
  await expect(page).toHaveURL(/\/home/);
}

test.describe("Practice Flow Browser Regressions (R18, R19, R21)", () => {
  test.beforeEach(async () => {
    await clearAaravSessionsAndQuest();
  });

  test.afterAll(async () => {
    await clearAaravSessionsAndQuest();
  });

  test("R18: typing digits, slash, and Enter in AI Tutor input does not modify or submit AnswerPad", async ({
    page,
  }) => {
    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");

    const checkBtn = page.locator("button:has-text('Check Answer')");
    await expect(checkBtn).toBeVisible();
    await expect(checkBtn).toBeDisabled();

    let attemptRequests = 0;
    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      attemptRequests += 1;
      await route.continue();
    });

    // Open AI Tutor panel and type math characters + press Enter inside its input
    await page.getByTestId("toggle-tutor-btn").click();
    const tutorInput = page.getByTestId("tutor-input-field");
    await expect(tutorInput).toBeVisible();
    await tutorInput.click();
    await tutorInput.pressSequentially("1/2");
    await expect(tutorInput).toHaveValue("1/2");
    await page.keyboard.press("Enter");

    // Tutor thread should receive the message and respond
    const thread = page.getByTestId("tutor-conversation-thread");
    await expect(thread).toContainText("1/2");

    // AnswerPad MUST remain untouched (Check Answer still disabled, Clear absent, 0 attempts sent)
    await expect(checkBtn).toBeDisabled();
    await expect(page.locator("button:has-text('Clear')")).toHaveCount(0);
    expect(attemptRequests).toBe(0);
  });

  test("R19: retrying Check Answer after a network failure reuses the same clientAttemptId", async ({
    page,
  }) => {
    await signInAsAarav(page);
    await page.goto("/session?conceptId=MATH-FRAC-PART&mode=learn");

    const checkBtn = page.locator("button:has-text('Check Answer')");
    await expect(checkBtn).toBeVisible();

    const capturedAttemptIds: string[] = [];
    let abortedOnce = false;

    await page.route("**/api/v1/sessions/*/attempt", async (route) => {
      const body = route.request().postDataJSON() as { clientAttemptId?: string } | null;
      if (body?.clientAttemptId) {
        capturedAttemptIds.push(body.clientAttemptId);
      }
      if (!abortedOnce) {
        abortedOnce = true;
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    // Enter a fraction using the keypad ("1/2")
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "/", exact: true }).click();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect(checkBtn).toBeEnabled();

    // First attempt hits simulated network failure
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toBeVisible();
    expect(capturedAttemptIds).toHaveLength(1);

    // Retry clicking Check Answer -> must reuse exact same clientAttemptId
    await checkBtn.click();
    await expect(page.getByText(/Network error/i)).toHaveCount(0);
    await expect.poll(() => capturedAttemptIds.length).toBe(2);
    expect(capturedAttemptIds[1]).toBe(capturedAttemptIds[0]);
  });

  test("R21: Home Daily Quest button launches a quest session (mode=quest), not learn", async ({
    page,
  }) => {
    await signInAsAarav(page);

    const startQuestBtn = page.locator("button:has-text('Start Quest')");
    await expect(startQuestBtn).toBeVisible();
    await startQuestBtn.click();

    await expect(page).toHaveURL(/\/session\?mode=quest/);
    await expect(page.getByText(/quest session/i)).toBeVisible();
  });
});
