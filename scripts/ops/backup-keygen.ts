/**
 * Session 10: pnpm ops:backup:keygen — makes the RSA-4096 key pair backups are encrypted to.
 * The public key stays on this Mac (~/.gaps/backup-public.pem); move the private key somewhere
 * offline (a password manager, a USB key) and delete it here. Only ops:restore-check needs it.
 * Refuses to overwrite an existing key.
 */
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { argValue, expandHome } from "./ops-env";

const dir = path.resolve(expandHome(argValue("--dir") ?? "~/.gaps"));
const pub = path.join(dir, "backup-public.pem");
const priv = path.join(dir, "backup-private.pem");
if (fs.existsSync(pub) || fs.existsSync(priv)) {
  process.stderr.write(`ops:backup:keygen: a key already exists in ${dir}; not overwriting.\n`);
  process.exit(1);
}
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 4096,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
fs.writeFileSync(pub, publicKey, { mode: 0o644 });
fs.writeFileSync(priv, privateKey, { mode: 0o600 });
process.stdout.write(
  `ops:backup:keygen: wrote ${pub} (backups encrypt to this) and ${priv}.\n` +
    `Move ${path.basename(priv)} somewhere offline now, then delete it here. Without it no backup can be restored.\n`,
);
