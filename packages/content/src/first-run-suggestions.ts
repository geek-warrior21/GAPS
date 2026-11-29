import type { SubjectId } from "@gaps/contracts";

export interface FirstRunSuggestion {
  readonly id: string;
  readonly label: string;
  readonly topicText: string;
  readonly topicId: string;
  readonly subject: SubjectId;
}

/**
 * Authored first-run topic chips presented on /welcome.
 * Kept in @gaps/content so UI screens never hardcode topic titles or IDs.
 */
export const FIRST_RUN_SUGGESTIONS: readonly FirstRunSuggestion[] = [
  {
    id: "frac-part",
    label: "Fractions: parts of a whole",
    topicText: "Fractions: parts of a whole",
    topicId: "maths-frac-part",
    subject: "maths",
  },
  {
    id: "elec-circuits",
    label: "Electric circuits",
    topicText: "Simple electric circuits",
    topicId: "sci-elec-circuits",
    subject: "science",
  },
  {
    id: "elec-conductors",
    label: "Conductors and insulators",
    topicText: "Conductors and insulators",
    topicId: "sci-elec-conductors",
    subject: "science",
  },
] as const;

export function getFirstRunSuggestionById(id: string): FirstRunSuggestion | undefined {
  return FIRST_RUN_SUGGESTIONS.find((item) => item.id === id);
}
