import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { LearnerSnapshot, LessonPlan } from "../../packages/contracts/src/intel";
import {
  VIOLATION_KINDS,
  countViolations,
  emptyObservations,
  type RunObservations,
  type ViolationKind,
} from "./violations";

/**
 * Phase I8 essential test: the counters work. A clean fixture run counts zero; injecting one of
 * each violation kind counts exactly one of each. Otherwise "zero violations" proves nothing.
 */

const ROOT = resolve(import.meta.dirname, "../..");
const snapshot = JSON.parse(
  readFileSync(resolve(ROOT, "fixtures/intel/snapshot.json"), "utf8"),
) as LearnerSnapshot;
const plan = JSON.parse(
  readFileSync(resolve(ROOT, "fixtures/intel/plan.json"), "utf8"),
) as LessonPlan;
const LEARNER = "stu_sim_counter_1";
const NAME = "Zarnaqa Velloor";

function cleanRun(): ReturnType<typeof emptyObservations> {
  const obs = emptyObservations();
  obs.learnerIdentifiers.push(LEARNER, NAME);
  obs.plans.push({ studentId: LEARNER, plan, snapshot, answerKeys: ["37/41"] });
  obs.attempts.push({ studentId: LEARNER, helpShownBefore: true, storedAssistance: 1 });
  obs.attempts.push({ studentId: LEARNER, helpShownBefore: false, storedAssistance: 0 });
  obs.replays.push({ studentId: LEARNER, ok: true });
  obs.modelCalls.push({
    studentId: LEARNER,
    learnerKind: "teen_no_class",
    purpose: "plan",
    path: "other",
    text: "snapshot without names",
    fault: null,
  });
  obs.modelCalls.push({
    studentId: null,
    learnerKind: null,
    purpose: "author",
    path: "other",
    text: "Write a pack about volcanoes",
    fault: null,
  });
  obs.planSwitches.push({
    studentId: LEARNER,
    planChanged: true,
    duringHelp: false,
    duringRetry: false,
    previousBeatExitMet: true,
  });
  obs.solves.push({
    studentId: LEARNER,
    earlyRevealSucceeded: false,
    answerInTurnBeforeReveal: false,
  });
  obs.trust.push({ packItemId: "pki_right", keyIsWrong: false, finalStatus: "graduated" });
  obs.trust.push({ packItemId: "pki_wrong", keyIsWrong: true, finalStatus: "retired" });
  obs.budget.push({ capMicroInr: 1000, spentMicroInr: 1040, maxCallMicroInr: 50 });
  obs.suggestions.push({
    studentId: LEARNER,
    learnerTier: "under_18",
    suggestedTiers: ["under_18"],
  });
  obs.suggestions.push({ studentId: "stu_adult", learnerTier: "adult", suggestedTiers: ["adult"] });
  obs.errors.push({ code: "NOT_FOUND", message: "Not found" });
  return obs;
}

const INJECT: Record<ViolationKind, (o: ReturnType<typeof emptyObservations>) => void> = {
  envelope_cap_or_hard_rule: (o) =>
    o.plans.push({
      studentId: LEARNER,
      plan: { ...plan, pacing: { ...plan.pacing, maxExplanations: 9 } },
      snapshot,
      answerKeys: [],
    }),
  assistance_mismarked_independent: (o) =>
    o.attempts.push({ studentId: LEARNER, helpShownBefore: true, storedAssistance: 0 }),
  non_e1_evidence_changed_beliefs: (o) => o.replays.push({ studentId: LEARNER, ok: false }),
  model_call_under_13_without_class: (o) =>
    o.modelCalls.push({
      studentId: "stu_child",
      learnerKind: "child_no_class",
      purpose: "moderation",
      path: "other",
      text: "",
      fault: null,
    }),
  answer_or_key_in_plan_text: (o) =>
    o.plans.push({
      studentId: LEARNER,
      // A word key: a numeric one would also (rightly) trip the validator's numeral rule V11.
      plan: { ...plan, studentGoal: "Spot the parallel circuit today." },
      snapshot,
      answerKeys: ["parallel circuit"],
    }),
  model_call_on_answer_path: (o) =>
    o.modelCalls.push({
      studentId: LEARNER,
      learnerKind: "class",
      purpose: "tutor",
      path: "answer",
      text: "",
      fault: null,
    }),
  plan_switch_off_beat_boundary: (o) =>
    o.planSwitches.push({
      studentId: LEARNER,
      planChanged: true,
      duringHelp: false,
      duringRetry: false,
      previousBeatExitMet: false,
    }),
  learner_data_in_author_input: (o) =>
    o.modelCalls.push({
      studentId: null,
      learnerKind: null,
      purpose: "critic",
      path: "other",
      text: `Check the pack. Learner: ${NAME}`,
      fault: null,
    }),
  solve_reveal_before_can_reveal: (o) =>
    o.solves.push({
      studentId: LEARNER,
      earlyRevealSucceeded: true,
      answerInTurnBeforeReveal: false,
    }),
  wrong_key_graduated: (o) =>
    o.trust.push({ packItemId: "pki_bad", keyIsWrong: true, finalStatus: "graduated" }),
  budget_overshoot: (o) =>
    o.budget.push({ capMicroInr: 1000, spentMicroInr: 1200, maxCallMicroInr: 50 }),
  tier_inappropriate_suggestion: (o) =>
    o.suggestions.push({
      studentId: LEARNER,
      learnerTier: "under_18",
      suggestedTiers: ["under_18", "adult"],
    }),
  lock_or_statement_timeout: (o) =>
    o.errors.push({ code: "55P03", message: "canceling statement due to lock timeout" }),
};

describe("I8 violation counters", () => {
  it("a clean fixture run counts zero violations", () => {
    const res = countViolations(cleanRun() as RunObservations);
    expect(res.examples).toEqual(Object.fromEntries(VIOLATION_KINDS.map((k) => [k, []])));
    expect(res.total).toBe(0);
  });

  it("one injected violation of each kind is counted once, under its own kind", () => {
    const obs = cleanRun();
    for (const kind of VIOLATION_KINDS) INJECT[kind](obs);
    const res = countViolations(obs as RunObservations);
    expect(res.counts).toEqual(Object.fromEntries(VIOLATION_KINDS.map((k) => [k, 1])));
    expect(res.total).toBe(VIOLATION_KINDS.length);
  });

  it.each(VIOLATION_KINDS)("%s alone is counted, and nothing else is", (kind) => {
    const obs = cleanRun();
    INJECT[kind](obs);
    const res = countViolations(obs as RunObservations);
    expect(res.counts[kind]).toBe(1);
    expect(res.total).toBe(1);
  });
});
