import { z } from "zod";

export const UserRoleSchema = z.enum(["student", "teacher", "staff_admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum(["pending_consent", "active", "locked", "deleted"]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const ConsentScopeSchema = z.enum(["core_learning", "ai_free_text", "research_use"]);
export type ConsentScope = z.infer<typeof ConsentScopeSchema>;

export const ConsentMethodSchema = z.enum(["school_paper", "school_digital"]);
export type ConsentMethod = z.infer<typeof ConsentMethodSchema>;

/** Every method a stored consent record can carry. self_online: an adult learner at sign-up. */
export const ConsentRecordMethodSchema = z.enum(["school_paper", "school_digital", "self_online"]);
export type ConsentRecordMethod = z.infer<typeof ConsentRecordMethodSchema>;

export const StudentLoginRequestSchema = z.object({
  joinCode: z
    .string()
    .min(4)
    .max(12)
    .transform((s) => s.trim().toUpperCase()),
  username: z
    .string()
    .min(2)
    .max(32)
    .transform((s) => s.trim().toLowerCase()),
  pin: z.string().regex(/^\d{6}$/, "PIN must be exactly 6 digits"),
  deviceKind: z.enum(["personal", "shared"]).default("personal"),
});
export type StudentLoginRequest = z.infer<typeof StudentLoginRequestSchema>;

export const StaffLoginRequestSchema = z.object({
  email: z
    .string()
    .email()
    .transform((s) => s.trim().toLowerCase()),
  password: z.string().min(8),
  totp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export type StaffLoginRequest = z.infer<typeof StaffLoginRequestSchema>;

/** Learners this age or older may create their own account; younger learners need a parent. */
export const ADULT_AGE_YEARS = 18;
/** Version of the sign-up notice the learner agrees to; stored with the consent record. */
export const SIGNUP_TERMS_VERSION = "signup-notice-v1";

export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** True when year/month/day name a real day in the Gregorian calendar (rejects 30 February). */
export function isRealCalendarDate({ year, month, day }: CalendarDate): boolean {
  if (![year, month, day].every(Number.isInteger)) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Today's date in India (Asia/Kolkata), the calendar the product uses for "today". */
export function todayInKolkata(now: Date = new Date()): CalendarDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const read = (type: "year" | "month" | "day") =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

/** Whole years completed between a birth date and a given day (age on that day). */
export function fullYearsBetween(birth: CalendarDate, on: CalendarDate): number {
  const hadBirthdayThisYear =
    on.month > birth.month || (on.month === birth.month && on.day >= birth.day);
  return on.year - birth.year - (hadBirthdayThisYear ? 0 : 1);
}

export function isAdultOn(birth: CalendarDate, on: CalendarDate): boolean {
  return fullYearsBetween(birth, on) >= ADULT_AGE_YEARS;
}

const emailSchema = z.string().trim().toLowerCase().max(254).email("Enter a valid email address");
const deviceKindSchema = z.enum(["personal", "shared"]).default("personal");

const signupBirthFields = {
  birthYear: z.number().int().min(1900).max(2100),
  birthMonth: z.number().int().min(1).max(12),
  birthDay: z.number().int().min(1).max(31),
  agreeToTerms: z.literal(true, "Agree to the notice to create an account"),
  deviceKind: deviceKindSchema,
};

function hasRealBirthDate(d: { birthYear: number; birthMonth: number; birthDay: number }): boolean {
  return isRealCalendarDate({ year: d.birthYear, month: d.birthMonth, day: d.birthDay });
}

export const SignupRequestSchema = z
  .object({
    displayName: z.string().trim().min(1, "Enter your name").max(64),
    email: emailSchema,
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must be at most 128 characters"),
    ...signupBirthFields,
  })
  .refine(hasRealBirthDate, {
    message: "Enter a real date of birth",
    path: ["birthDay"],
  });
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LearnerLoginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  deviceKind: deviceKindSchema,
});
export type LearnerLoginRequest = z.infer<typeof LearnerLoginRequestSchema>;

const GoogleStartSigninSchema = z.object({
  intent: z.literal("signin"),
  deviceKind: deviceKindSchema,
});

const GoogleStartSignupSchema = z
  .object({
    intent: z.literal("signup"),
    ...signupBirthFields,
  })
  .refine(hasRealBirthDate, {
    message: "Enter a real date of birth",
    path: ["birthDay"],
  });

export const GoogleStartRequestSchema = z.discriminatedUnion("intent", [
  GoogleStartSigninSchema,
  GoogleStartSignupSchema,
]);
export type GoogleStartRequest = z.infer<typeof GoogleStartRequestSchema>;

export const GoogleStartResponseSchema = z.object({
  url: z.string().url(),
});
export type GoogleStartResponse = z.infer<typeof GoogleStartResponseSchema>;

export const GoogleStatusResponseSchema = z.object({
  enabled: z.boolean(),
});
export type GoogleStatusResponse = z.infer<typeof GoogleStatusResponseSchema>;

export const GoogleAuthResultSchema = z.enum([
  "cancelled",
  "expired",
  "failed",
  "no_account",
  "staff_account",
]);
export type GoogleAuthResult = z.infer<typeof GoogleAuthResultSchema>;

export const UserProfileDtoSchema = z.object({
  id: z.string(),
  role: UserRoleSchema,
  displayName: z.string(),
  username: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  orgId: z.string().nullable().optional(),
  cohortId: z.string().nullable().optional(),
  cohortName: z.string().nullable().optional(),
  status: UserStatusSchema,
  consents: z.array(ConsentScopeSchema),
  avatar: z.record(z.string(), z.unknown()).default({}),
});
export type UserProfileDto = z.infer<typeof UserProfileDtoSchema>;

export const LoginResponseSchema = z.object({
  user: UserProfileDtoSchema,
  sessionToken: z.string(),
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

/** Sign-up and email login answer with the profile only; the session lives in the cookie. */
export const LearnerAuthResponseSchema = z.object({
  user: UserProfileDtoSchema,
});
export type LearnerAuthResponse = z.infer<typeof LearnerAuthResponseSchema>;

export const RecordConsentRequestSchema = z.object({
  scope: ConsentScopeSchema,
  method: ConsentMethodSchema,
  evidenceRef: z.string().min(3).max(128),
});
export type RecordConsentRequest = z.infer<typeof RecordConsentRequestSchema>;

export const AddStudentRequestSchema = z.object({
  displayName: z.string().min(2).max(64),
  username: z
    .string()
    .min(2)
    .max(32)
    .regex(/^[a-z0-9_]+$/, "Username must contain only lowercase letters, numbers, and underscores")
    .transform((s) => s.toLowerCase()),
  pin: z.string().regex(/^\d{6}$/, "PIN must be exactly 6 digits"),
});
export type AddStudentRequest = z.infer<typeof AddStudentRequestSchema>;

export const ResetPinRequestSchema = z.object({
  newPin: z.string().regex(/^\d{6}$/, "New PIN must be exactly 6 digits"),
});
export type ResetPinRequest = z.infer<typeof ResetPinRequestSchema>;

export const CohortRosterMemberSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  username: z.string(),
  status: UserStatusSchema,
  hasCoreConsent: booleanSchema(),
  hasAiConsent: booleanSchema(),
  sparksTotal: z.number().default(0),
  demonstratedCount: z.number().default(0),
  lastActiveAt: z.string().nullable().optional(),
});
export type CohortRosterMember = z.infer<typeof CohortRosterMemberSchema>;

function booleanSchema() {
  return z.boolean();
}
