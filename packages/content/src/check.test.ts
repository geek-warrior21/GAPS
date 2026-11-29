import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  CHAPTERS,
  CONCEPTS,
  CURATED_COURSES,
  EXPLANATIONS,
  EDGES,
  ICON_SET,
  MISCONCEPTIONS,
  SCIENCE_CHAPTERS,
  SCIENCE_CONCEPTS,
  SUGGESTIONS_BY_LEVEL,
  TEMPLATES,
  TEMPLATES_BY_CONCEPT,
  type IconId,
} from "./index";
import { checkCatalog, runContentCheck } from "./check";

describe("@gaps/content curriculum & templates", () => {
  it("defines categories, curated courses, icons, and per-level suggestions", () => {
    expect(ICON_SET.length).toBeGreaterThanOrEqual(35);
    expect(CATEGORIES.length).toBeGreaterThanOrEqual(16);
    expect(CURATED_COURSES.map((c) => c.id)).toEqual(["MATH-FRACTIONS", "SCI-ELECTRICITY"]);
    expect(Object.keys(SUGGESTIONS_BY_LEVEL)).toHaveLength(9);
  });

  it("defines all 3 maths chapters + science unit mapped to curated courses", () => {
    expect(CHAPTERS).toHaveLength(3);
    expect(CHAPTERS.map((c) => c.id)).toEqual(["A", "B", "C"]);
    expect(CHAPTERS.every((c) => c.courseId === "MATH-FRACTIONS")).toBe(true);
    expect(SCIENCE_CHAPTERS).toHaveLength(1);
    expect(SCIENCE_CHAPTERS[0]?.courseId).toBe("SCI-ELECTRICITY");
  });

  it("defines all 14 maths concepts and 2 science concepts", () => {
    expect(CONCEPTS).toHaveLength(14);
    expect(SCIENCE_CONCEPTS).toHaveLength(2);
  });

  it("defines all 18 prerequisite edges", () => {
    expect(EDGES).toHaveLength(18);
  });

  it("defines all 15 catalogued misconceptions", () => {
    expect(MISCONCEPTIONS).toHaveLength(15);
  });

  it("defines explanations for all concepts with 3 routes each", () => {
    const allConcepts = [...CONCEPTS, ...SCIENCE_CONCEPTS];
    for (const c of allConcepts) {
      const exp = EXPLANATIONS[c.id];
      expect(exp, `Expected explanation for ${c.id}`).toBeDefined();
      expect(exp!.picture.length).toBeGreaterThan(0);
      expect(exp!.everyday.length).toBeGreaterThan(0);
      expect(exp!.steps.length).toBeGreaterThan(0);
    }
  });

  it("defines 42 templates with exactly 3 per maths concept", () => {
    expect(TEMPLATES).toHaveLength(42);
    for (const concept of CONCEPTS) {
      const templates = TEMPLATES_BY_CONCEPT[concept.id];
      expect(templates, `Expected templates for ${concept.id}`).toBeDefined();
      expect(templates).toHaveLength(3);
    }
  });

  it("passes full content:check across courses, units, icons, and suggestions", () => {
    const result = runContentCheck({ numSeeds: 120 });
    expect(result.ok, JSON.stringify(result.failures)).toBe(true);
  });

  it("fails content:check for a concept in no course", () => {
    const orphanConcept = {
      ...CONCEPTS[0]!,
      id: "ORPHAN-CONCEPT" as (typeof CONCEPTS)[number]["id"],
      chapterId: "MISSING-UNIT",
    };
    const failures = checkCatalog({
      concepts: [...CONCEPTS, ...SCIENCE_CONCEPTS, orphanConcept],
      explanations: {
        ...EXPLANATIONS,
        "ORPHAN-CONCEPT": EXPLANATIONS[CONCEPTS[0]!.id]!,
      },
    });
    expect(
      failures.some((f) => f.check === "concept-course" && f.conceptId === "ORPHAN-CONCEPT"),
    ).toBe(true);
  });

  it("fails content:check for a course with an unknown category", () => {
    const failures = checkCatalog({
      courses: [
        ...CURATED_COURSES,
        {
          ...CURATED_COURSES[0]!,
          id: "BAD-CAT-COURSE",
          categoryId: "non-existent-category",
        },
      ],
    });
    expect(failures.some((f) => f.check === "course-category")).toBe(true);
  });

  it("fails content:check for an icon outside ICON_SET", () => {
    const failures = checkCatalog({
      courses: [
        {
          ...CURATED_COURSES[0]!,
          icon: "not-a-valid-icon" as IconId,
        },
        CURATED_COURSES[1]!,
      ],
    });
    expect(failures.some((f) => f.check === "course-icon")).toBe(true);

    const suggestionFailures = checkCatalog({
      suggestionsByLevel: {
        ...SUGGESTIONS_BY_LEVEL,
        "7": [
          ...SUGGESTIONS_BY_LEVEL["7"].slice(0, 5),
          {
            kind: "explore_topic",
            id: "bad-icon-pick",
            title: "Bad icon",
            topicText: "Bad icon topic",
            categoryId: "space",
            icon: "unknown-svg-icon" as IconId,
            description: "Valid description under 140 chars.",
          },
        ],
      },
    });
    expect(suggestionFailures.some((f) => f.check === "suggestion-icon")).toBe(true);
  });

  it("fails content:check for a suggestion referencing an unknown course", () => {
    const failures = checkCatalog({
      suggestionsByLevel: {
        ...SUGGESTIONS_BY_LEVEL,
        "6": [
          { kind: "course", id: "bad-course-pick", courseId: "NO-SUCH-COURSE" },
          ...SUGGESTIONS_BY_LEVEL["6"],
        ],
      },
    });
    expect(failures.some((f) => f.check === "suggestion-course")).toBe(true);
  });
});
