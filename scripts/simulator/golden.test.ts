import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { LessonPlan } from "../../packages/contracts/src/intel";
import { compileRulesPlan } from "../../packages/intelligence/src/index";
import { goldenSnapshot, loadGoldenFixtures, scorePlan } from "./golden";
import { loadRubric, mockJudge } from "./judge";

const ROOT = resolve(import.meta.dirname, "../..");

describe("I8 golden set and offline judge", () => {
  it("30 draft fixtures cover GS01-GS11, every persona and the learner cases, and score a plan", async () => {
    const fixtures = loadGoldenFixtures(ROOT);
    expect(fixtures).toHaveLength(30);
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(30);
    expect(fixtures.every((f) => f._draft.startsWith("DRAFT for review"))).toBe(true);
    const covers = fixtures.map((f) => f.covers).join(" ");
    for (const tag of [
      ...Array.from({ length: 11 }, (_, i) => `GS${String(i + 1).padStart(2, "0")}`),
      ...Array.from({ length: 8 }, (_, i) => `P${i + 1}`),
      "generated world",
      "adult audience",
      "learner without a class",
    ]) {
      expect(covers).toContain(tag);
    }
    const under13 = fixtures.find((f) => f.learner?.kind === "child_no_class");
    expect(under13?.must).toContainEqual({ plannerCalls: 0 });

    // Every snapshot fixture parses against the snapshot allowlist.
    for (const fx of fixtures.filter((f) => f.kind === "snapshot")) {
      expect(() => goldenSnapshot(ROOT, fx), fx.id).not.toThrow();
    }

    // Scoring: GS07 (no interests) fails a plan with a theme, passes it once the theme is null.
    const gs07 = fixtures.find((f) => f.id === "GS07")!;
    const snap = goldenSnapshot(ROOT, gs07);
    const plan = compileRulesPlan(snap);
    expect(
      scorePlan(gs07, { ...plan, voice: { ...plan.voice, theme: "cricket" } }, snap),
    ).toContain('must {"themeNull":true}');
    expect(scorePlan(gs07, { ...plan, voice: { ...plan.voice, theme: null } }, snap)).toEqual([]);

    // The mock judge scores every rubric criterion 1-4.
    const rubric = loadRubric(ROOT);
    expect(rubric.criteria).toHaveLength(7);
    const example = JSON.parse(
      readFileSync(resolve(ROOT, "fixtures/intel/plan.json"), "utf8"),
    ) as LessonPlan;
    const verdict = await mockJudge.judge({
      rubric,
      snapshot: goldenSnapshot(
        ROOT,
        fixtures.find((f) => f.id === "GS02")!,
      ),
      plan: example,
    });
    expect(Object.keys(verdict.scores).sort()).toEqual(rubric.criteria.map((c) => c.id).sort());
    expect(Object.values(verdict.scores).every((s) => s >= 1 && s <= 4)).toBe(true);
  });
});
