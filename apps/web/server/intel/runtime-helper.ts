import { buildAnswerGuard } from "./answer-guard";
import {
  AttemptModeSchema,
  ResolvedScreenSchema,
  type ItemViewDto,
  type RichTextDto,
  type StepDto,
  type VisualSpecDto,
} from "@gaps/contracts";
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
} from "./screen-resolver";
import { aiMadeLabel, SCREEN_COPY } from "../copy";

export function isIntelRuntimeMode(mode: string): mode is PlannerMode {
  return mode === "learn" || mode === "review" || mode === "explore";
}

export function extractItemViewFromStep(step: unknown): ItemViewDto | null {
  if (!step || typeof step !== "object") return null;
  const obj = step as Record<string, unknown>;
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

export function buildRulesItemScreenStep(params: {
  readonly stepSeq: number;
  readonly context: AttemptMode;
  readonly item: ItemViewDto;
  readonly isGeneratedContent?: boolean;
  /** The AI-made label wording for this learner's context (copy.ts aiMadeLabel). */
  readonly aiMadeText?: string;
  readonly currentProgress?: number;
  readonly totalProgress?: number;
  readonly bossHp?: number;
  readonly title?: string;
}): StepDto {
  const isBoss = params.context === "boss";
  const total = params.totalProgress ?? (isBoss ? 8 : 5);
  const current = Math.min(total, Math.max(1, params.currentProgress ?? params.stepSeq));
  const safeItem = normalizeItemViewForClient(params.item);
  const components: Array<{
    c: "progress.dots" | "item.card" | "label.ai_made" | "button.dispute";
    v: number;
    props: Record<string, unknown>;
    content?: unknown;
  }> = [
    {
      c: "progress.dots",
      v: 1,
      props: { mode: isBoss ? "boss_hp" : "dots" },
      content: {
        current,
        total,
        ...(isBoss && params.bossHp !== undefined ? { bossHp: params.bossHp } : {}),
        ...(params.title ? { title: params.title } : {}),
      },
    },
    ...(params.isGeneratedContent
      ? [
          {
            c: "label.ai_made" as const,
            v: 1,
            props: {},
            content: { text: params.aiMadeText ?? aiMadeLabel(false) },
          },
          {
            c: "button.dispute" as const,
            v: 1,
            props: {},
            content: { itemInstanceId: safeItem.id },
          },
        ]
      : []),
    {
      c: "item.card",
      v: 1,
      props: {},
      content: { item: safeItem, context: params.context },
    },
  ];
  return {
    kind: "screen",
    stepSeq: params.stepSeq,
    context: params.context,
    source: "rules",
    awaits: "answer",
    screen: ResolvedScreenSchema.parse({
      mood: isBoss ? "playful" : "calm",
      components,
    }),
  };
}

export function buildRulesRetryScreenStep(params: {
  readonly stepSeq: number;
  readonly context: string;
  readonly item: ItemViewDto;
  readonly variant: "not_yet" | "not_simplified" | "clarify";
  readonly feedbackText: string;
  readonly previousAnswer?: string;
  readonly isGeneratedContent?: boolean;
  /** The AI-made label wording for this learner's context (copy.ts aiMadeLabel). */
  readonly aiMadeText?: string;
}): StepDto {
  const parsedContext = AttemptModeSchema.parse(params.context);
  const safeItem = normalizeItemViewForClient(params.item);
  const components: Array<{
    c: "feedback.panel" | "label.ai_made" | "button.dispute" | "item.card";
    v: number;
    props: Record<string, unknown>;
    content?: unknown;
  }> = [
    {
      c: "feedback.panel",
      v: 1,
      props: { voice: "detailed" },
      content: {
        variant: params.variant,
        message: params.feedbackText,
        ...(params.previousAnswer ? { previousAnswer: params.previousAnswer } : {}),
      },
    },
    ...(params.isGeneratedContent
      ? [
          {
            c: "label.ai_made" as const,
            v: 1,
            props: {},
            content: { text: params.aiMadeText ?? aiMadeLabel(false) },
          },
          {
            c: "button.dispute" as const,
            v: 1,
            props: {},
            content: { itemInstanceId: safeItem.id },
          },
        ]
      : []),
    {
      c: "item.card",
      v: 1,
      props: {},
      content: { item: safeItem, context: parsedContext },
    },
  ];
  return {
    kind: "screen",
    stepSeq: params.stepSeq,
    context: parsedContext,
    source: "rules",
    awaits: "answer",
    screen: ResolvedScreenSchema.parse({
      mood: parsedContext === "boss" ? "playful" : "calm",
      components,
    }),
  };
}

export function buildRulesExplanationScreenStep(params: {
  readonly stepSeq: number;
  readonly context: string;
  readonly route: "picture" | "everyday" | "steps" | "rephrase";
  readonly body: RichTextDto;
  readonly visual?: VisualSpecDto;
  readonly source?: "authored" | "ai";
}): StepDto {
  const parsedContext = AttemptModeSchema.parse(params.context);
  return {
    kind: "screen",
    stepSeq: params.stepSeq,
    context: parsedContext,
    source: "rules",
    awaits: "continue",
    screen: ResolvedScreenSchema.parse({
      mood: "calm",
      components: [
        {
          c: "explain.card",
          v: 1,
          props: { length: "full", withVisual: Boolean(params.visual) },
          content: {
            title:
              params.route === "steps"
                ? SCREEN_COPY.routeSteps
                : params.route === "everyday"
                  ? SCREEN_COPY.routeEveryday
                  : SCREEN_COPY.routeAnotherWay,
            route: params.route,
            body: [...params.body],
            ...(params.visual ? { visual: params.visual } : {}),
            source: params.source ?? "authored",
            ctaLabel: SCREEN_COPY.ctaTryItMyself,
          },
        },
      ],
    }),
  };
}

export function buildRulesWorkedExampleScreenStep(params: {
  readonly stepSeq: number;
  readonly context: string;
  readonly steps: readonly RichTextDto[];
  readonly result: RichTextDto;
}): StepDto {
  const parsedContext = AttemptModeSchema.parse(params.context);
  return {
    kind: "screen",
    stepSeq: params.stepSeq,
    context: parsedContext,
    source: "rules",
    awaits: "continue",
    screen: ResolvedScreenSchema.parse({
      mood: "calm",
      components: [
        {
          c: "worked_example.stepper",
          v: 1,
          props: { reveal: "all", withVisual: false, selfExplain: false },
          content: {
            title: SCREEN_COPY.workedExampleTitle,
            steps: [...params.steps],
            result: [...params.result],
            ctaLabel: SCREEN_COPY.workedExampleCta,
          },
        },
      ],
    }),
  };
}

export function buildRulesSummaryScreenStep(params: {
  readonly stepSeq: number;
  readonly context: AttemptMode;
  readonly line: string;
  readonly itemsDone: number;
  readonly sparksEarned: number;
  readonly changedSkills: ReadonlyArray<{
    readonly conceptId: string;
    readonly title: string;
    readonly status: "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
  }>;
  readonly note: string;
  readonly boss?: {
    readonly chapterId: string;
    readonly bossName: string;
    readonly defeated: boolean;
    readonly weakConcepts: ReadonlyArray<{
      readonly conceptId: string;
      readonly status:
        "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
    }>;
  };
}): StepDto {
  const shortLine = params.line.trim().split(/\s+/).slice(0, 18).join(" ") || "Nice work today!";
  return {
    kind: "screen",
    stepSeq: params.stepSeq,
    context: params.context,
    source: "rules",
    awaits: "continue",
    screen: ResolvedScreenSchema.parse({
      mood: params.context === "boss" ? "playful" : "calm",
      components: [
        {
          c: "summary.card",
          v: 1,
          props: { line: shortLine },
          content: {
            itemsDone: params.itemsDone,
            sparksEarned: params.sparksEarned,
            changedSkills: [...params.changedSkills],
            note: params.note,
            ...(params.boss ? { boss: params.boss } : {}),
          },
        },
      ],
    }),
  };
}

function normalizePromptForClient(raw: unknown): RichTextDto {
  if (Array.isArray(raw)) {
    return raw.map((seg) => {
      if (!seg || typeof seg !== "object") {
        return { t: "text" as const, v: String(seg ?? "") };
      }
      const s = seg as Record<string, unknown>;
      if (s.t === "frac") {
        return { t: "frac" as const, n: Number(s.n ?? 0), d: Number(s.d ?? 1) || 1 };
      }
      if (s.t === "mixed") {
        return {
          t: "mixed" as const,
          w: Number(s.w ?? 0),
          n: Number(s.n ?? 0),
          d: Number(s.d ?? 1) || 1,
        };
      }
      if (s.t === "math") {
        return { t: "math" as const, v: String(s.v ?? "") };
      }
      if (s.t === "blank") {
        return { t: "blank" as const };
      }
      return { t: "text" as const, v: String(s.v ?? "") };
    });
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
  if (obj.type === "fraction_bar" && Array.isArray(obj.bars)) {
    return {
      type: "fraction_bar",
      bars: obj.bars.map((b) => {
        const rec = b as Record<string, unknown>;
        return {
          parts: Number(rec.parts ?? 1),
          shaded: Number(rec.shaded ?? 0),
          ...(typeof rec.label === "string" ? { label: rec.label } : {}),
          ...(typeof rec.highlightUnknown === "boolean"
            ? { highlightUnknown: rec.highlightUnknown }
            : {}),
        };
      }),
    };
  }
  if (obj.type === "area_model") {
    return {
      type: "area_model",
      rows: Number(obj.rows ?? 1),
      cols: Number(obj.cols ?? 1),
      shadedRows: Number(obj.shadedRows ?? 0),
      shadedCols: Number(obj.shadedCols ?? 0),
    };
  }
  return obj as VisualSpecDto;
}

export function normalizeItemViewForClient(item: ItemViewDto): ItemViewDto {
  const normalizedVisual = item.visual ? normalizeVisualForClient(item.visual) : undefined;
  const normalizedChoices = item.input.choices
    ? item.input.choices.map((c) => ({
        id: c.id,
        label: normalizePromptForClient(c.label),
      }))
    : undefined;
  return {
    id: item.id,
    conceptId: item.conceptId,
    prompt: normalizePromptForClient(item.prompt),
    ...(normalizedVisual ? { visual: normalizedVisual } : {}),
    input: {
      ...item.input,
      ...(normalizedChoices ? { choices: normalizedChoices } : {}),
    },
  };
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
    /** Stored answer and misconception answers: feed the server-only on-screen answer guard. */
    readonly answer?: unknown;
    readonly misconceptionAnswers?: unknown;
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
    itemView: normalizeItemViewForClient({
      id: row.id,
      conceptId: row.conceptId,
      prompt: normalizePromptForClient(row.prompt),
      visual: normalizeVisualForClient(row.visual),
      input: inputSpec,
    }),
    templateId: row.templateId,
    hints: Array.isArray(row.hints) ? (row.hints as RichTextDto[]) : [],
    workedExample: {
      steps: Array.isArray(we.steps) ? we.steps : [],
      result: Array.isArray(we.result) ? we.result : [{ t: "text", v: "Check each step cleanly." }],
    },
    isGeneratedContent,
    ...(row.answer !== undefined
      ? { answerGuard: buildAnswerGuard(row.answer, row.misconceptionAnswers, inputSpec) }
      : {}),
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
