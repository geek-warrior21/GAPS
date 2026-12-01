import postgres from "postgres";
import { collectLockDiagnostics, formatLockDiagnostics } from "./db-timeouts";
import { loadRootEnv } from "./env";

export const DEFAULT_LOCK_WATCHDOG_MS = 60_000;

export interface LockWatchdogOptions {
  readonly label: string;
  readonly thresholdMs?: number;
  /** Where the dump goes (default: stderr). */
  readonly write?: (text: string) => void;
  readonly databaseUrl?: string;
}

/**
 * Once `thresholdMs` passes, dumps pg_stat_activity + pg_locks for the current database, then
 * again every `thresholdMs` until stopped. Uses its own single connection (opened only when it
 * fires), so it still works when the app pool is the thing that is stuck. Never throws.
 */
export function startLockWatchdog(options: LockWatchdogOptions): () => Promise<void> {
  const thresholdMs = options.thresholdMs ?? DEFAULT_LOCK_WATCHDOG_MS;
  const write = options.write ?? ((text: string) => process.stderr.write(`${text}\n`));
  let sql: postgres.Sql | null = null;
  let stopped = false;
  let pending: Promise<void> = Promise.resolve();
  let elapsed = 0;

  const dump = async (): Promise<void> => {
    try {
      if (!sql) {
        if (options.databaseUrl === undefined) loadRootEnv();
        const url = options.databaseUrl ?? process.env.DATABASE_URL;
        if (!url) return;
        sql = postgres(url, { max: 1, connect_timeout: 2, idle_timeout: 5, onnotice: () => {} });
      }
      const rows = await collectLockDiagnostics(sql);
      if (!stopped)
        write(
          formatLockDiagnostics(`${options.label} still running after ${elapsed / 1000}s`, rows),
        );
    } catch (err) {
      write(
        `[lock-watchdog] ${options.label}: could not read pg_locks (${err instanceof Error ? err.name : "error"})`,
      );
    }
  };

  const timer = setInterval(() => {
    elapsed += thresholdMs;
    pending = pending.then(dump);
  }, thresholdMs);
  timer.unref();

  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
    if (sql) await sql.end({ timeout: 1 });
  };
}
