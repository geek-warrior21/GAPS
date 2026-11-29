import { describe, expect, it } from "vitest";
import {
  fullYearsBetween,
  GoogleAuthResultSchema,
  GoogleStartRequestSchema,
  GoogleStartResponseSchema,
  GoogleStatusResponseSchema,
  isAdultOn,
  isRealCalendarDate,
  LearnerLoginRequestSchema,
  SignupRequestSchema,
  todayInKolkata,
} from "./auth";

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
