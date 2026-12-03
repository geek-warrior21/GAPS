import messages from "@/messages/en.json" with { type: "json" };

/**
 * Learner-facing copy for server-built screens. Every string lives in apps/web/messages/en.json
 * (AGENTS.md conventions); server modules read it here instead of hard-coding English.
 */
export const SCREEN_COPY = messages.screen;

/** Teacher-facing copy that the server stores (flag summaries). */
export const TEACHER_COPY = messages.teacher;

/** D-I4: the AI-made label, with the class and no-class variants. */
export function aiMadeLabel(learnerHasClass: boolean): string {
  return learnerHasClass ? SCREEN_COPY.aiMadeClass : SCREEN_COPY.aiMadeNoClass;
}
