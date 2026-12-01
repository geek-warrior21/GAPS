import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Legacy pilot hashes. They use one static salt shared by every user and stay only so that
 * seeded demo accounts and existing PIN logins keep working. New learner passwords use
 * hashPasswordSalted below.
 */
const SALT = "gaps_pilot_salt_2026";

export function hashPin(pin: string): string {
  return createHash("sha256").update(`${SALT}:pin:${pin}`).digest("hex");
}

export function hashPassword(password: string): string {
  return scryptSync(password, SALT, 32).toString("hex");
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyPin(pin: string, hash: string): boolean {
  return safeEqual(Buffer.from(hashPin(pin)), Buffer.from(hash));
}

export function verifyPassword(password: string, hash: string): boolean {
  return safeEqual(Buffer.from(hashPassword(password)), Buffer.from(hash));
}

/**
 * Salted password hashes: scrypt with a random 16-byte salt per password.
 * N=2^15, r=8, p=3 is one of the OWASP-listed equivalents of N=2^17, r=8, p=1 and needs
 * 32 MiB per hash instead of 128 MiB. Stored as scrypt$N$r$p$salt$key (base64url).
 */
const SCRYPT_PREFIX = "scrypt";
// OWASP password storage guidance for scrypt: N=2^17, r=8, p=1. Each hash stores its own
// parameters, so a later rehash-on-login can raise them without breaking older hashes.
const SCRYPT_N = 2 ** 17;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_BYTES = 32;
const SCRYPT_SALT_BYTES = 16;

interface ScryptParams {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

function scryptAsync(
  password: string,
  salt: Buffer,
  keyBytes: number,
  params: ScryptParams,
): Promise<Buffer> {
  // scrypt needs 128 * N * r bytes; allow twice that so valid parameters never hit the cap.
  const maxmem = 256 * params.N * params.r;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyBytes, { ...params, maxmem }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export function isSaltedPasswordHash(stored: string): boolean {
  return stored.startsWith(`${SCRYPT_PREFIX}$`);
}

export async function hashPasswordSalted(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const params = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P };
  const key = await scryptAsync(password, salt, SCRYPT_KEY_BYTES, params);
  return [
    SCRYPT_PREFIX,
    String(params.N),
    String(params.r),
    String(params.p),
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

function parseSaltedHash(
  stored: string,
): { params: ScryptParams; salt: Buffer; key: Buffer } | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== SCRYPT_PREFIX) return null;
  const [, nText, rText, pText, saltText, keyText] = parts;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  const isPowerOfTwo = Number.isInteger(N) && N > 1 && (N & (N - 1)) === 0;
  if (!isPowerOfTwo || N < 2 ** 14 || N > 2 ** 20) return null;
  if (!Number.isInteger(r) || r < 1 || r > 32) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;
  const salt = Buffer.from(saltText ?? "", "base64url");
  const key = Buffer.from(keyText ?? "", "base64url");
  if (salt.length < 16 || key.length < 16 || key.length > 64) return null;
  return { params: { N, r, p }, salt, key };
}

/** Verifies a password against a salted hash, falling back to the legacy format. */
export async function verifyPasswordHash(password: string, stored: string): Promise<boolean> {
  if (!isSaltedPasswordHash(stored)) {
    return verifyPassword(password, stored);
  }
  const parsed = parseSaltedHash(stored);
  if (!parsed) return false;
  const computed = await scryptAsync(password, parsed.salt, parsed.key.length, parsed.params);
  return safeEqual(computed, parsed.key);
}
