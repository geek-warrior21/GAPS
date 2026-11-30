import type {
  BeliefStatus,
  FixedActionSituation,
  IntelTeachingAction,
  LessonPlan,
  Screen,
  Situation,
} from "@gaps/contracts/intel";
import { targetDifficulty } from "@gaps/domain";
import { canUseActionUnderCaps } from "./caps";
import { checkActionPreconditions } from "./envelopes";
import { canResolveRefNow } from "./refs";
import { findWeakPrerequisiteFromState } from "./situations";
import type {
  IntelRuntimeEvent,
  IntelRuntimeState,
  IntelStepThen,
  NextStepContext,
  StepActionParams,
} from "./types";

export interface RefereeDecision {
  readonly action: IntelTeachingAction;
  readonly params: StepActionParams;
  readonly screen: Screen;
  readonly reasonCode: string;
  readonly then?: IntelStepThen;
  readonly fallbackUsed: boolean;
}

function clampDifficulty(val: number): 1 | 2 | 3 {
  if (val <= 1) return 1;
  if (val >= 3) return 3;
  return 2;
}

function applyReducedMotionToScreen(screen: Screen, reducedMotion: boolean): Screen {
  if (!reducedMotion) return screen;
  return {
    components: screen.components.map((dir) => {
      if (!dir.props) return dir;
      const nextProps = { ...dir.props };
      if ("animate" in nextProps && nextProps.animate === true) {
        nextProps.animate = false;
      }
      if ("intensity" in nextProps && nextProps.intensity === "big") {
        nextProps.intensity = "small";
      }
      return { ...dir, props: nextProps };
    }),
  };
}

function defaultScreenForAction(
  action: IntelTeachingAction,
  params: StepActionParams,
  ctx: NextStepContext,
): Screen {
  const routes = ctx.snapshot.content.explanationRoutes;
  const fallbackRoute = routes[0] ?? "everyday";
  switch (action) {
    case "PREVIEW":
      return {
        components: [
          { c: "goal.banner" },
          {
            c: "text.frame",
            props: { kind: "hook", text: "Let us explore a new idea step by step." },
          },
        ],
      };
    case "DIAGNOSE":
      return {
        components: [
          {
            c: "item.card",
            ref:
              params.conceptId && params.conceptId !== ctx.snapshot.focus.conceptId
                ? "$prereqItem"
                : "$item",
          },
        ],
      };
    case "RETRIEVAL_REVIEW":
      return { components: [{ c: "item.card", ref: "$reviewItem" }] };
    case "REVIEW_PREREQUISITE":
      return { components: [{ c: "item.card", ref: "$prereqItem" }] };
    case "CHALLENGE":
      return { components: [{ c: "item.card", ref: "$challengeItem" }] };
    case "GUIDED_PRACTICE":
      return {
        components: [
          { c: "item.card", ref: "$item" },
          { c: "hint.card", ref: "$hint.next", props: { withVisual: true } },
        ],
      };
    case "INDEPENDENT_PRACTICE":
      return { components: [{ c: "item.card", ref: "$item" }] };
    case "GIVE_HINT":
      return {
        components: [{ c: "hint.card", ref: "$hint.next", props: { withVisual: false } }],
      };
    case "WORKED_EXAMPLE":
      return {
        components: [
          {
            c: "worked_example.stepper",
            ref: "$workedExample",
            props: { reveal: "stepwise", selfExplain: false, withVisual: false },
          },
        ],
      };
    case "EXPLAIN": {
      if (params.route === "misconception" || params.route === "refutation") {
        const mcId = ctx.snapshot.focus.activeMisconceptions[0]?.id;
        if (mcId) {
          return {
            components: [
              {
                c: "explain.refutation",
                ref: `$misconception.${mcId}`,
                props: { showCounterexample: true },
              },
            ],
          };
        }
      }
      if (params.route === "requested") {
        return {
          components: [
            {
              c: "explain.card",
              ref: "$explanation.requested",
              props: { length: "full", withVisual: true },
            },
          ],
        };
      }
      const chosen =
        params.route === "picture" || params.route === "everyday" || params.route === "steps"
          ? params.route
          : fallbackRoute;
      return {
        components: [
          {
            c: "explain.card",
            ref: `$explanation.${chosen}` as
              "$explanation.picture" | "$explanation.everyday" | "$explanation.steps",
            props: { length: "short", withVisual: true },
          },
        ],
      };
    }
    case "VISUALIZE": {
      if (params.route === "requested") {
        return {
          components: [
            {
              c: "explain.card",
              ref: "$explanation.requested",
              props: { length: "short", withVisual: true },
            },
          ],
        };
      }
      return {
        components: [
          {
            c: "explain.card",
            ref: "$explanation.picture",
            props: { length: "short", withVisual: true },
          },
        ],
      };
    }
    case "ASK_CLARIFICATION":
      return {
        components: [
          {
            c: "item.card",
            ref: "$item",
            props: params.askSimplify ? { inputAids: { simplestReminder: true } } : undefined,
          },
        ],
      };
    case "REQUEST_REVIEW":
      return {
        components: [
          {
            c: "text.frame",
            props: {
              kind: "encouragement",
              text: "Let us try a gentler step or take a short breather.",
            },
          },
          { c: "item.card", ref: "$item" },
          { c: "break.offer" },
        ],
      };
    case "BREAK":
      return { components: [{ c: "break.offer" }] };
    case "NUDGE":
      return {
        components: [
          {
            c: "nudge.toast",
            props: { line: "Take your time. Tap Hint whenever you want a clue." },
          },
        ],
      };
    case "REFLECT":
      return { components: [{ c: "reflect.confidence" }] };
    case "CELEBRATE":
      return {
        components: [
          {
            c: "celebrate.moment",
            props: {
              intensity: ctx.snapshot.accessibility.reducedMotion ? "small" : "big",
              line: "Solid progress on this skill.",
            },
          },
        ],
      };
    case "ADVANCE":
      return {
        components: [
          {
            c: "summary.card",
            ref: "$summary",
            props: { line: "Every step today built your understanding." },
          },
        ],
      };
  }
}

export function buildFallbackDecision(
  state: IntelRuntimeState,
  ctx: NextStepContext,
  reasonCode = "R0_DEFAULT",
): RefereeDecision {
  const candidates: readonly IntelTeachingAction[] =
    state.allowedActionsOverride && state.allowedActionsOverride.length > 0
      ? state.allowedActionsOverride.includes("INDEPENDENT_PRACTICE")
        ? [
            "INDEPENDENT_PRACTICE",
            ...state.allowedActionsOverride.filter((a) => a !== "INDEPENDENT_PRACTICE"),
          ]
        : state.allowedActionsOverride
      : ["INDEPENDENT_PRACTICE", "DIAGNOSE", "ADVANCE"];

  for (const action of candidates) {
    const params: StepActionParams =
      action === "INDEPENDENT_PRACTICE" || action === "DIAGNOSE"
        ? { conceptId: state.focusConceptId, difficulty: 1 }
        : { conceptId: state.focusConceptId };
    if (checkActionPreconditions(action, params, state, ctx).ok) {
      return {
        action,
        params,
        screen: defaultScreenForAction(action, params, ctx),
        reasonCode,
        fallbackUsed: true,
      };
    }
  }

  // Last-resort guaranteed safe fallback when allowedActionsOverride passed an exotic subset
  const forcedAction = candidates[0] ?? "INDEPENDENT_PRACTICE";
  const forcedParams: StepActionParams = { conceptId: state.focusConceptId, difficulty: 1 };
  return {
    action: forcedAction,
    params: forcedParams,
    screen: defaultScreenForAction(forcedAction, forcedParams, ctx),
    reasonCode,
    fallbackUsed: true,
  };
}

function guardRefereeCandidate(
  candidate: RefereeDecision,
  state: IntelRuntimeState,
  ctx: NextStepContext,
  situation?: Situation,
  plan?: LessonPlan,
): RefereeDecision {
  if (
    candidate.params.difficulty !== undefined &&
    candidate.params.difficulty !== 1 &&
    candidate.params.difficulty !== 2 &&
    candidate.params.difficulty !== 3
  ) {
    return buildFallbackDecision(state, ctx, "R0_DEFAULT");
  }
  if (candidate.action === "GIVE_HINT") {
    const r = candidate.params.hintRung;
    if (r !== 1 && r !== 2 && r !== 3) {
      return buildFallbackDecision(state, ctx, "R0_DEFAULT");
    }
  }
  if (!checkActionPreconditions(candidate.action, candidate.params, state, ctx, situation).ok) {
    return buildFallbackDecision(state, ctx, "R0_DEFAULT");
  }
  if (plan && situation && !canUseActionUnderCaps(candidate.action, situation, state, plan).ok) {
    const alternates: readonly { action: IntelTeachingAction; params: StepActionParams }[] =
      candidate.action === "RETRIEVAL_REVIEW"
        ? [{ action: "ADVANCE", params: { conceptId: state.focusConceptId } }]
        : [
            { action: "GIVE_HINT", params: { conceptId: state.focusConceptId, hintRung: 1 } },
            { action: "VISUALIZE", params: { conceptId: state.focusConceptId, route: "picture" } },
            { action: "WORKED_EXAMPLE", params: { conceptId: state.focusConceptId } },
            {
              action: "EXPLAIN",
              params: {
                conceptId: state.focusConceptId,
                route: ctx.snapshot.content.explanationRoutes[0] ?? "everyday",
              },
            },
            { action: "BREAK", params: { conceptId: state.focusConceptId } },
            {
              action: "INDEPENDENT_PRACTICE",
              params: { conceptId: state.focusConceptId, difficulty: 1 },
            },
          ];
    for (const alt of alternates) {
      if (
        checkActionPreconditions(alt.action, alt.params, state, ctx, situation).ok &&
        canUseActionUnderCaps(alt.action, situation, state, plan).ok
      ) {
        return {
          action: alt.action,
          params: alt.params,
          screen: applyReducedMotionToScreen(
            defaultScreenForAction(alt.action, alt.params, ctx),
            ctx.snapshot.accessibility.reducedMotion,
          ),
          reasonCode: candidate.reasonCode,
          then: candidate.then,
          fallbackUsed: true,
        };
      }
    }
    return buildFallbackDecision(state, ctx, "R0_DEFAULT");
  }
  return {
    ...candidate,
    screen: applyReducedMotionToScreen(candidate.screen, ctx.snapshot.accessibility.reducedMotion),
  };
}

function canUsePresentationScreen(
  screen: Screen | undefined,
  action: IntelTeachingAction,
  params: StepActionParams,
  ctx: NextStepContext,
  situation: FixedActionSituation,
  plan: LessonPlan,
  state: IntelRuntimeState,
): screen is Screen {
  if (!screen || screen.components.length === 0 || screen.components.length > 5) return false;
  if (!canUseActionUnderCaps(action, situation, state, plan).ok) return false;
  for (const dir of screen.components) {
    if (dir.c === "explain.rephrase" && !ctx.snapshot.content.aiRephraseAllowed) return false;
    if (action === "WORKED_EXAMPLE" && situation === "help_hint" && dir.c === "hint.card") {
      return false;
    }
    if (
      dir.ref &&
      !canResolveRefNow(dir.ref, params, ctx, {
        inHelpExplain: situation === "help_explain",
        hasActiveItem: state.currentItemServed,
      })
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluates fixed and fixed_action situations, and provides rulesDefault for
 * open and progress situations (§A8). Matches V0.1 L3 rules R1-R14 exactly.
 */
export function evaluateRulesDecision(
  situation: Situation,
  state: IntelRuntimeState,
  event: IntelRuntimeEvent,
  ctx: NextStepContext,
  plan?: LessonPlan,
): RefereeDecision {
  const focusId = state.focusConceptId;

  const make = (
    action: IntelTeachingAction,
    reasonCode: string,
    params: StepActionParams = {},
    then?: IntelStepThen,
  ): RefereeDecision => {
    let screen = defaultScreenForAction(action, params, ctx);
    if (
      plan &&
      (situation === "help_hint" ||
        situation === "help_explain" ||
        situation === "budget_reached" ||
        situation === "cold_concept" ||
        situation === "assisted_correct")
    ) {
      const pres = plan.presentation[situation];
      if (canUsePresentationScreen(pres, action, params, ctx, situation, plan, state)) {
        screen = pres;
      }
    }
    return guardRefereeCandidate(
      {
        action,
        params,
        screen,
        reasonCode,
        then,
        fallbackUsed: false,
      },
      state,
      ctx,
      situation,
      plan,
    );
  };

  switch (situation) {
    case "help_hint": {
      if (state.hintRungShown >= 3) {
        return make(
          "WORKED_EXAMPLE",
          "R1_HINT_REQUESTED",
          { conceptId: focusId },
          "RETRY_SAME_ITEM",
        );
      }
      const nextRung = clampDifficulty(state.hintRungShown + 1);
      return make(
        "GIVE_HINT",
        "R1_HINT_REQUESTED",
        { conceptId: focusId, hintRung: nextRung },
        "RETRY_SAME_ITEM",
      );
    }

    case "help_explain": {
      if (event.type === "help" && event.kind === "worked_example") {
        return make(
          "WORKED_EXAMPLE",
          "R2_EXPLAIN_REQUESTED",
          { conceptId: focusId, route: event.route ?? "worked_example" },
          "RETRY_OR_CONTINUE",
        );
      }
      const route = event.type === "help" ? (event.route ?? "everyday") : "everyday";
      const action = route === "picture" ? "VISUALIZE" : "EXPLAIN";
      return make(
        action,
        "R2_EXPLAIN_REQUESTED",
        { conceptId: focusId, route },
        "RETRY_OR_CONTINUE",
      );
    }

    case "unparseable":
      return make("ASK_CLARIFICATION", "R3_UNPARSEABLE", { conceptId: focusId }, "RETRY_SAME_ITEM");

    case "not_simplified":
      return make(
        "ASK_CLARIFICATION",
        "R4_NOT_SIMPLIFIED",
        { conceptId: focusId, askSimplify: true },
        "RETRY_SAME_ITEM",
      );

    case "budget_reached":
      return make("ADVANCE", "R5_BUDGET", { conceptId: focusId }, "END");

    case "cold_concept":
      return make(
        "DIAGNOSE",
        "R6_COLD_CONCEPT",
        { conceptId: focusId, difficulty: 1 },
        "CONTINUE_ARC",
      );

    case "repeated_miss_prereq": {
      const weakPrereq = findWeakPrerequisiteFromState(state.prerequisiteStatuses);
      if (!weakPrereq) {
        return make(
          "REQUEST_REVIEW",
          "R8_ESCALATE",
          {
            conceptId: focusId,
            difficulty: clampDifficulty(state.difficulty - 1),
            offerBreak: true,
          },
          "PREREQ_LOOP_THEN_FOCUS",
        );
      }
      if (weakPrereq.status === "not_assessed") {
        return make(
          "DIAGNOSE",
          "R7_PREREQ_ROUTE",
          { conceptId: weakPrereq.conceptId, difficulty: 1 },
          "PREREQ_LOOP_THEN_FOCUS",
        );
      }
      return make(
        "REVIEW_PREREQUISITE",
        "R7_PREREQ_ROUTE",
        { conceptId: weakPrereq.conceptId, difficulty: targetDifficulty(weakPrereq.status, 0) },
        "PREREQ_LOOP_THEN_FOCUS",
      );
    }

    case "escalate":
      return make(
        "REQUEST_REVIEW",
        "R8_ESCALATE",
        {
          conceptId: focusId,
          difficulty: clampDifficulty(state.difficulty - 1),
          offerBreak: true,
        },
        "CONTINUE_ARC",
      );

    case "first_miss_misconception":
      return make(
        "EXPLAIN",
        "R9_MISCONCEPTION",
        { conceptId: focusId, route: "misconception" },
        "RETRY_SAME_ITEM",
      );

    case "first_miss":
      return make(
        "GIVE_HINT",
        "R10_FIRST_MISS",
        { conceptId: focusId, hintRung: 1 },
        "RETRY_SAME_ITEM",
      );

    case "second_miss":
      return make("WORKED_EXAMPLE", "R11_SECOND_MISS", { conceptId: focusId }, "GUIDED_PRACTICE");

    case "assisted_correct":
      return make(
        "INDEPENDENT_PRACTICE",
        "R12_ASSISTED_OK",
        { conceptId: focusId, difficulty: targetDifficulty(state.focusStatus, 0) },
        "CONTINUE_ARC",
      );

    case "concept_demonstrated": {
      const firstDue = state.dueReviewConceptIds[0];
      if (firstDue) {
        return make(
          "RETRIEVAL_REVIEW",
          "R13_DEMONSTRATED",
          { conceptId: firstDue },
          "REPLAN_NEXT_FOCUS",
        );
      }
      return make("ADVANCE", "R13_DEMONSTRATED", { conceptId: focusId }, "REPLAN_NEXT_FOCUS");
    }

    case "independent_correct": {
      return make(
        "INDEPENDENT_PRACTICE",
        "R14_KEEP_GOING",
        {
          conceptId: focusId,
          difficulty: targetDifficulty(state.focusStatus, state.consecutiveIndependentCorrect),
        },
        "CONTINUE_ARC",
      );
    }

    case "idle":
      return make("NUDGE", "IDLE_NUDGE", { conceptId: focusId }, "RETRY_SAME_ITEM");

    case "session_start": {
      if (state.focusStatus === "not_assessed" && !state.currentItemServed) {
        return make(
          "DIAGNOSE",
          "R6_COLD_CONCEPT",
          { conceptId: focusId, difficulty: 1 },
          "CONTINUE_ARC",
        );
      }
      return buildFallbackDecision(state, ctx, "R0_DEFAULT");
    }
  }
}

export function statusTargetDifficulty(
  status: BeliefStatus,
  consecutiveCorrect: number,
): 1 | 2 | 3 {
  return targetDifficulty(status, consecutiveCorrect);
}
