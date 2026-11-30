import type { AssistanceLevel } from "@gaps/domain";
import type { ShownComponentRecord } from "./types";

export interface ComputedAssistance {
  readonly level: AssistanceLevel;
  readonly independent: boolean;
  readonly source: readonly ShownComponentRecord[];
}

/**
 * Computes authoritative attempt assistance strictly from the components shown
 * with the item on screen (§A6 / invariant I18), never from client claims or plan intent:
 * - Item's own prompt visual (`isPromptVisual === true`) and `inputAids` never count as assistance.
 * - Any other visual (`scaffold` / non-prompt `visual`) sets assistance >= 1.
 * - Hints raise assistance to the rung shown (1..3).
 * - Teach components (explanations, refutations) raise assistance >= 2.
 * - Worked examples raise assistance to 3.
 */
export function computeAttemptAssistance(
  shownComponents: readonly ShownComponentRecord[],
): ComputedAssistance {
  let level: AssistanceLevel = 0;
  const assistiveSources: ShownComponentRecord[] = [];

  for (const entry of shownComponents) {
    if (entry.c === "worked_example.stepper") {
      level = 3;
      assistiveSources.push(entry);
      continue;
    }

    if (entry.role === "teach") {
      if (level < 2) level = 2;
      assistiveSources.push(entry);
      continue;
    }

    if (entry.role === "scaffold") {
      const rung = entry.hintRung ?? 1;
      const next = Math.min(3, Math.max(1, rung)) as AssistanceLevel;
      if (next > level) level = next;
      assistiveSources.push(entry);
      continue;
    }

    if (entry.role === "visual" && entry.isPromptVisual !== true) {
      if (level < 1) level = 1;
      assistiveSources.push(entry);
    }
  }

  return {
    level,
    independent: level === 0,
    source: assistiveSources,
  };
}
