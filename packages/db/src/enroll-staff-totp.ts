import {
  closeSqlClients,
  encryptTotpSecret,
  eq,
  generateTotpSecret,
  getDb,
  loadRootEnv,
  resolveTotpKey,
  users,
} from "./index";

/**
 * Enrols (or re-keys) TOTP for one staff admin: `pnpm staff:totp -- --email someone@school.org`.
 * Prints the new secret and an otpauth:// URI once, for an authenticator app. The secret is
 * stored encrypted with TOTP_SECRET_KEY (the development key outside production). No SMS or email.
 */
loadRootEnv();
const emailArg = process.argv.indexOf("--email");
const email = emailArg >= 0 ? process.argv[emailArg + 1]?.trim().toLowerCase() : undefined;
if (!email) {
  process.stderr.write("Usage: pnpm staff:totp -- --email <staff admin email>\n");
  process.exit(1);
}

const resolved = resolveTotpKey(process.env, process.env.NODE_ENV !== "production");
if (!resolved.ok) {
  process.stderr.write(`TOTP_SECRET_KEY is ${resolved.reason}; set a 32-byte base64 key first.\n`);
  process.exit(1);
}

const db = getDb();
const [user] = await db
  .select({ id: users.id, role: users.role })
  .from(users)
  .where(eq(users.email, email))
  .limit(1);
if (!user || user.role !== "staff_admin") {
  process.stderr.write("No staff admin account has that email.\n");
  await closeSqlClients();
  process.exit(1);
}

const secret = generateTotpSecret();
await db
  .update(users)
  .set({ totpSecretEnc: encryptTotpSecret(secret, resolved.key), totpLastStep: null })
  .where(eq(users.id, user.id));
await closeSqlClients();

const uri = `otpauth://totp/Gaps:${encodeURIComponent(email)}?secret=${secret}&issuer=Gaps&algorithm=SHA1&digits=6&period=30`;
process.stdout.write(
  `TOTP enrolled for ${email} (key version ${resolved.key.version}${resolved.isDevKey ? ", development key" : ""}).\n` +
    `Secret (shown once): ${secret}\n${uri}\n`,
);
