import { timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import {
  GOOGLE_ISSUERS,
  GOOGLE_JWKS_URI,
  GOOGLE_TOKEN_ENDPOINT,
  type GoogleConfig,
} from "./config";

const TOKEN_FETCH_TIMEOUT_MS = 5000;
const JWKS_TIMEOUT_MS = 5000;
const MAX_DISPLAY_NAME_LENGTH = 64;
const MAX_SUB_LENGTH = 255;

export interface GoogleVerifiedClaims {
  readonly sub: string;
  readonly email: string;
  readonly displayName: string;
}

export interface GoogleOidcClient {
  exchangeCode(code: string, codeVerifier: string): Promise<{ idToken: string }>;
  verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleVerifiedClaims>;
}

/** Structured error carrying a safe reason code (never tokens, codes or PII). */
export class GoogleOidcError extends Error {
  readonly reasonCode: string;

  constructor(message: string, reasonCode: string) {
    super(message);
    this.name = "GoogleOidcError";
    this.reasonCode = reasonCode;
  }
}

const TokenResponseSchema = z.object({
  id_token: z.string().min(1),
});

const VerifiedEmailSchema = z.string().trim().toLowerCase().max(254).email();

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/** Extracts display name per R5 (`given_name`, else `name`, trimmed to 64 chars, else "Learner"). */
export function extractGoogleDisplayName(givenName: unknown, fullName: unknown): string {
  for (const raw of [givenName, fullName]) {
    if (typeof raw === "string") {
      const trimmed = raw.trim().slice(0, MAX_DISPLAY_NAME_LENGTH).trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return "Learner";
}

type JwkKeySet = Parameters<typeof jwtVerify>[1];

let moduleRemoteJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function getDefaultRemoteJwks(): ReturnType<typeof createRemoteJWKSet> {
  moduleRemoteJwks ??= createRemoteJWKSet(new URL(GOOGLE_JWKS_URI), {
    timeoutDuration: JWKS_TIMEOUT_MS,
  });
  return moduleRemoteJwks;
}

/** Production OIDC client for Google authorization code exchange and ID token verification. */
export function createGoogleOidcClient(
  config: Pick<GoogleConfig, "clientId" | "clientSecret" | "redirectUri">,
  deps: { readonly jwks?: JwkKeySet; readonly fetchFn?: typeof fetch } = {},
): GoogleOidcClient {
  const jwks = deps.jwks ?? getDefaultRemoteJwks();
  const fetchFn = deps.fetchFn ?? fetch;

  return {
    async exchangeCode(code: string, codeVerifier: string): Promise<{ idToken: string }> {
      let res: Response;
      try {
        res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
            grant_type: "authorization_code",
            code_verifier: codeVerifier,
          }).toString(),
          signal: AbortSignal.timeout(TOKEN_FETCH_TIMEOUT_MS),
        });
      } catch {
        throw new GoogleOidcError("Google token exchange request failed", "TOKEN_EXCHANGE_NETWORK");
      }

      if (!res.ok) {
        throw new GoogleOidcError("Google token exchange failed", "TOKEN_EXCHANGE_HTTP_ERROR");
      }

      let rawJson: unknown;
      try {
        rawJson = await res.json();
      } catch {
        throw new GoogleOidcError("Invalid JSON from Google token endpoint", "INVALID_TOKEN_JSON");
      }

      const parsed = TokenResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        throw new GoogleOidcError("Missing id_token in token response", "MISSING_ID_TOKEN");
      }
      return { idToken: parsed.data.id_token };
    },

    async verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleVerifiedClaims> {
      let payload: Record<string, unknown>;
      try {
        const verified = await jwtVerify(idToken, jwks, {
          issuer: [...GOOGLE_ISSUERS],
          audience: config.clientId,
          clockTolerance: 60,
          algorithms: ["RS256"],
        });
        payload = verified.payload as Record<string, unknown>;
      } catch {
        throw new GoogleOidcError("Google ID token verification failed", "JWT_VERIFY_FAILED");
      }

      if (typeof payload.nonce !== "string" || !safeStringEqual(payload.nonce, expectedNonce)) {
        throw new GoogleOidcError("Google ID token nonce mismatch", "NONCE_MISMATCH");
      }

      if (
        typeof payload.sub !== "string" ||
        payload.sub.length === 0 ||
        payload.sub.length > MAX_SUB_LENGTH
      ) {
        throw new GoogleOidcError("Invalid Google subject identifier", "INVALID_SUB");
      }

      if (payload.email_verified !== true) {
        throw new GoogleOidcError("Google email is not verified", "EMAIL_NOT_VERIFIED");
      }

      const emailParsed = VerifiedEmailSchema.safeParse(payload.email);
      if (!emailParsed.success) {
        throw new GoogleOidcError("Invalid email claim in Google ID token", "INVALID_EMAIL");
      }

      return {
        sub: payload.sub,
        email: emailParsed.data,
        displayName: extractGoogleDisplayName(payload.given_name, payload.name),
      };
    },
  };
}
