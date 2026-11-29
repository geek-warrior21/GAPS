import { isAdultOn, isRealCalendarDate, todayInKolkata, type CalendarDate } from "@gaps/contracts";

export const SIGNUP_COPY = {
  wordmark: "gaps",
  birthHeading: "Let's get you started",
  birthSubheading: "First, when were you born?",
  dayLabel: "Day",
  monthLabel: "Month",
  yearLabel: "Year",
  birthLegend: "Date of birth",
  birthIncomplete: "Choose your day, month and year of birth.",
  birthNotReal: "That date doesn't exist. Check the day and month.",
  continueLabel: "Continue",
  parentHeading: "Let's bring in a grown-up",
  parentBody:
    "Learners under 18 join Gaps with a parent or guardian. We're building that part right now.",
  parentClassCode: "If your school gave you a class code, you can sign in with it today.",
  parentClassCodeButton: "Sign in with a class code",
  detailsHeading: "Create your account",
  detailsSubheading: "Learn anything, at your own pace.",
  nameLabel: "Your name",
  namePlaceholder: "What should we call you?",
  emailLabel: "Email",
  emailPlaceholder: "you@example.com",
  passwordLabel: "Password",
  passwordHint: "At least 8 characters.",
  showPasswordLabel: "Show",
  hidePasswordLabel: "Hide",
  noticeHeading: "How Gaps uses your data",
  noticeBody:
    "Gaps uses your answers only to teach you: they help choose what to show you next. No ads, and we never sell your data.",
  agreeLabel: "I agree to Gaps using my learning data this way.",
  personalDeviceLabel: "This is my own device. Keep me signed in.",
  submitLabel: "Create account",
  haveAccountPrompt: "Already have an account?",
  signInLink: "Sign in",
  nameMissing: "Tell us what to call you.",
  emailInvalid: "Enter an email address like you@example.com.",
  passwordTooShort: "Use at least 8 characters for your password.",
  agreeMissing: "Tick the box to agree before creating your account.",
  emailTakenMessage: "An account with this email already exists. Try signing in instead.",
  rateLimitedMessage:
    "Lots of sign-ups from this network. Please wait a few minutes and try again.",
  offlineMessage: "You're offline. Connect to the internet to create your account.",
  genericMessage: "Something went off track. Please try again in a moment.",
  googleNoAccountMessage: "There's no Gaps account for that Google account yet. Let's create one.",
} as const;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Years offered in the birth-year picker, newest first. */
export function birthYearOptions(today: CalendarDate = todayInKolkata(), span = 100): number[] {
  return Array.from({ length: span + 1 }, (_, i) => today.year - i);
}

export type BirthCheck =
  | { readonly kind: "incomplete" }
  | { readonly kind: "not_real" }
  | { readonly kind: "under_18" }
  | { readonly kind: "adult"; readonly birth: CalendarDate };

/** Checks the chosen birth date on the device, before any personal data is sent. */
export function checkBirthDate(
  day: string,
  month: string,
  year: string,
  today: CalendarDate = todayInKolkata(),
): BirthCheck {
  if (!day || !month || !year) return { kind: "incomplete" };
  const birth = { year: Number(year), month: Number(month), day: Number(day) };
  if (!isRealCalendarDate(birth)) return { kind: "not_real" };
  const isFuture =
    birth.year > today.year ||
    (birth.year === today.year &&
      (birth.month > today.month || (birth.month === today.month && birth.day > today.day)));
  if (isFuture) return { kind: "not_real" };
  return isAdultOn(birth, today) ? { kind: "adult", birth } : { kind: "under_18" };
}

export interface SignupDetails {
  readonly displayName: string;
  readonly email: string;
  readonly password: string;
  readonly agreeToTerms: boolean;
}

/** First problem with the details form, in field order, or null when it can be sent. */
export function firstDetailsProblem(details: SignupDetails): string | null {
  if (!details.displayName.trim()) return SIGNUP_COPY.nameMissing;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) return SIGNUP_COPY.emailInvalid;
  if (details.password.length < 8) return SIGNUP_COPY.passwordTooShort;
  if (!details.agreeToTerms) return SIGNUP_COPY.agreeMissing;
  return null;
}

export type SignupOutcome =
  | { readonly kind: "created" }
  | { readonly kind: "under_18" }
  | { readonly kind: "message"; readonly message: string; readonly offerSignIn?: boolean };

/** Maps the sign-up response to what the page should do next. */
export function resolveSignupOutcome(
  status: number,
  error?: { readonly code?: string; readonly message?: string },
): SignupOutcome {
  if (status === 201) return { kind: "created" };
  if (error?.code === "PARENT_CONSENT_REQUIRED") return { kind: "under_18" };
  if (status === 409) {
    return { kind: "message", message: SIGNUP_COPY.emailTakenMessage, offerSignIn: true };
  }
  if (status === 429) return { kind: "message", message: SIGNUP_COPY.rateLimitedMessage };
  if (status === 400 && error?.message) return { kind: "message", message: error.message };
  return { kind: "message", message: SIGNUP_COPY.genericMessage };
}

/** Reads `?google=no_account` on `/signup` to explain why the user landed here. */
export function resolveGoogleSignupBanner(search: string): string | null {
  return new URLSearchParams(search).get("google") === "no_account"
    ? SIGNUP_COPY.googleNoAccountMessage
    : null;
}
