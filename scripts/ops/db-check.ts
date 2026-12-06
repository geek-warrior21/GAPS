/**
 * Session 10: checks that a PostgreSQL database works the way Gaps needs it to, over the same
 * settings the app uses (DATABASE_URL, DB_SSL, DB_TIMEOUTS_VIA, ...). Run it against a new host
 * before going live, and after changing hosts:
 *
 *   DATABASE_URL=... DB_SSL=require pnpm ops:db-check
 *
 * Checks: TLS, the lock and statement timeouts (they fire, and are the configured values), the
 * per-learner lock (a second transaction waits and times out), pg_trgm, every migration applied,
 * Supabase's Data API roles see no Gaps table, and the database size against DB_SIZE_LIMIT_MB.
 * Prints one line per check; exits 1 if any fails. It writes nothing.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  closeSqlClients,
  dbTimeoutKind,
  getDb,
  learnerLockStatement,
  loadRootEnv,
  resolveDbConnectionSettings,
  resolveDbSizeLimitMb,
  resolveDbTimeouts,
  sql,
} from "../../packages/db/src/index";

loadRootEnv();
const db = getDb();
const results: Array<{ check: string; ok: boolean; detail: string }> = [];
const record = (check: string, ok: boolean, detail: string): void => {
  results.push({ check, ok, detail });
};
const rows = async <T>(q: ReturnType<typeof sql>): Promise<T[]> =>
  (await db.execute(q)) as unknown as T[];

async function main(): Promise<void> {
  const settings = resolveDbConnectionSettings();
  const timeouts = resolveDbTimeouts();

  const [ver] = await rows<{ v: string }>(sql`SELECT current_setting('server_version') AS v`);
  record("server", true, `PostgreSQL ${ver?.v ?? "?"}`);

  const [tls] = await rows<{ ssl: boolean | null }>(
    sql`SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()`,
  );
  const wantTls = settings.ssl === "require" || settings.ssl === "verify-full";
  record(
    "tls",
    !wantTls || tls?.ssl === true,
    `DB_SSL=${settings.ssl ?? "(from URL)"}; this session ${tls?.ssl ? "is" : "is not"} encrypted at the server`,
  );

  const settingRows = await rows<{ name: string; setting: string }>(
    sql`SELECT name, setting FROM pg_settings WHERE name IN ('lock_timeout', 'statement_timeout')`,
  );
  const live = Object.fromEntries(settingRows.map((r) => [r.name, Number(r.setting)]));
  record(
    "timeouts set",
    live.lock_timeout === timeouts.lockTimeoutMs &&
      live.statement_timeout === timeouts.statementTimeoutMs,
    `lock_timeout ${live.lock_timeout} ms (want ${timeouts.lockTimeoutMs}), statement_timeout ${live.statement_timeout} ms (want ${timeouts.statementTimeoutMs}); via ${settings.timeoutsVia}`,
  );

  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = 200`);
      await tx.execute(sql`SELECT pg_sleep(1)`);
    });
    record("statement timeout fires", false, "pg_sleep(1) finished under a 200 ms limit");
  } catch (err) {
    record(
      "statement timeout fires",
      dbTimeoutKind(err) === "statement_timeout",
      dbTimeoutKind(err) ?? String(err),
    );
  }

  // The per-learner lock: a transaction-scoped advisory lock. A second transaction for the same
  // learner waits, and gives up at its lock timeout; once the first commits it gets the lock.
  const learner = `stu_dbcheck_${Date.now()}`;
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  let locked: () => void = () => {};
  const isLocked = new Promise<void>((r) => {
    locked = r;
  });
  const first = db.transaction(async (tx) => {
    await tx.execute(learnerLockStatement(learner));
    locked();
    await held;
  });
  await isLocked;
  const t0 = Date.now();
  let waitOutcome = "acquired while held";
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL lock_timeout = 300`);
      await tx.execute(learnerLockStatement(learner));
    });
  } catch (err) {
    waitOutcome = dbTimeoutKind(err) ?? String(err);
  }
  const waited = Date.now() - t0;
  release();
  await first;
  let afterRelease = false;
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = 1000`);
    await tx.execute(learnerLockStatement(learner));
    afterRelease = true;
  });
  record(
    "learner lock",
    waitOutcome === "lock_timeout" && waited >= 250 && afterRelease,
    `second transaction: ${waitOutcome} after ${waited} ms; after commit: ${afterRelease ? "acquired" : "not acquired"}`,
  );

  const [trgm] = await rows<{ v: string | null }>(
    sql`SELECT extversion AS v FROM pg_extension WHERE extname = 'pg_trgm'`,
  );
  let trgmWorks = false;
  if (trgm?.v) {
    const [s] = await rows<{ s: number }>(
      sql`SELECT word_similarity('fraction', 'adding fractions') AS s`,
    );
    trgmWorks = Number(s?.s) > 0.5;
  }
  record("pg_trgm", trgmWorks, trgm?.v ? `version ${trgm.v}` : "not installed");

  const journal = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../../packages/db/migrations/meta/_journal.json"),
      "utf8",
    ),
  ) as { entries: unknown[] };
  let applied = -1;
  try {
    const [m] = await rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
    );
    applied = Number(m?.n ?? 0);
  } catch {
    applied = 0;
  }
  record(
    "migrations",
    applied === journal.entries.length,
    `${applied} of ${journal.entries.length} applied`,
  );

  const roles = await rows<{ rolname: string }>(
    sql`SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`,
  );
  if (roles.length === 0) {
    record("data API roles", true, "no anon/authenticated roles (not Supabase)");
  } else {
    const [g] = await rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM information_schema.role_table_grants
      WHERE grantee IN ('anon', 'authenticated') AND table_schema = 'public'`);
    record(
      "data API roles",
      Number(g?.n) === 0,
      `${roles.map((r) => r.rolname).join(", ")} hold ${g?.n ?? "?"} grant(s) on public tables`,
    );
  }

  const [size] = await rows<{ bytes: string }>(
    sql`SELECT pg_database_size(current_database())::text AS bytes`,
  );
  const mb = Number(size?.bytes ?? 0) / (1024 * 1024);
  const limit = resolveDbSizeLimitMb();
  record(
    "size",
    limit === null || mb < limit * 0.85,
    limit === null
      ? `${mb.toFixed(1)} MB (DB_SIZE_LIMIT_MB not set)`
      : `${mb.toFixed(1)} MB of ${limit} MB (${((mb / limit) * 100).toFixed(0)}%)`,
  );
}

main()
  .catch((err: unknown) => {
    // The driver's own reason (e.g. a pooler's "unsupported startup parameter") is in `cause`.
    const cause = (err as { cause?: unknown }).cause;
    const reason =
      cause instanceof Error ? cause.message : err instanceof Error ? err.message : String(err);
    const hint = /startup parameter/i.test(reason)
      ? " (this pooler refuses startup parameters: set DB_TIMEOUTS_VIA=role, run pnpm ops:migrate, restart)"
      : "";
    record("connect", false, `${reason}${hint}`);
  })
  .finally(async () => {
    await closeSqlClients();
    for (const r of results) {
      process.stdout.write(`${r.ok ? "PASS" : "FAIL"}  ${r.check.padEnd(24)} ${r.detail}\n`);
    }
    const failed = results.filter((r) => !r.ok).length;
    process.stdout.write(
      failed === 0 ? "ops:db-check passed.\n" : `ops:db-check: ${failed} check(s) failed.\n`,
    );
    process.exitCode = failed === 0 ? 0 : 1;
  });
