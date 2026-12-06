import { TOPIC_GATE_EXAMPLE_TOPICS } from "@gaps/content";
import type { MessageRef } from "@gaps/contracts";
import messages from "@/messages/en.json" with { type: "json" };
import { messageRef } from "./message-ref";

/**
 * Learner-facing copy for server-built screens. Every string lives in apps/web/messages/en.json
 * (AGENTS.md conventions); server modules read it here instead of hard-coding English.
 */
export const SCREEN_COPY = messages.screen;

/**
 * Learner-facing lines for the blocked, not_a_topic and safety outcomes of the topic gate (§A13),
 * as en.json keys (Session 9). The restricted line depends on the audience band
 * (`audience.restrictedTopicLine.<band>`, see `restrictedTopicRef`).
 */
export const TOPIC_GATE_REFS: Readonly<
  Record<"blocked" | "not_a_topic" | "safety_concern", MessageRef>
> = {
  blocked: messageRef("openTopic.gateBlocked"),
  not_a_topic: messageRef("openTopic.gateNotATopic", { examples: TOPIC_GATE_EXAMPLE_TOPICS }),
  safety_concern: messageRef("openTopic.gateSafetyConcern"),
};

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
