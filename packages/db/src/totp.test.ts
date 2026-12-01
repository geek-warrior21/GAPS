import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  DEV_TOTP_KEY_VERSION,
  encryptTotpSecret,
  generateTotpSecret,
  isEncryptedTotpSecret,
  resolveTotpKey,
  totpCodeForStep,
  totpSecretKeyVersion,
  totpStepAt,
  verifyTotpCode,
} from "./totp";

// RFC 6238 appendix B, SHA-1 seed "12345678901234567890" (6-digit truncations of its 8-digit codes).
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("staff TOTP (RFC 6238) and secret encryption", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(59_000))).toBe("287082");
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(1_111_111_109_000))).toBe("081804");
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(1_234_567_890_000))).toBe("005924");
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
  });

  it("accepts the current step ±1, nothing further, and never an already-accepted step", () => {
    const now = 1_234_567_890_000;
    const step = totpStepAt(now);
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step), now, null)).toBe(step);
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step - 1), now, null)).toBe(
      step - 1,
    );
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step + 1), now, null)).toBe(
      step + 1,
    );
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step - 2), now, null)).toBeNull();
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step + 2), now, null)).toBeNull();
    // Reuse: once a step is accepted, that code and any earlier one are refused.
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step), now, step)).toBeNull();
    expect(verifyTotpCode(RFC_SECRET, totpCodeForStep(RFC_SECRET, step - 1), now, step)).toBeNull();
    expect(verifyTotpCode(RFC_SECRET, "12345", now, null)).toBeNull();
    expect(verifyTotpCode(RFC_SECRET, "abcdef", now, null)).toBeNull();
  });

  it("encrypts secrets with AES-256-GCM under a versioned key and refuses the wrong key", () => {
    const key = { version: "k1", key: Buffer.alloc(32, 7) };
    const secret = generateTotpSecret();
    const stored = encryptTotpSecret(secret, key);
    expect(stored).not.toContain(secret);
    expect(isEncryptedTotpSecret(stored)).toBe(true);
    expect(totpSecretKeyVersion(stored)).toBe("k1");
    expect(decryptTotpSecret(stored, key)).toBe(secret);
    expect(decryptTotpSecret(stored, { version: "k1", key: Buffer.alloc(32, 8) })).toBeNull();
    expect(decryptTotpSecret(stored, { version: "k2", key: key.key })).toBeNull();
    const [v, iv, tag, ct] = stored.split(":");
    const tampered = [v, iv, tag, `${ct!.slice(0, -2)}AA`].join(":");
    expect(decryptTotpSecret(tampered, key)).toBeNull();
    expect(isEncryptedTotpSecret("JBSWY3DPEHPK3PXP")).toBe(false);
  });

  it("uses TOTP_SECRET_KEY when set, the dev key only when allowed, and fails closed otherwise", () => {
    const good = Buffer.alloc(32, 1).toString("base64");
    const set = resolveTotpKey({ TOTP_SECRET_KEY: good, TOTP_SECRET_KEY_VERSION: "k2" }, false);
    expect(set.ok && set.key.version).toBe("k2");
    expect(set.ok && set.isDevKey).toBe(false);
    expect(resolveTotpKey({ TOTP_SECRET_KEY: "c2hvcnQ=" }, true)).toEqual({
      ok: false,
      reason: "invalid",
    });
    const dev = resolveTotpKey({}, true);
    expect(dev.ok && dev.key.version).toBe(DEV_TOTP_KEY_VERSION);
    expect(resolveTotpKey({}, false)).toEqual({ ok: false, reason: "missing" });
  });
});
