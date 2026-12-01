import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

/**
 * Staff TOTP (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits) and the at-rest encryption of
 * each secret (AES-256-GCM). Secrets and codes are never logged.
 *
 * Stored format: `<keyVersion>:<iv>:<tag>:<ciphertext>` (base64url parts), so the key can be
 * rotated later: a new key gets a new version and old rows still name the key they need.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the current step and one step either side (clock drift). */
export const TOTP_WINDOW_STEPS = 1;

/** Fixed development key (outside production only). Never use it for real staff accounts. */
export const DEV_TOTP_KEY_VERSION = "dev";
const DEV_TOTP_KEY = createHash("sha256").update("gaps-dev-totp-key-v1").digest();

export interface TotpKey {
  readonly version: string;
  readonly key: Buffer;
}

export type TotpKeyResolution =
  | { readonly ok: true; readonly key: TotpKey; readonly isDevKey: boolean }
  | { readonly ok: false; readonly reason: "missing" | "invalid" };

/**
 * TOTP_SECRET_KEY (32 bytes, base64) with TOTP_SECRET_KEY_VERSION (default "k1"). Without a key,
 * development and the local test harness use the fixed dev key; production fails closed.
 */
export function resolveTotpKey(
  env: Readonly<Record<string, string | undefined>>,
  allowDevKey: boolean,
): TotpKeyResolution {
  const raw = env.TOTP_SECRET_KEY?.trim();
  if (raw) {
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) return { ok: false, reason: "invalid" };
    return {
      ok: true,
      key: { version: env.TOTP_SECRET_KEY_VERSION?.trim() || "k1", key },
      isDevKey: false,
    };
  }
  if (allowDevKey) {
    return { ok: true, key: { version: DEV_TOTP_KEY_VERSION, key: DEV_TOTP_KEY }, isDevKey: true };
  }
  return { ok: false, reason: "missing" };
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) throw new Error("invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random 160-bit secret, base32 (what authenticator apps expect). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStepAt(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

export function totpCodeForStep(secretBase32: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secretBase32)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/**
 * The step a code matches within the window, or null. A step at or before `lastAcceptedStep`
 * never matches, so an accepted code cannot be used again.
 */
export function verifyTotpCode(
  secretBase32: string,
  code: string,
  nowMs: number,
  lastAcceptedStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStepAt(nowMs);
  for (let delta = -TOTP_WINDOW_STEPS; delta <= TOTP_WINDOW_STEPS; delta++) {
    const step = current + delta;
    if (lastAcceptedStep !== null && step <= lastAcceptedStep) continue;
    if (totpCodeForStep(secretBase32, step) === code) return step;
  }
  return null;
}

const b64 = (buf: Buffer) => buf.toString("base64url");

export function encryptTotpSecret(secretBase32: string, key: TotpKey): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key.key, iv);
  const ciphertext = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
  return [key.version, b64(iv), b64(cipher.getAuthTag()), b64(ciphertext)].join(":");
}

/** True when a stored value is in the encrypted format (any key version). */
export function isEncryptedTotpSecret(stored: string): boolean {
  return stored.split(":").length === 4;
}

/** The key version a stored secret was encrypted with, or null for unencrypted values. */
export function totpSecretKeyVersion(stored: string): string | null {
  return isEncryptedTotpSecret(stored) ? (stored.split(":")[0] ?? null) : null;
}

/** Decrypts a stored secret; null when the key version does not match or the data is invalid. */
export function decryptTotpSecret(stored: string, key: TotpKey): string | null {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== key.version) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key.key, Buffer.from(parts[1]!, "base64url"));
    decipher.setAuthTag(Buffer.from(parts[2]!, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[3]!, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
