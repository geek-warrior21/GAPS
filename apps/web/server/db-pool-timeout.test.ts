import { afterAll, describe, expect, it, vi } from "vitest";
import {
  acquiringStackFrames,
  closeSqlClients,
  getDb,
  isPoolAcquireTimeout,
  loadRootEnv,
  resolvePoolAcquireTimeoutMs,
  sql,
  type DbClient,
} from "@gaps/db";
import { errorResponse } from "./api";
import { log } from "./log";

loadRootEnv();
// A pool of its own (own URL), created with a short acquire limit.
process.env.DB_POOL_ACQUIRE_TIMEOUT_MS = "300";
const base = process.env.DATABASE_URL!;
const db = getDb(`${base}${base.includes("?") ? "&" : "?"}application_name=gaps-pool-timeout-test`);
afterAll(async () => {
  await closeSqlClients();
});

async function outerQueryInsideTransaction(db: DbClient): Promise<unknown> {
  return db.transaction(async () => {
    // The bug pattern: a query on the pool (not the transaction) while the transaction holds the
    // only connection. Without an acquire limit this waits forever.
    await db.execute(sql`SELECT ${"secret-value-123"}::text AS v`);
  });
}

describe("connection-acquire timeout (DB pool safety)", () => {
  it("fails a pool wait with QUEUE_TIMEOUT, answers 503 DB_POOL_TIMEOUT and logs the waiting stack without SQL values", async () => {
    expect(resolvePoolAcquireTimeoutMs({})).toBe(5_000);
    expect(resolvePoolAcquireTimeoutMs({ DB_POOL_ACQUIRE_TIMEOUT_MS: "0" })).toBe(0);

    // Five requests (the pool size) each hold a connection in a transaction and wait for another.
    const started = Date.now();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        outerQueryInsideTransaction(db).then(
          () => null,
          (e: unknown) => e,
        ),
      ),
    );
    expect(Date.now() - started).toBeLessThan(5_000);
    const err = results.find((e) => isPoolAcquireTimeout(e));
    expect(err).toBeDefined();

    const spy = vi.spyOn(log, "error").mockImplementation(() => {});
    const res = errorResponse(err);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: "DB_POOL_TIMEOUT", message: "The server is busy. Please try again." },
    });
    const [event, fields] = spy.mock.calls[0]!;
    expect(event).toBe("db.pool_timeout");
    const logged = JSON.stringify(fields);
    expect(logged).not.toContain("secret-value-123");
    expect(logged).not.toMatch(/SELECT/i);
    const frames = acquiringStackFrames(err);
    // The waiting query's own line (the pool query inside the transaction) is in the frames.
    expect(frames.some((f) => /db-pool-timeout\.test\.ts:\d+/.test(f))).toBe(true);
    expect(JSON.stringify(fields)).toContain("db-pool-timeout.test.ts");
    spy.mockRestore();
  });
});
