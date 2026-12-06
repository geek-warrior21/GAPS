/**
 * Session 10: settings for the ops scripts (migrate, first-staff, backup, restore-check). They run
 * on the founder's Mac against the production database, so they read a separate file, never the
 * repo's development .env by accident:
 *
 *   --env-file <path>, or GAPS_OPS_ENV=<path>, or ~/.gaps/ops.env (chmod 600).
 *
 * Only when none exists do they fall back to the repo .env (development), and they say so.
 * Values already set in the shell win. The target database is printed (host and name, never the
 * password) before anything runs.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadRootEnv, parseEnvContent } from "../../packages/db/src/env";

export const DEFAULT_OPS_ENV = path.join(os.homedir(), ".gaps", "ops.env");

export function argValue(name: string, argv: readonly string[] = process.argv): string | null {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1]!.startsWith("--")) return argv[i + 1]!;
  const eq = argv.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : null;
}

export function hasFlag(name: string, argv: readonly string[] = process.argv): boolean {
  return argv.includes(name);
}

export function loadOpsEnv(): { source: string } {
  const explicit = argValue("--env-file") ?? process.env.GAPS_OPS_ENV ?? null;
  const file = explicit ?? (fs.existsSync(DEFAULT_OPS_ENV) ? DEFAULT_OPS_ENV : null);
  if (file) {
    if (!fs.existsSync(file)) throw new Error(`ops env file not found: ${file}`);
    const mode = fs.statSync(file).mode & 0o077;
    if (mode !== 0 && process.platform !== "win32") {
      process.stderr.write(`warning: ${file} is readable by others; run chmod 600 on it.\n`);
    }
    for (const [k, v] of Object.entries(parseEnvContent(fs.readFileSync(file, "utf8")))) {
      if (process.env[k] === undefined) process.env[k] = v;
    }
    return { source: file };
  }
  loadRootEnv();
  return { source: "repo .env (development)" };
}

/** host:port/database of a postgres URL, without user or password. */
export function describeDatabase(url: string | undefined): string {
  if (!url) return "(DATABASE_URL not set)";
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

export function expandHome(p: string): string {
  return p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;
}

/** GET a Healthchecks.io-style URL (https only, no body); "/fail" is appended on failure. */
export async function pingHealthcheck(url: string | undefined, ok: boolean): Promise<void> {
  const base = url?.trim();
  if (!base || !base.startsWith("https://")) return;
  try {
    await fetch(ok ? base : `${base.replace(/\/$/, "")}/fail`, {
      method: "GET",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    process.stderr.write("warning: healthcheck ping failed\n");
  }
}
