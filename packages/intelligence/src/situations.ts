import type { BeliefStatus, Situation } from "@gaps/contracts/intel";
import type { IntelRuntimeEvent, IntelRuntimeState } from "./types";

export function isEligibleWeakPrereqStatus(status: BeliefStatus): boolean {
  return status === "not_assessed" || status === "needs_support" || status === "developing";
}

export function findWeakPrerequisiteFromState(
  prereqs: readonly { readonly conceptId: string; readonly status: BeliefStatus }[],
): { readonly conceptId: string; readonly status: BeliefStatus } | undefined {
  return prereqs.find((p) => isEligibleWeakPrereqStatus(p.status));
}

/**
 * Pure situation classifier following V0.1 L3 rule order (R1-R14) plus
 * `session_start` and `idle` (§A8).
 */
export function classifySituation(event: IntelRuntimeEvent, state: IntelRuntimeState): Situation {
  // Rule 1 & Rule 2: Student help requests take top priority
  if (event.type === "help") {
    if (event.kind === "hint") {
      return "help_hint";
    }
    return "help_explain";
  }

  // Idle nudge applies only while awaiting an active item outside explanations
  if (event.type === "idle") {
    return "idle";
  }

  // Mid-session focus change onto a not_assessed concept (R6)
  if (
    event.type === "focus_changed" &&
    state.focusStatus === "not_assessed" &&
    !state.currentItemServed
  ) {
    return "cold_concept";
  }

  if (event.type === "attempt") {
    // Rule 3: unparseable
    if (event.outcome === "unparseable") {
      return "unparseable";
    }
    // Rule 4: not_simplified
    if (event.outcome === "not_simplified") {
      return "not_simplified";
    }

    // Rule 5: budget reached when item resolved (correct resolves the item; incorrect/resolved if flag says so)
    const itemResolved = event.outcome === "correct";
    if (state.remainingSeconds <= 0 && itemResolved) {
      return "budget_reached";
    }

    // Rules 7-11: incorrect attempt
    if (event.outcome === "incorrect") {
      const weakPrereq = !state.prereqRouteTaken
        ? findWeakPrerequisiteFromState(state.prerequisiteStatuses)
        : undefined;

      if (state.incorrectOnConcept >= 3 && weakPrereq !== undefined) {
        return "repeated_miss_prereq";
      }
      if (state.incorrectOnConcept >= 4 && weakPrereq === undefined) {
        return "escalate";
      }
      if (event.tryNo === 1 && event.misconceptionId !== undefined) {
        return "first_miss_misconception";
      }
      if (event.tryNo === 1) {
        return "first_miss";
      }
      return "second_miss";
    }

    // Rules 12-14: correct attempt
    if (event.assistance > 0) {
      return "assisted_correct";
    }
    if (event.justBecameDemonstrated === true) {
      return "concept_demonstrated";
    }
    return "independent_correct";
  }

  // Rule 5 on continue / session_start when budget is already exhausted
  const resolvedNow = state.currentItemResolved;
  if (state.remainingSeconds <= 0 && resolvedNow) {
    return "budget_reached";
  }

  // Rule 6: cold concept before first item
  if (
    event.type === "session_start" &&
    state.focusStatus === "not_assessed" &&
    !state.currentItemServed
  ) {
    // At session_start, §A8 specifies progress arc runs; rules-compiled plan starts with DIAGNOSE (R6).
    return "session_start";
  }

  if (event.type === "continue" && event.afterInsert) {
    return "independent_correct";
  }

  return "session_start";
}
