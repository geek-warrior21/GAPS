import { z } from "zod";
import { GOOGLE_AUTH_RESULTS } from "./auth-codes";
import {
  DEFAULT_PRIVACY_VERSION,
  DEFAULT_TERMS_VERSION,
  LEARNER_LEVELS,
  SIGNUP_AGE_POLICIES,
  isMinorFromBirthMonthYear,
  isRealCalendarDate,
  mayBeUnderAge,
  todayInKolkata,
  type CalendarDate,
  type SignupAgePolicy,
  SIGNUP_MODES,
} from "./age";

export * from "./age";

export const UserRoleSchema = z.enum(["student", "teacher", "staff_admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum([
  "pending_consent",
  "active",
  "locked",
  "deleted",
  "deletion_pending",
  // Session 13: a staff account a staff admin disabled; cannot sign in, history kept.
  "disabled",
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
  // Pilot legal versions & under-18 parent/guardian acknowledgment.
  "privacy_notice",
  "terms_of_use",
  "parent_ack",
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

/** Version of the sign-up notice the learner agrees to; stored with the consent record. */
export const SIGNUP_TERMS_VERSION = "signup-notice-v1";
/** Version of the AI help notice for cohort-less learners; stored with ai_free_text consent. */
export const AI_NOTICE_VERSION = "ai-notice-v1";
/** Version of the unified AI help + lesson-planning notice (§A20.4). */
export const AI_NOTICE_V2_VERSION = "ai-notice-v2";

export const SignupAgePolicySchema = z.enum(SIGNUP_AGE_POLICIES);

export const SignupPolicyResponseSchema = z.object({
  policy: SignupAgePolicySchema,
  /**
   * Session 10: invite = a sign-up needs an invite or class code. The server always sends it;
   * optional so the age policy still reads from a response without it (the client treats a
   * missing mode as invite: readSignupMode).
   */
  signupMode: z.enum(SIGNUP_MODES).optional(),
  /** Founder decision (16 Dec): parked school features (class join, teacher routes). */
  schoolFeaturesEnabled: z.boolean().optional(),
  /** Pilot invite minimum age (default 13). */
  pilotMinAge: z.number().int().min(1).max(18).optional(),
  /** Active privacy notice version (defaults to DEFAULT_PRIVACY_VERSION). */
  privacyVersion: z.string().min(1).optional(),
  /** Active terms of use version (defaults to DEFAULT_TERMS_VERSION). */
  termsVersion: z.string().min(1).optional(),
  /** Whether under-18 sign-up requires an inline parent/guardian acknowledgment tick. */
  pilotParentAck: z.boolean().optional(),
  /** Support email rendered on /privacy and /login password-help notice when configured. */
  privacyContactEmail: z.string().nullable().optional(),
});
export type SignupPolicyResponse = z.infer<typeof SignupPolicyResponseSchema>;

/** Learning level values collected on first run (/welcome). */
export const LearnerLevelSchema = z.enum(LEARNER_LEVELS);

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

/** Pilot legal version helpers (privacy notice, terms of use, parent acknowledgment). */
export function readLegalVersions(env: Record<string, string | undefined> = process.env): {
  readonly privacyVersion: string;
  readonly termsVersion: string;
} {
  const privacyVersion = env.PRIVACY_VERSION?.trim() || DEFAULT_PRIVACY_VERSION;
  const termsVersion = env.TERMS_VERSION?.trim() || DEFAULT_TERMS_VERSION;
  return { privacyVersion, termsVersion };
}

export function isPilotParentAckEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = env.PILOT_PARENT_ACK?.trim().toLowerCase();
  return raw !== "false";
}

export function formatPrivacyConsentRef(version: string): string {
  return `privacy:${version}`;
}

export function formatTermsConsentRef(version: string): string {
  return `terms:${version}`;
}

export function formatParentAckConsentRef(privacyVersion: string): string {
  return `parent-ack:privacy:${privacyVersion}`;
}

export function parseLegalVersionRef(
  prefix: "privacy" | "terms",
  evidenceRef: string,
): string | null {
  const head = `${prefix}:`;
  return evidenceRef.startsWith(head) ? evidenceRef.slice(head.length) || null : null;
}

const emailSchema = z.string().trim().toLowerCase().max(254).email("Enter a valid email address");
const deviceKindSchema = z.enum(["personal", "shared"]).default("personal");

const signupBirthFields = {
  birthYear: z.number().int().min(1900).max(2100),
  birthMonth: z.number().int().min(1).max(12),
  birthDay: z.number().int().min(1).max(31),
  agreeToTerms: z.literal(true, "serverErrors.agreeToNotice"),
  deviceKind: deviceKindSchema,
  /** Session 10: an invite or class code; required when sign-up is invite-only. */
  inviteCode: z.string().trim().max(64).optional(),
  /** Active privacy notice version accepted by the learner. */
  privacyVersion: z.string().trim().min(1).max(64).optional(),
  /** Active terms version accepted by the learner. */
  termsVersion: z.string().trim().min(1).max(64).optional(),
  /** Required for learners under 18 when PILOT_PARENT_ACK=true. */
  parentAck: z.boolean().optional(),
};

function hasRealBirthDate(d: { birthYear: number; birthMonth: number; birthDay: number }): boolean {
  return isRealCalendarDate({ year: d.birthYear, month: d.birthMonth, day: d.birthDay });
}

export const SignupRequestSchema = z
  .object({
    displayName: z.string().trim().min(1, "serverErrors.enterYourName").max(64),
    email: emailSchema,
    password: z
      .string()
      .min(8, "serverErrors.passwordTooShort")
      .max(128, "serverErrors.passwordTooLong"),
    ...signupBirthFields,
  })
  .refine(hasRealBirthDate, {
    message: "serverErrors.enterRealDob",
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
    message: "serverErrors.enterRealDob",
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

export const LegalStatusDtoSchema = z.object({
  needsAcceptance: z.boolean(),
  privacyVersion: z.string(),
  termsVersion: z.string(),
  acceptedPrivacyVersion: z.string().nullable(),
  acceptedTermsVersion: z.string().nullable(),
  requiresParentAck: z.boolean(),
});
export type LegalStatusDto = z.infer<typeof LegalStatusDtoSchema>;

export const AcceptLegalRequestSchema = z.object({
  privacyVersion: z.string().trim().min(1).max(64),
  termsVersion: z.string().trim().min(1).max(64),
  parentAck: z.boolean().optional(),
});
export type AcceptLegalRequest = z.infer<typeof AcceptLegalRequestSchema>;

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
  legal: LegalStatusDtoSchema.optional(),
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
