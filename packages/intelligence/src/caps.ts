import type { IntelTeachingAction, LessonPlan, Situation } from "@gaps/contracts/intel";
import type { IntelRuntimeState } from "./types";

export const FREQUENCY_CAPS = {
  reflectMinItemsApart: 5,
  reflectMaxPerSession: 2,
  challengeMaxPerSession: 2,
  breakMinSecondsApart: 600,
  retrievalReviewMaxPerSession: 2,
  explainMaxPerConceptMax: 3,
  sameReactiveActionConsecutiveMax: 2,
  maxMovesPerSituation: 3,
  maxComponentsPerScreen: 5,
} as const;

export interface CapCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Checks whether emitting `action` right now complies with every §A8 frequency cap.
 * Fixed situations (`escalate`) and student-requested help (`help_explain`) explicitly
 * bypass plan frequency caps as specified in §A8.
 */
export function canUseActionUnderCaps(
  action: IntelTeachingAction,
  situation: Situation,
  state: IntelRuntimeState,
  plan: Pick<LessonPlan, "pacing">,
): CapCheckResult {
  const isStudentRequestedHelp = situation === "help_hint" || situation === "help_explain";
  const isFixed =
    situation === "unparseable" || situation === "not_simplified" || situation === "escalate";

  if (!isFixed && state.lastReactiveActionOnItem) {
    if (
      state.lastReactiveActionOnItem.action === action &&
      state.lastReactiveActionOnItem.consecutive >=
        FREQUENCY_CAPS.sameReactiveActionConsecutiveMax &&
      !isStudentRequestedHelp
    ) {
      return {
        ok: false,
        reason: `Action ${action} already used ${FREQUENCY_CAPS.sameReactiveActionConsecutiveMax} times in a row on item`,
      };
    }
  }

  switch (action) {
    case "REFLECT": {
      if (state.reflectCount >= FREQUENCY_CAPS.reflectMaxPerSession) {
        return { ok: false, reason: "REFLECT session cap reached (2)" };
      }
      const every = Math.max(FREQUENCY_CAPS.reflectMinItemsApart, plan.pacing.reflectEveryItems);
      if (
        state.lastReflectAtItem !== null &&
        state.itemsAttemptedInSession - state.lastReflectAtItem < every
      ) {
        return {
          ok: false,
          reason: `REFLECT requires at least ${every} items since previous REFLECT`,
        };
      }
      return { ok: true };
    }

    case "CELEBRATE": {
      if (state.celebratedConcepts.includes(state.focusConceptId)) {
        return { ok: false, reason: `CELEBRATE already shown for ${state.focusConceptId}` };
      }
      return { ok: true };
    }

    case "CHALLENGE": {
      if (state.challengeCount >= FREQUENCY_CAPS.challengeMaxPerSession) {
        return { ok: false, reason: "CHALLENGE session cap reached (2)" };
      }
      return { ok: true };
    }

    case "BREAK": {
      if (situation === "escalate") {
        return { ok: true };
      }
      if (
        state.lastBreakAtElapsedSeconds !== null &&
        state.elapsedSeconds - state.lastBreakAtElapsedSeconds < FREQUENCY_CAPS.breakMinSecondsApart
      ) {
        return { ok: false, reason: "BREAK requires 10 minutes since previous break offer" };
      }
      return { ok: true };
    }

    case "RETRIEVAL_REVIEW": {
      if (state.retrievalReviewCount >= FREQUENCY_CAPS.retrievalReviewMaxPerSession) {
        return { ok: false, reason: "RETRIEVAL_REVIEW session cap reached (2)" };
      }
      return { ok: true };
    }

    case "EXPLAIN": {
      if (isStudentRequestedHelp) {
        return { ok: true };
      }
      const used = state.explanationsByConcept[state.focusConceptId] ?? 0;
      const limit = Math.min(FREQUENCY_CAPS.explainMaxPerConceptMax, plan.pacing.maxExplanations);
      if (used >= limit) {
        return { ok: false, reason: `EXPLAIN cap (${limit}) reached for concept` };
      }
      return { ok: true };
    }

    case "NUDGE": {
      if (state.currentItemId && state.nudgedItemIds.includes(state.currentItemId)) {
        return { ok: false, reason: "NUDGE already shown for this item" };
      }
      return { ok: true };
    }

    default:
      return { ok: true };
  }
}

export function recordActionInState(
  state: IntelRuntimeState,
  action: IntelTeachingAction,
  situation: Situation,
  params?: { readonly conceptId?: string; readonly route?: string },
): IntelRuntimeState {
  const isStudentHelp = situation === "help_hint" || situation === "help_explain";
  const nextConsecutive =
    state.lastReactiveActionOnItem?.action === action
      ? state.lastReactiveActionOnItem.consecutive + 1
      : 1;

  const isReactiveSit =
    situation === "first_miss" ||
    situation === "first_miss_misconception" ||
    situation === "second_miss" ||
    situation === "repeated_miss_prereq" ||
    situation === "idle";

  const conceptId = params?.conceptId ?? state.focusConceptId;

  let next = {
    ...state,
    ...(isReactiveSit
      ? { lastReactiveActionOnItem: { action, consecutive: nextConsecutive } }
      : { lastReactiveActionOnItem: undefined }),
  };

  if (action === "REFLECT") {
    next = {
      ...next,
      reflectCount: state.reflectCount + 1,
      lastReflectAtItem: state.itemsAttemptedInSession,
    };
  } else if (action === "CELEBRATE") {
    next = {
      ...next,
      celebratedConcepts: state.celebratedConcepts.includes(conceptId)
        ? state.celebratedConcepts
        : [...state.celebratedConcepts, conceptId],
    };
  } else if (action === "CHALLENGE") {
    next = {
      ...next,
      challengeCount: state.challengeCount + 1,
    };
  } else if (action === "BREAK") {
    next = {
      ...next,
      lastBreakAtElapsedSeconds: state.elapsedSeconds,
    };
  } else if (action === "RETRIEVAL_REVIEW") {
    next = {
      ...next,
      retrievalReviewCount: state.retrievalReviewCount + 1,
      dueReviewConceptIds: state.dueReviewConceptIds.filter((c) => c !== conceptId),
    };
  } else if (action === "EXPLAIN" && !isStudentHelp) {
    const prevCount = state.explanationsByConcept[conceptId] ?? 0;
    const prevRoutes = state.explanationRoutesUsedByConcept[conceptId] ?? [];
    next = {
      ...next,
      explanationsByConcept: { ...state.explanationsByConcept, [conceptId]: prevCount + 1 },
      ...(params?.route
        ? {
            explanationRoutesUsedByConcept: {
              ...state.explanationRoutesUsedByConcept,
              [conceptId]: prevRoutes.includes(params.route)
                ? prevRoutes
                : [...prevRoutes, params.route],
            },
            explanationRoutesUsedOnItem: state.explanationRoutesUsedOnItem.includes(params.route)
              ? state.explanationRoutesUsedOnItem
              : [...state.explanationRoutesUsedOnItem, params.route],
          }
        : {}),
    };
  } else if (action === "NUDGE" && state.currentItemId) {
    next = {
      ...next,
      nudgedItemIds: state.nudgedItemIds.includes(state.currentItemId)
        ? state.nudgedItemIds
        : [...state.nudgedItemIds, state.currentItemId],
    };
  }

  return next;
}
