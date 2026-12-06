import { parseGoogleAuthResult } from "@gaps/contracts/auth-codes";

export const LOGIN_COPY = {
  wordmark: "gaps",
  heading: "Hi! Let's find your class.",
  subheading: "Use the card your teacher gave you.",
  classCodeLabel: "Class code",
  classCodePlaceholder: "DEMO7A",
  nameLabel: "Your name",
  namePlaceholder: "meera",
  pinLabel: "Your secret PIN",
  pinAriaLabel: "6-digit PIN",
  personalDeviceLabel: "This is my own phone. Keep me signed in.",
  submitLabel: "Sign in",
  helpText: "Forgot your PIN? Ask your teacher for a new card.",
  wrongDetailsMessage: "That didn't match. Check your class code, name and PIN, then try again.",
  lockedMessage: "Let's take a short break. You can try again in 15 minutes, or ask your teacher.",
  offlineMessage: "You're offline. Connect to the internet to sign in.",
  rateLimitedMessage:
    "Lots of sign-ins from this network. Please wait a few minutes and try again.",
  emailTabLabel: "Email",
  classTabLabel: "Class code",
  tabListLabel: "How do you want to sign in?",
  emailHeading: "Welcome back!",
  emailSubheading: "Sign in to keep learning.",
  emailLabel: "Email",
  emailPlaceholder: "you@example.com",
  passwordLabel: "Password",
  showPasswordLabel: "Show",
  hidePasswordLabel: "Hide",
  emailWrongDetailsMessage: "That email and password didn't match. Try again.",
  emailLockedMessage: "Let's take a short break. You can try again in 15 minutes.",
  newHerePrompt: "New to Gaps?",
  createAccountLink: "Create an account",
  googleButtonLabel: "Continue with Google",
  orDividerLabel: "or",
  googleCancelledMessage: "Google sign-in was cancelled. You can try again or use your email.",
  googleExpiredMessage: "That took a little too long. Please try again.",
  googleNotAvailableMessage: "We couldn't sign you in with Google just now. Please try again.",
  googleStaffAccountMessage:
    "This email belongs to a teacher or staff account, so it can't sign in here.",
  googleSignedUpHint: "Signed up with Google? Use Continue with Google.",
} as const;

export const CONSENT_PENDING_COPY = {
  heading: "Almost ready!",
  body: "Your teacher is still setting things up. Ask them about your Gaps form.",
  switchLabel: "Not you? Switch student",
} as const;

export type LoginFeedbackKind =
  "wrong_details" | "locked" | "offline" | "rate_limited" | "google_notice";
export type LoginMode = "email" | "class";

export interface LoginFeedback {
  kind: LoginFeedbackKind;
  message: string;
}

/** Strips non-digit characters and caps PIN input at 6 digits. */
export function sanitizePinInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

/** Maps login HTTP status or network state to student-safe copy without field hints. */
export function resolveLoginFeedback({
  status,
  networkOffline,
  mode = "class",
}: {
  status?: number;
  networkOffline?: boolean;
  mode?: LoginMode;
}): LoginFeedback {
  if (networkOffline) {
    return { kind: "offline", message: LOGIN_COPY.offlineMessage };
  }
  if (status === 429) {
    return { kind: "rate_limited", message: LOGIN_COPY.rateLimitedMessage };
  }
  if (status === 423) {
    return {
      kind: "locked",
      message: mode === "email" ? LOGIN_COPY.emailLockedMessage : LOGIN_COPY.lockedMessage,
    };
  }
  return {
    kind: "wrong_details",
    message:
      mode === "email" ? LOGIN_COPY.emailWrongDetailsMessage : LOGIN_COPY.wrongDetailsMessage,
  };
}

/** The sign-in tab named in the address (?tab=class), defaulting to email. */
export function loginModeFromSearch(search: string): LoginMode {
  return new URLSearchParams(search).get("tab") === "class" ? "class" : "email";
}

/** Maps a `?google=` redirect parameter on `/login` to its feedback banner copy. */
export function resolveGoogleLoginFeedback(search: string): LoginFeedback | null {
  const raw = new URLSearchParams(search).get("google");
  const parsed = parseGoogleAuthResult(raw);
  if (!parsed) return null;
  switch (parsed) {
    case "cancelled":
      return { kind: "google_notice", message: LOGIN_COPY.googleCancelledMessage };
    case "expired":
      return { kind: "google_notice", message: LOGIN_COPY.googleExpiredMessage };
    case "failed":
      return { kind: "google_notice", message: LOGIN_COPY.googleNotAvailableMessage };
    case "staff_account":
      return { kind: "google_notice", message: LOGIN_COPY.googleStaffAccountMessage };
    case "no_account":
    // Session 10: shown on /signup, where the callback sends it.
    case "invite_needed":
      return null;
  }
}
