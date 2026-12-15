import type { ItemV2, KnowledgeType } from "@gaps/contracts";
import {
  DEFAULT_METHOD_SETTINGS,
  METHOD_V1_RECORD,
  type LeadRoute,
  type MethodPhase,
  type MethodRuleId,
  type MethodSettings,
} from "./record";

/**
 * Deterministic referee rules R1–R6 and twin serving for Show–Guide–Solo (method-1.0).
 * Pure TypeScript, zero I/O. Every numeric threshold comes from MethodSettings.
 */

// ── R1: Fast lane ──────────────────────────────────────────────────────────────────────────────

export interface R1Input {
  readonly phase: MethodPhase;
  readonly role: ItemV2["role"];
  readonly outcome: "correct" | "not_yet" | "unscored";
  readonly assistanceLevel: 0 | 1 | 2 | 3;
  readonly settings?: MethodSettings;
}

export interface R1Decision {
  readonly jumpToPhase: "SOLO" | null;
  readonly ruleFired: "R1_FAST_LANE" | null;
}

/** R1: probe right with no help -> straight to SOLO (when METHOD_FAST_LANE=on). Mastery still required. */
export function evaluateR1FastLane(input: R1Input): R1Decision {
  const settings = input.settings ?? DEFAULT_METHOD_SETTINGS;
  if (
    settings.fastLane === "on" &&
    input.phase === "PREVIEW" &&
    input.role === "probe" &&
    input.outcome === "correct" &&
    input.assistanceLevel === 0
  ) {
    return { jumpToPhase: "SOLO", ruleFired: "R1_FAST_LANE" };
  }
  return { jumpToPhase: null, ruleFired: null };
}

// ── R2: Prerequisite loop ──────────────────────────────────────────────────────────────────────

export interface R2Input {
  readonly phase: MethodPhase;
  readonly isPrereqCheck: boolean;
  readonly prereqConceptId: string | null;
  readonly outcome: "correct" | "not_yet" | "unscored";
  readonly settings?: MethodSettings;
}

export interface R2Decision {
  readonly insertPrereqLoop: boolean;
  readonly prereqConceptId: string | null;
  readonly itemCount: number;
  readonly ruleFired: "R2_PREREQ_LOOP" | null;
}

/** R2: prerequisite check answered wrong -> PREREQ_LOOP_ITEMS items on that prereq, then resume. */
export function evaluateR2PrereqLoop(input: R2Input): R2Decision {
  const settings = input.settings ?? DEFAULT_METHOD_SETTINGS;
  if (
    input.phase === "PREVIEW" &&
    input.isPrereqCheck &&
    input.prereqConceptId &&
    input.outcome === "not_yet" &&
    settings.prereqLoopItems > 0
  ) {
    return {
      insertPrereqLoop: true,
      prereqConceptId: input.prereqConceptId,
      itemCount: settings.prereqLoopItems,
      ruleFired: "R2_PREREQ_LOOP",
    };
  }
  return { insertPrereqLoop: false, prereqConceptId: null, itemCount: 0, ruleFired: null };
}

// ── R3: Fade speed ─────────────────────────────────────────────────────────────────────────────

export interface R3Input {
  readonly phase: MethodPhase;
  /** Consecutive unassisted (hint=0) correct answers in GUIDE. */
  readonly guideUnassistedStreak: number;
  /** Number of GUIDE items that needed rung >= 2. */
  readonly guideRung2PlusCount: number;
  /** How many spare models have already been shown for this concept. */
  readonly extraModelsUsed: number;
  readonly settings?: MethodSettings;
}

export interface R3Decision {
  readonly action: "early_exit_to_solo" | "serve_spare_model" | "continue";
  readonly ruleFired: "R3_EARLY_EXIT" | "R3_SPARE_MODEL" | null;
}

/**
 * R3:
 * - In GUIDE, GUIDE_EARLY_EXIT_STREAK right in a row with no hint -> jump to SOLO.
 * - Two items needing rung 2 or more -> spare worked model, at most GUIDE_EXTRA_MODEL_MAX times.
 */
export function evaluateR3FadeSpeed(input: R3Input): R3Decision {
  const settings = input.settings ?? DEFAULT_METHOD_SETTINGS;
  if (input.phase !== "GUIDE") {
    return { action: "continue", ruleFired: null };
  }
  if (
    settings.guideEarlyExitStreak > 0 &&
    input.guideUnassistedStreak >= settings.guideEarlyExitStreak
  ) {
    return { action: "early_exit_to_solo", ruleFired: "R3_EARLY_EXIT" };
  }
  if (input.guideRung2PlusCount >= 2 && input.extraModelsUsed < settings.guideExtraModelMax) {
    return { action: "serve_spare_model", ruleFired: "R3_SPARE_MODEL" };
  }
  return { action: "continue", ruleFired: null };
}

// ── R4: Lead route per learner × knowledge type ────────────────────────────────────────────────

export interface RouteUseRecord {
  readonly route: LeadRoute;
  readonly succeeded: boolean;
}

export interface RouteStatsSummary {
  readonly uses: number;
  readonly successes: number;
  readonly score: number;
}

/** Smoothed score: (successes + 1) / (uses + 2). */
export function scoreLeadRoute(successes: number, uses: number): number {
  return (successes + 1) / (uses + 2);
}

/**
 * Computes R4 route uses from session trace events per §A14:
 * A use of a route succeeds when the learner's next unassisted attempt on that concept,
 * in the same session and within 5 items, is correct; not counted if there's no such attempt.
 */
export function extractRouteUsesFromTrace(
  events: readonly {
    readonly kind: "show_route" | "attempt";
    readonly sessionId: string;
    readonly conceptId: string;
    readonly knowledgeType: KnowledgeType;
    readonly route?: LeadRoute;
    readonly outcome?: "correct" | "not_yet" | "incorrect" | "unscored";
    readonly assistanceLevel?: 0 | 1 | 2 | 3;
    readonly evidenceGrade?: "E1" | "E2" | "E3" | null;
  }[],
  knowledgeType: KnowledgeType,
): RouteUseRecord[] {
  const records: RouteUseRecord[] = [];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]!;
    if (ev.kind !== "show_route" || ev.knowledgeType !== knowledgeType || !ev.route) continue;
    let checkedSeen = 0;
    let outcome: boolean | null = null;
    for (let j = i + 1; j < events.length; j += 1) {
      const next = events[j]!;
      if (next.sessionId !== ev.sessionId || next.conceptId !== ev.conceptId) continue;
      if (next.kind !== "attempt") continue;
      if (next.outcome === "unscored" || next.evidenceGrade === "E3") continue;
      checkedSeen += 1;
      if (checkedSeen > 5) break;
      if (
        next.assistanceLevel === 0 &&
        (next.evidenceGrade === "E1" || next.evidenceGrade === "E2")
      ) {
        outcome = next.outcome === "correct";
        break;
      }
    }
    if (outcome !== null) {
      records.push({ route: ev.route, succeeded: outcome });
    }
  }
  return records;
}

export interface R4Input {
  readonly knowledgeType: KnowledgeType;
  /** Learner's chronological route uses for concepts of this knowledgeType. */
  readonly learnerHistory: readonly RouteUseRecord[];
  /** Cohort aggregate uses & successes per route for this knowledgeType (optional). */
  readonly cohortTotals?: Partial<
    Record<LeadRoute, { readonly uses: number; readonly successes: number }>
  >;
  /** The route currently active for the learner on this knowledgeType (if any). */
  readonly currentRoute?: LeadRoute;
  /** True when already inside a concept's SHOW..REFLECT; R4 NEVER switches mid-concept. */
  readonly midConcept?: boolean;
  readonly settings?: MethodSettings;
}

export interface R4Decision {
  readonly route: LeadRoute;
  readonly switched: boolean;
  readonly ruleFired: "R4_ROUTE_SWITCH" | "R4_COHORT_DEFAULT" | null;
  readonly scores: Readonly<Record<LeadRoute, RouteStatsSummary>>;
}

function summarizeRouteWindow(
  history: readonly RouteUseRecord[],
  route: LeadRoute,
  windowSize: number,
): RouteStatsSummary {
  const matching = history.filter((r) => r.route === route);
  const recent = windowSize > 0 ? matching.slice(-windowSize) : matching;
  const uses = recent.length;
  const successes = recent.filter((r) => r.succeeded).length;
  return { uses, successes, score: scoreLeadRoute(successes, uses) };
}

/**
 * R4 Lead route selection (applied at concept start SHOW only; never mid-concept).
 */
export function chooseLeadRouteR4(input: R4Input): R4Decision {
  const settings = input.settings ?? DEFAULT_METHOD_SETTINGS;
  const scores: Record<LeadRoute, RouteStatsSummary> = {
    picture: summarizeRouteWindow(input.learnerHistory, "picture", settings.routeWindow),
    everyday: summarizeRouteWindow(input.learnerHistory, "everyday", settings.routeWindow),
    steps: summarizeRouteWindow(input.learnerHistory, "steps", settings.routeWindow),
  };

  // Determine starting route: type default, or cohort's best once cohort has >= ROUTE_COHORT_MIN_USES.
  let startRoute: LeadRoute = METHOD_V1_RECORD.defaultRouteByType[input.knowledgeType];
  let usedCohortDefault = false;
  if (input.cohortTotals) {
    const totalCohortUses =
      (input.cohortTotals.picture?.uses ?? 0) +
      (input.cohortTotals.everyday?.uses ?? 0) +
      (input.cohortTotals.steps?.uses ?? 0);
    if (totalCohortUses >= settings.routeCohortMinUses) {
      let bestRoute: LeadRoute = startRoute;
      let bestScore = -1;
      for (const candidate of METHOD_V1_RECORD.routeTryOrder) {
        const stats = input.cohortTotals[candidate];
        const s = scoreLeadRoute(stats?.successes ?? 0, stats?.uses ?? 0);
        if (s > bestScore) {
          bestScore = s;
          bestRoute = candidate;
        }
      }
      startRoute = bestRoute;
      usedCohortDefault = true;
    }
  }

  const activeRoute = input.currentRoute ?? startRoute;

  // Never switch mid-concept.
  if (input.midConcept) {
    return { route: activeRoute, switched: false, ruleFired: null, scores };
  }

  const activeStats = scores[activeRoute];
  if (activeStats.uses >= settings.routeMinUses && activeStats.score < settings.routeSwitchBelow) {
    // 1. Check if another tried route beats activeRoute by >= ROUTE_SWITCH_MARGIN
    let bestAlt: LeadRoute | null = null;
    let bestAltScore = activeStats.score + settings.routeSwitchMargin - 1e-12;
    for (const candidate of METHOD_V1_RECORD.routeTryOrder) {
      if (candidate === activeRoute) continue;
      if (scores[candidate].uses > 0 && scores[candidate].score >= bestAltScore) {
        bestAltScore = scores[candidate].score;
        bestAlt = candidate;
      }
    }
    if (bestAlt) {
      return { route: bestAlt, switched: true, ruleFired: "R4_ROUTE_SWITCH", scores };
    }

    // 2. Otherwise try the next untried route in order picture -> steps -> everyday
    for (const candidate of METHOD_V1_RECORD.routeTryOrder) {
      if (candidate === activeRoute) continue;
      if (scores[candidate].uses === 0) {
        return { route: candidate, switched: true, ruleFired: "R4_ROUTE_SWITCH", scores };
      }
    }
  }

  return {
    route: activeRoute,
    switched: false,
    ruleFired: !input.currentRoute && usedCohortDefault ? "R4_COHORT_DEFAULT" : null,
    scores,
  };
}

// ── R5: Misconceptions ─────────────────────────────────────────────────────────────────────────

export interface R5Decision {
  readonly action: "none" | "refute_and_twin" | "picture_and_transfer";
  readonly ruleFired: "R5_REFUTE_TWIN" | "R5_PICTURE_TRANSFER" | null;
}

/**
 * R5:
 * - Wrong answer matching a distractor/buggy answer -> refutation + contrast, then a twin item.
 * - Same misconception twice in one session -> picture explanation + 1 transfer case before going on.
 */
export function evaluateR5Misconception(
  misconceptionId: string | null | undefined,
  sessionMisconceptionCounts: Readonly<Record<string, number>>,
): R5Decision {
  if (!misconceptionId) {
    return { action: "none", ruleFired: null };
  }
  const prior = sessionMisconceptionCounts[misconceptionId] ?? 0;
  const nextCount = prior + 1;
  if (nextCount >= 2) {
    return { action: "picture_and_transfer", ruleFired: "R5_PICTURE_TRANSFER" };
  }
  return { action: "refute_and_twin", ruleFired: "R5_REFUTE_TWIN" };
}

// ── R6: Spaced review ──────────────────────────────────────────────────────────────────────────

export interface R6ReviewPlan {
  readonly conceptIds: readonly string[];
  readonly ruleFired: "R6_SPACED_REVIEW";
}

/** R6: mix current concept with earlier due concepts on the existing retention schedule. */
export function planR6Review(
  currentConceptId: string,
  earlierDueConceptIds: readonly string[],
): R6ReviewPlan {
  const unique = Array.from(new Set([currentConceptId, ...earlierDueConceptIds]));
  return { conceptIds: unique, ruleFired: "R6_SPACED_REVIEW" };
}

// ── Twin serving & "Show me" ───────────────────────────────────────────────────────────────────

/**
 * Picks a fresh twin item for `sourceItem`:
 * 1. Same `variantGroup`, not in `seenItemIds` (never serves the same item twice in a session).
 * 2. Fallback: unseen item with the same `role` and `difficulty`.
 * 3. Fallback: unseen item with the same `role`.
 */
export function selectTwinItem(
  items: readonly ItemV2[],
  sourceItem: ItemV2,
  seenItemIds: ReadonlySet<string>,
): ItemV2 | null {
  const unseen = items.filter((it) => it.id !== sourceItem.id && !seenItemIds.has(it.id));

  if (sourceItem.variantGroup) {
    const sameGroup = unseen.find((it) => it.variantGroup === sourceItem.variantGroup);
    if (sameGroup) return sameGroup;
  }

  const sameRoleAndDiff = unseen.find(
    (it) => it.role === sourceItem.role && it.difficulty === sourceItem.difficulty,
  );
  if (sameRoleAndDiff) return sameRoleAndDiff;

  const sameRole = unseen.find((it) => it.role === sourceItem.role);
  return sameRole ?? null;
}

export interface ShowMeOutcome {
  readonly assistanceLevel: 3;
  readonly nextTwin: ItemV2 | null;
  readonly ruleFired: MethodRuleId | null;
}

/** After rung 3, "Show me" reveals the model answer: item counts as helped (level 3) and a fresh twin follows. */
export function resolveShowMeReveal(
  items: readonly ItemV2[],
  currentItem: ItemV2,
  seenItemIds: ReadonlySet<string>,
): ShowMeOutcome {
  return {
    assistanceLevel: 3,
    nextTwin: selectTwinItem(items, currentItem, seenItemIds),
    ruleFired: null,
  };
}
