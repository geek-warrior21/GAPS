import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { LearnerSnapshot, LessonPlan } from "../../packages/contracts/src/intel";
import { TRAIT_LEXICON_RE, validatePlan } from "../../packages/intelligence/src/index";
import { planProperty } from "./golden";

/**
 * Offline plan judge (§A17): the interface, the rubric as data, and a mock judge. A model judge is
 * a key-day item (50 sampled plans, docs/INTEL_PLAN.md); it is never in CI gates or at runtime, and
 * it sees only the snapshot and the plan, never a learner's identity.
 */

export const RUBRIC_PATH = "fixtures/intel-judge/rubric.json";

export interface RubricCriterion {
  readonly id: string;
  readonly question: string;
}

export interface Rubric {
  readonly version: string;
  readonly scale: { readonly min: 1; readonly max: 4 };
  readonly criteria: readonly RubricCriterion[];
}

export type RubricScore = 1 | 2 | 3 | 4;

export interface JudgeVerdict {
  readonly judge: string;
  readonly rubricVersion: string;
  readonly scores: Readonly<Record<string, RubricScore>>;
  readonly notes: Readonly<Record<string, string>>;
}

export interface PlanJudge {
  readonly name: string;
  judge(input: {
    readonly rubric: Rubric;
    readonly snapshot: LearnerSnapshot;
    readonly plan: LessonPlan;
  }): Promise<JudgeVerdict>;
}

export function loadRubric(rootDir: string): Rubric {
  return JSON.parse(readFileSync(resolve(rootDir, RUBRIC_PATH), "utf8")) as Rubric;
}

const clamp = (n: number): RubricScore => Math.max(1, Math.min(4, Math.round(n))) as RubricScore;

/**
 * Mock judge: fixed rules over the plan's structure, so the harness has something to run without
 * a model. Its scores say nothing about teaching quality.
 */
export const mockJudge: PlanJudge = {
  name: "mock-judge-1.0",
  async judge({ rubric, snapshot, plan }) {
    const scores: Record<string, RubricScore> = {};
    const notes: Record<string, string> = {};
    const cold = !snapshot.focus.belief || snapshot.focus.belief.status === "not_assessed";
    const firstItem = (action: string) =>
      planProperty({ firstFocusItemBeatAction: action }, plan, snapshot);
    const mcs = snapshot.focus.activeMisconceptions.map((m) => m.id);
    for (const c of rubric.criteria) {
      let s = 3;
      switch (c.id) {
        case "starts_where_student_is":
          s = cold ? (firstItem("DIAGNOSE") ? 4 : 2) : 3;
          break;
        case "confronts_misconceptions":
          s =
            mcs.length === 0
              ? 3
              : mcs.every((id) =>
                    planProperty(
                      { move: { situation: "first_miss_misconception", misconceptionId: id } },
                      plan,
                      snapshot,
                    ),
                  )
                ? 4
                : 1;
          break;
        case "fades_help":
          s = planProperty(
            {
              arcOrder: {
                first: { action: "GUIDED_PRACTICE" },
                then: { action: "INDEPENDENT_PRACTICE" },
              },
            },
            plan,
            snapshot,
          )
            ? 4
            : 2;
          break;
        case "uses_evidence":
          s = snapshot.pedagogyEvidence.length > 0 ? 3 : 2;
          break;
        case "fits_budget":
          s = validatePlan(plan, { snapshot }).errors.some((e) => e.code === "V09") ? 1 : 4;
          break;
        case "warm_language":
          s = TRAIT_LEXICON_RE.test(`${plan.intent} ${plan.studentGoal}`) ? 1 : 4;
          break;
        case "good_teacher":
          s = validatePlan(plan, { snapshot }).ok ? 3 : 1;
          break;
      }
      scores[c.id] = clamp(s);
      notes[c.id] = "mock rule";
    }
    return { judge: this.name, rubricVersion: rubric.version, scores, notes };
  },
};
