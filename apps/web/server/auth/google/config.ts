import { getAppBaseUrl } from "../../env";
import { log } from "../../log";

// Endpoint constants verified against https://accounts.google.com/.well-known/openid-configuration
export const GOOGLE_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;
export const GOOGLE_SCOPES = "openid email profile";
export const GOOGLE_MIN_SESSION_SECRET_BYTES = 32;

export interface GoogleConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly sessionSecret: string;
  readonly redirectUri: string;
}

let warnedShortSecret = false;

/** Resets the single-warning guard; exposed only for unit tests. */
export function resetGoogleConfigWarningForTests(): void {
  warnedShortSecret = false;
}

/** Canonical OAuth callback URL derived from `APP_BASE_URL`. */
export function googleRedirectUri(appBaseUrl: string = getAppBaseUrl()): string {
  const base = appBaseUrl.replace(/\/+$/, "");
  return `${base}/api/v1/auth/google/callback`;
}

/** Reads Google OAuth configuration from env; returns null when disabled or improperly configured. */
export function getGoogleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    return null;
  }

  const sessionSecret = process.env.SESSION_SECRET ?? "";
  if (Buffer.byteLength(sessionSecret, "utf8") < GOOGLE_MIN_SESSION_SECRET_BYTES) {
    if (!warnedShortSecret) {
      warnedShortSecret = true;
      log.warn("auth.google.disabled_short_session_secret", {
        minBytes: GOOGLE_MIN_SESSION_SECRET_BYTES,
      });
    }
    return null;
  }

  return {
    clientId,
    clientSecret,
    sessionSecret,
    redirectUri: googleRedirectUri(),
  };
}

/** True only when both Google credentials and a 32+ byte `SESSION_SECRET` are present. */
export function isGoogleSignInEnabled(): boolean {
  return getGoogleConfig() !== null;
}
