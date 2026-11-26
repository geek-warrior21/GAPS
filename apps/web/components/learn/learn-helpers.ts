import type {
  ChapterWithConceptsDto,
  CurriculumTopic,
  RecommendedNextAction,
} from "@gaps/contracts";
import type { StatusType } from "@/components/ui/StatusIcon";

export interface HowLessonWorksStep {
  readonly number: number;
  readonly label: string;
}

export const HOW_A_LESSON_WORKS_STEPS: readonly HowLessonWorksStep[] = [
  { number: 1, label: "Explore" },
  { number: 2, label: "Answer" },
  { number: 3, label: "Get help if you need it" },
  { number: 4, label: "Show what you know" },
];

export const LEARN_VISITED_STORAGE_KEY = "gaps_learn_how_it_works_seen_v1";

export const CONCEPT_STATUS_LABELS: Record<StatusType, string> = {
  not_assessed: "Not explored yet",
  needs_support: "Let's work on this",
  developing: "Getting there",
  demonstrated: "You can do this",
  retained: "Locked in",
};

export type LearnBlock =
  | {
      readonly id: string;
      readonly type: "card.chapter";
      readonly props: {
        chapter: ChapterWithConceptsDto;
        expanded: boolean;
        onToggle: (chapterId: string) => void;
        onStartConcept: (conceptId: string, status: StatusType) => void;
      };
    }
  | {
      readonly id: string;
      readonly type: "card.concept_row";
      readonly props: {
        conceptId: string;
        studentTitle: string;
        status: StatusType;
        onStart: (conceptId: string, status: StatusType) => void;
      };
    };

/** Counts concepts that are "You can do this" or "Locked in" within a chapter. */
export function countChapterYouCanDo(chapter: ChapterWithConceptsDto): {
  readonly ready: number;
  readonly total: number;
} {
  let ready = 0;
  for (const c of chapter.concepts) {
    if (c.status === "demonstrated" || c.status === "retained") {
      ready += 1;
    }
  }
  return { ready, total: chapter.concepts.length };
}

/** Student-friendly action label for a concept row quiet pill button. */
export function getConceptRowCtaLabel(status: StatusType): "Try this" | "Practise" | "Review" {
  if (status === "not_assessed") return "Try this";
  if (status === "demonstrated" || status === "retained") return "Review";
  return "Practise";
}

/** Shows the Maths/Science subject pill toggle only when more than one subject exists. */
export function hasMultipleSubjects(topics: readonly CurriculumTopic[]): boolean {
  const subjects = new Set<string>();
  for (const t of topics) {
    if (t.subject) {
      subjects.add(t.subject);
    }
  }
  return subjects.size > 1;
}

/** Maps a recommended-next-action type to a plain student-friendly badge without jargon. */
export function getNextActionBadgeCopy(actionType: RecommendedNextAction["actionType"]): string {
  switch (actionType) {
    case "revisit_unresolved":
      return "Pick up where you left off";
    case "fresh_check":
      return "Quick check";
    case "continue_next_objective":
      return "Up next";
    default:
      return "Ready to begin";
  }
}

/** Strips internal engine prefixes from server-provided next-action titles for student UI. */
export function formatStudentNextActionTitle(rawTitle: string): string {
  return rawTitle
    .replace(/^Fresh Check:\s*/i, "")
    .replace(/^Next Objective:\s*/i, "Up next: ")
    .replace(/^Start:\s*/i, "")
    .trim();
}
