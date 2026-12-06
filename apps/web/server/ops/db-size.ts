import { resolveDbSizeLimitMb, sql, type DbClient } from "@gaps/db";

/**
 * Session 10: the database's size against the host's limit (DB_SIZE_LIMIT_MB; Supabase free is
 * 500 MB). Amber from 70%, red from 85%. The tick logs a warning from 70%.
 */
export const DB_SIZE_AMBER = 0.7;
export const DB_SIZE_RED = 0.85;

export type DbSizeLevel = "ok" | "amber" | "red" | "unknown";

export interface DbSizeView {
  readonly sizeMb: number;
  readonly limitMb: number | null;
  readonly percent: number | null;
  readonly level: DbSizeLevel;
}

export function classifyDbSize(sizeMb: number, limitMb: number | null): DbSizeView {
  if (limitMb === null || limitMb <= 0) {
    return { sizeMb, limitMb: null, percent: null, level: "unknown" };
  }
  const ratio = sizeMb / limitMb;
  return {
    sizeMb,
    limitMb,
    percent: Math.round(ratio * 1000) / 10,
    level: ratio >= DB_SIZE_RED ? "red" : ratio >= DB_SIZE_AMBER ? "amber" : "ok",
  };
}

export async function describeDbSize(
  db: DbClient,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<DbSizeView> {
  const [row] = (await db.execute(
    sql`SELECT pg_database_size(current_database())::text AS bytes`,
  )) as unknown as Array<{ bytes: string }>;
  const sizeMb = Math.round((Number(row?.bytes ?? 0) / (1024 * 1024)) * 10) / 10;
  return classifyDbSize(sizeMb, resolveDbSizeLimitMb(env));
}
