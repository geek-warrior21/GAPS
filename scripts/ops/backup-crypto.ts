/**
 * Session 10: backups are encrypted to a public key, so the Mac that makes them cannot read them
 * back; only the offline private key can (pnpm ops:restore-check). Format:
 *
 *   "GAPSBAK1" | uint16 BE key length | RSA-OAEP(SHA-256) wrapped 32-byte key | 12-byte IV |
 *   AES-256-GCM ciphertext | 16-byte GCM tag
 *
 * Streams, so a large dump never sits in memory.
 */
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import fs from "node:fs";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("GAPSBAK1");
const TAG_BYTES = 16;

export async function encryptStreamToFile(
  input: Readable,
  outPath: string,
  publicKeyPem: string,
): Promise<void> {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const wrapped = publicEncrypt(
    {
      key: createPublicKey(publicKeyPem),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    key,
  );
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = fs.createWriteStream(outPath, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, len, wrapped, iv]));
  const withTag = new Transform({
    transform(chunk: Buffer, _enc, done) {
      done(null, cipher.update(chunk));
    },
    flush(done) {
      this.push(cipher.final());
      this.push(cipher.getAuthTag());
      done();
    },
  });
  await pipeline(input, withTag, out);
}

export async function decryptFileToFile(
  inPath: string,
  outPath: string,
  privateKeyPem: string,
): Promise<void> {
  const fd = fs.openSync(inPath, "r");
  const size = fs.fstatSync(fd).size;
  const head = Buffer.alloc(10);
  fs.readSync(fd, head, 0, 10, 0);
  if (!head.subarray(0, 8).equals(MAGIC)) {
    fs.closeSync(fd);
    throw new Error(`${inPath} is not a Gaps backup`);
  }
  const keyLen = head.readUInt16BE(8);
  const wrapped = Buffer.alloc(keyLen);
  fs.readSync(fd, wrapped, 0, keyLen, 10);
  const iv = Buffer.alloc(12);
  fs.readSync(fd, iv, 0, 12, 10 + keyLen);
  const tag = Buffer.alloc(TAG_BYTES);
  fs.readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES);
  fs.closeSync(fd);
  const key = privateDecrypt(
    {
      key: createPrivateKey(privateKeyPem),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    wrapped,
  );
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const start = 10 + keyLen + 12;
  await pipeline(
    fs.createReadStream(inPath, { start, end: size - TAG_BYTES - 1 }),
    decipher,
    fs.createWriteStream(outPath, { mode: 0o600 }),
  );
}
