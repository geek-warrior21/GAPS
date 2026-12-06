/**
 * Session 10: connection settings for any managed PostgreSQL (Supabase, Azure Flexible Server, a
 * VPS), chosen by environment alone.
 *
 * - DB_SSL: `require` (encrypt, any certificate), `verify-full` (encrypt and verify the server
 *   certificate and host name), or `disable`. Default: `require` when NODE_ENV=production, else
 *   whatever DATABASE_URL says (local Docker has no TLS).
 * - DB_POOL_MAX: connections per app process (default 10). Keep it under the host's limit, e.g. a
 *   Supabase session pooler's pool size.
 * - DB_CONNECT_TIMEOUT_SECONDS: default 10 in production (TLS to another region), 2 locally.
 * - DB_TIMEOUTS_VIA: `startup` (default) sends lock_timeout and statement_timeout with each new
 *   connection; `role` sends nothing and `pnpm db:migrate` stores them as the database role's
 *   defaults instead, for a connection pooler that refuses startup parameters.
 */
export type DbSslMode = "require" | "verify-full" | "disable";
export type DbTimeoutsVia = "startup" | "role";

export interface DbConnectionSettings {
  /** undefined: leave it to DATABASE_URL (sslmode=...). */
  readonly ssl: DbSslMode | undefined;
  readonly poolMax: number;
  readonly connectTimeoutSeconds: number;
  readonly timeoutsVia: DbTimeoutsVia;
}

export const DEFAULT_DB_POOL_MAX = 10;

function readInt(
  env: Readonly<Record<string, string | undefined>>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw new Error(`${key} must be a whole number from ${min} to ${max}`);
  }
  return Number(raw);
}

export function resolveDbConnectionSettings(
  env: Readonly<Record<string, string | undefined>> = process.env,
): DbConnectionSettings {
  const production = env.NODE_ENV === "production";
  const rawSsl = env.DB_SSL?.trim();
  let ssl: DbSslMode | undefined;
  if (rawSsl === "require" || rawSsl === "verify-full" || rawSsl === "disable") ssl = rawSsl;
  else if (rawSsl) throw new Error("DB_SSL must be require, verify-full or disable");
  else ssl = production ? "require" : undefined;

  const rawVia = env.DB_TIMEOUTS_VIA?.trim();
  if (rawVia && rawVia !== "startup" && rawVia !== "role") {
    throw new Error("DB_TIMEOUTS_VIA must be startup or role");
  }
  return {
    ssl,
    poolMax: readInt(env, "DB_POOL_MAX", DEFAULT_DB_POOL_MAX, 1, 100),
    connectTimeoutSeconds: readInt(env, "DB_CONNECT_TIMEOUT_SECONDS", production ? 10 : 2, 1, 120),
    timeoutsVia: rawVia === "role" ? "role" : "startup",
  };
}

/** The postgres.js `ssl` option for a mode. */
export function postgresSslOption(
  mode: DbSslMode | undefined,
): "require" | "verify-full" | false | undefined {
  if (mode === undefined) return undefined;
  return mode === "disable" ? false : mode;
}

/** The host's database size limit (DB_SIZE_LIMIT_MB) for the size watch; null when unset. */
export function resolveDbSizeLimitMb(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number | null {
  const raw = env.DB_SIZE_LIMIT_MB?.trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw) || Number(raw) < 1) {
    throw new Error("DB_SIZE_LIMIT_MB must be a whole number of megabytes");
  }
  return Number(raw);
}
