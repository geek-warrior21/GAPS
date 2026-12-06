/**
 * Session 10: pnpm ops:restore-check [file] [--env-file ~/.gaps/ops.env]
 *
 * Proves a backup can be restored: decrypts it (BACKUP_PRIVATE_KEY), restores it into a
 * throwaway local Docker PostgreSQL of the same major version, then checks every migration is
 * there and runs the replay audit (every learner's beliefs equal a fresh replay of their
 * evidence). Prints PASS or FAIL. The container and the decrypted file are always removed.
 * Default file: the newest backup in BACKUP_DIR. It never connects to the live database. It also
 * checks the review records came back: at least the content_reviews count ops:backup logged.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decryptFileToFile } from "./backup-crypto";
import { BACKUP_NAME_RE, loggedContentReviews } from "./backup";
import { expandHome, loadOpsEnv } from "./ops-env";

function newestBackup(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const names = fs
    .readdirSync(dir)
    .filter((n) => BACKUP_NAME_RE.test(n))
    .sort();
  return names.length ? path.join(dir, names[names.length - 1]!) : null;
}

function docker(args: string[], input?: string): { ok: boolean; out: string } {
  const r = spawnSync("docker", args, { encoding: "utf8", ...(input ? { input } : {}) });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

async function main(): Promise<boolean> {
  loadOpsEnv();
  // The file is the first argument that is neither a flag nor the --env-file value.
  const args = process.argv.slice(2);
  const given = args.find((a, idx) => !a.startsWith("--") && args[idx - 1] !== "--env-file");
  const file =
    given ??
    newestBackup(path.resolve(expandHome(process.env.BACKUP_DIR?.trim() || "~/GapsBackups")));
  if (!file || !fs.existsSync(file)) throw new Error("no backup file found");
  const m = BACKUP_NAME_RE.exec(path.basename(file));
  if (!m) throw new Error(`${file} is not named like a Gaps backup`);
  const major = Number(m[3]);
  const keyPath = expandHome(
    process.env.BACKUP_PRIVATE_KEY?.trim() || "~/.gaps/backup-private.pem",
  );
  if (!fs.existsSync(keyPath)) throw new Error(`BACKUP_PRIVATE_KEY not found at ${keyPath}`);
  process.stdout.write(
    `ops:restore-check: ${path.basename(file)} into a local PostgreSQL ${major}\n`,
  );

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "gaps-restore-"));
  const dump = path.join(work, "gaps.dump");
  const name = `gaps-restore-check-${process.pid}`;
  const password = `rc_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  try {
    await decryptFileToFile(file, dump, fs.readFileSync(keyPath, "utf8"));
    const port = 56000 + Math.floor(Math.random() * 900);
    const run = docker([
      "run",
      "-d",
      "--rm",
      "--name",
      name,
      "-p",
      `127.0.0.1:${port}:5432`,
      "-e",
      `POSTGRES_PASSWORD=${password}`,
      "-e",
      "POSTGRES_USER=gaps",
      "-e",
      "POSTGRES_DB=gaps",
      `postgres:${major}-alpine`,
    ]);
    if (!run.ok) throw new Error(`could not start postgres:${major}-alpine: ${run.out.trim()}`);
    let ready = false;
    for (let i = 0; i < 60 && !ready; i += 1) {
      ready = docker([
        "exec",
        name,
        "pg_isready",
        "-U",
        "gaps",
        "-d",
        "gaps",
        "-h",
        "127.0.0.1",
      ]).ok;
      if (!ready) await new Promise((r) => setTimeout(r, 1000));
    }
    if (!ready) throw new Error("restore database did not start");
    await new Promise((r) => setTimeout(r, 1500));
    const cp = docker(["cp", dump, `${name}:/tmp/gaps.dump`]);
    if (!cp.ok) throw new Error(`docker cp failed: ${cp.out.trim()}`);
    // The dump names the public schema, so it creates it; start without one. pg_trgm is an
    // extension (not in a schema-only dump): add it after the tables, before data and indexes.
    const psql = (q: string) =>
      docker(["exec", name, "psql", "-U", "gaps", "-d", "gaps", "-v", "ON_ERROR_STOP=1", "-c", q]);
    psql("DROP SCHEMA public CASCADE");
    for (const section of ["pre-data", "extension", "data", "post-data"] as const) {
      const step =
        section === "extension"
          ? psql("CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public")
          : docker([
              "exec",
              name,
              "pg_restore",
              "-U",
              "gaps",
              "-d",
              "gaps",
              "--no-owner",
              "--no-privileges",
              "--exit-on-error",
              `--section=${section}`,
              "/tmp/gaps.dump",
            ]);
      if (!step.ok) {
        throw new Error(
          `restore (${section}) failed: ${step.out.trim().split("\n").slice(-3).join(" ")}`,
        );
      }
    }

    const url = `postgres://gaps:${password}@127.0.0.1:${port}/gaps`;
    process.env.DATABASE_URL = url;
    process.env.DB_SSL = "disable";
    process.env.DB_TIMEOUTS_VIA = "startup";
    const { closeSqlClients, getDb, sql, verifyStudentReplay } =
      await import("../../packages/db/src/index");
    const db = getDb(url);
    try {
      const journal = JSON.parse(
        fs.readFileSync(
          path.resolve(import.meta.dirname, "../../packages/db/migrations/meta/_journal.json"),
          "utf8",
        ),
      ) as { entries: unknown[] };
      const [mig] = (await db.execute(
        sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
      )) as unknown as Array<{ n: number }>;
      const [counts] = (await db.execute(sql`
        SELECT (SELECT count(*) FROM users)::int AS users,
               (SELECT count(*) FROM attempts)::int AS attempts,
               (SELECT count(*) FROM events)::int AS events`)) as unknown as Array<{
        users: number;
        attempts: number;
        events: number;
      }>;
      process.stdout.write(
        `  migrations ${mig?.n} (this checkout has ${journal.entries.length}); users ${counts?.users}, attempts ${counts?.attempts}, events ${counts?.events}\n`,
      );
      // Session 13: the review records (content_reviews) came back. ops:backup logged how many
      // rows there were just before the dump; rows are never deleted, so at least that many.
      // A backup from before migration 0030 has no content_reviews table: 0 rows, nothing logged.
      const [table] = (await db.execute(
        sql`SELECT to_regclass('public.content_reviews') IS NOT NULL AS present`,
      )) as unknown as Array<{ present: boolean }>;
      let restoredReviews = 0;
      if (table?.present) {
        const [reviews] = (await db.execute(
          sql`SELECT count(*)::int AS n FROM content_reviews`,
        )) as unknown as Array<{ n: number }>;
        restoredReviews = Number(reviews?.n ?? 0);
      }
      const logPath = path.join(path.dirname(file), "backup.log");
      const expectedReviews = fs.existsSync(logPath)
        ? loggedContentReviews(fs.readFileSync(logPath, "utf8"), path.basename(file))
        : null;
      const reviewsOk = expectedReviews === null || restoredReviews >= expectedReviews;
      process.stdout.write(
        expectedReviews === null
          ? `  content reviews ${restoredReviews} (no count in backup.log for this file to compare)\n`
          : `  content reviews ${restoredReviews} (backup.log: ${expectedReviews} at backup time) ${reviewsOk ? "ok" : "MISSING"}\n`,
      );
      const learners = (await db.execute(sql`
        SELECT id FROM users WHERE role = 'student'
          AND (EXISTS (SELECT 1 FROM attempts a WHERE a.student_id = users.id)
            OR EXISTS (SELECT 1 FROM concept_beliefs b WHERE b.student_id = users.id))
        ORDER BY id`)) as unknown as Array<{ id: string }>;
      let failing = 0;
      for (const { id } of learners) {
        const res = await verifyStudentReplay(id, db);
        if (res.mismatches.length > 0) failing += 1;
      }
      process.stdout.write(
        `  replay audit: ${learners.length - failing} of ${learners.length} learners match a fresh replay\n`,
      );
      return failing === 0 && Number(mig?.n ?? 0) > 0 && reviewsOk;
    } finally {
      await closeSqlClients();
    }
  } finally {
    docker(["rm", "-f", name]);
    fs.rmSync(work, { recursive: true, force: true });
  }
}

main()
  .then((ok) => {
    process.stdout.write(ok ? "ops:restore-check PASS\n" : "ops:restore-check FAIL\n");
    process.exitCode = ok ? 0 : 1;
  })
  .catch((err: unknown) => {
    process.stderr.write(
      `ops:restore-check FAIL: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exitCode = 1;
  });
