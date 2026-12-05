import { z } from "zod";
import { GOOGLE_AUTH_RESULTS } from "./auth-codes";

export const UserRoleSchema = z.enum(["student", "teacher", "staff_admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum([
  "pending_consent",
  "active",
  "locked",
  "deleted",
  "deletion_pending",
]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const ConsentScopeSchema = z.enum([
  "core_learning",
  "ai_free_text",
  "ai_personalization",
  "research_use",
  // Class join: a self-signed-up learner agrees that their class teacher sees their school-subject
  // progress (`self_online`, evidence `class-join-notice-v1+cohort:<id>+policy:<policy>`).
  "class_sharing",
]);
export type ConsentScope = z.infer<typeof ConsentScopeSchema>;

export const ConsentMethodSchema = z.enum(["school_paper", "school_digital"]);
export type ConsentMethod = z.infer<typeof ConsentMethodSchema>;

/** Every method a stored consent record can carry. self_online: a self-signed-up learner at sign-up. */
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

/** Learners at least this old do not require parent consent under adult_only or DPDP rules. */
export const ADULT_AGE_YEARS = 18;
/** Version of the sign-up notice the learner agrees to; stored with the consent record. */
export const SIGNUP_TERMS_VERSION = "signup-notice-v1";
/** Version of the AI help notice for cohort-less learners; stored with ai_free_text consent. */
export const AI_NOTICE_VERSION = "ai-notice-v1";
/** Version of the unified AI help + lesson-planning notice (§A20.4). */
export const AI_NOTICE_V2_VERSION = "ai-notice-v2";

/**
 * Server-configured age policy for self sign-up:
 * - "open": learners of any age may create an account.
 * - "adult_only": only learners aged 18+ may self sign up (minors get PARENT_CONSENT_REQUIRED).
 * Future policy modes (such as a parent-verification flow) extend this enum.
 */
export const SignupAgePolicySchema = z.enum(["open", "adult_only"]);
export type SignupAgePolicy = z.infer<typeof SignupAgePolicySchema>;

export const SignupPolicyResponseSchema = z.object({
  policy: SignupAgePolicySchema,
});
export type SignupPolicyResponse = z.infer<typeof SignupPolicyResponseSchema>;

/** Learning level values collected on first run (/welcome). */
export const LearnerLevelSchema = z.enum([
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "college",
  "other",
]);
export type LearnerLevel = z.infer<typeof LearnerLevelSchema>;

export const LEARNER_LEVEL_OPTIONS: readonly {
  readonly value: LearnerLevel;
  readonly label: string;
}[] = [
  { value: "6", label: "Class 6" },
  { value: "7", label: "Class 7" },
  { value: "8", label: "Class 8" },
  { value: "9", label: "Class 9" },
  { value: "10", label: "Class 10" },
  { value: "11", label: "Class 11" },
  { value: "12", label: "Class 12" },
  { value: "college", label: "College" },
  { value: "other", label: "Just curious" },
] as const;

/** Versioned evidence ref stored on consent_records.evidence_ref for self sign-up. */
export function formatSignupConsentRef(policy: SignupAgePolicy): string {
  return `${SIGNUP_TERMS_VERSION}+policy:${policy}`;
}

/** Versioned evidence ref stored on consent_records.evidence_ref for self_online AI consent. */
export function formatAiConsentRef(policy: SignupAgePolicy): string {
  return `${AI_NOTICE_VERSION}+policy:${policy}`;
}

/** Versioned evidence ref stored on consent_records.evidence_ref for ai-notice-v2 consent (§A20.4). */
export function formatAiNoticeV2ConsentRef(policy: SignupAgePolicy): string {
  return `${AI_NOTICE_V2_VERSION}+policy:${policy}`;
}

/**
 * D-I3: the ai-notice-v2 variant shown to learners who are, or may be, under
 * AI_PERSONALIZATION_MIN_AGE omits the planning sentence; "Yes" records only `ai_free_text`.
 */
export function formatAiNoticeV2NoPlanningConsentRef(policy: unknown): string {
  return `ai-notice-v2-no-planning+policy:${policy === "adult_only" ? "adult_only" : "open"}`;
}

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

export interface SignupAgeInput {
  birthYear: number;
  birthMonth: number;
  birthDay: number;
  today?: CalendarDate;
  policy?: unknown;
}

export type SignupAgeDecision =
  { allowed: true; isMinor: boolean } | { allowed: false; code: "PARENT_CONSENT_REQUIRED" };

/**
 * Decide whether a self sign-up birth date is allowed under the active policy.
 * Unknown or invalid policy values fail closed to "adult_only".
 */
export function decideSignupAge(input: SignupAgeInput): SignupAgeDecision {
  const today = input.today ?? todayInKolkata();
  const rawPolicy = input.policy === undefined ? "open" : input.policy;
  const parsed = SignupAgePolicySchema.safeParse(rawPolicy);
  const activePolicy: SignupAgePolicy = parsed.success ? parsed.data : "adult_only";
  const isMinor = !isAdultOn(
    { year: input.birthYear, month: input.birthMonth, day: input.birthDay },
    today,
  );
  if (activePolicy === "adult_only" && isMinor) {
    return { allowed: false, code: "PARENT_CONSENT_REQUIRED" };
  }
  return { allowed: true, isMinor };
}

/**
 * Conservative minor check when only birth year and month are stored.
 * Uses the last day of the birth month so an ambiguous 18th-birthday month counts as minor,
 * and treats missing or invalid values as minor.
 */
export function isMinorFromBirthMonthYear(
  birth: { birthYear: number | null; birthMonth: number | null },
  today: CalendarDate = todayInKolkata(),
): boolean {
  if (
    birth.birthYear === null ||
    birth.birthMonth === null ||
    !Number.isInteger(birth.birthYear) ||
    !Number.isInteger(birth.birthMonth) ||
    birth.birthMonth < 1 ||
    birth.birthMonth > 12
  ) {
    return true;
  }
  const monthEnd = new Date(0);
  monthEnd.setUTCFullYear(birth.birthYear, birth.birthMonth, 0);
  const lastDay = monthEnd.getUTCDate();
  return !isAdultOn({ year: birth.birthYear, month: birth.birthMonth, day: lastDay }, today);
}

/**
 * Founder decision D-I3 (docs/INTEL_PLAN.md §5, INTELLIGENCE §A20.12): learners without a class
 * younger than this never get `ai_personalization` (AI lesson planning). Configurable here.
 */
export const AI_PERSONALIZATION_MIN_AGE = 13;

/**
 * True when the learner's derived age is under `minAge`, or may be because the birth date is
 * missing or the birth month is ambiguous. Only year and month are stored, so the youngest
 * possible age (born on the last day of the stored month) is used, as for minors.
 */
export function mayBeUnderAge(
  birth: { birthYear: number | null; birthMonth: number | null },
  minAge: number,
  today: CalendarDate = todayInKolkata(),
): boolean {
  if (
    birth.birthYear === null ||
    birth.birthMonth === null ||
    !Number.isInteger(birth.birthYear) ||
    !Number.isInteger(birth.birthMonth) ||
    birth.birthMonth < 1 ||
    birth.birthMonth > 12
  ) {
    return true;
  }
  const monthEnd = new Date(0);
  monthEnd.setUTCFullYear(birth.birthYear, birth.birthMonth, 0);
  const lastDay = monthEnd.getUTCDate();
  return (
    fullYearsBetween({ year: birth.birthYear, month: birth.birthMonth, day: lastDay }, today) <
    minAge
  );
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

export const GoogleAuthResultSchema = z.enum(GOOGLE_AUTH_RESULTS);
export type GoogleAuthResult = z.infer<typeof GoogleAuthResultSchema>;

/** G3 (E4.3): self-serve deletion state for the signed-in learner. */
export const AccountDeletionStatusDtoSchema = z.object({
  /** Set while the account is in the 72-hour cool-down: when it will be erased. */
  scheduledFor: z.string().nullable(),
  /** Self-signed-up learners only; school-provisioned accounts are deleted by staff. */
  canSelfDelete: z.boolean(),
  confirmMethod: z.enum(["type_delete", "google_reauth"]).nullable(),
});
export type AccountDeletionStatusDto = z.infer<typeof AccountDeletionStatusDtoSchema>;

export const AccountDeleteRequestSchema = z.object({
  confirmText: z.string().max(40),
});
export type AccountDeleteRequest = z.infer<typeof AccountDeleteRequestSchema>;

export const UserProfileDtoSchema = z.object({
  id: z.string(),
  role: UserRoleSchema,
  displayName: z.string(),
  username: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  orgId: z.string().nullable().optional(),
  cohortId: z.string().nullable().optional(),
  cohortName: z.string().nullable().optional(),
  cohortGrade: z.number().int().nullable().optional(),
  learnerLevel: LearnerLevelSchema.nullable().optional(),
  onboardedAt: z.string().nullable().optional(),
  isMinor: z.boolean().optional(),
  status: UserStatusSchema,
  consents: z.array(ConsentScopeSchema),
  avatar: z.record(z.string(), z.unknown()).default({}),
  ai: z
    .object({
      allowed: z.boolean(),
      denialReason: z.string().nullable().optional(),
      canOptIn: z.boolean(),
      catalogSearchOnly: z.boolean().optional(),
      /** E3 follow-up: no AI-help opt-in for learners without a class who are, or may be, under 13. */
      aiOptInHidden: z.boolean().optional(),
      consentMethod: ConsentRecordMethodSchema.nullable().optional(),
      dailyCallsLimit: z.number().int().nonnegative(),
      agePolicy: SignupAgePolicySchema,
      solveEnabled: z.boolean(),
      personalizationAllowed: z.boolean().optional(),
      /** D-I3: false for learners who are, or may be, under AI_PERSONALIZATION_MIN_AGE. */
      personalizationEligible: z.boolean().optional(),
      noticeVersionAccepted: z.enum(["v1", "v2"]).nullable().optional(),
      aiNoticeUpgradePending: z.boolean().optional(),
    })
    .optional(),
  deletion: AccountDeletionStatusDtoSchema.optional(),
});
export type UserProfileDto = z.infer<typeof UserProfileDtoSchema>;

export const AiConsentToggleRequestSchema = z.object({
  enabled: z.boolean(),
  dismissUpgrade: z.boolean().optional(),
});
export type AiConsentToggleRequest = z.infer<typeof AiConsentToggleRequestSchema>;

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

/**
 * Two topic tiers (founder decision B1): `under_18` (every learner whose derived age is under 18,
 * including under-13s and anyone whose birth month or missing birth date leaves it ambiguous) and
 * `adult` (18+). Derived from the stored birth year and month, never stored itself.
 */
export const TOPIC_TIERS = ["under_18", "adult"] as const;
export type TopicTier = (typeof TOPIC_TIERS)[number];

export function topicTierFor(
  birth: { birthYear: number | null; birthMonth: number | null },
  today: CalendarDate = todayInKolkata(),
): TopicTier {
  return isMinorFromBirthMonthYear(birth, today) ? "under_18" : "adult";
}

/**
 * E3.5 (founder decision B5): the voice Gaps uses. child = under 13 (or may be), teen = 13–17 (or
 * may be under 18), adult = 18 or over. A missing birth date gets the youngest band it could be.
 */
export const AUDIENCE_BANDS = ["child", "teen", "adult"] as const;
export type AudienceBand = (typeof AUDIENCE_BANDS)[number];

export function audienceFor(
  birth: { birthYear: number | null; birthMonth: number | null },
  today: CalendarDate = todayInKolkata(),
): AudienceBand {
  if (mayBeUnderAge(birth, 13, today)) return "child";
  if (isMinorFromBirthMonthYear(birth, today)) return "teen";
  return "adult";
}

/**
 * Founder decision A3: learners under this age (or who may be) whose own rules apply get the
 * reviewed catalog only, with search inside it; none of their typed text reaches a model.
 */
export const CATALOG_ONLY_UNDER_AGE = 13;
