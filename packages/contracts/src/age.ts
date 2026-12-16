/**
 * Zod-free age, policy and learner-level helpers for browser code (Session 10): sign-up, login and
 * /welcome read these without loading the schema library (first-load budget). auth.ts builds its
 * schemas from these constants and re-exports everything here.
 */

/** Learners at least this old do not require parent consent under adult_only or DPDP rules. */
export const ADULT_AGE_YEARS = 18;

/**
 * Server-configured age policy for self sign-up:
 * - "open": learners of any age may create an account.
 * - "adult_only": only learners aged 18+ may self sign up (minors get PARENT_CONSENT_REQUIRED).
 * Future policy modes (such as a parent-verification flow) extend this enum.
 */
export const SIGNUP_AGE_POLICIES = ["open", "adult_only"] as const;
export type SignupAgePolicy = (typeof SIGNUP_AGE_POLICIES)[number];

/** Learning level values collected on first run (/welcome). */
export const LEARNER_LEVELS = ["6", "7", "8", "9", "10", "11", "12", "college", "other"] as const;
export type LearnerLevel = (typeof LEARNER_LEVELS)[number];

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
  const activePolicy: SignupAgePolicy = (SIGNUP_AGE_POLICIES as readonly unknown[]).includes(
    rawPolicy,
  )
    ? (rawPolicy as SignupAgePolicy)
    : "adult_only";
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

/**
 * Reads `{ policy }` from a /signup-policy response without the schema library. Anything else
 * fails closed to "adult_only", as SignupPolicyResponseSchema would.
 */
export function readSignupAgePolicy(body: unknown): SignupAgePolicy {
  const policy =
    typeof body === "object" && body !== null ? (body as { policy?: unknown }).policy : undefined;
  return (SIGNUP_AGE_POLICIES as readonly unknown[]).includes(policy)
    ? (policy as SignupAgePolicy)
    : "adult_only";
}

/**
 * Session 10: who may create an account. invite = a staff invite code or a class code is needed
 * (the pilot); open = anyone. Production defaults to invite.
 */
export const SIGNUP_MODES = ["invite", "open"] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

/** Invite codes: 10 characters from the class-code alphabet, shown as two groups of 5. */
export const INVITE_CODE_LENGTH = 10;

/** Upper-case, without spaces or dashes: what a learner typed, as the server compares it. */
export function normalizeSignupCode(raw: string): string {
  return raw
    .replace(/[\s-]+/g, "")
    .toUpperCase()
    .slice(0, 64);
}

/** The signup-policy response's mode; anything unreadable is treated as invite (fail closed). */
export function readSignupMode(body: unknown): SignupMode {
  const mode =
    typeof body === "object" && body !== null
      ? (body as { signupMode?: unknown }).signupMode
      : undefined;
  return mode === "open" ? "open" : "invite";
}

export const DEFAULT_PRIVACY_VERSION = "launch-2026-12";
export const DEFAULT_TERMS_VERSION = "launch-2026-12";

export function readPrivacyVersionFromPolicy(body: unknown): string {
  const v =
    typeof body === "object" && body !== null
      ? (body as { privacyVersion?: unknown }).privacyVersion
      : undefined;
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : DEFAULT_PRIVACY_VERSION;
}

export function readTermsVersionFromPolicy(body: unknown): string {
  const v =
    typeof body === "object" && body !== null
      ? (body as { termsVersion?: unknown }).termsVersion
      : undefined;
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : DEFAULT_TERMS_VERSION;
}

export function readPilotParentAckFromPolicy(body: unknown): boolean {
  const ack =
    typeof body === "object" && body !== null
      ? (body as { pilotParentAck?: unknown }).pilotParentAck
      : undefined;
  return ack === false ? false : true;
}
