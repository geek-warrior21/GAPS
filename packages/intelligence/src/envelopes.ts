import {
  ARC_ACTIONS,
  type ArcAction,
  type BeliefStatus,
  type IntelTeachingAction,
  type MoveSituation,
  type Situation,
  SITUATION_CLASSES,
} from "@gaps/contracts/intel";
import type { IntelRuntimeState, NextStepContext, StepActionParams } from "./types";

export const ENVELOPES: Readonly<Record<MoveSituation, readonly IntelTeachingAction[]>> = {
  repeated_miss_prereq: ["REVIEW_PREREQUISITE", "DIAGNOSE", "EXPLAIN", "BREAK"],
  first_miss_misconception: ["EXPLAIN", "VISUALIZE", "GIVE_HINT"],
  first_miss: ["GIVE_HINT", "VISUALIZE", "EXPLAIN"],
  second_miss: ["WORKED_EXAMPLE", "VISUALIZE", "EXPLAIN"],
  idle: ["NUDGE", "BREAK"],
  independent_correct: ["REFLECT", "CHALLENGE", "RETRIEVAL_REVIEW"],
  concept_demonstrated: ["CELEBRATE", "REFLECT", "RETRIEVAL_REVIEW", "CHALLENGE"],
};

export const ARC_ACTION_SET: ReadonlySet<ArcAction> = new Set(ARC_ACTIONS);

export function isActionInEnvelope(situation: Situation, action: IntelTeachingAction): boolean {
  if (situation === "session_start") {
    return ARC_ACTION_SET.has(action as ArcAction);
  }
  const sitClass = SITUATION_CLASSES[situation];
  if (sitClass === "fixed" || sitClass === "fixed_action") {
    return false;
  }
  const allowed = ENVELOPES[situation as MoveSituation];
  return allowed.includes(action);
}

function getPrereqStatus(
  prereqs: readonly { readonly conceptId: string; readonly status: BeliefStatus }[],
  conceptId: string,
): BeliefStatus | undefined {
  return prereqs.find((p) => p.conceptId === conceptId)?.status;
}

export interface PreconditionCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export function checkActionPreconditions(
  action: IntelTeachingAction,
  params: StepActionParams | undefined,
  state: Pick<
    IntelRuntimeState,
    | "mode"
    | "focusConceptId"
    | "focusStatus"
    | "prerequisiteStatuses"
    | "dueReviewConceptIds"
    | "consecutiveIndependentCorrect"
    | "prereqRouteTaken"
    | "explanationRoutesUsedByConcept"
    | "explanationRoutesUsedOnItem"
    | "allowedActionsOverride"
  >,
  ctx: Pick<NextStepContext, "snapshot">,
  situation?: Situation,
): PreconditionCheckResult {
  if (state.allowedActionsOverride && !state.allowedActionsOverride.includes(action)) {
    return { ok: false, reason: `Action ${action} is outside allowedActions` };
  }

  switch (action) {
    case "RETRIEVAL_REVIEW": {
      if (state.dueReviewConceptIds.length === 0) {
        return { ok: false, reason: "RETRIEVAL_REVIEW requires at least one due review" };
      }
      if (params?.conceptId && !state.dueReviewConceptIds.includes(params.conceptId)) {
        return { ok: false, reason: `Concept ${params.conceptId} is not a due review` };
      }
      return { ok: true };
    }

    case "DIAGNOSE": {
      const target = params?.conceptId ?? state.focusConceptId;
      if (target === state.focusConceptId) {
        if (state.focusStatus !== "not_assessed") {
          return { ok: false, reason: "DIAGNOSE on focus requires not_assessed focus" };
        }
        return { ok: true };
      }
      const prereqStatus = getPrereqStatus(state.prerequisiteStatuses, target);
      if (prereqStatus === undefined) {
        return { ok: false, reason: `DIAGNOSE target ${target} is not in snapshot prerequisites` };
      }
      if (prereqStatus !== "not_assessed") {
        return {
          ok: false,
          reason: `DIAGNOSE prerequisite ${target} is already assessed (${prereqStatus})`,
        };
      }
      return { ok: true };
    }

    case "REVIEW_PREREQUISITE": {
      if (state.prereqRouteTaken && situation === "repeated_miss_prereq") {
        return { ok: false, reason: "Prerequisite route already taken this session" };
      }
      if (state.prerequisiteStatuses.length === 0) {
        return { ok: false, reason: "REVIEW_PREREQUISITE requires snapshot prerequisites" };
      }
      if (params?.conceptId) {
        const prereqStatus = getPrereqStatus(state.prerequisiteStatuses, params.conceptId);
        if (prereqStatus === undefined) {
          return {
            ok: false,
            reason: `Prerequisite ${params.conceptId} is not listed in snapshot`,
          };
        }
        if (prereqStatus === "demonstrated" || prereqStatus === "retained") {
          return {
            ok: false,
            reason: `Prerequisite ${params.conceptId} is already ${prereqStatus}`,
          };
        }
      }
      return { ok: true };
    }

    case "CHALLENGE": {
      if (state.consecutiveIndependentCorrect < 2) {
        return {
          ok: false,
          reason: "CHALLENGE requires at least 2 consecutive independent correct answers",
        };
      }
      return { ok: true };
    }

    case "EXPLAIN": {
      const route = params?.route;
      if (!route || route === "requested") return { ok: true };
      if (route === "refutation" || route === "misconception") {
        if (ctx.snapshot.content.misconceptionRecords.length === 0) {
          return { ok: false, reason: "EXPLAIN refutation requires a misconception record" };
        }
        return { ok: true };
      }
      if (
        !ctx.snapshot.content.explanationRoutes.includes(route as "picture" | "everyday" | "steps")
      ) {
        return { ok: false, reason: `EXPLAIN route ${route} is not in content.explanationRoutes` };
      }
      if (situation === "repeated_miss_prereq") {
        const used = state.explanationRoutesUsedByConcept[state.focusConceptId] ?? [];
        if (used.includes(route)) {
          return { ok: false, reason: `EXPLAIN route ${route} was already used on focus concept` };
        }
      }
      if (situation === "second_miss" && state.explanationRoutesUsedOnItem.includes(route)) {
        return { ok: false, reason: `EXPLAIN route ${route} was already used on current item` };
      }
      return { ok: true };
    }

    default:
      return { ok: true };
  }
}
