import type { KnowledgeType } from "@gaps/contracts";

/**
 * Show–Guide–Solo (method-1.0): versioned teaching method record and configurable settings.
 * Pure TypeScript, zero I/O. Every concept with Content Standard v2 content runs method-1.0;
 * v1 concepts (Fractions, Electricity, v1 library/demo topics) keep rules-1.0 unchanged.
 */

export const METHOD_V1_ID = "method-1.0" as const;
export const METHOD_FALLBACK_ID = "rules-1.0" as const;

export const METHOD_PHASES = ["PREVIEW", "SHOW", "GUIDE", "SOLO", "REFLECT", "ADVANCE"] as const;
export type MethodPhase = (typeof METHOD_PHASES)[number];

export const METHOD_RULE_IDS = [
  "R1_FAST_LANE",
  "R2_PREREQ_LOOP",
  "R3_EARLY_EXIT",
  "R3_SPARE_MODEL",
  "R4_ROUTE_SWITCH",
  "R4_COHORT_DEFAULT",
  "R5_REFUTE_TWIN",
  "R5_PICTURE_TRANSFER",
  "R6_SPACED_REVIEW",
] as const;
export type MethodRuleId = (typeof METHOD_RULE_IDS)[number];

export type LeadRoute = "picture" | "everyday" | "steps";

export interface MethodPhaseSpec {
  readonly phase: MethodPhase;
  readonly summary: string;
  readonly itemRoles: readonly string[];
  readonly maxMinutes?: number;
}

export interface MethodRegistryRecord {
  readonly id: typeof METHOD_V1_ID;
  readonly name: string;
  readonly appliesWhen: string;
  readonly fallback: typeof METHOD_FALLBACK_ID;
  readonly phases: readonly MethodPhaseSpec[];
  readonly defaultRouteByType: Readonly<Record<KnowledgeType, LeadRoute>>;
  readonly routeTryOrder: readonly LeadRoute[];
}

export const METHOD_V1_RECORD: MethodRegistryRecord = {
  id: METHOD_V1_ID,
  name: "Show–Guide–Solo",
  appliesWhen:
    "Every concept with Content Standard v2 content (standard: 2) when METHOD_V1_ENABLED=true.",
  fallback: METHOD_FALLBACK_ID,
  phases: [
    {
      phase: "PREVIEW",
      summary: "Hook, up to 2 shaky/untested prerequisite checks, and 1 probe item.",
      itemRoles: ["probe"],
      maxMinutes: 2,
    },
    {
      phase: "SHOW",
      summary: "Lead explanation (R4 route), complete worked model A, and 1 why item.",
      itemRoles: ["why"],
    },
    {
      phase: "GUIDE",
      summary:
        "Faded model B (last 1 blank), model C (last 2 blank), and 2 guided items with peek-at-model.",
      itemRoles: ["guided"],
    },
    {
      phase: "SOLO",
      summary:
        "4–6 mixed items (solo + 1–2 earlier-concept reviews + 1 transfer); skills add off-app task (E3).",
      itemRoles: ["solo", "review", "transfer", "off_app"],
    },
    {
      phase: "REFLECT",
      summary:
        "errorSpot item, knowledge-type reflection (unscored E3), and 'What was hardest?' (unscored E3).",
      itemRoles: ["errorSpot", "reflect"],
    },
    {
      phase: "ADVANCE",
      summary: "Queue spaced review (R6), unlock challenge item, and move to next concept on map.",
      itemRoles: ["challenge"],
    },
  ],
  defaultRouteByType: {
    procedure: "steps",
    concept: "picture",
    interpretation: "everyday",
    skill: "picture",
  },
  routeTryOrder: ["picture", "steps", "everyday"],
};

export interface MethodSettings {
  readonly enabled: boolean;
  readonly fastLane: "on" | "off";
  readonly prereqLoopItems: number;
  readonly guideEarlyExitStreak: number;
  readonly guideExtraModelMax: number;
  readonly routeWindow: number;
  readonly routeMinUses: number;
  readonly routeSwitchBelow: number;
  readonly routeSwitchMargin: number;
  readonly routeCohortMinUses: number;
}

export const DEFAULT_METHOD_SETTINGS: MethodSettings = {
  enabled: true,
  fastLane: "on",
  prereqLoopItems: 3,
  guideEarlyExitStreak: 2,
  guideExtraModelMax: 1,
  routeWindow: 10,
  routeMinUses: 3,
  routeSwitchBelow: 0.5,
  routeSwitchMargin: 0.15,
  routeCohortMinUses: 50,
};

function parsePositiveInt(raw: string | undefined, fallback: number, max = 500): number {
  const n = Number.parseInt(raw?.trim() ?? "", 10);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(n, max);
}

function parseUnitFloat(raw: string | undefined, fallback: number): number {
  const n = Number.parseFloat(raw?.trim() ?? "");
  if (!Number.isFinite(n) || n < 0 || n > 1) return fallback;
  return n;
}

export function readMethodSettings(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MethodSettings {
  const enabledRaw = env.METHOD_V1_ENABLED?.trim().toLowerCase();
  const enabled = enabledRaw === "false" ? false : true;
  const fastLaneRaw = env.METHOD_FAST_LANE?.trim().toLowerCase();
  const fastLane: "on" | "off" = fastLaneRaw === "off" || fastLaneRaw === "false" ? "off" : "on";

  return {
    enabled,
    fastLane,
    prereqLoopItems: parsePositiveInt(
      env.PREREQ_LOOP_ITEMS,
      DEFAULT_METHOD_SETTINGS.prereqLoopItems,
      10,
    ),
    guideEarlyExitStreak: parsePositiveInt(
      env.GUIDE_EARLY_EXIT_STREAK,
      DEFAULT_METHOD_SETTINGS.guideEarlyExitStreak,
      10,
    ),
    guideExtraModelMax: parsePositiveInt(
      env.GUIDE_EXTRA_MODEL_MAX,
      DEFAULT_METHOD_SETTINGS.guideExtraModelMax,
      5,
    ),
    routeWindow: parsePositiveInt(env.ROUTE_WINDOW, DEFAULT_METHOD_SETTINGS.routeWindow, 100),
    routeMinUses: parsePositiveInt(env.ROUTE_MIN_USES, DEFAULT_METHOD_SETTINGS.routeMinUses, 50),
    routeSwitchBelow: parseUnitFloat(
      env.ROUTE_SWITCH_BELOW,
      DEFAULT_METHOD_SETTINGS.routeSwitchBelow,
    ),
    routeSwitchMargin: parseUnitFloat(
      env.ROUTE_SWITCH_MARGIN,
      DEFAULT_METHOD_SETTINGS.routeSwitchMargin,
    ),
    routeCohortMinUses: parsePositiveInt(
      env.ROUTE_COHORT_MIN_USES,
      DEFAULT_METHOD_SETTINGS.routeCohortMinUses,
      500,
    ),
  };
}

/**
 * Decides whether a concept runs Show–Guide–Solo (method-1.0) or falls back to rules-1.0.
 * Concepts without Content Standard v2 content always run rules-1.0 unchanged.
 */
export function selectConceptMethod(
  hasV2Content: boolean,
  settings: MethodSettings = DEFAULT_METHOD_SETTINGS,
): typeof METHOD_V1_ID | typeof METHOD_FALLBACK_ID {
  if (!settings.enabled || !hasV2Content) return METHOD_FALLBACK_ID;
  return METHOD_V1_ID;
}
