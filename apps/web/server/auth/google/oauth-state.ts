import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod";
import { formatHttpOnlyCookie } from "../service";

export const OAUTH_COOKIE_NAME = "gaps_oauth";
export const OAUTH_COOKIE_PATH = "/api/v1/auth/google";
export const OAUTH_STATE_MAX_AGE_SECONDS = 600;
const OAUTH_STATE_MAX_AGE_MS = OAUTH_STATE_MAX_AGE_SECONDS * 1000;
const CLOCK_SKEW_LEEWAY_MS = 60_000;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

const BirthSchema = z.object({
  year: z.number().int(),
  month: z.number().int(),
  day: z.number().int(),
});

export const OAuthStatePayloadSchema = z
  .object({
    v: z.literal(1),
    state: z.string().min(1),
    codeVerifier: z.string().min(1),
    nonce: z.string().min(1),
    intent: z.enum(["signin", "signup", "confirm_delete"]),
    birth: BirthSchema.optional(),
    /** G3 (E4.3): the signed-in learner who asked to delete their account (confirm_delete only). */
    userId: z.string().min(1).optional(),
    deviceKind: z.enum(["personal", "shared"]),
    /** Session 10: the invite or class code a sign-up started with (used on the callback). */
    inviteCode: z.string().max(32).optional(),
    privacyVersion: z.string().min(1).max(64).optional(),
    termsVersion: z.string().min(1).max(64).optional(),
    recordParentAck: z.boolean().optional(),
    issuedAt: z.number().int(),
  })
  .refine((p) => p.intent !== "signup" || p.birth !== undefined, {
    message: "Signup OAuth state must carry birth date",
  })
  .refine((p) => p.intent !== "confirm_delete" || p.userId !== undefined, {
    message: "A deletion confirmation must carry the signed-in learner",
  });

export type OAuthStatePayload = z.infer<typeof OAuthStatePayloadSchema>;

function deriveStateKey(sessionSecret: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(sessionSecret, "utf8"),
      Buffer.from("gaps", "utf8"),
      Buffer.from("oauth-state-v1", "utf8"),
      32,
    ),
  );
}

/** Generates random OAuth state, nonce, PKCE verifier and S256 challenge. */
export function generateOAuthSecrets(): {
  state: string;
  codeVerifier: string;
  nonce: string;
  codeChallenge: string;
} {
  const state = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return { state, codeVerifier, nonce, codeChallenge };
}

/** Seals the short-lived OAuth state payload with AES-256-GCM under a HKDF-derived key. */
export function sealOAuthState(payload: OAuthStatePayload, sessionSecret: string): string {
  const key = deriveStateKey(sessionSecret);
  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

/**
 * Unseals and validates the OAuth state cookie. Returns null for tampered, wrong-key,
 * malformed or expired (> 10 min) values.
 */
export function unsealOAuthState(
  sealed: string,
  sessionSecret: string,
  nowMs: number = Date.now(),
): OAuthStatePayload | null {
  if (!sealed || sealed.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(sealed)) {
    return null;
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(sealed, "base64url");
  } catch {
    return null;
  }
  if (buf.length < GCM_IV_BYTES + GCM_TAG_BYTES + 2) {
    return null;
  }

  const iv = buf.subarray(0, GCM_IV_BYTES);
  const tag = buf.subarray(GCM_IV_BYTES, GCM_IV_BYTES + GCM_TAG_BYTES);
  const ciphertext = buf.subarray(GCM_IV_BYTES + GCM_TAG_BYTES);

  try {
    const key = deriveStateKey(sessionSecret);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = OAuthStatePayloadSchema.safeParse(JSON.parse(decrypted.toString("utf8")));
    if (!parsed.success) return null;

    const ageMs = nowMs - parsed.data.issuedAt;
    if (ageMs < -CLOCK_SKEW_LEEWAY_MS || ageMs > OAUTH_STATE_MAX_AGE_MS) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function buildOAuthStateCookie(sealed: string): string {
  return formatHttpOnlyCookie(OAUTH_COOKIE_NAME, sealed, {
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
    sameSite: "Lax",
  });
}

export function buildClearOAuthStateCookie(): string {
  return formatHttpOnlyCookie(OAUTH_COOKIE_NAME, "", {
    path: OAUTH_COOKIE_PATH,
    maxAge: 0,
    sameSite: "Lax",
  });
}

/** Reads the `gaps_oauth` cookie value from a request's `Cookie` header. */
export function extractOAuthCookie(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${OAUTH_COOKIE_NAME}=`)) {
      const value = trimmed.slice(OAUTH_COOKIE_NAME.length + 1).trim();
      return value || null;
    }
  }
  return null;
}
