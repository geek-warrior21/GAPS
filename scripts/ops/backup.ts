/**
 * Session 10: pnpm ops:backup [--env-file ~/.gaps/ops.env]
 *
 * 1. pg_dump of Gaps' own schemas (public, drizzle; not a host's auth/storage schemas), run in the
 *    official postgres Docker image of the server's major version, custom format, compressed.
 * 2. Encrypted to BACKUP_PUBLIC_KEY (pnpm ops:backup:keygen) as it streams; nothing unencrypted
 *    touches the disk.
 * 3. Size printed and appended to BACKUP_DIR/backup.log; copies older than BACKUP_KEEP_DAYS (14)
 *    removed.
 * 4. A second copy: SFTP to BACKUP_SFTP_TARGET (Hostinger: user@host:path, port BACKUP_SFTP_PORT,
 *    key-based login), else BACKUP_SECOND_DIR.
 * 5. HEALTHCHECK_BACKUP_URL pinged (success, or /fail).
 *
 * Exits non-zero on any failure. Never prints the database password.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { encryptStreamToFile } from "./backup-crypto";
import { describeDatabase, expandHome, hasFlag, loadOpsEnv, pingHealthcheck } from "./ops-env";

export interface BackupResult {
  readonly file: string;
  readonly bytes: number;
  readonly serverMajor: number;
  readonly secondCopy: string;
}

const DAY = 24 * 60 * 60 * 1000;
export const BACKUP_NAME_RE = /^gaps-(\d{8})-(\d{6})-pg(\d+)\.dump\.enc$/;

function stamp(d: Date): string {
  const iso = d.toISOString().replace(/[-:]/g, "").replace("T", "-");
  return iso.slice(0, 15);
}

/** The URL as seen from inside a Docker container on this Mac. */
export function dockerReachableUrl(url: string): string {
  const u = new URL(url);
  if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1") {
    u.hostname = "host.docker.internal";
  }
  return u.toString();
}

export async function serverMajorVersion(): Promise<number> {
  return (await sourceFacts()).major;
}

/**
 * The server's major version, and the content_reviews row count just before the dump (Session 13:
 * the review records; rows are never deleted, so a restore must have at least this many).
 */
export async function sourceFacts(): Promise<{ major: number; contentReviews: number | null }> {
  const { closeSqlClients, getDb, sql } = await import("../../packages/db/src/index");
  try {
    const [row] = (await getDb().execute(
      sql`SELECT current_setting('server_version_num')::int AS v,
                 to_regclass('public.content_reviews') IS NOT NULL AS has_reviews`,
    )) as unknown as Array<{ v: number; has_reviews: boolean }>;
    let contentReviews: number | null = null;
    if (row?.has_reviews) {
      const [c] = (await getDb().execute(
        sql`SELECT count(*)::int AS n FROM content_reviews`,
      )) as unknown as Array<{ n: number }>;
      contentReviews = Number(c?.n ?? 0);
    }
    return { major: Math.floor(Number(row?.v ?? 0) / 10000), contentReviews };
  } finally {
    await closeSqlClients();
  }
}

/** The tab-separated `content_reviews=N` field ops:backup writes to backup.log for a backup. */
export function loggedContentReviews(logText: string, backupName: string): number | null {
  for (const line of logText.split("\n")) {
    const fields = line.split("\t");
    if (fields[1] !== backupName) continue;
    const field = fields.find((f) => f.startsWith("content_reviews="));
    if (field) return Number(field.slice("content_reviews=".length));
  }
  return null;
}

function backupDir(): string {
  return path.resolve(expandHome(process.env.BACKUP_DIR?.trim() || "~/GapsBackups"));
}

function pruneOld(dir: string, keepDays: number, now: Date): string[] {
  const removed: string[] = [];
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = BACKUP_NAME_RE.exec(name);
    if (!m) continue;
    const taken = Date.UTC(
      Number(m[1]!.slice(0, 4)),
      Number(m[1]!.slice(4, 6)) - 1,
      Number(m[1]!.slice(6, 8)),
    );
    if (now.getTime() - taken > keepDays * DAY) {
      fs.rmSync(path.join(dir, name));
      removed.push(name);
    }
  }
  return removed;
}

function sftpCopy(file: string, target: string, port: string, keepDays: number): string {
  const [host, remoteDir = "gaps-backups"] = target.split(/:(.*)/s, 2) as [string, string?];
  const batch = [`-mkdir ${remoteDir}`, `put ${file} ${remoteDir}/`, `ls -1 ${remoteDir}`].join(
    "\n",
  );
  const res = spawnSync("sftp", ["-q", "-b", "-", "-P", port, "-o", "BatchMode=yes", host], {
    input: batch,
    encoding: "utf8",
  });
  if (res.status !== 0) throw new Error(`sftp upload failed (exit ${res.status})`);
  // Remote copies older than the same retention are removed too.
  const now = Date.now();
  const stale = res.stdout
    .split("\n")
    .map((l) => path.basename(l.trim()))
    .filter((n) => {
      const m = BACKUP_NAME_RE.exec(n);
      if (!m) return false;
      const t = Date.UTC(+m[1]!.slice(0, 4), +m[1]!.slice(4, 6) - 1, +m[1]!.slice(6, 8));
      return now - t > keepDays * DAY;
    });
  if (stale.length > 0) {
    spawnSync("sftp", ["-q", "-b", "-", "-P", port, "-o", "BatchMode=yes", host], {
      input: stale.map((n) => `-rm ${remoteDir}/${n}`).join("\n"),
      encoding: "utf8",
    });
  }
  return `sftp ${host}:${remoteDir}`;
}

export async function runBackup(now: Date = new Date()): Promise<BackupResult> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pubPath = expandHome(process.env.BACKUP_PUBLIC_KEY?.trim() || "~/.gaps/backup-public.pem");
  if (!fs.existsSync(pubPath)) {
    throw new Error(`BACKUP_PUBLIC_KEY not found at ${pubPath}; run pnpm ops:backup:keygen`);
  }
  const publicKey = fs.readFileSync(pubPath, "utf8");
  const keepDays = Math.max(1, Number(process.env.BACKUP_KEEP_DAYS?.trim() || "14"));
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const { major, contentReviews } = await sourceFacts();
  if (major < 12) throw new Error(`unexpected server version ${major}`);
  const file = path.join(dir, `gaps-${stamp(now)}-pg${major}.dump.enc`);
  const ssl = process.env.DB_SSL?.trim();

  // The URL reaches pg_dump through the environment, never the command line (ps shows that).
  const child = spawn(
    "docker",
    [
      "run",
      "--rm",
      "-i",
      "-e",
      "GAPS_DUMP_URL",
      ...(ssl === "require" || ssl === "verify-full" ? ["-e", "PGSSLMODE=require"] : []),
      `postgres:${major}-alpine`,
      "sh",
      "-c",
      'exec pg_dump --dbname="$GAPS_DUMP_URL" --schema=public --schema=drizzle --format=custom --compress=6 --no-owner --no-privileges',
    ],
    {
      env: { ...process.env, GAPS_DUMP_URL: dockerReachableUrl(url) },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stderr = "";
  child.stderr.on("data", (d: Buffer) => {
    stderr += d.toString();
  });
  const exited = new Promise<number>((resolve) => child.on("close", (code) => resolve(code ?? 1)));
  try {
    await encryptStreamToFile(child.stdout, file, publicKey);
  } catch (err) {
    fs.rmSync(file, { force: true });
    throw err;
  }
  const code = await exited;
  const bytes = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (code !== 0 || bytes < 1024) {
    fs.rmSync(file, { force: true });
    // pg_dump's message, minus anything that looks like a connection string.
    const reason = stderr
      .replace(/postgres(ql)?:\/\/\S+/g, "<url>")
      .trim()
      .split("\n")
      .slice(-2)
      .join(" ");
    throw new Error(`pg_dump failed (exit ${code}): ${reason || "no output"}`);
  }

  let secondCopy = "none";
  const sftpTarget = process.env.BACKUP_SFTP_TARGET?.trim();
  const secondDir = process.env.BACKUP_SECOND_DIR?.trim();
  if (sftpTarget) {
    secondCopy = sftpCopy(
      file,
      sftpTarget,
      process.env.BACKUP_SFTP_PORT?.trim() || "65002",
      keepDays,
    );
  } else if (secondDir) {
    const target = path.resolve(expandHome(secondDir));
    fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    fs.copyFileSync(file, path.join(target, path.basename(file)));
    pruneOld(target, keepDays, now);
    secondCopy = target;
  }

  const removed = pruneOld(dir, keepDays, now);
  fs.appendFileSync(
    path.join(dir, "backup.log"),
    `${now.toISOString()}\t${path.basename(file)}\t${bytes}\tsecond=${secondCopy}\tpruned=${removed.length}` +
      (contentReviews === null ? "" : `\tcontent_reviews=${contentReviews}`) +
      "\n",
  );
  return { file, bytes, serverMajor: major, secondCopy };
}

const isEntrypoint = process.argv[1]?.endsWith("backup.ts") ?? false;
if (isEntrypoint) {
  const { source } = loadOpsEnv();
  process.stdout.write(
    `ops:backup: settings from ${source}; database ${describeDatabase(process.env.DATABASE_URL)}\n`,
  );
  if (hasFlag("--help")) process.exit(0);
  runBackup()
    .then(async (r) => {
      process.stdout.write(
        `ops:backup: ${path.basename(r.file)} ${(r.bytes / 1024 / 1024).toFixed(2)} MB (PostgreSQL ${r.serverMajor}), encrypted; second copy: ${r.secondCopy}\n`,
      );
      await pingHealthcheck(process.env.HEALTHCHECK_BACKUP_URL, true);
    })
    .catch(async (err: unknown) => {
      process.stderr.write(
        `ops:backup FAILED: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      await pingHealthcheck(process.env.HEALTHCHECK_BACKUP_URL, false);
      process.exitCode = 1;
    });
}
