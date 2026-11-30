import {
  type Beat,
  type IntelTeachingAction,
  type LessonPlan,
  type Move,
  type MoveSituation,
  type Screen,
  SITUATION_CLASSES,
} from "@gaps/contracts/intel";
import { targetDifficulty } from "@gaps/domain";
import { canUseActionUnderCaps, recordActionInState } from "./caps";
import { checkActionPreconditions, isActionInEnvelope } from "./envelopes";
import { evaluateRulesDecision } from "./referee";
import { canResolveRefNow, componentAcceptsRef } from "./refs";
import { classifySituation, findWeakPrerequisiteFromState } from "./situations";
import type {
  IntelRuntimeEvent,
  IntelRuntimeState,
  IntelStepThen,
  NextStepContext,
  NextStepOutput,
  StepActionParams,
} from "./types";

const THEN_BY_OPEN_SITUATION: Readonly<Record<string, IntelStepThen>> = {
  repeated_miss_prereq: "PREREQ_LOOP_THEN_FOCUS",
  first_miss_misconception: "RETRY_SAME_ITEM",
  first_miss: "RETRY_SAME_ITEM",
  second_miss: "GUIDED_PRACTICE",
  idle: "RETRY_SAME_ITEM",
};

export function createInitialRuntimeState(
  snapshot: NextStepContext["snapshot"],
  overrides?: Partial<IntelRuntimeState>,
): IntelRuntimeState {
  const focusStatus = snapshot.focus.belief?.status ?? "not_assessed";
  const base: IntelRuntimeState = {
    stepSeq: 0,
    remainingSeconds: snapshot.session.budgetSeconds,
    elapsedSeconds: 0,
    mode: snapshot.session.mode,
    focusConceptId: snapshot.focus.conceptId,
    focusStatus,
    prerequisiteStatuses: snapshot.prerequisites.map((p) => ({
      conceptId: p.conceptId,
      status: p.status,
    })),
    dueReviewConceptIds: snapshot.dueReviews.map((d) => d.conceptId),
    incorrectOnConcept: 0,
    prereqRouteTaken: false,
    prereqItemsInLoop: 0,
    hintRungShown: 0,
    consecutiveIndependentCorrect: 0,
    difficulty: focusStatus === "developing" ? 2 : 1,
    currentItemServed: false,
    currentItemResolved: true,
    shownComponentsOnItem: [],
    beatIndex: 0,
    beatItemsDone: 0,
    beatIndependentCorrectDone: 0,
    beatEmittedOnce: false,
    moveUses: {},
    itemsAttemptedInSession: 0,
    reflectCount: 0,
    lastReflectAtItem: null,
    challengeCount: 0,
    retrievalReviewCount: 0,
    explanationsByConcept: {},
    explanationRoutesUsedByConcept: {},
    explanationRoutesUsedOnItem: [],
    celebratedConcepts: [],
    lastBreakAtElapsedSeconds: null,
    nudgedItemIds: [],
    consecutiveNoValidMoveCount: 0,
    usedMoveFamilies: [],
  };
  return overrides ? { ...base, ...overrides } : base;
}

function moveConditionHolds(
  move: Move,
  state: IntelRuntimeState,
  event: IntelRuntimeEvent,
): boolean {
  const w = move.when;
  if (!w) return true;
  if (w.misconceptionId !== undefined) {
    if (event.type !== "attempt" || event.misconceptionId !== w.misconceptionId) {
      return false;
    }
  }
  if (w.tryNo !== undefined) {
    if (event.type !== "attempt" || event.tryNo !== w.tryNo) {
      return false;
    }
  }
  if (w.missesOnConceptGte !== undefined && state.incorrectOnConcept < w.missesOnConceptGte) {
    return false;
  }
  if (
    w.consecutiveIndependentCorrectGte !== undefined &&
    state.consecutiveIndependentCorrect < w.consecutiveIndependentCorrectGte
  ) {
    return false;
  }
  return true;
}

function screenPassesRuntimeGuard(
  screen: Screen,
  params: StepActionParams | undefined,
  state: IntelRuntimeState,
  ctx: NextStepContext,
): boolean {
  if (screen.components.length === 0 || screen.components.length > 5) return false;
  const reducedMotion = ctx.snapshot.accessibility.reducedMotion;
  for (const dir of screen.components) {
    if (dir.c === "explain.rephrase" && !ctx.snapshot.content.aiRephraseAllowed) {
      return false;
    }
    if (reducedMotion && dir.props) {
      if (dir.props.animate === true) return false;
      if (dir.props.intensity === "big") return false;
    }
    if (dir.ref) {
      if (!componentAcceptsRef(dir.c, dir.ref)) return false;
      if (
        !canResolveRefNow(dir.ref, params, ctx, {
          inHelpExplain: false,
          hasActiveItem: state.currentItemServed,
        })
      ) {
        return false;
      }
    }
  }
  return true;
}

function resolveRuntimeActionAndParams(
  rawAction: IntelTeachingAction,
  rawParams: StepActionParams | undefined,
  state: IntelRuntimeState,
): { readonly action: IntelTeachingAction; readonly params: StepActionParams } {
  // §A8: if a chosen prerequisite for REVIEW_PREREQUISITE is not_assessed, turn it into DIAGNOSE first.
  if (rawAction === "REVIEW_PREREQUISITE") {
    const targetId =
      rawParams?.conceptId ?? findWeakPrerequisiteFromState(state.prerequisiteStatuses)?.conceptId;
    if (targetId) {
      const prereq = state.prerequisiteStatuses.find((p) => p.conceptId === targetId);
      if (prereq?.status === "not_assessed") {
        return {
          action: "DIAGNOSE",
          params: { ...rawParams, conceptId: targetId, difficulty: 1 },
        };
      }
      return {
        action: rawAction,
        params: { ...rawParams, conceptId: targetId },
      };
    }
  }

  const dynamicDifficulty =
    rawAction === "INDEPENDENT_PRACTICE" && rawParams?.difficulty === undefined
      ? targetDifficulty(state.focusStatus, state.consecutiveIndependentCorrect)
      : rawParams?.difficulty;

  return {
    action: rawAction,
    params: {
      conceptId: rawParams?.conceptId ?? state.focusConceptId,
      ...(rawParams?.route ? { route: rawParams.route } : {}),
      ...(dynamicDifficulty !== undefined ? { difficulty: dynamicDifficulty } : {}),
    },
  };
}

function firstValidMove(
  moves: readonly Move[] | undefined,
  situation: MoveSituation,
  state: IntelRuntimeState,
  plan: LessonPlan,
  event: IntelRuntimeEvent,
  ctx: NextStepContext,
): {
  readonly move: Move;
  readonly action: IntelTeachingAction;
  readonly params: StepActionParams;
} | null {
  if (!moves || moves.length === 0) return null;
  for (const m of moves) {
    if (!moveConditionHolds(m, state, event)) continue;
    if ((state.moveUses[m.id] ?? 0) >= (m.maxUses ?? Number.POSITIVE_INFINITY)) continue;
    if (!isActionInEnvelope(situation, m.action)) continue;

    const { action, params } = resolveRuntimeActionAndParams(m.action, m.params, state);
    if (!isActionInEnvelope(situation, action)) continue;
    if (!checkActionPreconditions(action, params, state, ctx, situation).ok) continue;
    if (!canUseActionUnderCaps(action, situation, state, plan).ok) continue;
    if (!screenPassesRuntimeGuard(m.screen, params, state, ctx)) continue;
    return { move: m, action, params };
  }
  return null;
}

function isBeatExitMet(beat: Beat, state: IntelRuntimeState): boolean {
  const until = beat.until;
  if ("once" in until) {
    return state.beatEmittedOnce;
  }
  if ("items" in until) {
    return state.beatItemsDone >= until.items;
  }
  if ("independentCorrect" in until) {
    return state.beatIndependentCorrectDone >= until.independentCorrect;
  }
  return (
    state.focusStatus === "demonstrated" ||
    state.focusStatus === "retained" ||
    state.beatItemsDone >= until.maxItems
  );
}

function advanceBeatCursor(
  arc: readonly Beat[],
  state: IntelRuntimeState,
): { readonly beat: Beat | "END"; readonly state: IntelRuntimeState } {
  let idx = state.beatIndex;
  let itemsDone = state.beatItemsDone;
  let indepDone = state.beatIndependentCorrectDone;
  let emittedOnce = state.beatEmittedOnce;

  while (idx < arc.length) {
    const current = arc[idx]!;
    if (
      !isBeatExitMet(current, {
        ...state,
        beatIndex: idx,
        beatItemsDone: itemsDone,
        beatIndependentCorrectDone: indepDone,
        beatEmittedOnce: emittedOnce,
      })
    ) {
      return {
        beat: current,
        state: {
          ...state,
          beatIndex: idx,
          beatItemsDone: itemsDone,
          beatIndependentCorrectDone: indepDone,
          beatEmittedOnce: emittedOnce,
        },
      };
    }
    idx += 1;
    itemsDone = 0;
    indepDone = 0;
    emittedOnce = false;
  }

  return {
    beat: "END",
    state: {
      ...state,
      beatIndex: idx,
      beatItemsDone: 0,
      beatIndependentCorrectDone: 0,
      beatEmittedOnce: false,
    },
  };
}

function isItemDeliveryAction(action: IntelTeachingAction): boolean {
  return (
    action === "DIAGNOSE" ||
    action === "RETRIEVAL_REVIEW" ||
    action === "REVIEW_PREREQUISITE" ||
    action === "GUIDED_PRACTICE" ||
    action === "INDEPENDENT_PRACTICE" ||
    action === "CHALLENGE" ||
    action === "REQUEST_REVIEW"
  );
}

function updateStateForEvent(
  state: IntelRuntimeState,
  event: IntelRuntimeEvent,
): IntelRuntimeState {
  if (event.type !== "attempt") {
    if (event.type === "focus_changed") {
      return {
        ...state,
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        currentItemServed: false,
        currentItemResolved: true,
        explanationRoutesUsedOnItem: [],
      };
    }
    return state;
  }

  const checked = event.outcome === "correct" || event.outcome === "incorrect";
  const resolvedNow = event.outcome === "correct";
  const nextIncorrect =
    event.outcome === "incorrect"
      ? state.incorrectOnConcept + 1
      : event.outcome === "correct"
        ? 0
        : state.incorrectOnConcept;
  const nextConsecIndep =
    event.outcome === "correct" && event.assistance === 0
      ? state.consecutiveIndependentCorrect + 1
      : checked
        ? 0
        : state.consecutiveIndependentCorrect;

  return {
    ...state,
    itemsAttemptedInSession: checked
      ? state.itemsAttemptedInSession + 1
      : state.itemsAttemptedInSession,
    incorrectOnConcept: nextIncorrect,
    consecutiveIndependentCorrect: nextConsecIndep,
    currentItemResolved: resolvedNow,
    beatItemsDone: resolvedNow ? state.beatItemsDone + 1 : state.beatItemsDone,
    beatIndependentCorrectDone:
      resolvedNow && event.assistance === 0
        ? state.beatIndependentCorrectDone + 1
        : state.beatIndependentCorrectDone,
    focusStatus: event.justBecameDemonstrated ? "demonstrated" : state.focusStatus,
  };
}

/**
 * Pure step interpreter implementing §A8's `nextStep` algorithm verbatim.
 * Never mutates inputs; guarantees invariant compliance (envelopes, caps, hard rules, preconditions).
 */
export function nextStep(
  plan: LessonPlan,
  rawState: IntelRuntimeState,
  event: IntelRuntimeEvent,
  ctx: NextStepContext,
): NextStepOutput {
  const afterEvent = updateStateForEvent(rawState, event);
  const sit = classifySituation(event, afterEvent);
  const sitClass = SITUATION_CLASSES[sit];

  const finalize = (
    decision: {
      readonly action: IntelTeachingAction;
      readonly params: StepActionParams;
      readonly screen: Screen;
      readonly source: NextStepOutput["source"];
      readonly reasonCode: string;
      readonly beatId?: string;
      readonly moveId?: string;
      readonly then?: IntelStepThen;
      readonly fallbackUsed: boolean;
      readonly enqueueReplan?: NextStepOutput["enqueueReplan"];
    },
    workingState: IntelRuntimeState,
  ): NextStepOutput => {
    let nextState = recordActionInState(workingState, decision.action, sit, decision.params);
    const servesItem = isItemDeliveryAction(decision.action);

    nextState = {
      ...nextState,
      stepSeq: nextState.stepSeq + 1,
      currentItemServed: servesItem ? true : nextState.currentItemServed,
      currentItemResolved: servesItem
        ? false
        : decision.action === "ADVANCE"
          ? true
          : nextState.currentItemResolved,
      ...(servesItem ? { lastReactiveActionOnItem: undefined } : {}),
      hintRungShown:
        decision.action === "GIVE_HINT" && decision.params.hintRung
          ? decision.params.hintRung
          : servesItem
            ? 0
            : nextState.hintRungShown,
      explanationRoutesUsedOnItem: servesItem ? [] : nextState.explanationRoutesUsedOnItem,
      prereqRouteTaken:
        decision.action === "REVIEW_PREREQUISITE" ||
        (sit === "repeated_miss_prereq" && decision.action === "DIAGNOSE")
          ? true
          : nextState.prereqRouteTaken,
      prereqItemsInLoop:
        decision.action === "REVIEW_PREREQUISITE"
          ? nextState.prereqItemsInLoop + 1
          : decision.action === "INDEPENDENT_PRACTICE"
            ? 0
            : nextState.prereqItemsInLoop,
      ...(decision.beatId !== undefined ? { beatEmittedOnce: true } : {}),
      ...(decision.moveId
        ? {
            moveUses: {
              ...nextState.moveUses,
              [decision.moveId]: (nextState.moveUses[decision.moveId] ?? 0) + 1,
            },
          }
        : {}),
      finished:
        decision.action === "ADVANCE" && sit === "budget_reached" ? true : nextState.finished,
    };

    return {
      situation: sit,
      situationClass: sitClass,
      action: decision.action,
      params: decision.params,
      screen: decision.screen,
      source: decision.source,
      reasonCode: decision.reasonCode,
      ...(decision.beatId ? { beatId: decision.beatId } : {}),
      ...(decision.moveId ? { moveId: decision.moveId } : {}),
      ...(decision.then ? { then: decision.then } : {}),
      fallbackUsed: decision.fallbackUsed,
      ...(decision.enqueueReplan ? { enqueueReplan: decision.enqueueReplan } : {}),
      state: nextState,
    };
  };

  // 1 & 2. fixed and fixed_action situations: referee decides; plan may style fixed_action only.
  if (sitClass === "fixed" || sitClass === "fixed_action") {
    const r = evaluateRulesDecision(sit, afterEvent, event, ctx, plan);
    return finalize(
      {
        action: r.action,
        params: r.params,
        screen: r.screen,
        source: "referee",
        reasonCode: r.reasonCode,
        then: r.then,
        fallbackUsed: r.fallbackUsed,
      },
      afterEvent,
    );
  }

  // 3. open situations: first valid move in envelope -> rulesDefault fallback; beat cursor unchanged.
  if (sitClass === "open") {
    const moveSit = sit as MoveSituation;
    const moves = plan.moves[moveSit];
    const picked = firstValidMove(moves, moveSit, afterEvent, plan, event, ctx);
    if (picked) {
      return finalize(
        {
          action: picked.action,
          params: picked.params,
          screen: picked.move.screen,
          source: "plan",
          reasonCode: `PLAN_MOVE_${moveSit.toUpperCase()}`,
          moveId: picked.move.id,
          then: THEN_BY_OPEN_SITUATION[sit],
          fallbackUsed: false,
        },
        { ...afterEvent, consecutiveNoValidMoveCount: 0 },
      );
    }

    const r = evaluateRulesDecision(sit, afterEvent, event, ctx, plan);
    const hadPlannedMoves = Boolean(moves && moves.length > 0);
    const missedStreak = hadPlannedMoves ? afterEvent.consecutiveNoValidMoveCount + 1 : 0;
    const triggerNoValidMovesReplan = missedStreak >= 3;

    return finalize(
      {
        action: r.action,
        params: r.params,
        screen: r.screen,
        source: "rules_default",
        reasonCode: r.reasonCode,
        then: r.then ?? THEN_BY_OPEN_SITUATION[sit],
        fallbackUsed: r.fallbackUsed,
        ...(triggerNoValidMovesReplan ? { enqueueReplan: "no_valid_moves" as const } : {}),
      },
      {
        ...afterEvent,
        consecutiveNoValidMoveCount: triggerNoValidMovesReplan ? 0 : missedStreak,
      },
    );
  }

  // 4. progress situations: session_start, independent_correct, concept_demonstrated
  const canInsertNow =
    sit !== "session_start" &&
    !(event.type === "continue" && event.afterInsert) &&
    afterEvent.pendingInsertFor === undefined;

  if (canInsertNow) {
    const moveSit = sit as MoveSituation;
    const insertMove = firstValidMove(plan.moves[moveSit], moveSit, afterEvent, plan, event, ctx);
    if (insertMove) {
      return finalize(
        {
          action: insertMove.action,
          params: insertMove.params,
          screen: insertMove.move.screen,
          source: "plan",
          reasonCode: `PLAN_INSERT_${moveSit.toUpperCase()}`,
          moveId: insertMove.move.id,
          then: "CONTINUE_ARC",
          fallbackUsed: false,
        },
        { ...afterEvent, pendingInsertFor: sit as IntelRuntimeState["pendingInsertFor"] },
      );
    }
  }

  const clearedInsertState: IntelRuntimeState = {
    ...afterEvent,
    pendingInsertFor: undefined,
  };

  if (sit === "concept_demonstrated") {
    const r = evaluateRulesDecision(sit, clearedInsertState, event, ctx, plan);
    return finalize(
      {
        action: r.action,
        params: r.params,
        screen: r.screen,
        source: "rules_default",
        reasonCode: r.reasonCode,
        then: "REPLAN_NEXT_FOCUS",
        fallbackUsed: r.fallbackUsed,
        enqueueReplan: "concept_demonstrated",
      },
      clearedInsertState,
    );
  }

  // Advance arc until finding a valid runnable beat or reaching END
  let cursorState = clearedInsertState;
  while (true) {
    const adv = advanceBeatCursor(plan.arc, cursorState);
    cursorState = adv.state;
    if (adv.beat === "END") {
      const r = evaluateRulesDecision(sit, cursorState, event, ctx, plan);
      const shouldReplanArc = cursorState.remainingSeconds > 180;
      return finalize(
        {
          action: r.action,
          params: r.params,
          screen: r.screen,
          source: "rules_default",
          reasonCode: r.reasonCode,
          then: r.then,
          fallbackUsed: r.fallbackUsed,
          ...(shouldReplanArc ? { enqueueReplan: "arc_exhausted" as const } : {}),
        },
        cursorState,
      );
    }

    const beat = adv.beat;
    const { action, params } = resolveRuntimeActionAndParams(beat.action, beat.params, cursorState);
    const preOk =
      isActionInEnvelope("session_start", action) &&
      checkActionPreconditions(action, params, cursorState, ctx, "session_start").ok &&
      canUseActionUnderCaps(action, "session_start", cursorState, plan).ok &&
      screenPassesRuntimeGuard(beat.screen, params, cursorState, ctx);

    if (preOk) {
      const reasonCode =
        action === "DIAGNOSE" &&
        sit === "session_start" &&
        cursorState.focusStatus === "not_assessed"
          ? "R6_COLD_CONCEPT"
          : beat.id.startsWith("r_indep") && sit === "independent_correct"
            ? "R14_KEEP_GOING"
            : `PLAN_BEAT_${beat.id.toUpperCase()}`;
      return finalize(
        {
          action,
          params,
          screen: beat.screen,
          source: "plan",
          reasonCode,
          beatId: beat.id,
          then: "CONTINUE_ARC",
          fallbackUsed: false,
        },
        cursorState,
      );
    }

    // Beat failed runtime precondition or cap -> mark beat skipped & check next beat cleanly
    cursorState = {
      ...cursorState,
      beatIndex: cursorState.beatIndex + 1,
      beatItemsDone: 0,
      beatIndependentCorrectDone: 0,
      beatEmittedOnce: false,
    };
  }
}
