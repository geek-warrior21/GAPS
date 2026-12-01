import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { getSqlClient } from "./client";
import {
  dbTimeoutKind,
  DEFAULT_DB_LOCK_TIMEOUT_MS,
  DEFAULT_DB_STATEMENT_TIMEOUT_MS,
  resolveDbTimeouts,
  timeoutConnectionParams,
} from "./db-timeouts";
import { loadRootEnv } from "./env";
import { startLockWatchdog } from "./lock-watchdog";

loadRootEnv();
const url = process.env.DATABASE_URL!;
const opened: postgres.Sql[] = [];
const client = (lockMs: number, statementMs: number): postgres.Sql => {
  const sql = postgres(url, {
    max: 1,
    onnotice: () => {},
    connection: timeoutConnectionParams({ lockTimeoutMs: lockMs, statementTimeoutMs: statementMs }),
  });
  opened.push(sql);
  return sql;
};
afterAll(async () => {
  await Promise.all(opened.map((s) => s.end({ timeout: 1 })));
});

const LOCK_KEY = 917_000_000 + Math.floor(Math.random() * 1_000_000);

describe("database wait limits", () => {
  it("reads DB_LOCK_TIMEOUT_MS / DB_STATEMENT_TIMEOUT_MS with safe defaults", () => {
    expect(resolveDbTimeouts({})).toEqual({
      lockTimeoutMs: DEFAULT_DB_LOCK_TIMEOUT_MS,
      statementTimeoutMs: DEFAULT_DB_STATEMENT_TIMEOUT_MS,
    });
    expect(resolveDbTimeouts({ DB_LOCK_TIMEOUT_MS: "250", DB_STATEMENT_TIMEOUT_MS: "0" })).toEqual({
      lockTimeoutMs: 250,
      statementTimeoutMs: 0,
    });
    expect(() => resolveDbTimeouts({ DB_LOCK_TIMEOUT_MS: "5s" })).toThrow(/whole number/);
  });

  it("classifies lock and statement timeouts, also when wrapped as a cause", () => {
    expect(dbTimeoutKind({ code: "55P03" })).toBe("lock_timeout");
    expect(dbTimeoutKind(new Error("x", { cause: { code: "57014" } }))).toBe("statement_timeout");
    expect(dbTimeoutKind({ code: "23505" })).toBeNull();
    expect(dbTimeoutKind(new Error("plain"))).toBeNull();
  });

  it("sets both limits on every app connection", async () => {
    const expected = resolveDbTimeouts();
    const [row] = await getSqlClient()<{ lock: string; statement: string }[]>`
      SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement`;
    const ms = (v: string) =>
      v.endsWith("ms")
        ? Number(v.slice(0, -2))
        : v.endsWith("s")
          ? Number(v.slice(0, -1)) * 1000
          : v.endsWith("min")
            ? Number(v.slice(0, -3)) * 60_000
            : Number(v);
    expect(ms(row!.lock)).toBe(expected.lockTimeoutMs);
    expect(ms(row!.statement)).toBe(expected.statementTimeoutMs);
  });

  it("a wait on a held advisory lock fails fast with lock_timeout, not a hang", async () => {
    const holder = client(0, 0);
    const waiter = client(200, 0);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holding = holder.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
      locked();
      await held;
    });
    await isLocked;
    const started = Date.now();
    const err = await waiter`SELECT pg_advisory_xact_lock(${LOCK_KEY})`.then(
      () => null,
      (e: unknown) => e,
    );
    release();
    await holding;
    expect(dbTimeoutKind(err)).toBe("lock_timeout");
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("a runaway statement is cancelled by statement_timeout", async () => {
    const err = await client(0, 200)`SELECT pg_sleep(2)`.then(
      () => null,
      (e: unknown) => e,
    );
    expect(dbTimeoutKind(err)).toBe("statement_timeout");
  });

  it("the watchdog dumps pg_locks and pg_stat_activity for a test that runs too long", async () => {
    const holder = client(0, 0);
    const waiter = client(3_000, 0);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holding = holder.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(${LOCK_KEY + 1})`;
      locked();
      await held;
    });
    await isLocked;
    const waiting = waiter`SELECT pg_advisory_xact_lock(${LOCK_KEY + 1})`.catch(() => null);

    const dumps: string[] = [];
    const stop = startLockWatchdog({
      label: "fixture test",
      thresholdMs: 300,
      write: (t) => dumps.push(t),
    });
    await new Promise((r) => setTimeout(r, 800));
    await stop();
    release();
    await holding;
    await waiting;

    expect(dumps.length).toBeGreaterThan(0);
    const dump = dumps.join("\n");
    expect(dump).toContain("[lock-watchdog] fixture test still running after");
    expect(dump).toMatch(/advisory ExclusiveLock \(waiting\)/);
    expect(dump).toMatch(/blockedBy=\[\d+\]/);
    expect(dump).toContain("pg_advisory_xact_lock");
    // Queries are parameterised: the dump shows $1, never the bound value.
    expect(dump).not.toContain(String(LOCK_KEY + 1));
  });
});
