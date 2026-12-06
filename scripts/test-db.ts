/**
 * Tests have their own database, so test runs never leave learners in the database used to try the
 * app. The test database is TEST_DATABASE_URL, or DATABASE_URL with `_test` appended to the
 * database name. Vitest (vitest.config.ts) and Playwright (apps/web/playwright.config.ts) point
 * DATABASE_URL at it.
 *
 *   pnpm test:db:prepare   drop and recreate the test database (name must end in _test), migrate, seed
 *   pnpm test:db:audit     replay audit of every learner in it; exit 1 on any mismatch
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { closeSqlClients, getSqlClient } from "../packages/db/src/client";
import { loadRootEnv } from "../packages/db/src/env";
import { testDatabaseUrl } from "./test-db-url";

const ROOT = path.resolve(import.meta.dirname, "..");

/** Drops and recreates the test database, so each run (and its replay audit) starts clean. */
async function recreateDatabase(url: string, dev: string | undefined): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.replace(/^\//, ""));
  if (dev && new URL(dev).pathname === target.pathname && new URL(dev).host === target.host) {
    throw new Error("Refusing to recreate: the test database is the DATABASE_URL database");
  }
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to recreate ${name}: a test database name ends in _test`);
  }
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = getSqlClient(admin.toString());
  try {
    const quoted = `"${name.replace(/"/g, '""')}"`;
    await sql.unsafe(`drop database if exists ${quoted} with (force)`);
    await sql.unsafe(`create database ${quoted}`);
  } finally {
    await closeSqlClients();
  }
}

function runWithDb(url: string, args: string[]): void {
  const res = spawnSync("pnpm", args, {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

async function prepare(): Promise<void> {
  const dev = process.env.DATABASE_URL;
  const url = testDatabaseUrl(process.env);
  await recreateDatabase(url, dev);
  process.stdout.write(`test database ${new URL(url).pathname.slice(1)}: recreated\n`);
  runWithDb(url, ["-s", "db:migrate"]);
  runWithDb(url, ["-s", "db:seed"]);
}

async function audit(): Promise<void> {
  const url = testDatabaseUrl(process.env);
  process.env.DATABASE_URL = url;
  const { closeSqlClients, getDb, sql, verifyStudentReplay } =
    await import("../packages/db/src/index");
  const db = getDb(url);
  const dbName = new URL(url).pathname.slice(1);
  const rows = (await db.execute(sql`
    select id from users where role = 'student'
      and (exists (select 1 from attempts a where a.student_id = users.id)
        or exists (select 1 from concept_beliefs b where b.student_id = users.id))
    order by id`)) as unknown as Array<{ id: string }>;
  const failing: string[] = [];
  for (const { id } of rows) {
    const res = await verifyStudentReplay(id, db);
    if (res.mismatches.length > 0) {
      failing.push(id);
      if (failing.length <= 10) {
        process.stderr.write(`  ${id}: ${res.mismatches.slice(0, 3).join("; ")}\n`);
      }
    }
  }
  await closeSqlClients();
  if (failing.length > 0) {
    process.stderr.write(
      `replay audit FAILED: ${failing.length} of ${rows.length} learners in ${dbName} do not match a fresh replay.\n`,
    );
    process.exit(1);
  }
  process.stdout.write(
    `replay audit passed: ${rows.length} learners in ${dbName} match a fresh replay.\n`,
  );
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  loadRootEnv();
  const cmd = process.argv[2];
  const run = cmd === "prepare" ? prepare : cmd === "audit" ? audit : null;
  if (!run) {
    process.stderr.write("usage: tsx scripts/test-db.ts prepare|audit\n");
    process.exit(2);
  }
  run().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
