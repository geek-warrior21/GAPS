import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@gaps/db";
import { computeGoLiveGate, readLatestEvalSummary } from "./go-live-gate";

const arm = (name: string, plannerRuns: Record<string, number>) => ({
  arm: name,
  outcomes: {
    sessionsStarted: 2000,
    frustrationExits: 100,
    plannerRuns,
    stepsToDemonstrated: { n: 500, mean: 3.5 },
  },
  violations: { total: 0 },
});

describe("go-live gate line 2 (validity) reads the fault-free simulator run", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gaps-gate-"));
  const evalDir = path.join(root, "docs/eval");
  fs.mkdirSync(evalDir, { recursive: true });
  const write = (file: string, body: unknown) =>
    fs.writeFileSync(path.join(evalDir, file), JSON.stringify(body));
  // The faulted run: 10% injected faults, so validity looks bad on purpose.
  write("2026-12-06-both.json", {
    faultRate: 0.1,
    arms: [arm("rules", {}), arm("plan", { model: 900, repaired: 60, rules_fallback: 40 })],
    shared: { violations: { total: 0 } },
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const line2 = async () => {
    const summary = readLatestEvalSummary(root);
    expect(summary?.file).toBe("2026-12-06-both.json");
    // A population with no stored plans: below the volume line, so the simulator decides.
    const gate = await computeGoLiveGate(getDb(), { cohortId: "coh_gate_test_none" }, summary);
    return gate.lines.find((l) => l.id === "validity_rates")!;
  };

  it("never reads the faulted run: with no fault-free run the line fails and says so", async () => {
    const l = await line2();
    expect(l.pass).toBe(false);
    expect(l.actual).toContain("no fault-free simulator run");
    expect(l.actual).not.toContain("90.0%");
  });

  it("passes on the fault-free run's plan arm and cites that file", async () => {
    write("2026-12-06-plan-clean.json", {
      faultRate: 0,
      arms: [arm("plan", { model: 996, repaired: 4, rules_fallback: 0 })],
    });
    const l = await line2();
    expect(l.pass).toBe(true);
    expect(l.actual).toContain("99.6% first pass");
    expect(l.actual).toContain("2026-12-06-plan-clean.json");
  });
});
