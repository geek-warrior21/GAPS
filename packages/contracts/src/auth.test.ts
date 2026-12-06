import { describe, expect, it } from "vitest";
import {
  decideSignupAge,
  formatSignupConsentRef,
  fullYearsBetween,
  GoogleAuthResultSchema,
  GoogleStartRequestSchema,
  GoogleStartResponseSchema,
  GoogleStatusResponseSchema,
  isAdultOn,
  isMinorFromBirthMonthYear,
  isRealCalendarDate,
  LearnerLoginRequestSchema,
  SignupAgePolicySchema,
  SignupPolicyResponseSchema,
  SignupRequestSchema,
  todayInKolkata,
  LearnerLevelSchema,
  LEARNER_LEVEL_OPTIONS,
} from "./auth";
import { LEARNER_LEVELS, SIGNUP_AGE_POLICIES, readSignupAgePolicy } from "./age";

const validSignup = {
  displayName: "  Riya Sen ",
  email: "  Riya.Sen@Example.COM ",
  password: "long enough",
  birthYear: 1999,
  birthMonth: 4,
  birthDay: 12,
  agreeToTerms: true,
};

describe("sign-up contracts", () => {
  it("normalizes name and email and defaults the device kind", () => {
    const parsed = SignupRequestSchema.parse(validSignup);
    expect(parsed.displayName).toBe("Riya Sen");
    expect(parsed.email).toBe("riya.sen@example.com");
    expect(parsed.deviceKind).toBe("personal");
  });

  it("requires agreement, a real date and an 8+ character password", () => {
    expect(SignupRequestSchema.safeParse({ ...validSignup, agreeToTerms: false }).success).toBe(
      false,
    );
    expect(
      SignupRequestSchema.safeParse({ ...validSignup, birthMonth: 2, birthDay: 30 }).success,
    ).toBe(false);
    expect(SignupRequestSchema.safeParse({ ...validSignup, password: "short" }).success).toBe(
      false,
    );
    expect(SignupRequestSchema.safeParse({ ...validSignup, email: "not-an-email" }).success).toBe(
      false,
    );
  });

  it("login lowercases the email", () => {
    const parsed = LearnerLoginRequestSchema.parse({ email: "A@B.CO", password: "x" });
    expect(parsed.email).toBe("a@b.co");
  });
});

describe("age helpers", () => {
  it("recognizes real and impossible calendar dates, including leap days", () => {
    expect(isRealCalendarDate({ year: 2024, month: 2, day: 29 })).toBe(true);
    expect(isRealCalendarDate({ year: 2023, month: 2, day: 29 })).toBe(false);
    expect(isRealCalendarDate({ year: 2023, month: 4, day: 31 })).toBe(false);
    expect(isRealCalendarDate({ year: 2023, month: 13, day: 1 })).toBe(false);
  });

  it("counts a birthday only once it has arrived", () => {
    const birth = { year: 2008, month: 11, day: 29 };
    expect(fullYearsBetween(birth, { year: 2026, month: 11, day: 28 })).toBe(17);
    expect(fullYearsBetween(birth, { year: 2026, month: 11, day: 29 })).toBe(18);
    expect(isAdultOn(birth, { year: 2026, month: 11, day: 28 })).toBe(false);
    expect(isAdultOn(birth, { year: 2026, month: 11, day: 29 })).toBe(true);
  });

  it("treats a 29 February birthday as reached on 1 March in other years", () => {
    const birth = { year: 2008, month: 2, day: 29 };
    expect(isAdultOn(birth, { year: 2026, month: 2, day: 28 })).toBe(false);
    expect(isAdultOn(birth, { year: 2026, month: 3, day: 1 })).toBe(true);
  });

  it("reads today in India, which can differ from the UTC date", () => {
    // 20:00 UTC on 28 Nov is already 01:30 on 29 Nov in India.
    expect(todayInKolkata(new Date("2026-11-28T20:00:00Z"))).toEqual({
      year: 2026,
      month: 11,
      day: 29,
    });
  });
});

describe("signup age policy helpers", () => {
  const today = { year: 2026, month: 11, day: 29 };

  it("validates policy schemas and consent refs", () => {
    expect(SignupAgePolicySchema.parse("open")).toBe("open");
    expect(SignupAgePolicySchema.parse("adult_only")).toBe("adult_only");
    expect(SignupPolicyResponseSchema.parse({ policy: "open" })).toEqual({ policy: "open" });
    expect(formatSignupConsentRef("open")).toBe("signup-notice-v1+policy:open");
    expect(formatSignupConsentRef("adult_only")).toBe("signup-notice-v1+policy:adult_only");
  });

  it("allows minors and adults under open policy (including default undefined)", () => {
    expect(decideSignupAge({ birthYear: 2012, birthMonth: 5, birthDay: 14, today })).toEqual({
      allowed: true,
      isMinor: true,
    });
    expect(
      decideSignupAge({ birthYear: 2012, birthMonth: 5, birthDay: 14, today, policy: "open" }),
    ).toEqual({ allowed: true, isMinor: true });
    expect(
      decideSignupAge({ birthYear: 2000, birthMonth: 5, birthDay: 14, today, policy: "open" }),
    ).toEqual({ allowed: true, isMinor: false });
  });

  it("blocks minors under adult_only and preserves birthday boundary", () => {
    expect(
      decideSignupAge({
        birthYear: 2008,
        birthMonth: 11,
        birthDay: 29,
        today,
        policy: "adult_only",
      }),
    ).toEqual({ allowed: true, isMinor: false });
    expect(
      decideSignupAge({
        birthYear: 2008,
        birthMonth: 11,
        birthDay: 30,
        today,
        policy: "adult_only",
      }),
    ).toEqual({ allowed: false, code: "PARENT_CONSENT_REQUIRED" });
    expect(
      decideSignupAge({
        birthYear: 2008,
        birthMonth: 2,
        birthDay: 29,
        today: { year: 2026, month: 2, day: 28 },
        policy: "adult_only",
      }),
    ).toEqual({ allowed: false, code: "PARENT_CONSENT_REQUIRED" });
  });

  it("fails closed to adult_only for unknown or invalid policy strings", () => {
    for (const bad of ["", "permissive", null, 42]) {
      expect(
        decideSignupAge({
          birthYear: 2012,
          birthMonth: 5,
          birthDay: 14,
          today,
          policy: bad,
        }),
      ).toEqual({ allowed: false, code: "PARENT_CONSENT_REQUIRED" });
    }
  });

  it("checks minor status conservatively from birth year and month", () => {
    expect(isMinorFromBirthMonthYear({ birthYear: 2011, birthMonth: 5 }, today)).toBe(true);
    // Born in Nov 2008 -> unknown day could be Nov 30, so Nov 29 still counts as minor.
    expect(isMinorFromBirthMonthYear({ birthYear: 2008, birthMonth: 11 }, today)).toBe(true);
    // On Nov 30, every day of Nov 2008 is 18+.
    expect(
      isMinorFromBirthMonthYear(
        { birthYear: 2008, birthMonth: 11 },
        { year: 2026, month: 11, day: 30 },
      ),
    ).toBe(false);
    // Clear adult month before current month.
    expect(isMinorFromBirthMonthYear({ birthYear: 2008, birthMonth: 10 }, today)).toBe(false);
    // Leap-year Feb 2008 (lastDay = 29): minor on Feb 28 2026, adult on Mar 1 2026.
    expect(
      isMinorFromBirthMonthYear(
        { birthYear: 2008, birthMonth: 2 },
        { year: 2026, month: 2, day: 28 },
      ),
    ).toBe(true);
    expect(
      isMinorFromBirthMonthYear(
        { birthYear: 2008, birthMonth: 2 },
        { year: 2026, month: 3, day: 1 },
      ),
    ).toBe(false);
    // Null or invalid falls back conservatively to minor.
    expect(isMinorFromBirthMonthYear({ birthYear: null, birthMonth: 5 }, today)).toBe(true);
    expect(isMinorFromBirthMonthYear({ birthYear: 2000, birthMonth: null }, today)).toBe(true);
  });
});

describe("Google start and status contracts", () => {
  it("accepts minimal signin payloads and defaults deviceKind", () => {
    const parsed = GoogleStartRequestSchema.parse({ intent: "signin" });
    expect(parsed).toEqual({ intent: "signin", deviceKind: "personal" });

    const shared = GoogleStartRequestSchema.parse({ intent: "signin", deviceKind: "shared" });
    expect(shared).toEqual({ intent: "signin", deviceKind: "shared" });
  });

  it("requires real birth date and terms agreement on signup intent", () => {
    const ok = GoogleStartRequestSchema.parse({
      intent: "signup",
      birthYear: 1998,
      birthMonth: 7,
      birthDay: 14,
      agreeToTerms: true,
    });
    expect(ok).toEqual({
      intent: "signup",
      birthYear: 1998,
      birthMonth: 7,
      birthDay: 14,
      agreeToTerms: true,
      deviceKind: "personal",
    });

    expect(
      GoogleStartRequestSchema.safeParse({
        intent: "signup",
        birthYear: 1998,
        birthMonth: 2,
        birthDay: 30,
        agreeToTerms: true,
      }).success,
    ).toBe(false);

    expect(
      GoogleStartRequestSchema.safeParse({
        intent: "signup",
        birthYear: 1998,
        birthMonth: 7,
        birthDay: 14,
        agreeToTerms: false,
      }).success,
    ).toBe(false);
  });

  it("validates status, start response and callback result enums", () => {
    expect(GoogleStatusResponseSchema.parse({ enabled: true })).toEqual({ enabled: true });
    expect(
      GoogleStartResponseSchema.parse({ url: "https://accounts.google.com/o/oauth2/v2/auth" }),
    ).toEqual({ url: "https://accounts.google.com/o/oauth2/v2/auth" });
    for (const v of ["cancelled", "expired", "failed", "no_account", "staff_account"]) {
      expect(GoogleAuthResultSchema.parse(v)).toBe(v);
    }
    expect(GoogleAuthResultSchema.safeParse("unknown").success).toBe(false);
  });
});

describe("zod-free age subpath (Session 10)", () => {
  it("readSignupAgePolicy agrees with SignupPolicyResponseSchema, failing closed to adult_only", () => {
    const bodies: unknown[] = [
      { policy: "open" },
      { policy: "adult_only" },
      { policy: "OPEN" },
      { policy: 1 },
      {},
      null,
      "open",
      undefined,
    ];
    for (const body of bodies) {
      const parsed = SignupPolicyResponseSchema.safeParse(body);
      expect(readSignupAgePolicy(body)).toBe(parsed.success ? parsed.data.policy : "adult_only");
    }
  });

  it("the schemas are built from the zod-free constants", () => {
    expect(LearnerLevelSchema.options).toEqual([...LEARNER_LEVELS]);
    expect(SignupAgePolicySchema.options).toEqual([...SIGNUP_AGE_POLICIES]);
    expect(LEARNER_LEVEL_OPTIONS.map((o) => o.value)).toEqual([...LEARNER_LEVELS]);
  });
});
