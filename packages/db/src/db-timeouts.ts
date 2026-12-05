import type { Sql } from "postgres";

/**
 * Database wait limits (2026-12-01, before I8). Every connection the app opens sets
 * `lock_timeout` and `statement_timeout`, so a transaction stuck behind a lock (for example the
 * per-learner advisory lock) fails fast with a clear error instead of hanging.
 *
 * Config: DB_LOCK_TIMEOUT_MS (default 5000) and DB_STATEMENT_TIMEOUT_MS (default 30000).
 * 0 disables a limit (Postgres semantics), e.g. for a long one-off migration.
 */
export const DEFAULT_DB_LOCK_TIMEOUT_MS = 5_000;
export const DEFAULT_DB_STATEMENT_TIMEOUT_MS = 30_000;

export interface DbTimeouts {
  readonly lockTimeoutMs: number;
  readonly statementTimeoutMs: number;
}

function readMs(env: Record<string, string | undefined>, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`${key} must be a whole number of milliseconds (0 disables it)`);
  }
  return Number(raw.trim());
}

export function resolveDbTimeouts(
  env: Record<string, string | undefined> = process.env,
): DbTimeouts {
  return {
    lockTimeoutMs: readMs(env, "DB_LOCK_TIMEOUT_MS", DEFAULT_DB_LOCK_TIMEOUT_MS),
    statementTimeoutMs: readMs(env, "DB_STATEMENT_TIMEOUT_MS", DEFAULT_DB_STATEMENT_TIMEOUT_MS),
  };
}

/** Connection parameters postgres.js sends at startup, so every pooled connection gets them. */
export function timeoutConnectionParams(timeouts: DbTimeouts): Record<string, string> {
  return {
    lock_timeout: String(timeouts.lockTimeoutMs),
    statement_timeout: String(timeouts.statementTimeoutMs),
  };
}

/**
 * Connection-acquire limit (2026-12-06, E2E freeze finding): how long a query may wait for a free
 * pooled connection. postgres.js queues pool waits with no limit, so a request that waits for a
 * connection from inside its own transaction (or a saturated pool) used to hang the whole server.
 * Config: DB_POOL_ACQUIRE_TIMEOUT_MS (default 5000; 0 disables). Fires as QUEUE_TIMEOUT.
 */
export const DEFAULT_DB_POOL_ACQUIRE_TIMEOUT_MS = 5_000;

export function resolvePoolAcquireTimeoutMs(
  env: Record<string, string | undefined> = process.env,
): number {
  return readMs(env, "DB_POOL_ACQUIRE_TIMEOUT_MS", DEFAULT_DB_POOL_ACQUIRE_TIMEOUT_MS);
}

/** True when the driver gave up waiting for a pooled connection (also when wrapped as a cause). */
export function isPoolAcquireTimeout(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth += 1) {
    if ((e as { code?: unknown }).code === "QUEUE_TIMEOUT") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * The stack frames of the code that was waiting for the connection, without the message (a
 * Drizzle error message carries the SQL and its parameter values). Drizzle builds its error in the
 * awaiting async chain, so its frames show who asked for the connection.
 */
export function acquiringStackFrames(err: unknown, max = 25): string[] {
  const frames: string[] = [];
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth += 1) {
    const stack = (e as { stack?: unknown }).stack;
    if (typeof stack === "string") {
      for (const line of stack.split("\n")) {
        const t = line.trim();
        if (t.startsWith("at ") && !frames.includes(t)) frames.push(t);
      }
    }
    e = (e as { cause?: unknown }).cause;
  }
  return frames.slice(0, max);
}

export type DbTimeoutKind = "lock_timeout" | "statement_timeout";

function pgErrorOf(err: unknown): { code?: unknown; message?: unknown } | null {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 4; depth += 1) {
    const code = (e as { code?: unknown }).code;
    if (code === "55P03" || code === "57014") return e as { code?: unknown; message?: unknown };
    e = (e as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * Classifies a driver error (or a Drizzle error wrapping one) as a lock or statement timeout.
 * 55P03 lock_not_available is raised by lock_timeout; 57014 query_canceled by statement_timeout
 * (and by explicit cancels, which the app never issues).
 */
export function dbTimeoutKind(err: unknown): DbTimeoutKind | null {
  const pg = pgErrorOf(err);
  if (!pg) return null;
  return pg.code === "55P03" ? "lock_timeout" : "statement_timeout";
}

export interface LockDiagnosticRow {
  readonly pid: number;
  readonly state: string | null;
  readonly waitEvent: string | null;
  readonly blockedBy: number[];
  readonly xactSeconds: number | null;
  readonly query: string;
  readonly locks: string;
}

/**
 * Who holds and who waits for locks in the current database: pg_stat_activity joined with
 * pg_locks. Queries are truncated and are parameterised, so no bound values are shown.
 */
export async function collectLockDiagnostics(sql: Sql): Promise<LockDiagnosticRow[]> {
  const rows = await sql<
    {
      pid: number;
      state: string | null;
      wait_event: string | null;
      blocked_by: number[];
      xact_seconds: number | null;
      query: string;
      locks: string | null;
    }[]
  >`
    SELECT a.pid,
           a.state,
           nullif(concat_ws(':', a.wait_event_type, a.wait_event), '') AS wait_event,
           pg_blocking_pids(a.pid) AS blocked_by,
           round(extract(epoch FROM now() - a.xact_start))::int AS xact_seconds,
           left(regexp_replace(a.query, '\\s+', ' ', 'g'), 160) AS query,
           (SELECT string_agg(l.locktype || ' ' || l.mode || CASE WHEN l.granted THEN '' ELSE ' (waiting)' END, ', ')
              FROM pg_locks l WHERE l.pid = a.pid) AS locks
      FROM pg_stat_activity a
     WHERE a.datname = current_database() AND a.pid <> pg_backend_pid() AND a.backend_type = 'client backend'
     ORDER BY a.xact_start NULLS LAST`;
  return rows.map((r) => ({
    pid: r.pid,
    state: r.state,
    waitEvent: r.wait_event,
    blockedBy: r.blocked_by ?? [],
    xactSeconds: r.xact_seconds,
    query: r.query,
    locks: r.locks ?? "",
  }));
}

export function formatLockDiagnostics(label: string, rows: readonly LockDiagnosticRow[]): string {
  const lines = [`[lock-watchdog] ${label}: ${rows.length} other connection(s)`];
  for (const r of rows) {
    lines.push(
      `  pid ${r.pid} ${r.state ?? "-"} wait=${r.waitEvent ?? "-"} blockedBy=[${r.blockedBy.join(",")}] xact=${r.xactSeconds ?? "-"}s locks={${r.locks}} query=${r.query}`,
    );
  }
  return lines.join("\n");
}
