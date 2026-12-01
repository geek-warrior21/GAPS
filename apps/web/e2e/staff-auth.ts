import { expect, type Page } from "@playwright/test";
import { DEMO_ADMIN_TOTP_SECRET, eq, getDb, totpCodeForStep, totpStepAt, users } from "@gaps/db";

export const DEMO_TEACHER = { email: "teacher@demo.gaps", password: "TeacherDemo2026!" } as const;
export const DEMO_ADMIN = { email: "admin@demo.gaps", password: "AdminDemo2026!" } as const;

/**
 * The demo staff admin's current TOTP code. An accepted code cannot be used twice, so the
 * account's last-used step is cleared first: each test signs in from a clean state.
 */
export async function demoAdminTotp(): Promise<string> {
  await getDb().update(users).set({ totpLastStep: null }).where(eq(users.email, DEMO_ADMIN.email));
  return totpCodeForStep(DEMO_ADMIN_TOTP_SECRET, totpStepAt(Date.now()));
}

/** Signs a teacher or staff admin in through the /staff-login form and waits for the landing page. */
export async function signInStaffViaUi(
  page: Page,
  creds: { readonly email: string; readonly password: string },
  code?: string,
): Promise<void> {
  await page.goto("/staff-login");
  await page.locator("#staff-email").fill(creds.email);
  await page.locator("#staff-password").fill(creds.password);
  if (code) await page.locator("#staff-code").fill(code);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/staff-login/);
}
