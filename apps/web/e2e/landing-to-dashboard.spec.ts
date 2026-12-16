import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SCREENS_DIR = path.resolve(process.cwd(), "../../docs/screens/qa2");

async function answerCurrentItem(page: Page) {
  const moveBottomBtn = page.getByRole("button", { name: "Move to bottom box" });
  if (await moveBottomBtn.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "1", exact: true }).click();
    await moveBottomBtn.click();
    await page.getByRole("button", { name: "2", exact: true }).click();
  } else {
    const input = page
      .locator("input[type='text'], input[inputmode='decimal'], input[inputmode='numeric']")
      .first();
    if (await input.isVisible().catch(() => false)) {
      await input.fill("1/2");
    } else {
      const option = page.locator("button[role='radio'], [data-testid^='choice-']").first();
      if (await option.isVisible().catch(() => false)) {
        await option.click();
      }
    }
  }
  const checkBtn = page.getByRole("button", { name: "Check", exact: true });
  await expect(checkBtn).toBeVisible();
  await checkBtn.click();
  await page.waitForTimeout(400);
}

test.describe("QA-2 open front door: landing -> sign-up -> welcome -> session -> dashboard", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("14yo email sign-up picks 2 worlds, answers first item, and lands on populated dashboard", async ({
    page,
  }) => {
    mkdirSync(SCREENS_DIR, { recursive: true });
    const email = `qa2.teen14.${Date.now()}@example.test`;

    // 1. Signed-out / shows the landing
    await page.goto("/");
    await expect(page.getByTestId("landing-start-btn")).toBeVisible();
    await expect(page.getByTestId("landing-signin-btn")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "01-landing.png") });

    // 2. "Start learning" -> /signup
    await page.getByTestId("landing-start-btn").click();
    await expect(page).toHaveURL(/\/signup/);

    // Birth date for 14-year-old
    await page.locator("#birthDay").selectOption("15");
    await page.locator("#birthMonth").selectOption("6");
    await page.locator("#birthYear").selectOption("2012");
    await page.getByRole("button", { name: /continue/i }).click();

    // Privacy, terms, and parent acknowledgment
    await expect(page.locator("#displayName")).toBeVisible();
    await expect(page.locator('a[href="/privacy"]').first()).toBeVisible();
    await expect(page.locator('a[href="/terms"]').first()).toBeVisible();
    await page.locator("#displayName").fill("Meera QA2");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("Qa2LaunchPass!");
    await page.locator("#agree").check();
    await page.locator("#parentAck").check();
    await page.getByRole("button", { name: /create account/i }).click();

    // 3. /welcome: level Class 6
    await page.waitForURL(/\/welcome/);
    await expect(page.getByTestId("welcome-step-level")).toBeVisible();
    await page.getByRole("button", { name: "Class 6" }).click();
    await page.getByTestId("welcome-level-continue").click();

    // 4. Pick 2 worlds
    await expect(page.getByTestId("welcome-step-topic")).toBeVisible();
    await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
    await page.getByTestId("welcome-suggestion-SCI-ELECTRICITY").click();
    await page.screenshot({ path: path.join(SCREENS_DIR, "02-welcome-worlds.png") });
    await page.getByTestId("welcome-start-learning").click();

    // 5. First item -> answer
    await page.waitForURL(/\/session/);
    await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: path.join(SCREENS_DIR, "03-first-item.png") });
    await answerCurrentItem(page);

    // 6. Back to /home dashboard
    await page.goto("/home");
    await expect(page.getByTestId("home-continue-card")).toBeVisible();
    await expect(page.getByTestId("week-rhythm-strip")).toBeVisible();
    await expect(page.getByTestId("home-streak-time")).toBeVisible();
    await expect(page.getByTestId("home-reviews-due")).toBeVisible();
    await expect(page.getByTestId("home-worlds-grid")).toContainText("Fractions");
    await expect(page.getByTestId("home-worlds-grid")).toContainText("Electricity & Circuits");
    await page.screenshot({ path: path.join(SCREENS_DIR, "04-dashboard.png") });
  });

  test("11yo email sign-up sees no AI opt-in anywhere across welcome and dashboard", async ({
    page,
  }) => {
    mkdirSync(SCREENS_DIR, { recursive: true });
    const email = `qa2.kid11.${Date.now()}@example.test`;

    await page.goto("/");
    await page.getByTestId("landing-start-btn").click();
    await expect(page).toHaveURL(/\/signup/);

    // Birth date for 11-year-old
    await page.locator("#birthDay").selectOption("10");
    await page.locator("#birthMonth").selectOption("4");
    await page.locator("#birthYear").selectOption("2015");
    await page.getByRole("button", { name: /continue/i }).click();

    await expect(page.locator("#displayName")).toBeVisible();
    await page.locator("#displayName").fill("Asha Eleven");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("Qa2Under13Pass!");
    await page.locator("#agree").check();
    await page.locator("#parentAck").check();
    await page.getByRole("button", { name: /create account/i }).click();

    await page.waitForURL(/\/welcome/);
    await page.getByRole("button", { name: "Class 6" }).click();
    await page.getByTestId("welcome-level-continue").click();

    await expect(page.getByTestId("welcome-step-topic")).toBeVisible();
    await expect(page.getByTestId("welcome-open-ai-step")).toHaveCount(0);
    await expect(page.getByTestId("welcome-step-ai")).toHaveCount(0);
    await expect(page.getByTestId("welcome-topic-input")).toHaveCount(0);

    await page.getByTestId("welcome-suggestion-MATH-FRACTIONS").click();
    await page.getByTestId("welcome-start-learning").click();

    await page.waitForURL(/\/session/);
    await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 15000 });
    await answerCurrentItem(page);

    await page.goto("/home");
    await expect(page.getByTestId("home-continue-card")).toBeVisible();
    await expect(page.getByTestId("home-topic-form")).toHaveCount(0);
    await expect(page.getByTestId("home-ai-notice-v2")).toHaveCount(0);
    await expect(page.getByTestId("home-worlds-grid")).toContainText("Fractions");
    await page.screenshot({ path: path.join(SCREENS_DIR, "05-under13-dashboard.png") });
  });
});
