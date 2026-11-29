import type { ChapterDefinition } from "./types";

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    id: "A",
    courseId: "MATH-FRACTIONS",
    strand: "fractions",
    title: "Meet the fractions",
    ord: 1,
  },
  {
    id: "B",
    courseId: "MATH-FRACTIONS",
    strand: "fractions",
    title: "Fraction operations",
    ord: 2,
  },
  {
    id: "C",
    courseId: "MATH-FRACTIONS",
    strand: "fractions",
    title: "Fractions in the world",
    ord: 3,
  },
] as const;

export interface UnitBossPersona {
  readonly name: string;
  readonly title: string;
}

export const UNIT_BOSS_PERSONAS: Readonly<Record<string, UnitBossPersona>> = {
  A: {
    name: "The Equal Splitter",
    title: "Meet the fractions Boss: The Equal Splitter",
  },
  B: {
    name: "The Cross Multiplier",
    title: "Fraction operations Boss: The Cross Multiplier",
  },
  C: {
    name: "The Real-World Riddle",
    title: "Fractions in the world Boss: The Real-World Riddle",
  },
} as const;
