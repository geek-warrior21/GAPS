/**
 * Session 10: pnpm ops:first-staff --email you@example.in --name "Your Name" [--org "Gaps pilot"]
 *   [--env-file ~/.gaps/ops.env] [--password-stdin]
 *
 * Creates a staff admin (and the organisation, if none exists yet). The password is typed at a
 * hidden prompt (or read from stdin with --password-stdin; at least 12 characters) and stored
 * hashed. No TOTP secret is made here: at the first sign-in on /staff-login the server shows a new
 * key to add to an authenticator app, and the first valid code confirms it.
 * Refuses an email that already has an account.
 */
import readline from "node:readline";
import { randomInt } from "node:crypto";
import { argValue, describeDatabase, hasFlag, loadOpsEnv } from "./ops-env";

const MIN_PASSWORD = 12;

async function readPassword(): Promise<string> {
  if (hasFlag("--password-stdin")) {
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks)
      .toString("utf8")
      .replace(/\r?\n$/, "");
  }
  const ask = (prompt: string) =>
    new Promise<string>((resolve) => {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true,
      });
      const out = rl as unknown as { _writeToOutput: (s: string) => void };
      process.stdout.write(prompt);
      out._writeToOutput = () => {}; // hide what is typed
      rl.question("", (answer) => {
        rl.close();
        process.stdout.write("\n");
        resolve(answer);
      });
    });
  const first = await ask("Password for the new staff admin: ");
  const again = await ask("Type it again: ");
  if (first !== again) throw new Error("the two passwords differ");
  return first;
}

async function main(): Promise<void> {
  const { source } = loadOpsEnv();
  const email = argValue("--email")?.trim().toLowerCase();
  const name = argValue("--name")?.trim();
  const orgName = argValue("--org")?.trim() || "Gaps pilot";
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
    throw new Error('usage: pnpm ops:first-staff --email you@example.in --name "Your Name"');
  }
  process.stdout.write(
    `ops:first-staff: settings from ${source}; database ${describeDatabase(process.env.DATABASE_URL)}\n`,
  );
  const password = await readPassword();
  if (password.length < MIN_PASSWORD) throw new Error(`use at least ${MIN_PASSWORD} characters`);

  const db = await import("../../packages/db/src/index");
  const { makeId, makeUlid } = await import("../../packages/domain/src/index");
  const rng = {
    next: () => randomInt(0, 2 ** 48) / 2 ** 48,
    int: (min: number, max: number) => randomInt(min, max + 1),
    pick: <T>(items: readonly T[]): T => items[randomInt(0, items.length)]!,
    shuffle: <T>(items: readonly T[]): T[] => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = randomInt(0, i + 1);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
  const conn = db.getDb();
  const now = new Date();
  try {
    const [taken] = await conn
      .select({ id: db.users.id })
      .from(db.users)
      .where(db.sql`LOWER(${db.users.email}) = ${email}`)
      .limit(1);
    if (taken) throw new Error("an account with that email already exists");
    const passwordHash = await db.hashPasswordSalted(password);
    const userId = await conn.transaction(async (tx) => {
      let [org] = await tx.select({ id: db.organizations.id }).from(db.organizations).limit(1);
      if (!org) {
        const orgId = `org_${makeUlid(now.getTime(), rng)}`;
        await tx.insert(db.organizations).values({ id: orgId, name: orgName, region: "india" });
        org = { id: orgId };
      }
      const id = makeId("user", now.getTime(), rng);
      await tx.insert(db.users).values({
        id,
        role: "staff_admin",
        orgId: org.id,
        displayName: name,
        email,
        passwordHash,
        status: "active",
        totpSecretEnc: null,
        totpEnrolledAt: null,
      });
      await tx.insert(db.auditLog).values({
        id: `aud_${makeUlid(now.getTime(), rng)}`,
        actorId: id,
        action: "staff_admin_created_by_ops",
        targetType: "user",
        targetId: id,
        metadata: { orgId: org.id },
      });
      return id;
    });
    process.stdout.write(
      `ops:first-staff: staff admin ${userId} created. Sign in at /staff-login with this email and password; it will show a key to add to your authenticator app.\n`,
    );
  } finally {
    await db.closeSqlClients();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `ops:first-staff FAILED: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exitCode = 1;
});
