/**
 * Session 12: pnpm ops:staff-reset-totp --email someone@example.in | --all [--env-file ~/.gaps/ops.env]
 *
 * Resets staff admin authenticators from the Mac, for when no staff admin can sign in to reset one
 * in /console/staff:
 * - --email: one staff admin (lost phone).
 * - --all: every staff admin with an authenticator (TOTP_SECRET_KEY lost or leaked: after setting
 *   a new key on Hostinger and in ~/.gaps/ops.env, every secret encrypted with the old one is
 *   useless).
 * Each one is signed out everywhere and shown a new key at the next sign-in with their password.
 * Audit-logged (actor "ops:staff-reset-totp"). Prints who was reset, never a secret.
 */
import { argValue, describeDatabase, hasFlag, loadOpsEnv } from "./ops-env";

async function main(): Promise<void> {
  const { source } = loadOpsEnv();
  const email = argValue("--email")?.trim().toLowerCase();
  const all = hasFlag("--all");
  if ((email ? 1 : 0) + (all ? 1 : 0) !== 1) {
    throw new Error("usage: pnpm ops:staff-reset-totp --email <address> | --all");
  }
  process.stdout.write(
    `ops:staff-reset-totp: settings from ${source}; database ${describeDatabase(process.env.DATABASE_URL)}\n`,
  );
  const db = await import("../../packages/db/src/index");
  const conn = db.getDb();
  try {
    let ids: string[];
    if (all) {
      ids = (await db.staffAdminsWithTotp(conn)).map((u) => u.id);
    } else {
      const [user] = await conn
        .select({ id: db.users.id, role: db.users.role })
        .from(db.users)
        .where(db.sql`LOWER(${db.users.email}) = ${email}`)
        .limit(1);
      if (!user) throw new Error(`no account with email ${email}`);
      if (user.role !== "staff_admin") {
        throw new Error(`${email} is not a staff admin (only staff admins use an authenticator)`);
      }
      ids = [user.id];
    }
    const reset = await db.resetStaffTotp(conn, {
      userIds: ids,
      actorId: db.OPS_SCRIPT_ACTOR,
      via: "ops_script",
    });
    for (const r of reset) {
      process.stdout.write(
        `ops:staff-reset-totp: reset ${r.email ?? r.userId} (signed out of ${r.sessionsRevoked} session(s)); the next sign-in shows a new key.\n`,
      );
    }
    if (reset.length === 0) process.stdout.write("ops:staff-reset-totp: nobody to reset.\n");
  } finally {
    await db.closeSqlClients();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `ops:staff-reset-totp: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exitCode = 1;
});
