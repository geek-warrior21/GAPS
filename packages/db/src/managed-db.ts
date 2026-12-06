import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import type { DbClient } from "./client";
import { resolveDbConnectionSettings } from "./connection-settings";
import { resolveDbTimeouts } from "./db-timeouts";

/** Supabase's Data API roles: Gaps' tables are never readable through them (migration 0026). */
export const SUPABASE_API_ROLES = ["anon", "authenticated"] as const;

const migrationsDir = (): string =>
  resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");

/**
 * Re-applies migration 0026 (idempotent): run after every migration run so tables added later
 * are revoked too. A no-op where the roles do not exist.
 */
export async function revokeSupabaseApiRoles(db: DbClient): Promise<void> {
  const body = readFileSync(resolve(migrationsDir(), "0026_revoke_supabase_api_roles.sql"), "utf8");
  await db.execute(sql.raw(body));
}

/**
 * DB_TIMEOUTS_VIA=role: stores lock_timeout and statement_timeout as the connecting role's
 * defaults, so every new session gets them even through a pooler that refuses startup parameters.
 * Returns whether anything was set.
 */
export async function applyRoleTimeouts(
  db: DbClient,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  if (resolveDbConnectionSettings(env).timeoutsVia !== "role") return false;
  const t = resolveDbTimeouts({ ...env });
  // Values are whole numbers (validated); SET does not take bind parameters.
  await db.execute(sql.raw(`ALTER ROLE CURRENT_USER SET lock_timeout = ${t.lockTimeoutMs}`));
  await db.execute(
    sql.raw(`ALTER ROLE CURRENT_USER SET statement_timeout = ${t.statementTimeoutMs}`),
  );
  return true;
}
