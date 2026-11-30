import type { ConceptId } from "@gaps/domain";
import type { ConceptDefinition } from "./types";

export const CONCEPTS: readonly ConceptDefinition[] = [
  {
    id: "MATH-FRAC-PART",
    chapterId: "A",
    title: "Parts of a Whole",
    studentTitle: "Parts of a whole",
    description:
      "Identify numerator and denominator as equal parts of a whole shape or collection.",
    gradeMin: 6,
    gradeMax: 6,
    topoOrder: 1,
  },
  {
    id: "MATH-FRAC-NUMLINE",
    chapterId: "A",
    title: "Fractions on a Number Line",
    studentTitle: "Fractions on a number line",
    description: "Locate and plot proper and improper fractions between whole numbers on a line.",
    gradeMin: 6,
    gradeMax: 6,
    topoOrder: 2,
  },
  {
    id: "MATH-NUM-HCF",
    chapterId: "A",
    title: "Factors and HCF",
    studentTitle: "Factors and HCF",
    description: "Find common factors and greatest common factor (HCF) of two positive integers.",
    gradeMin: 6,
    gradeMax: 6,
    topoOrder: 3,
  },
  {
    id: "MATH-FRAC-EQUIV",
    chapterId: "A",
    title: "Equivalent Fractions",
    studentTitle: "Equivalent fractions",
    description:
      "Recognize and generate equivalent fractions by scaling numerator and denominator.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 4,
  },
  {
    id: "MATH-FRAC-SIMPLIFY",
    chapterId: "A",
    title: "Simplest Form",
    studentTitle: "Simplest form",
    description:
      "Divide numerator and denominator by common factors to reach irreducible lowest terms.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 5,
  },
  {
    id: "MATH-FRAC-COMPARE",
    chapterId: "A",
    title: "Comparing Fractions",
    studentTitle: "Comparing fractions",
    description: "Compare fractions using benchmark values or common denominators.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 6,
  },
  {
    id: "MATH-FRAC-MIXED",
    chapterId: "A",
    title: "Mixed Numbers and Improper Fractions",
    studentTitle: "Mixed numbers and improper fractions",
    description:
      "Convert interchangeably between mixed numbers and improper fraction representations.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 7,
  },
  {
    id: "MATH-NUM-LCM",
    chapterId: "B",
    title: "Multiples and LCM",
    studentTitle: "Multiples and LCM",
    description: "Find common multiples and least common multiple (LCM) of two positive integers.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 8,
  },
  {
    id: "MATH-FRAC-ADDLIKE",
    chapterId: "B",
    title: "Adding and Subtracting Like Fractions",
    studentTitle: "Adding and subtracting like fractions",
    description: "Combine parts of the same unit size by adding or subtracting numerators.",
    gradeMin: 7,
    gradeMax: 7,
    topoOrder: 9,
  },
  {
    id: "MATH-FRAC-ADDUNLIKE",
    chapterId: "B",
    title: "Adding and Subtracting Unlike Fractions",
    studentTitle: "Adding and subtracting unlike fractions",
    description: "Convert unlike fractions to a common denominator to add and subtract accurately.",
    gradeMin: 8,
    gradeMax: 8,
    topoOrder: 10,
  },
  {
    id: "MATH-FRAC-MULT",
    chapterId: "B",
    title: "Multiplying Fractions",
    studentTitle: "Multiplying fractions",
    description: "Multiply numerators and denominators to find a fraction of a fraction or whole.",
    gradeMin: 8,
    gradeMax: 8,
    topoOrder: 11,
  },
  {
    id: "MATH-FRAC-DIV",
    chapterId: "B",
    title: "Dividing Fractions",
    studentTitle: "Dividing fractions",
    description: "Divide by a fraction by multiplying by its reciprocal (inverse).",
    gradeMin: 8,
    gradeMax: 8,
    topoOrder: 12,
  },
  {
    id: "MATH-FRAC-DEC",
    chapterId: "C",
    title: "Fractions and Decimals",
    studentTitle: "Fractions and decimals",
    description: "Convert terminating decimals and base-10/100 fractions back and forth.",
    gradeMin: 8,
    gradeMax: 8,
    topoOrder: 13,
  },
  {
    id: "MATH-FRAC-WORD",
    chapterId: "C",
    title: "Fraction Word Problems",
    studentTitle: "Fraction word problems",
    description:
      "Solve multi-step real-world problems involving sharing, measuring, and operations.",
    gradeMin: 8,
    gradeMax: 8,
    topoOrder: 14,
  },
] as const;

export const CONCEPTS_BY_ID: Readonly<Record<string, ConceptDefinition>> = Object.fromEntries(
  CONCEPTS.map((c) => [c.id, c]),
);

/**
 * Maps common problem-statement wording in curated curriculum topics to a known concept ID.
 * Returns null for unrecognized or open-topic text so callers can fall back to generic matching.
 */
export function matchCuratedConceptByProblemText(text: string): ConceptId | null {
  const lower = text.toLowerCase();
  if (lower.includes("part") || lower.includes("whole") || lower.includes("shade")) {
    return "MATH-FRAC-PART";
  }
  if (lower.includes("number line") || lower.includes("line")) {
    return "MATH-FRAC-NUMLINE";
  }
  if (lower.includes("equiv") || lower.includes("equal")) {
    return "MATH-FRAC-EQUIV";
  }
  if (lower.includes("simplify") || lower.includes("lowest")) {
    return "MATH-FRAC-SIMPLIFY";
  }
  if (lower.includes("compare") || lower.includes("greater") || lower.includes("smaller")) {
    return "MATH-FRAC-COMPARE";
  }
  if (lower.includes("mixed") || lower.includes("improper")) {
    return "MATH-FRAC-MIXED";
  }
  if (
    lower.includes("multiply") ||
    lower.includes("times") ||
    lower.includes("product") ||
    lower.includes("×") ||
    lower.includes("*")
  ) {
    return "MATH-FRAC-MULT";
  }
  if (
    lower.includes("divide") ||
    lower.includes("division") ||
    lower.includes("÷") ||
    lower.includes("divided by")
  ) {
    return "MATH-FRAC-DIV";
  }
  if (
    lower.includes("add") ||
    lower.includes("plus") ||
    lower.includes("+") ||
    lower.includes("sum") ||
    lower.includes("subtract") ||
    lower.includes("minus")
  ) {
    const denoms = Array.from(lower.matchAll(/\b\d+\s*\/\s*(\d+)\b/g)).map((m) => m[1]);
    if (denoms.length >= 2) {
      return new Set(denoms).size === 1 ? "MATH-FRAC-ADDLIKE" : "MATH-FRAC-ADDUNLIKE";
    }
    if (lower.includes("like") && !lower.includes("unlike")) {
      return "MATH-FRAC-ADDLIKE";
    }
    if (lower.includes("unlike") || lower.includes("different denominator")) {
      return "MATH-FRAC-ADDUNLIKE";
    }
    return "MATH-FRAC-ADDUNLIKE";
  }
  if (lower.includes("word") || lower.includes("story")) {
    return "MATH-FRAC-WORD";
  }
  if (lower.includes("decimal")) {
    return "MATH-FRAC-DECIMALS";
  }
  if (lower.includes("lcm") || lower.includes("common multiple")) {
    return "MATH-NUM-LCM";
  }
  if (
    lower.includes("circuit") ||
    lower.includes("bulb") ||
    lower.includes("switch") ||
    lower.includes("battery")
  ) {
    return "SCI-ELEC-CIRCUIT";
  }
  if (lower.includes("conductor") || lower.includes("insulator")) {
    return "SCI-ELEC-CONDUCTOR";
  }
  return null;
}

/** Whether free-form fraction responses on a curated concept expect simplest-form reduction. */
export function shouldRequireSimplestForm(conceptId?: string | null): boolean {
  return conceptId !== "MATH-FRAC-PART" && conceptId !== "MATH-FRAC-NUMLINE";
}

export interface SolveStarterPrompt {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

/** Curated starter prompts displayed on /solve without embedding subject literals in routes. */
export const SOLVE_STARTER_PROMPTS: readonly SolveStarterPrompt[] = [
  {
    id: "preset-parts",
    label: "Parts of a whole: Shading fractions",
    text: "How do I shade 3 parts out of 4?",
  },
  {
    id: "preset-equiv",
    label: "Equivalent fractions: Equal pieces",
    text: "How do I find equivalent fractions for 2/3?",
  },
  {
    id: "preset-simplify",
    label: "Simplifying: Lowest terms",
    text: "How do I simplify 6/8 to simplest form?",
  },
  {
    id: "preset-add",
    label: "Adding unlike fractions: Common denominator",
    text: "How do I add 1/3 and 1/4?",
  },
  {
    id: "preset-mult",
    label: "Multiplying fractions: Straight across",
    text: "How do I multiply 2/5 and 3/4?",
  },
  {
    id: "preset-word",
    label: "Word problem: Sharing rotis",
    text: "Priya has 3 rotis to share equally among 4 friends. How much does each friend get?",
  },
] as const;
