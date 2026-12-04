import { randomInt } from "node:crypto";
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

/**
 * A client address of its own for one test (class join follow-up F5). The production server
 * limits staff sign-in to 20 tries per address per 15 minutes (rate-limit.ts, kept as is), and
 * every Playwright request comes from 127.0.0.1, so specs used to share one allowance. Each test
 * now signs in from its own address in 198.18.0.0/15 (reserved for testing), the way separate
 * schools would; the server reads it from X-Forwarded-For, as it does behind Caddy.
 */
export function uniqueClientAddress(): string {
  return `198.${18 + randomInt(2)}.${randomInt(256)}.${1 + randomInt(254)}`;
}

/** Headers for an API sign-in request from a test's own address. */
export function ownAddressHeaders(): Record<string, string> {
  return { "x-forwarded-for": uniqueClientAddress() };
}

/**
 * Signs a teacher or staff admin in through the /staff-login form, from the test's own client
 * address, and waits for the landing page.
 */
export async function signInStaffViaUi(
  page: Page,
  creds: { readonly email: string; readonly password: string },
  code?: string,
): Promise<void> {
  await page.setExtraHTTPHeaders(ownAddressHeaders());
  await page.goto("/staff-login");
  await page.locator("#staff-email").fill(creds.email);
  await page.locator("#staff-password").fill(creds.password);
  if (code) await page.locator("#staff-code").fill(code);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/staff-login/);
}
