import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { eq, getDb, signupInvites, users } from "@gaps/db";
import { createInviteBatch } from "../server/admin/invites";
import type { Principal } from "../server/auth/session";

const SCREENS_DIR = path.resolve(process.cwd(), "../../docs/screens/individual-pilot");

const STAFF_PRINCIPAL: Principal = {
  userId: "usr_01J00000000000000000000002",
  role: "staff_admin",
  displayName: "Staff Admin",
  username: null,
  email: "admin@demo.gaps",
  orgId: "org_01J00000000000000000000001",
  cohortId: null,
  cohortName: null,
  status: "active",
  consents: [],
};

test.describe("Individual pilot (13+) invite-to-first-item journey", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("invite link -> 14yo sign-up -> Class 8 -> start Maths chapter -> first item -> Home quest", async ({
    page,
    baseURL,
  }) => {
    mkdirSync(SCREENS_DIR, { recursive: true });
    const db = getDb();
    const label = `e2e-pilot-${Date.now()}`;
    const email = `pilot-e2e-${Date.now()}@example.test`;
    const origin = baseURL ?? "http://127.0.0.1:3100";

    const batch = await createInviteBatch(
      STAFF_PRINCIPAL,
      { label, count: 1, expiresInDays: 30 },
      origin,
      db,
    );
    const inviteLink = batch.links[0]!.url;

    try {
      // 1. Open invite link
      await page.goto(inviteLink);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.screenshot({ path: path.join(SCREENS_DIR, "01-invite-signup-birth.png") });

      // 2. Enter 14-year-old birth date (2012-05-10)
      await page.locator("#birthDay").selectOption("10");
      await page.locator("#birthMonth").selectOption("5");
      await page.locator("#birthYear").selectOption("2012");
      await page.getByRole("button", { name: /continue/i }).click();

      // 3. Complete details (invite code already prefilled from URL)
      await expect(page.locator("#displayName")).toBeVisible();
      await page.locator("#displayName").fill("Meera Pilot");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill("PilotPass2026!");
      await page.locator('input[type="checkbox"]').first().check();
      const parentAck = page.locator("#parentAck");
      if (await parentAck.isVisible().catch(() => false)) {
        await parentAck.check();
      }
      await page.getByRole("button", { name: /create account/i }).click();

      // 4. First run (/welcome): pick Class 8
      await page.waitForURL(/\/welcome/);
      await expect(page.getByTestId("welcome-step-level")).toBeVisible();
      await page.getByRole("button", { name: "Class 8" }).click();
      await page.screenshot({ path: path.join(SCREENS_DIR, "02-welcome-level.png") });
      await page.getByTestId("welcome-level-continue").click();

      // 5. Pick Maths chapter (Fractions) from suggestions
      await expect(page.getByTestId("welcome-step-topic")).toBeVisible();
      await page.screenshot({ path: path.join(SCREENS_DIR, "03-welcome-suggestions.png") });
      await page
        .getByRole("button", { name: /fractions/i })
        .first()
        .click();
      await page.getByTestId("welcome-start-learning").click();

      // 6. Straight into first item (/session)
      await page.waitForURL(/\/session/);
      await expect(page.getByTestId("session-exit-btn")).toBeVisible({ timeout: 15000 });
      await page.screenshot({ path: path.join(SCREENS_DIR, "04-first-item.png") });

      // Submit an answer on the first item (supports fraction keypad, text input, or choice)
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
      const checkBtn = page.getByRole("button", { name: /check/i }).first();
      if (await checkBtn.isEnabled().catch(() => false)) {
        await checkBtn.click();
        await page.waitForTimeout(400);
      }

      // 7. Go to Home: world + Today's quest visible
      await page.goto("/home");
      await expect(page.getByTestId("home-worlds-grid")).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId("home-quest-card")).toBeVisible();
      await expect(page.getByText(/fractions/i).first()).toBeVisible();
      await page.screenshot({ path: path.join(SCREENS_DIR, "05-home-world-and-quest.png") });
    } finally {
      await db.delete(users).where(eq(users.email, email));
      await db.delete(signupInvites).where(eq(signupInvites.label, label));
    }
  });
});
