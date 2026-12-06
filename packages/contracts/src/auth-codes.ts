/**
 * Zod-free auth constants for browser code. The schemas in auth.ts are built from these, so a
 * client page can read a redirect code without loading the schema library (first-load budget).
 */

export const GOOGLE_AUTH_RESULTS = [
  "cancelled",
  "expired",
  "failed",
  "no_account",
  "staff_account",
  "invite_needed",
] as const;

export type GoogleAuthResultCode = (typeof GOOGLE_AUTH_RESULTS)[number];

/** The Google sign-in result a `?google=` value names, or null when it names none. */
export function parseGoogleAuthResult(raw: string | null | undefined): GoogleAuthResultCode | null {
  return (GOOGLE_AUTH_RESULTS as readonly string[]).includes(raw ?? "")
    ? (raw as GoogleAuthResultCode)
    : null;
}
