import { describe, expect, it } from "vitest";
import {
  beliefReducer,
  createInitialBeliefState,
  detectMisconception,
  isBeliefEligibleAttemptMode,
  rational,
  replayBeliefs,
  replayTransitions,
  type CheckedAttempt,
} from "./index";
import { TEST_HEURISTICS } from "./test-fixtures";

function makeAttempt(overrides: Partial<CheckedAttempt> = {}): CheckedAttempt {
  return {
    attemptId: "att_01J00000000000000000000001",
    studentId: "stu_01J00000000000000000000001",
    sessionId: "ses_01J00000000000000000000001",
    clientAttemptId: "11111111-1111-4111-8111-111111111111",
    itemInstanceId: "itm_01J00000000000000000000001",
    templateId: "tpl_1",
    conceptId: "MATH-FRAC-PART",
    mode: "learn",
    outcome: "correct",
    assistance: 0,
    tryNo: 1,
    isReview: false,
    verifierVersion: "verify-1.0",
    evidenceGrade: "E1",
    at: "2026-11-18T00:00:00.000Z",
    ...overrides,
  };
}

describe("Domain Evidence Integrity Regressions (R1, R4)", () => {
  describe("R1: Correct answers never produce false misconception evidence", () => {
    it("detectMisconception returns unclassified/null for correct answers on all heuristic concepts", () => {
      const part = detectMisconception(
        "MATH-FRAC-PART",
        rational(3n, 8n),
        rational(3n, 8n),
        { "MC-PART-RATIO": rational(3n, 5n) },
        [],
        "3/8",
      );
      expect(part.primaryMisconceptionId).toBeNull();
      expect(part.candidates).toEqual([]);
      expect(part.confidence).toBe("unclassified");

      const numline = detectMisconception(
        "MATH-FRAC-NUMLINE",
        rational(3n, 4n),
        rational(3n, 4n),
        { "MC-NUMLINE-TICKS": rational(3n, 5n) },
        [],
        "3/4",
      );
      expect(numline.primaryMisconceptionId).toBeNull();

      const compareLt = detectMisconception(
        "MATH-FRAC-COMPARE",
        "<",
        "<",
        undefined,
        [],
        "<",
        TEST_HEURISTICS,
      );
      expect(compareLt.primaryMisconceptionId).toBeNull();

      const compareGt = detectMisconception(
        "MATH-FRAC-COMPARE",
        ">",
        ">",
        undefined,
        [],
        ">",
        TEST_HEURISTICS,
      );
      expect(compareGt.primaryMisconceptionId).toBeNull();

      const dec = detectMisconception(
        "MATH-FRAC-DEC",
        rational(1n, 4n),
        rational(1n, 4n),
        { "MC-DEC-DIGITS": rational(7n, 50n) },
        [],
        "0.25",
      );
      expect(dec.primaryMisconceptionId).toBeNull();
    });

    it("beliefReducer ignores misconceptionId on correct attempts (defense in depth)", () => {
      const a1 = makeAttempt({
        attemptId: "att_01J00000000000000000000001",
        itemInstanceId: "itm_01J00000000000000000000001",
        outcome: "correct",
        misconceptionId: "MC-PART-RATIO",
        at: "2026-11-18T00:00:01.000Z",
      });
      const a2 = makeAttempt({
        attemptId: "att_01J00000000000000000000002",
        itemInstanceId: "itm_01J00000000000000000000002",
        outcome: "correct",
        misconceptionId: "MC-PART-RATIO",
        at: "2026-11-18T00:00:02.000Z",
      });

      const state = replayBeliefs("MATH-FRAC-PART", [a1, a2], { templatesForConcept: 2 });
      expect(state.status).toBe("developing");
      expect(state.activeMisconceptionIds).toEqual([]);
    });
  });

  describe("R4: Boss, diagnostic, assisted, and ineligible attempts never gain mastery eligibility in replay", () => {
    it("classifies eligible vs ineligible attempt modes accurately", () => {
      expect(isBeliefEligibleAttemptMode("learn")).toBe(true);
      expect(isBeliefEligibleAttemptMode("review")).toBe(true);
      expect(isBeliefEligibleAttemptMode("quest")).toBe(true);
      expect(isBeliefEligibleAttemptMode("quick_check")).toBe(true);
      expect(isBeliefEligibleAttemptMode("solve_followup")).toBe(true);
      expect(isBeliefEligibleAttemptMode("lesson")).toBe(true);

      expect(isBeliefEligibleAttemptMode("boss")).toBe(false);
      expect(isBeliefEligibleAttemptMode("diagnostic")).toBe(false);
      expect(isBeliefEligibleAttemptMode("open_topic")).toBe(false);
    });

    it("boss and diagnostic attempts leave belief unchanged and do not contribute to mastery on later replay", () => {
      const initial = createInitialBeliefState("MATH-FRAC-PART");
      const boss1 = makeAttempt({
        attemptId: "att_01J00000000000000000000001",
        itemInstanceId: "itm_01J00000000000000000000001",
        templateId: "tpl_1",
        mode: "boss",
        at: "2026-11-18T00:00:01.000Z",
      });
      const diag1 = makeAttempt({
        attemptId: "att_01J00000000000000000000002",
        itemInstanceId: "itm_01J00000000000000000000002",
        templateId: "tpl_2",
        mode: "diagnostic",
        at: "2026-11-18T00:00:02.000Z",
      });
      const learn1 = makeAttempt({
        attemptId: "att_01J00000000000000000000003",
        itemInstanceId: "itm_01J00000000000000000000003",
        templateId: "tpl_1",
        mode: "learn",
        at: "2026-11-18T00:00:03.000Z",
      });
      const lesson1 = makeAttempt({
        attemptId: "att_01J00000000000000000000004",
        itemInstanceId: "itm_01J00000000000000000000004",
        templateId: "tpl_2",
        mode: "lesson",
        at: "2026-11-18T00:00:04.000Z",
      });

      expect(beliefReducer(initial, boss1, { templatesForConcept: 2 })).toBe(initial);
      expect(beliefReducer(initial, diag1, { templatesForConcept: 2 })).toBe(initial);

      // Even with 2 boss/diag + 2 eligible correct attempts (4 total), only 2 are eligible -> developing, NOT demonstrated
      const replayed = replayTransitions("MATH-FRAC-PART", [boss1, diag1, learn1, lesson1], {
        templatesForConcept: 2,
      });
      expect(replayed.state.status).toBe("developing");
      expect(replayed.state.history).toHaveLength(2);
      expect(replayed.currentDemonstration).toBeNull();

      // A 3rd distinct eligible independent correct attempt across >= 2 templates reaches demonstrated
      const learn2 = makeAttempt({
        attemptId: "att_01J00000000000000000000005",
        itemInstanceId: "itm_01J00000000000000000000005",
        templateId: "tpl_1",
        mode: "learn",
        at: "2026-11-18T00:00:05.000Z",
      });
      const demonstrated = replayTransitions(
        "MATH-FRAC-PART",
        [boss1, diag1, learn1, lesson1, learn2],
        { templatesForConcept: 2 },
      );
      expect(demonstrated.state.status).toBe("demonstrated");
      expect(demonstrated.currentDemonstration?.supportingAttemptIds).toEqual([
        learn1.attemptId,
        lesson1.attemptId,
        learn2.attemptId,
      ]);
    });

    it("assisted attempts never promote mastery even on replay", () => {
      const a1 = makeAttempt({
        attemptId: "att_01J00000000000000000000001",
        itemInstanceId: "itm_01J00000000000000000000001",
        templateId: "tpl_1",
        assistance: 1,
        at: "2026-11-18T00:00:01.000Z",
      });
      const a2 = makeAttempt({
        attemptId: "att_01J00000000000000000000002",
        itemInstanceId: "itm_01J00000000000000000000002",
        templateId: "tpl_2",
        assistance: 0,
        at: "2026-11-18T00:00:02.000Z",
      });
      const a3 = makeAttempt({
        attemptId: "att_01J00000000000000000000003",
        itemInstanceId: "itm_01J00000000000000000000003",
        templateId: "tpl_1",
        assistance: 0,
        at: "2026-11-18T00:00:03.000Z",
      });

      const state = replayBeliefs("MATH-FRAC-PART", [a1, a2, a3], { templatesForConcept: 2 });
      expect(state.status).toBe("developing");
    });
  });
});
