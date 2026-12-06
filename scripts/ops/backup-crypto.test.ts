import { generateKeyPairSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { decryptFileToFile, encryptStreamToFile } from "./backup-crypto";
import { dockerReachableUrl } from "./backup";
import { launchdPlist } from "./backup-schedule";

/** Session 10: backups are encrypted to a public key; only the private key reads them back. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gaps-backup-test-"));
const keys = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

describe("ops backup encryption (Session 10)", () => {
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("round-trips a multi-chunk stream, and the file holds none of the plaintext", async () => {
    const { publicKey, privateKey } = keys();
    const plain = Buffer.concat([
      Buffer.from("PGDMP gaps learner evidence "),
      randomBytes(300_000),
    ]);
    const enc = path.join(dir, "a.enc");
    const out = path.join(dir, "a.out");
    await encryptStreamToFile(
      Readable.from([plain.subarray(0, 1000), plain.subarray(1000)]),
      enc,
      publicKey,
    );
    const stored = fs.readFileSync(enc);
    expect(stored.subarray(0, 8).toString()).toBe("GAPSBAK1");
    expect(stored.includes(Buffer.from("gaps learner evidence"))).toBe(false);
    expect(fs.statSync(enc).mode & 0o077).toBe(0);
    await decryptFileToFile(enc, out, privateKey);
    expect(fs.readFileSync(out).equals(plain)).toBe(true);
  });

  it("refuses the wrong private key and a tampered file", async () => {
    const { publicKey, privateKey } = keys();
    const enc = path.join(dir, "b.enc");
    await encryptStreamToFile(Readable.from([Buffer.from("x".repeat(5000))]), enc, publicKey);
    await expect(decryptFileToFile(enc, path.join(dir, "b1"), keys().privateKey)).rejects.toThrow();
    const bytes = fs.readFileSync(enc);
    const at = bytes.length - 40;
    bytes[at] = bytes[at]! ^ 0xff;
    fs.writeFileSync(path.join(dir, "b2.enc"), bytes);
    await expect(
      decryptFileToFile(path.join(dir, "b2.enc"), path.join(dir, "b2"), privateKey),
    ).rejects.toThrow();
  });

  it("points a local database at the Docker host, and leaves a remote one alone", () => {
    expect(dockerReachableUrl("postgres://u:p@localhost:5432/gaps")).toBe(
      "postgres://u:p@host.docker.internal:5432/gaps",
    );
    expect(dockerReachableUrl("postgres://u:p@db.example.supabase.co:5432/postgres")).toBe(
      "postgres://u:p@db.example.supabase.co:5432/postgres",
    );
  });

  it("the launchd job runs ops:backup at the set interval, escaping paths", () => {
    const plist = launchdPlist({
      repo: "/Users/me/Gaps & Co",
      envFile: "/Users/me/.gaps/ops.env",
      hours: 24,
      logFile: "/Users/me/GapsBackups/launchd.log",
      pnpm: "/opt/homebrew/bin/pnpm",
      pathEnv: "/opt/homebrew/bin:/usr/bin:/bin",
    });
    expect(plist).toContain("<integer>86400</integer>");
    expect(plist).toContain("<string>ops:backup</string>");
    expect(plist).toContain("Gaps &amp; Co");
    expect(plist).not.toContain("Gaps & Co");
  });
});
