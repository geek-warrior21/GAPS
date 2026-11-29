import type { HeuristicMatcher } from "./misconception-tracker";
import type { ConceptNode, MisconceptionId } from "./types";

/** Test-only graph fixture mimicking Class 6-8 Fractions for unit tests. Never imported in runtime code. */
export const TEST_FRACTION_CONCEPTS: readonly ConceptNode[] = [
  {
    id: "MATH-FRAC-PART",
    studentTitle: "Parts of a whole",
    chapter: "A",
    topoOrder: 1,
    prerequisites: [],
    gradeMin: 6,
    gradeMax: 6,
  },
  {
    id: "MATH-FRAC-NUMLINE",
    studentTitle: "Fractions on a number line",
    chapter: "A",
    topoOrder: 2,
    prerequisites: ["MATH-FRAC-PART"],
    gradeMin: 6,
    gradeMax: 6,
  },
  {
    id: "MATH-NUM-HCF",
    studentTitle: "Factors and HCF",
    chapter: "A",
    topoOrder: 3,
    prerequisites: [],
    gradeMin: 6,
    gradeMax: 6,
  },
  {
    id: "MATH-FRAC-EQUIV",
    studentTitle: "Equivalent fractions",
    chapter: "A",
    topoOrder: 4,
    prerequisites: ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE"],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-FRAC-SIMPLIFY",
    studentTitle: "Simplest form",
    chapter: "A",
    topoOrder: 5,
    prerequisites: ["MATH-FRAC-EQUIV", "MATH-NUM-HCF"],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-FRAC-COMPARE",
    studentTitle: "Comparing fractions",
    chapter: "A",
    topoOrder: 6,
    prerequisites: ["MATH-FRAC-EQUIV"],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-FRAC-MIXED",
    studentTitle: "Mixed numbers and improper fractions",
    chapter: "A",
    topoOrder: 7,
    prerequisites: ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE"],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-NUM-LCM",
    studentTitle: "Multiples and LCM",
    chapter: "B",
    topoOrder: 8,
    prerequisites: [],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-FRAC-ADDLIKE",
    studentTitle: "Adding and subtracting like fractions",
    chapter: "B",
    topoOrder: 9,
    prerequisites: ["MATH-FRAC-PART"],
    gradeMin: 7,
    gradeMax: 7,
  },
  {
    id: "MATH-FRAC-ADDUNLIKE",
    studentTitle: "Adding and subtracting unlike fractions",
    chapter: "B",
    topoOrder: 10,
    prerequisites: ["MATH-FRAC-EQUIV", "MATH-FRAC-ADDLIKE", "MATH-NUM-LCM"],
    gradeMin: 8,
    gradeMax: 8,
  },
  {
    id: "MATH-FRAC-MULT",
    studentTitle: "Multiplying fractions",
    chapter: "B",
    topoOrder: 11,
    prerequisites: ["MATH-FRAC-PART", "MATH-FRAC-SIMPLIFY"],
    gradeMin: 8,
    gradeMax: 8,
  },
  {
    id: "MATH-FRAC-DIV",
    studentTitle: "Dividing fractions",
    chapter: "B",
    topoOrder: 12,
    prerequisites: ["MATH-FRAC-MULT"],
    gradeMin: 8,
    gradeMax: 8,
  },
  {
    id: "MATH-FRAC-DEC",
    studentTitle: "Fractions and decimals",
    chapter: "C",
    topoOrder: 13,
    prerequisites: ["MATH-FRAC-EQUIV"],
    gradeMin: 8,
    gradeMax: 8,
  },
  {
    id: "MATH-FRAC-WORD",
    studentTitle: "Fraction word problems",
    chapter: "C",
    topoOrder: 14,
    prerequisites: ["MATH-FRAC-ADDUNLIKE", "MATH-FRAC-MULT"],
    gradeMin: 8,
    gradeMax: 8,
  },
];

export const TEST_HEURISTICS: HeuristicMatcher = (
  conceptId: string,
  rawAnswer: string,
): MisconceptionId[] => {
  const trimmed = rawAnswer.trim();
  if (conceptId === "MATH-FRAC-COMPARE" && (trimmed === ">" || trimmed === "<")) {
    return ["MC-NUMERATOR-ONLY", "MC-BIGGER-DENOM"];
  }
  if (conceptId === "MATH-FRAC-PART") return ["MC-PART-RATIO"];
  if (conceptId === "MATH-FRAC-NUMLINE") return ["MC-NUMLINE-TICKS"];
  if (conceptId === "MATH-FRAC-DEC" && trimmed.startsWith("0.")) return ["MC-DEC-DIGITS"];
  return [];
};
