import { describe, expect, it } from "vitest";
import { createQuickCheck, runQuickCheck, stepQuickCheck } from "./quickcheck";
import { TEST_FRACTION_CONCEPTS } from "./test-fixtures";

describe("quickCheck", () => {
  it("advances +2 topo positions on correct answers and caps at 5 items", () => {
    const result = runQuickCheck(6, () => true, TEST_FRACTION_CONCEPTS);
    expect(result.tested).toEqual([
      "MATH-FRAC-PART",
      "MATH-NUM-HCF",
      "MATH-FRAC-SIMPLIFY",
      "MATH-FRAC-MIXED",
      "MATH-FRAC-ADDLIKE",
    ]);
    expect(result.done).toBe(true);
    expect(result.startConceptId).toBe("MATH-FRAC-ADDUNLIKE");
  });

  it("steps backward to first untested prerequisite on miss and picks lowestMiss", () => {
    let state = createQuickCheck(8, TEST_FRACTION_CONCEPTS);
    expect(state.currentConceptId).toBe("MATH-FRAC-ADDUNLIKE");

    state = stepQuickCheck(state, false, TEST_FRACTION_CONCEPTS);
    expect(state.currentConceptId).toBe("MATH-FRAC-EQUIV");

    state = stepQuickCheck(state, true, TEST_FRACTION_CONCEPTS);
    expect(state.currentConceptId).toBe("MATH-FRAC-COMPARE");

    state = stepQuickCheck(state, false, TEST_FRACTION_CONCEPTS);
    expect(state.done).toBe(true);
    expect(state.lowestMiss).toBe("MATH-FRAC-COMPARE");
    expect(state.startConceptId).toBe("MATH-FRAC-COMPARE");
  });

  it("handles immediate miss on Grade 6 entry (no prerequisites)", () => {
    const res = runQuickCheck(6, () => false, TEST_FRACTION_CONCEPTS);
    expect(res.tested).toEqual(["MATH-FRAC-PART"]);
    expect(res.done).toBe(true);
    expect(res.startConceptId).toBe("MATH-FRAC-PART");
  });

  it("caps cleanly at course end without selecting bridge concepts", () => {
    const res = runQuickCheck(8, () => true, TEST_FRACTION_CONCEPTS);
    expect(res.tested).toEqual(["MATH-FRAC-ADDUNLIKE", "MATH-FRAC-DIV", "MATH-FRAC-WORD"]);
    expect(res.done).toBe(true);
    expect(res.startConceptId).toBe("MATH-FRAC-WORD");
  });
});
