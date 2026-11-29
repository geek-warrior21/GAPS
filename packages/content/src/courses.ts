import type { IconId } from "./icons";

export type CourseKind = "curated" | "generated";
export type CourseStatus = "ready" | "preparing" | "unavailable";

export interface CourseDefinition {
  readonly id: string;
  readonly kind: CourseKind;
  readonly categoryId: string;
  readonly subjectId: string | null;
  readonly title: string;
  readonly studentTitle: string;
  readonly description: string;
  readonly icon: IconId;
  readonly gradeMin: number | null;
  readonly gradeMax: number | null;
  readonly status: CourseStatus;
  readonly generatedTopicRef: string | null;
  readonly contentVersion: number;
}

export const CURATED_COURSES: readonly CourseDefinition[] = [
  {
    id: "MATH-FRACTIONS",
    kind: "curated",
    categoryId: "school-maths",
    subjectId: "MATH",
    title: "Fractions",
    studentTitle: "Fractions",
    description:
      "Build fractions from equal parts to equivalence, comparing, adding, multiplying, and dividing.",
    icon: "fractions",
    gradeMin: 6,
    gradeMax: 8,
    status: "ready",
    generatedTopicRef: null,
    contentVersion: 1,
  },
  {
    id: "SCI-ELECTRICITY",
    kind: "curated",
    categoryId: "school-science",
    subjectId: "SCI",
    title: "Electricity & Circuits",
    studentTitle: "Electricity & Circuits",
    description:
      "Investigate closed loops, switches, and materials that conduct or insulate electric current.",
    icon: "bolt",
    gradeMin: 6,
    gradeMax: 8,
    status: "ready",
    generatedTopicRef: null,
    contentVersion: 1,
  },
] as const;

export const CURATED_COURSES_BY_ID: Readonly<Record<string, CourseDefinition>> = Object.fromEntries(
  CURATED_COURSES.map((c) => [c.id, c]),
);
