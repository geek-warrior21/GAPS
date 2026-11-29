import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOGIN_COPY, loginModeFromSearch, resolveLoginFeedback } from "./login-helpers";
import {
  SIGNUP_COPY,
  birthYearOptions,
  checkBirthDate,
  firstDetailsProblem,
  resolveGoogleSignupBanner,
  resolveSignupOutcome,
} from "./signup-helpers";

const today = { year: 2026, month: 11, day: 29 };

describe("sign-up helpers", () => {
  it("checks the birth date on the device: incomplete, impossible, future, under 18, adult", () => {
    expect(checkBirthDate("", "5", "2000", today)).toEqual({ kind: "incomplete" });
    expect(checkBirthDate("31", "4", "2000", today)).toEqual({ kind: "not_real" });
    expect(checkBirthDate("30", "11", "2026", today)).toEqual({ kind: "not_real" });
    expect(checkBirthDate("30", "11", "2008", today)).toEqual({ kind: "under_18" });
    expect(checkBirthDate("29", "11", "2008", today)).toEqual({
      kind: "adult",
      birth: { year: 2008, month: 11, day: 29 },
    });
  });

  it("offers 101 birth years, newest first", () => {
    const years = birthYearOptions(today);
    expect(years[0]).toBe(2026);
    expect(years.at(-1)).toBe(1926);
  });

  it("reports the first details problem in field order", () => {
    const ok = { displayName: "Riya", email: "r@ex.co", password: "12345678", agreeToTerms: true };
    expect(firstDetailsProblem(ok)).toBeNull();
    expect(firstDetailsProblem({ ...ok, displayName: "  " })).toBe(SIGNUP_COPY.nameMissing);
    expect(firstDetailsProblem({ ...ok, email: "r@ex" })).toBe(SIGNUP_COPY.emailInvalid);
    expect(firstDetailsProblem({ ...ok, password: "1234567" })).toBe(SIGNUP_COPY.passwordTooShort);
    expect(firstDetailsProblem({ ...ok, agreeToTerms: false })).toBe(SIGNUP_COPY.agreeMissing);
  });

  it("maps sign-up responses to the next step", () => {
    expect(resolveSignupOutcome(201)).toEqual({ kind: "created" });
    expect(resolveSignupOutcome(403, { code: "PARENT_CONSENT_REQUIRED" })).toEqual({
      kind: "under_18",
    });
    expect(resolveSignupOutcome(409, { code: "EMAIL_TAKEN" })).toEqual({
      kind: "message",
      message: SIGNUP_COPY.emailTakenMessage,
      offerSignIn: true,
    });
    expect(resolveSignupOutcome(429)).toMatchObject({ message: SIGNUP_COPY.rateLimitedMessage });
    expect(resolveSignupOutcome(400, { message: "Enter your name" })).toMatchObject({
      message: "Enter your name",
    });
    expect(resolveSignupOutcome(403, { code: "ORIGIN_NOT_ALLOWED" })).toMatchObject({
      message: SIGNUP_COPY.genericMessage,
    });
  });
});

describe("email sign-in helpers", () => {
  it("defaults to the email tab unless the address asks for the class code", () => {
    expect(loginModeFromSearch("")).toBe("email");
    expect(loginModeFromSearch("?tab=class")).toBe("class");
    expect(loginModeFromSearch("?tab=other")).toBe("email");
  });

  it("uses email-specific copy for mismatches and locks, and shared copy for rate limits", () => {
    expect(resolveLoginFeedback({ status: 401, mode: "email" }).message).toBe(
      LOGIN_COPY.emailWrongDetailsMessage,
    );
    expect(resolveLoginFeedback({ status: 423, mode: "email" }).message).toBe(
      LOGIN_COPY.emailLockedMessage,
    );
    expect(resolveLoginFeedback({ status: 429 })).toEqual({
      kind: "rate_limited",
      message: LOGIN_COPY.rateLimitedMessage,
    });
    expect(resolveGoogleSignupBanner("?google=no_account")).toBe(
      SIGNUP_COPY.googleNoAccountMessage,
    );
    expect(resolveGoogleSignupBanner("?google=other")).toBeNull();
  });

  it("keeps the sign-up sources free of raw hex colours and forbidden copy", () => {
    const files = [
      path.resolve(import.meta.dirname, "../../app/signup/page.tsx"),
      path.resolve(import.meta.dirname, "./GoogleSignInButton.tsx"),
      path.resolve(import.meta.dirname, "./signup-helpers.ts"),
    ];
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(/#[0-9a-fA-F]{3,8}\b/.test(content), `${filePath} contains raw hex`).toBe(false);
    }
    const copy = [...Object.values(SIGNUP_COPY), ...Object.values(LOGIN_COPY)].join(" ");
    expect(/\b(wrong|failed|incorrect)\b/i.test(copy)).toBe(false);
  });
});
