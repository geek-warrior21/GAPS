import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { getDb, hashPasswordSalted, inArray, users } from "@gaps/db";
import {
  DEMO_ADMIN,
  DEMO_TEACHER,
  demoAdminTotp,
  ownAddressHeaders,
  signInStaffViaUi,
} from "./staff-auth";

/**
 * I7 follow-up A4: teacher and staff sign-in through the /staff-login form (SPEC §11), on the
 * production build, desktop and mobile. Learner sign-in (/login) is unchanged.
 */
const GENERIC = "Email, password or code not recognised.";

async function expectNoSeriousAxe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id} ${v.nodes.map((n) => n.html.slice(0, 120)).join(" | ")}`),
    label,
  ).toEqual([]);
}

test.describe("Teacher and staff sign-in (A4)", () => {
  test("a teacher signs in with email and password and lands on their class overview", async ({
    page,
  }) => {
    await page.goto("/staff-login");
    await expectNoSeriousAxe(page, "/staff-login");
    await signInStaffViaUi(page, DEMO_TEACHER);
    await expect(page).toHaveURL(/\/teacher\/cohorts\/coh_/);
    await expect(page.getByTestId("teacher-review-queue")).toBeVisible();
  });

  test("a staff admin signs in with email, password and TOTP code and lands on the Pilot Console", async ({
    page,
  }) => {
    await signInStaffViaUi(page, DEMO_ADMIN, await demoAdminTotp());
    await expect(page).toHaveURL(/\/console$/);
    await expect(page.getByTestId("console-home")).toBeVisible();
    await expect(page.getByRole("link", { name: /Lesson plans/ })).toBeVisible();
    await expectNoSeriousAxe(page, "/console");
  });

  test("a wrong code and a student account both get the one generic answer", async ({ page }) => {
    // Staff admin with a wrong code, from this test's own address (F5).
    await page.setExtraHTTPHeaders(ownAddressHeaders());
    await page.goto("/staff-login");
    await page.locator("#staff-email").fill(DEMO_ADMIN.email);
    await page.locator("#staff-password").fill(DEMO_ADMIN.password);
    const right = await demoAdminTotp();
    await page.locator("#staff-code").fill(right === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByTestId("staff-login-error")).toHaveText(GENERIC);
    await expect(page).toHaveURL(/\/staff-login/);

    // A learner account (email + password) cannot use staff sign-in.
    const db = getDb();
    const id = `usr_0A4E2E${String(Date.now()).slice(-10)}${Math.floor(Math.random() * 1e9)}`.slice(
      0,
      30,
    );
    const email = `a4.e2e.student.${Date.now()}@example.test`;
    await db.insert(users).values({
      id,
      role: "student",
      displayName: "A4 Learner",
      email,
      passwordHash: await hashPasswordSalted("Learner-Pass-2026"),
      status: "active",
    });
    try {
      await page.goto("/staff-login");
      await page.locator("#staff-email").fill(email);
      await page.locator("#staff-password").fill("Learner-Pass-2026");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByTestId("staff-login-error")).toHaveText(GENERIC);
      await expect(page).toHaveURL(/\/staff-login/);
    } finally {
      await db.delete(users).where(inArray(users.id, [id]));
    }
  });

  test("a signed-in teacher cannot reach the Pilot Console", async ({ page }) => {
    await signInStaffViaUi(page, DEMO_TEACHER);
    const res = await page.goto("/console");
    expect(res?.status()).toBe(404);
    const api = await page.request.get("/api/v1/admin/plans");
    expect(api.status()).toBe(403);
  });
});
