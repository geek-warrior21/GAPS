import type { ItemViewDto, RichTextDto, StepDto, VisualSpecDto } from "@gaps/contracts";
import type {
  AttemptMode,
  LearnerSnapshot,
  LessonPlan,
  MoveFamily,
  PlanBasis,
  PlannerMode,
} from "@gaps/contracts/intel";
import type { StudentRepo } from "@gaps/db";
import type { TeachingAction } from "@gaps/domain";
import {
  mapActionToMoveFamily,
  type NextStepOutput,
  type ShownComponentRecord,
} from "@gaps/intelligence";
import type {
  PackExplanationsMap,
  PackMisconceptionsMap,
  ResolvedItemPayload,
  ScreenResolutionResult,
} from "./screen-resolver";

export type StepFormat = "screen" | "legacy";

export function isIntelRuntimeMode(mode: string): mode is PlannerMode {
  return mode === "learn" || mode === "review" || mode === "explore";
}

export function extractItemViewFromStep(step: unknown): ItemViewDto | null {
  if (!step || typeof step !== "object") return null;
  const obj = step as Record<string, unknown>;
  if (
    (obj.kind === "item" || obj.kind === "feedback_then_retry" || obj.kind === "clarify") &&
    obj.item &&
    typeof obj.item === "object"
  ) {
    return obj.item as ItemViewDto;
  }
  if (obj.kind === "screen" && obj.screen && typeof obj.screen === "object") {
    const screenObj = obj.screen as {
      components?: Array<{ c?: string; content?: { item?: ItemViewDto } }>;
    };
    const itemComp = screenObj.components?.find((comp) => comp.c === "item.card");
    if (itemComp?.content?.item) {
      return itemComp.content.item;
    }
  }
  return null;
}

function normalizePromptForClient(raw: unknown): RichTextDto {
  if (Array.isArray(raw)) {
    return raw as RichTextDto;
  }
  if (raw && typeof raw === "object" && "text" in raw) {
    return [{ t: "text", v: String((raw as { text?: unknown }).text ?? "") }];
  }
  return [];
}

function normalizeRationalNumbers(raw: unknown): { n: number; d: number } {
  const obj = (raw && typeof raw === "object" ? raw : {}) as { n?: unknown; d?: unknown };
  return {
    n: Number(obj.n ?? 0),
    d: Number(obj.d ?? 1) || 1,
  };
}

function normalizeVisualForClient(raw: unknown): VisualSpecDto | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.type === "number_line") {
    const markers = Array.isArray(obj.markers)
      ? obj.markers.map((m) => {
          const rec = m as { value?: unknown; label?: string };
          return {
            value: normalizeRationalNumbers(rec.value),
            ...(typeof rec.label === "string" ? { label: rec.label } : {}),
          };
        })
      : undefined;
    const jumps = Array.isArray(obj.jumps)
      ? obj.jumps.map((j) => {
          const rec = j as { from?: unknown; to?: unknown; label?: string };
          return {
            from: normalizeRationalNumbers(rec.from),
            to: normalizeRationalNumbers(rec.to),
            ...(typeof rec.label === "string" ? { label: rec.label } : {}),
          };
        })
      : undefined;
    return {
      type: "number_line",
      min: Number(obj.min ?? 0),
      max: Number(obj.max ?? 1),
      divisions: Number(obj.divisions ?? 1),
      ...(markers ? { markers } : {}),
      ...(jumps ? { jumps } : {}),
    };
  }
  return obj as VisualSpecDto;
}

export function buildResolvedItemPayload(
  row: {
    readonly id: string;
    readonly templateId: string;
    readonly conceptId: string;
    readonly prompt: unknown;
    readonly hints: unknown;
    readonly workedExample: unknown;
    readonly visual: unknown;
  },
  inputSpec: ItemViewDto["input"],
  isGeneratedContent: boolean,
  packMeta?: {
    readonly packExplanations?: PackExplanationsMap;
    readonly packMisconceptions?: PackMisconceptionsMap;
  },
): ResolvedItemPayload {
  const we = (row.workedExample as { steps?: RichTextDto[]; result?: RichTextDto } | null) ?? {};
  return {
    itemView: {
      id: row.id,
      conceptId: row.conceptId,
      prompt: normalizePromptForClient(row.prompt),
      visual: normalizeVisualForClient(row.visual),
      input: inputSpec,
    },
    templateId: row.templateId,
    hints: Array.isArray(row.hints) ? (row.hints as RichTextDto[]) : [],
    workedExample: {
      steps: Array.isArray(we.steps) ? we.steps : [],
      result: Array.isArray(we.result) ? we.result : [{ t: "text", v: "Check each step cleanly." }],
    },
    isGeneratedContent,
    ...(packMeta?.packExplanations ? { packExplanations: packMeta.packExplanations } : {}),
    ...(packMeta?.packMisconceptions ? { packMisconceptions: packMeta.packMisconceptions } : {}),
  };
}

export function decisionHasVisual(decision: NextStepOutput): boolean {
  return decision.screen.components.some(
    (c) =>
      c.c.startsWith("visual.") ||
      Boolean(
        c.props &&
        typeof c.props === "object" &&
        "withVisual" in c.props &&
        (c.props as { withVisual?: boolean }).withVisual === true,
      ),
  );
}

/** Records structured decision trace fields (`situation`, `source`, `planId`, `beatId`, `moveId`). */
export async function recordIntelDecisionTrace(
  studentRepo: StudentRepo,
  params: {
    readonly id: string;
    readonly sessionId: string;
    readonly triggerEventId?: string | null;
    readonly decision: NextStepOutput;
    readonly planId: string;
    readonly stepSeq: number;
    readonly conceptId: string;
    readonly unitId: string;
    readonly mode: AttemptMode;
    readonly snapshotHash?: string;
    readonly latencyMs?: number;
    readonly createdAt?: Date;
  },
): Promise<void> {
  const hasVisual = decisionHasVisual(params.decision);
  const route = params.decision.params.route;
  const moveFamily: MoveFamily | null = mapActionToMoveFamily(params.decision.action, {
    route,
    hasVisual,
    isAiRephrase: route === "rephrase",
  });

  await studentRepo.recordDecisionTrace({
    id: params.id,
    sessionId: params.sessionId,
    triggerEventId: params.triggerEventId ?? null,
    situation: params.decision.situation,
    source: params.decision.source,
    planId: params.planId,
    beatId: params.decision.beatId ?? null,
    moveId: params.decision.moveId ?? null,
    ...(params.createdAt ? { createdAt: params.createdAt } : {}),
    context: {
      stepSeq: params.stepSeq,
      conceptId: params.decision.params.conceptId ?? params.conceptId,
      unitId: params.unitId,
      mode: params.mode,
      action: params.decision.action,
      route: route ?? null,
      hasVisual,
      moveFamily,
      ...(params.snapshotHash ? { snapshotHash: params.snapshotHash } : {}),
    },
    result: {
      action: params.decision.action as TeachingAction,
      reasonCode: params.decision.reasonCode,
      then: params.decision.then ?? null,
      beatId: params.decision.beatId ?? null,
      moveId: params.decision.moveId ?? null,
      moveFamily,
      stepSeq: params.stepSeq,
    },
    policyVersion: "rules-1.0",
    provider: params.decision.source === "plan" ? "plan" : "rules",
    fallbackUsed: params.decision.fallbackUsed,
    latencyMs: params.latencyMs ?? 0,
  });
}

/** Projects a Screen resolution into a V0.1 StepDto strictly when `?legacy=1` / `stepFormat: "legacy"`. */
export function projectResolutionToLegacyStep(params: {
  readonly decision: NextStepOutput;
  readonly resolved: ScreenResolutionResult;
  readonly mode: AttemptMode;
  readonly feedbackText?: string;
  readonly tryAgain?: boolean;
  readonly isFormatRetry?: boolean;
  readonly currentStepSeq: number;
  readonly fallbackItem?: ItemViewDto | null;
}): StepDto | null {
  const { decision, resolved } = params;
  const itemView = extractItemViewFromStep(resolved.step) ?? params.fallbackItem ?? null;

  if (params.tryAgain && itemView) {
    return {
      kind: "feedback_then_retry",
      stepSeq: params.currentStepSeq,
      message: [{ t: "text", v: params.feedbackText ?? "Not yet! Give it another try." }],
      ...(resolved.hintSegmentsUsed ? { hint: resolved.hintSegmentsUsed } : {}),
      item: itemView,
    };
  }

  if (decision.action === "EXPLAIN" || decision.action === "VISUALIZE") {
    const exp = resolved.explanationUsed ?? {
      route: "everyday" as const,
      body: [{ t: "text" as const, v: "Take another look at how the idea works." }],
    };
    return {
      kind: "explanation",
      stepSeq: resolved.step.stepSeq,
      route: exp.route,
      body: [...exp.body],
      ...(exp.visual ? { visual: exp.visual } : {}),
      source: "authored",
      then: "continue",
    };
  }

  if (decision.action === "WORKED_EXAMPLE") {
    const we = resolved.workedExampleUsed ?? {
      steps: [],
      result: [{ t: "text" as const, v: "Follow each step carefully." }],
    };
    return {
      kind: "worked_example",
      stepSeq: resolved.step.stepSeq,
      steps: [...we.steps],
      result: [...we.result],
    };
  }

  if (decision.action === "ADVANCE") {
    return null;
  }

  if (itemView) {
    return {
      kind: "item",
      stepSeq: resolved.step.stepSeq,
      context: (params.mode === "explore" ? "learn" : params.mode) as
        "learn" | "review" | "quest" | "boss" | "quick_check" | "diagnostic",
      item: itemView,
      help: ["hint", "explain", "worked_example"],
    };
  }

  return resolved.step;
}

export interface PersistedIntelSessionMeta {
  readonly planId: string;
  readonly plan: LessonPlan;
  readonly snapshot: LearnerSnapshot;
  readonly basis: PlanBasis;
  readonly contentVersion: number;
  readonly courseKind: string;
}

export function mergeShownComponentsForItem(
  existing: readonly ShownComponentRecord[],
  added: readonly ShownComponentRecord[],
): ShownComponentRecord[] {
  const out = [...existing];
  for (const rec of added) {
    if (rec.c === "item.card") continue;
    const dup = out.some(
      (e) => e.c === rec.c && e.role === rec.role && e.hintRung === rec.hintRung,
    );
    if (!dup) {
      out.push(rec);
    }
  }
  return out;
}
