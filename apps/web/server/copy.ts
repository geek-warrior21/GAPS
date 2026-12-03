import messages from "@/messages/en.json" with { type: "json" };

/**
 * Learner-facing copy for server-built screens. Every string lives in apps/web/messages/en.json
 * (AGENTS.md conventions); server modules read it here instead of hard-coding English.
 */
export const SCREEN_COPY = messages.screen;

/** Teacher-facing copy that the server stores (flag summaries). */
export const TEACHER_COPY = messages.teacher;

/**
 * D-I4 (class join follow-up F4): the AI-made label by context. A class learner on school
 * subjects (their teacher sees this work and its disputes) is told to tell their teacher;
 * everywhere else (explore or typed-topic worlds, or no class) disputes go to Gaps staff.
 */
export function aiMadeLabel(classTeacherSees: boolean): string {
  return classTeacherSees ? SCREEN_COPY.aiMadeClass : SCREEN_COPY.aiMadeOther;
}
