import { describe, expect, it } from "vitest";
import {
  hashPassword,
  hashPasswordSalted,
  hashPin,
  isSaltedPasswordHash,
  verifyPasswordHash,
  verifyPin,
} from "./crypto";

describe("password and PIN hashing", () => {
  it("salted hashes verify the right password and refuse others", async () => {
    const stored = await hashPasswordSalted("correct horse battery");
    expect(isSaltedPasswordHash(stored)).toBe(true);
    expect(stored.split("$")).toHaveLength(6);
    await expect(verifyPasswordHash("correct horse battery", stored)).resolves.toBe(true);
    await expect(verifyPasswordHash("correct horse batterY", stored)).resolves.toBe(false);
  });

  it("uses a fresh salt for every hash, so equal passwords never share a hash", async () => {
    const first = await hashPasswordSalted("same password");
    const second = await hashPasswordSalted("same password");
    expect(first).not.toBe(second);
  });

  it("still verifies legacy hashes used by seeded accounts", async () => {
    const legacy = hashPassword("TeacherDemo2026!");
    expect(isSaltedPasswordHash(legacy)).toBe(false);
    await expect(verifyPasswordHash("TeacherDemo2026!", legacy)).resolves.toBe(true);
    await expect(verifyPasswordHash("nope-nope", legacy)).resolves.toBe(false);
  });

  it("refuses malformed or tampered salted hashes instead of throwing", async () => {
    const stored = await hashPasswordSalted("a good password");
    const parts = stored.split("$");
    const weakN = ["scrypt", "1024", ...parts.slice(2)].join("$");
    const shortKey = [...parts.slice(0, 5), "AAAA"].join("$");
    await expect(verifyPasswordHash("a good password", weakN)).resolves.toBe(false);
    await expect(verifyPasswordHash("a good password", shortKey)).resolves.toBe(false);
    await expect(verifyPasswordHash("a good password", "scrypt$junk")).resolves.toBe(false);
  });

  it("PIN checks return false on a length mismatch instead of throwing", () => {
    expect(verifyPin("333333", hashPin("333333"))).toBe(true);
    expect(verifyPin("333333", "short")).toBe(false);
  });
});
