import { describe, expect, it } from "vitest";
import { TEST_FRACTION_CONCEPTS } from "../test-fixtures";
import type { BeliefStatus, ConceptId, ConceptNode } from "../types";
import { computeWorldProgress, entryConcept, focusConcept, getConceptNode } from "./l1";

function beliefsFromMap(
  map: Partial<Record<ConceptId, BeliefStatus>>,
): Partial<Record<ConceptId, { status: BeliefStatus }>> {
  const out: Partial<Record<ConceptId, { status: BeliefStatus }>> = {};
  for (const [k, v] of Object.entries(map) as Array<[ConceptId, BeliefStatus]>) {
    out[k] = { status: v };
  }
  return out;
}

describe("L1 entryConcept, focusConcept, and world progress", () => {
  it("contains 14 strictly topologically ordered concepts in fixture", () => {
    expect(TEST_FRACTION_CONCEPTS).toHaveLength(14);
    const seen = new Set<ConceptId>();
    for (let i = 0; i < TEST_FRACTION_CONCEPTS.length; i++) {
      const c = TEST_FRACTION_CONCEPTS[i]!;
      expect(c.topoOrder).toBe(i + 1);
      for (const prereq of c.prerequisites) {
        expect(seen.has(prereq)).toBe(true);
        expect(getConceptNode(prereq, TEST_FRACTION_CONCEPTS).topoOrder).toBeLessThan(c.topoOrder);
      }
      seen.add(c.id);
    }
  });

  it("computes entryConcept purely from course grade ranges across levels and courses", () => {
    expect(entryConcept(TEST_FRACTION_CONCEPTS, 6)).toBe("MATH-FRAC-PART");
    expect(entryConcept(TEST_FRACTION_CONCEPTS, "7")).toBe("MATH-FRAC-EQUIV");
    expect(entryConcept(TEST_FRACTION_CONCEPTS, 8)).toBe("MATH-FRAC-ADDUNLIKE");
    // Out-of-range numeric levels, college, other, and null fall back to the course's first concept
    expect(entryConcept(TEST_FRACTION_CONCEPTS, 10)).toBe("MATH-FRAC-PART");
    expect(entryConcept(TEST_FRACTION_CONCEPTS, "college")).toBe("MATH-FRAC-PART");
    expect(entryConcept(TEST_FRACTION_CONCEPTS, "other")).toBe("MATH-FRAC-PART");
    expect(entryConcept(TEST_FRACTION_CONCEPTS, null)).toBe("MATH-FRAC-PART");

    const customCourse: ConceptNode[] = [
      {
        id: "BRIDGE-1",
        studentTitle: "Bridge skill",
        chapter: "EXT",
        topoOrder: 1,
        prerequisites: [],
        gradeMin: 6,
        gradeMax: 12,
        isBridge: true,
      },
      {
        id: "C-INTRO",
        studentTitle: "Course Intro",
        chapter: "U1",
        topoOrder: 2,
        prerequisites: ["BRIDGE-1"],
        gradeMin: 6,
        gradeMax: 8,
      },
      {
        id: "C-ADV",
        studentTitle: "Course Advanced",
        chapter: "U1",
        topoOrder: 3,
        prerequisites: ["C-INTRO"],
        gradeMin: 9,
        gradeMax: 12,
      },
    ];
    expect(entryConcept(customCourse, 7)).toBe("C-INTRO");
    expect(entryConcept(customCourse, 11)).toBe("C-ADV");
    expect(entryConcept(customCourse, "other")).toBe("C-INTRO");
  });

  it("uses entryConcept when startConceptId is null", () => {
    expect(focusConcept({ level: 6, startConceptId: null }, {}, TEST_FRACTION_CONCEPTS)).toBe(
      "MATH-FRAC-PART",
    );
    expect(focusConcept({ level: 7, startConceptId: null }, {}, TEST_FRACTION_CONCEPTS)).toBe(
      "MATH-FRAC-EQUIV",
    );
    expect(focusConcept({ level: 8, startConceptId: null }, {}, TEST_FRACTION_CONCEPTS)).toBe(
      "MATH-FRAC-ADDUNLIKE",
    );
  });

  it("prioritizes earliest needs_support over ahead concepts and excludes bridge concepts", () => {
    const courseWithBridge: ConceptNode[] = [
      {
        id: "BRIDGE-A",
        studentTitle: "Bridge A",
        chapter: "EXT",
        topoOrder: 1,
        prerequisites: [],
        isBridge: true,
      },
      {
        id: "COURSE-1",
        studentTitle: "Course 1",
        chapter: "U1",
        topoOrder: 2,
        prerequisites: ["BRIDGE-A"],
      },
      {
        id: "COURSE-2",
        studentTitle: "Course 2",
        chapter: "U1",
        topoOrder: 3,
        prerequisites: ["COURSE-1"],
      },
    ];

    // Bridge marked needs_support MUST NEVER become the world's focus.
    const focus = focusConcept(
      { level: 7, startConceptId: null },
      beliefsFromMap({
        "BRIDGE-A": "needs_support",
        "COURSE-1": "demonstrated",
      }),
      courseWithBridge,
    );
    expect(focus).toBe("COURSE-2");

    // World progress counts only non-bridge concepts (1 of 2), even if bridge is demonstrated.
    const progress = computeWorldProgress(
      beliefsFromMap({
        "BRIDGE-A": "demonstrated",
        "COURSE-1": "demonstrated",
        "COURSE-2": "not_assessed",
      }),
      courseWithBridge,
    );
    expect(progress).toEqual({ done: 1, total: 2 });

    // Practice-track confident concepts (E2) count toward world progress too.
    const withE2 = computeWorldProgress({}, courseWithBridge, new Set(["COURSE-1"]));
    expect(withE2).toEqual({ done: 1, total: 2 });
  });

  it("leaves concepts before startConceptId untouched when not_assessed and advances ahead", () => {
    const focus = focusConcept(
      { level: 7, startConceptId: "MATH-FRAC-EQUIV" },
      beliefsFromMap({
        "MATH-FRAC-EQUIV": "demonstrated",
        "MATH-FRAC-SIMPLIFY": "retained",
        "MATH-FRAC-COMPARE": "developing",
      }),
      TEST_FRACTION_CONCEPTS,
    );
    expect(focus).toBe("MATH-FRAC-COMPARE");

    // In-progress developing concept takes priority over earlier unassessed concepts.
    const resumeDeveloping = focusConcept(
      { level: 7, startConceptId: "MATH-FRAC-PART" },
      beliefsFromMap({
        "MATH-FRAC-ADDUNLIKE": "developing",
      }),
      TEST_FRACTION_CONCEPTS,
    );
    expect(resumeDeveloping).toBe("MATH-FRAC-ADDUNLIKE");
  });

  it("returns COURSE_COMPLETE when no support concepts exist and ahead concepts are mastered", () => {
    const map: Partial<Record<ConceptId, BeliefStatus>> = {};
    for (const c of TEST_FRACTION_CONCEPTS) {
      if (c.topoOrder >= 4) {
        map[c.id] = c.topoOrder % 2 === 0 ? "demonstrated" : "retained";
      }
    }
    expect(
      focusConcept(
        { level: 7, startConceptId: "MATH-FRAC-EQUIV" },
        beliefsFromMap(map),
        TEST_FRACTION_CONCEPTS,
      ),
    ).toBe("COURSE_COMPLETE");
  });
});
