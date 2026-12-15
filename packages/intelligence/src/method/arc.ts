import type { ComponentId, EvidenceGrade } from "@gaps/contracts/intel";
import type { ItemV2, TopicFileConceptV2 } from "@gaps/contracts";
import {
  DEFAULT_METHOD_SETTINGS,
  METHOD_PHASES,
  METHOD_V1_ID,
  METHOD_V1_RECORD,
  type LeadRoute,
  type MethodPhase,
  type MethodRuleId,
  type MethodSettings,
} from "./record";

/**
 * Compiles a Content Standard v2 concept into the six-phase Show–Guide–Solo (method-1.0)
 * arc in rules mode. Every step carries its phase, component id, item/model reference,
 * and expected evidence grade (E1/E2 for scored items, E3 for unscored reflections/tasks).
 * Phase transitions happen at phase boundaries only.
 */

export type MethodStepKind =
  | "hook"
  | "prereq_check"
  | "probe"
  | "lead_explanation"
  | "worked_model_a"
  | "why_item"
  | "faded_model_b"
  | "faded_model_c"
  | "spare_model"
  | "guided_item"
  | "solo_item"
  | "review_item"
  | "transfer_item"
  | "off_app_task"
  | "error_spot"
  | "type_reflection"
  | "hardest_reflection"
  | "advance_summary";

export interface MethodArcStep {
  readonly id: string;
  readonly phase: MethodPhase;
  readonly kind: MethodStepKind;
  readonly componentId: ComponentId;
  readonly componentMode?: string;
  readonly allowPeek?: boolean;
  readonly itemId?: string;
  readonly itemRole?: ItemV2["role"];
  readonly variantGroup?: string | null;
  readonly prereqConceptId?: string;
  readonly route?: LeadRoute;
  readonly modelSlot?: "A" | "B" | "C" | "spare";
  readonly scored: boolean;
  readonly evidenceGrade: EvidenceGrade;
}

export interface MethodDecisionTrace {
  readonly stepId: string;
  readonly phase: MethodPhase;
  readonly kind: MethodStepKind;
  readonly ruleFired: MethodRuleId | null;
  readonly route?: LeadRoute;
  readonly itemId?: string;
  readonly evidenceGrade?: EvidenceGrade;
  readonly note?: string;
}

export interface MethodArcContext {
  readonly leadRoute?: LeadRoute;
  /** Up to 2 shaky or untested prerequisite concept IDs to check in PREVIEW. */
  readonly shakyPrerequisites?: readonly string[];
  /** Earlier concepts due for mixed review in SOLO and ADVANCE (R6). */
  readonly reviewConceptIds?: readonly string[];
  /** Evidence grade for scored items ("E1" for reviewed content, "E2" for unreviewed/practice). */
  readonly scoredEvidenceGrade?: "E1" | "E2";
  readonly settings?: MethodSettings;
}

export interface MethodArcPlan {
  readonly methodId: typeof METHOD_V1_ID;
  readonly conceptKey: string;
  readonly knowledgeType: TopicFileConceptV2["knowledgeType"];
  readonly leadRoute: LeadRoute;
  readonly steps: readonly MethodArcStep[];
  readonly challengeItemIds: readonly string[];
  readonly reviewQueuedConceptIds: readonly string[];
}

export function componentForV2Item(item: ItemV2): {
  readonly componentId: ComponentId;
  readonly componentMode?: string;
} {
  switch (item.kind) {
    case "worked_step":
      return { componentId: "worked_example.stepper", componentMode: item.mode };
    case "text_pick":
      return { componentId: "input.text_reader", componentMode: item.mode };
    case "exemplar_compare":
      return { componentId: "input.exemplar_compare", componentMode: item.mode };
    case "answer_reason":
      return { componentId: "input.answer_reason" };
    case "checklist_plan":
      return { componentId: "method.checklist_plan", componentMode: item.mode };
    case "off_app_task":
      return { componentId: "method.off_app_task" };
    case "quantity":
      return { componentId: "input.quantity" };
    case "choice":
      return { componentId: "input.choice" };
    default:
      return { componentId: "item.card" };
  }
}

function pickByRole(
  items: readonly ItemV2[],
  role: ItemV2["role"],
  usedIds: Set<string>,
  limit: number,
  predicate?: (item: ItemV2) => boolean,
): ItemV2[] {
  const picked: ItemV2[] = [];
  for (const item of items) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.id)) continue;
    if (item.role !== role) continue;
    if (predicate && !predicate(item)) continue;
    usedIds.add(item.id);
    picked.push(item);
  }
  return picked;
}

/**
 * Compiles the full 6-phase Show–Guide–Solo arc for a Content Standard v2 concept.
 * Phase changes happen only at phase boundaries.
 */
export function compileMethodV1Arc(
  concept: TopicFileConceptV2,
  ctx: MethodArcContext = {},
): MethodArcPlan {
  const settings = ctx.settings ?? DEFAULT_METHOD_SETTINGS;
  const leadRoute: LeadRoute =
    ctx.leadRoute ?? METHOD_V1_RECORD.defaultRouteByType[concept.knowledgeType];
  const scoredGrade: "E1" | "E2" = ctx.scoredEvidenceGrade ?? "E2";
  const usedIds = new Set<string>();
  const steps: MethodArcStep[] = [];
  let seq = 0;
  const nextId = (phase: MethodPhase, tag: string) => {
    seq += 1;
    return `m1_${phase.toLowerCase()}_${tag}_${seq}`;
  };

  // ── 1. PREVIEW (≤2 min) ──────────────────────────────────────────────────────────────────────
  steps.push({
    id: nextId("PREVIEW", "hook"),
    phase: "PREVIEW",
    kind: "hook",
    componentId: "text.frame",
    scored: false,
    evidenceGrade: "E3",
  });

  const prereqsToCheck = (ctx.shakyPrerequisites ?? []).slice(0, 2);
  for (const prereqId of prereqsToCheck) {
    steps.push({
      id: nextId("PREVIEW", "prereq"),
      phase: "PREVIEW",
      kind: "prereq_check",
      componentId: "item.card",
      prereqConceptId: prereqId,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  const [probe] = pickByRole(concept.items, "probe", usedIds, 1);
  if (probe) {
    const comp = componentForV2Item(probe);
    steps.push({
      id: nextId("PREVIEW", "probe"),
      phase: "PREVIEW",
      kind: "probe",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: probe.id,
      itemRole: probe.role,
      variantGroup: probe.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  // ── 2. SHOW ──────────────────────────────────────────────────────────────────────────────────
  steps.push({
    id: nextId("SHOW", "explain"),
    phase: "SHOW",
    kind: "lead_explanation",
    componentId: "explain.card",
    route: leadRoute,
    scored: false,
    evidenceGrade: "E3",
  });

  steps.push({
    id: nextId("SHOW", "model_a"),
    phase: "SHOW",
    kind: "worked_model_a",
    componentId: "worked_example.stepper",
    componentMode: "show",
    modelSlot: "A",
    scored: false,
    evidenceGrade: "E3",
  });

  const [whyItem] = pickByRole(concept.items, "why", usedIds, 1);
  if (whyItem) {
    const comp = componentForV2Item(whyItem);
    steps.push({
      id: nextId("SHOW", "why"),
      phase: "SHOW",
      kind: "why_item",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: whyItem.id,
      itemRole: whyItem.role,
      variantGroup: whyItem.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  // ── 3. GUIDE ─────────────────────────────────────────────────────────────────────────────────
  steps.push({
    id: nextId("GUIDE", "model_b"),
    phase: "GUIDE",
    kind: "faded_model_b",
    componentId: "worked_example.stepper",
    componentMode: "fill_step",
    modelSlot: "B",
    allowPeek: true,
    scored: true,
    evidenceGrade: scoredGrade,
  });

  steps.push({
    id: nextId("GUIDE", "model_c"),
    phase: "GUIDE",
    kind: "faded_model_c",
    componentId: "worked_example.stepper",
    componentMode: "fade_complete",
    modelSlot: "C",
    allowPeek: true,
    scored: true,
    evidenceGrade: scoredGrade,
  });

  const guidedItems = pickByRole(concept.items, "guided", usedIds, 2);
  for (const g of guidedItems) {
    const comp = componentForV2Item(g);
    steps.push({
      id: nextId("GUIDE", "guided"),
      phase: "GUIDE",
      kind: "guided_item",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      allowPeek: true,
      itemId: g.id,
      itemRole: g.role,
      variantGroup: g.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  // ── 4. SOLO ──────────────────────────────────────────────────────────────────────────────────
  // 4–6 mixed items: solo items + 1–2 review items from earlier concepts + 1 transfer item
  const soloCore = pickByRole(
    concept.items,
    "solo",
    usedIds,
    3,
    (it) => it.kind !== "off_app_task" && it.kind !== "checklist_plan",
  );
  for (const s of soloCore) {
    const comp = componentForV2Item(s);
    steps.push({
      id: nextId("SOLO", "solo"),
      phase: "SOLO",
      kind: "solo_item",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: s.id,
      itemRole: s.role,
      variantGroup: s.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  const reviewItems = pickByRole(concept.items, "review", usedIds, 1);
  for (const rev of reviewItems) {
    const comp = componentForV2Item(rev);
    steps.push({
      id: nextId("SOLO", "review"),
      phase: "SOLO",
      kind: "review_item",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: rev.id,
      itemRole: rev.role,
      variantGroup: rev.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  // 1 transfer item (highest difficulty remaining solo item)
  const remainingSolo = concept.items
    .filter(
      (it) =>
        !usedIds.has(it.id) &&
        it.role === "solo" &&
        it.kind !== "off_app_task" &&
        it.kind !== "checklist_plan",
    )
    .sort((a, b) => b.difficulty - a.difficulty);
  const transfer = remainingSolo[0];
  if (transfer) {
    usedIds.add(transfer.id);
    const comp = componentForV2Item(transfer);
    steps.push({
      id: nextId("SOLO", "transfer"),
      phase: "SOLO",
      kind: "transfer_item",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: transfer.id,
      itemRole: transfer.role,
      variantGroup: transfer.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  // Skill concepts add the off-app task (unscored E3)
  if (concept.knowledgeType === "skill") {
    const offApp = concept.items.find((it) => it.kind === "off_app_task" && !usedIds.has(it.id));
    if (offApp) {
      usedIds.add(offApp.id);
      steps.push({
        id: nextId("SOLO", "off_app"),
        phase: "SOLO",
        kind: "off_app_task",
        componentId: "method.off_app_task",
        itemId: offApp.id,
        itemRole: offApp.role,
        variantGroup: offApp.variantGroup ?? null,
        scored: false,
        evidenceGrade: "E3",
      });
    }
  }

  // ── 5. REFLECT ───────────────────────────────────────────────────────────────────────────────
  const [errorSpot] = pickByRole(concept.items, "errorSpot", usedIds, 1);
  if (errorSpot) {
    const comp = componentForV2Item(errorSpot);
    steps.push({
      id: nextId("REFLECT", "error_spot"),
      phase: "REFLECT",
      kind: "error_spot",
      componentId: comp.componentId,
      componentMode: comp.componentMode,
      itemId: errorSpot.id,
      itemRole: errorSpot.role,
      variantGroup: errorSpot.variantGroup ?? null,
      scored: true,
      evidenceGrade: scoredGrade,
    });
  }

  if (concept.knowledgeType === "skill") {
    const checklist = concept.items.find(
      (it) => it.kind === "checklist_plan" && !usedIds.has(it.id),
    );
    steps.push({
      id: nextId("REFLECT", "checklist"),
      phase: "REFLECT",
      kind: "type_reflection",
      componentId: "method.checklist_plan",
      componentMode: checklist?.kind === "checklist_plan" ? checklist.mode : "self_check",
      itemId: checklist?.id,
      scored: false,
      evidenceGrade: "E3",
    });
  } else if (concept.knowledgeType === "concept") {
    steps.push({
      id: nextId("REFLECT", "predict_now"),
      phase: "REFLECT",
      kind: "type_reflection",
      componentId: "reflect.confidence",
      scored: false,
      evidenceGrade: "E3",
    });
  }

  steps.push({
    id: nextId("REFLECT", "hardest"),
    phase: "REFLECT",
    kind: "hardest_reflection",
    componentId: "reflect.helped_most",
    scored: false,
    evidenceGrade: "E3",
  });

  // ── 6. ADVANCE ───────────────────────────────────────────────────────────────────────────────
  const challengeItemIds = concept.items.filter((it) => it.role === "challenge").map((it) => it.id);
  const reviewQueuedConceptIds = Array.from(
    new Set([concept.key, ...(ctx.reviewConceptIds ?? [])]),
  );

  steps.push({
    id: nextId("ADVANCE", "summary"),
    phase: "ADVANCE",
    kind: "advance_summary",
    componentId: "summary.card",
    scored: false,
    evidenceGrade: "E3",
  });

  // Keep settings referenced cleanly for callers inspecting compiled config
  void settings;

  return {
    methodId: METHOD_V1_ID,
    conceptKey: concept.key,
    knowledgeType: concept.knowledgeType,
    leadRoute,
    steps,
    challengeItemIds,
    reviewQueuedConceptIds,
  };
}

/**
 * Checks whether a transition from `fromPhase` to `toPhase` is legal at a phase boundary
 * (forward one phase, or R1 PREVIEW→SOLO, or R3 GUIDE→SOLO).
 */
export function isValidMethodPhaseTransition(
  fromPhase: MethodPhase,
  toPhase: MethodPhase,
  ruleFired?: MethodRuleId | null,
): boolean {
  if (fromPhase === toPhase) return true;
  const fromIdx = METHOD_PHASES.indexOf(fromPhase);
  const toIdx = METHOD_PHASES.indexOf(toPhase);
  if (toIdx === fromIdx + 1) return true;
  if (ruleFired === "R1_FAST_LANE" && fromPhase === "PREVIEW" && toPhase === "SOLO") return true;
  if (ruleFired === "R3_EARLY_EXIT" && fromPhase === "GUIDE" && toPhase === "SOLO") return true;
  return false;
}
