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
} as const;

export const CONSENT_PENDING_COPY = {
  heading: "Almost ready!",
  body: "Your teacher is still setting things up. Ask them about your Gaps form.",
  switchLabel: "Not you? Switch student",
} as const;

export type LoginFeedbackKind = "wrong_details" | "locked" | "offline";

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
}: {
  status?: number;
  networkOffline?: boolean;
}): LoginFeedback {
  if (networkOffline) {
    return { kind: "offline", message: LOGIN_COPY.offlineMessage };
  }
  if (status === 423) {
    return { kind: "locked", message: LOGIN_COPY.lockedMessage };
  }
  return { kind: "wrong_details", message: LOGIN_COPY.wrongDetailsMessage };
}
