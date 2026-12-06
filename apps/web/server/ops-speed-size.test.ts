import { afterAll, describe, expect, it, vi } from "vitest";
import { closeSqlClients, getDb, stepTimings, sql } from "@gaps/db";
import { log } from "./log";
import { classifyDbSize, describeDbSize } from "./ops/db-size";
import { describeStepSpeed, recordStepTiming, STEP_P95_BUDGET_MS } from "./ops/step-speed";
import { runTick } from "./ops/tick";

/** Session 10: database size against the host limit, and step speed p50/p95. */

const db = getDb();

describe("database size and step speed (Session 10)", () => {
  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeSqlClients();
  });

  it("classifies size: amber from 70%, red from 85%, unknown without a limit", () => {
    expect(classifyDbSize(100, 500)).toMatchObject({ level: "ok", percent: 20 });
    expect(classifyDbSize(349, 500).level).toBe("ok");
    expect(classifyDbSize(350, 500)).toMatchObject({ level: "amber", percent: 70 });
    expect(classifyDbSize(424, 500).level).toBe("amber");
    expect(classifyDbSize(425, 500)).toMatchObject({ level: "red", percent: 85 });
    expect(classifyDbSize(425, null)).toMatchObject({ level: "unknown", percent: null });
  });

  it("reads the live size, and the tick warns past 70% of DB_SIZE_LIMIT_MB", async () => {
    const live = await describeDbSize(db, {});
    expect(live.sizeMb).toBeGreaterThan(0);
    const warn = vi.spyOn(log, "warn");
    // A limit just above the live size puts it past 85%.
    vi.stubEnv("DB_SIZE_LIMIT_MB", String(Math.max(1, Math.floor(live.sizeMb / 0.9))));
    const tick = await runTick({ kinds: ["priors_rollup"] });
    expect(tick.dbSize.level).toBe("red");
    expect(warn).toHaveBeenCalledWith(
      "ops.db_size_warning",
      expect.objectContaining({ level: "red" }),
    );
    warn.mockClear();
    vi.stubEnv("DB_SIZE_LIMIT_MB", String(Math.ceil(live.sizeMb * 10)));
    const calm = await runTick({ kinds: ["priors_rollup"] });
    expect(calm.dbSize.level).toBe("ok");
    expect(warn).not.toHaveBeenCalledWith("ops.db_size_warning", expect.anything());
    warn.mockRestore();
  });

  it("records step durations and reports p50/p95 against the 800 ms budget", async () => {
    // Session 14: this test's rows live in a fake week (June 2024) and only they are removed;
    // other files' step timings are left alone and never counted.
    const NOW = new Date("2024-06-10T06:00:00Z");
    const AT = new Date("2024-06-09T06:00:00Z");
    const ours = sql`created_at >= ${new Date("2024-05-01T00:00:00Z").toISOString()}::timestamptz
      AND created_at < ${new Date("2024-07-01T00:00:00Z").toISOString()}::timestamptz`;
    await db.execute(sql`DELETE FROM step_timings WHERE ${ours}`);
    for (let ms = 10; ms <= 1000; ms += 10) await recordStepTiming(db, "attempt", 0, ms, AT);
    await recordStepTiming(db, "advance", 1000, 1120, AT);
    const speed = await describeStepSpeed(db, NOW);
    expect(speed.budgetP95Ms).toBe(STEP_P95_BUDGET_MS);
    const attempt = speed.kinds.find((k) => k.kind === "attempt")!;
    expect(attempt).toMatchObject({ count: 100, p50Ms: 505, p95Ms: 951, overBudget: true });
    expect(speed.kinds.find((k) => k.kind === "advance")).toMatchObject({
      count: 1,
      p50Ms: 120,
      p95Ms: 120,
      overBudget: false,
    });
    // Rows outside the 7-day window are not counted.
    await db.insert(stepTimings).values({
      id: `stt_old_${Date.now()}`,
      kind: "advance",
      durationMs: 5000,
      createdAt: new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000),
    });
    expect((await describeStepSpeed(db, NOW)).kinds.find((k) => k.kind === "advance")!.count).toBe(
      1,
    );
    // Nor are rows after `now` (the window ends at now).
    await db.insert(stepTimings).values({
      id: `stt_late_${Date.now()}`,
      kind: "advance",
      durationMs: 5000,
      createdAt: new Date(NOW.getTime() + 60_000),
    });
    expect((await describeStepSpeed(db, NOW)).kinds.find((k) => k.kind === "advance")!.count).toBe(
      1,
    );
    await db.execute(sql`DELETE FROM step_timings WHERE ${ours}`);
  });
});
