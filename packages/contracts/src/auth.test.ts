import { describe, expect, it } from "vitest";
import {
  fullYearsBetween,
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
