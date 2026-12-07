import {
  EXPLANATIONS,
  MISCONCEPTIONS_BY_ID,
  TEMPLATES,
  type ConceptExplanation,
} from "@gaps/content";
import {
  ResolvedScreenSchema,
  type ItemViewDto,
  type ResolvedScreenDto,
  type RichTextDto,
  type StepDto,
  type VisualSpecDto,
} from "@gaps/contracts";
import type { AttemptMode, ComponentId, LearnerSnapshot, Screen } from "@gaps/contracts/intel";

type ComponentDirective = Screen["components"][number];

function serializeRichTextToDto(segments: readonly unknown[]): RichTextDto {
  return segments.map((raw) => {
    const seg = raw as Record<string, unknown>;
    if (seg.t === "frac") {
      return { t: "frac", n: Number(seg.n), d: Number(seg.d) };
    }
    if (seg.t === "mixed") {
      return { t: "mixed", w: Number(seg.w), n: Number(seg.n), d: Number(seg.d) };
    }
    if (seg.t === "math") {
      return { t: "math", v: String(seg.v ?? "") };
    }
    if (seg.t === "blank") {
      return { t: "blank" };
    }
    return { t: "text", v: String(seg.v ?? "") };
  });
}
import {
  computeAttemptAssistance,
  type NextStepOutput,
  type ShownComponentRecord,
} from "@gaps/intelligence";
import { getComponentSpec } from "@gaps/registry";
import { aiMadeLabel, SCREEN_COPY } from "../copy";
import { textRevealsAnswer, type AnswerGuard } from "./answer-guard";

export interface FeedbackBannerSpec {
  readonly variant: "correct" | "not_yet" | "not_simplified" | "clarify" | "escalate";
  readonly assisted?: boolean;
  readonly sparksAwarded?: number;
  readonly heading?: string;
  readonly message?: string;
  readonly richMessage?: RichTextDto;
  readonly previousAnswer?: string;
  readonly hintRungUsed?: number;
  readonly visual?: VisualSpecDto;
  readonly caption?: string;
}

export interface SummaryContextData {
  readonly itemsDone: number;
  readonly sparksEarned: number;
  readonly changedSkills: ReadonlyArray<{
    readonly conceptId: string;
    readonly title: string;
    readonly status: "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
  }>;
  readonly nextConceptTitle?: string | null;
  readonly nextConceptStatus?:
    "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
}

export type PackExplanationsMap = Readonly<
  Partial<
    Record<
      "picture" | "everyday" | "steps",
      { readonly body: RichTextDto; readonly visual?: VisualSpecDto | null }
    >
  >
>;

export type PackMisconceptionsMap = Readonly<
  Record<
    string,
    {
      readonly title: string;
      readonly studentFeedback: string;
      /** Content standard v1: the true idea (older packs have none). */
      readonly refutation?: string | null;
    }
  >
>;

export interface ResolvedItemPayload {
  readonly itemView: ItemViewDto;
  readonly templateId?: string;
  readonly hints: readonly RichTextDto[];
  readonly workedExample: {
    readonly steps: readonly RichTextDto[];
    readonly result: RichTextDto;
  };
  readonly isGeneratedContent?: boolean;
  readonly packExplanations?: PackExplanationsMap;
  readonly packMisconceptions?: PackMisconceptionsMap;
  /** Server-only (never serialised): the item's answer and misconception answers for the guard. */
  readonly answerGuard?: AnswerGuard;
}

export interface ScreenResolutionInput {
  readonly decision: NextStepOutput;
  readonly abstractScreen: Screen;
  readonly snapshot: LearnerSnapshot;
  readonly stepSeq: number;
  readonly mode: AttemptMode;
  readonly planSource: "plan" | "rules";
  readonly studentGoal: string;
  readonly mood: "calm" | "playful" | "focused";
  readonly progress?: { readonly current: number; readonly total: number; readonly title?: string };
  readonly item?: ResolvedItemPayload | null;
  readonly packExplanations?: PackExplanationsMap;
  readonly packMisconceptions?: PackMisconceptionsMap;
  readonly isPackT3?: boolean;
  readonly feedback?: FeedbackBannerSpec | null;
  readonly summary?: SummaryContextData | null;
  readonly requestedHintRung?: 1 | 2 | 3;
  /** D-I4 / F4: whether a class teacher sees this work (see classTeacherCohortFor). */
  readonly classTeacherSees?: boolean;
  readonly conceptTitleById?: ReadonlyMap<
    string,
    { readonly studentTitle: string; readonly description: string }
  >;
}

export interface ScreenResolutionResult {
  readonly step: Extract<StepDto, { kind: "screen" }>;
  readonly itemShownComponents: readonly ShownComponentRecord[];
  readonly itemAssistanceLevel: 0 | 1 | 2 | 3;
  readonly activeItemId: string | null;
  readonly hintSegmentsUsed?: RichTextDto;
  readonly explanationUsed?: {
    readonly route: "picture" | "everyday" | "steps";
    readonly body: RichTextDto;
    readonly visual?: VisualSpecDto;
  };
  /** Components whose plan-written text was replaced because it stated the item's answer. */
  readonly leaksBlocked: readonly ComponentId[];
  readonly workedExampleUsed?: {
    readonly steps: readonly RichTextDto[];
    readonly result: RichTextDto;
  };
}

const FORBIDDEN_RECURSIVE_KEYS = new Set([
  "answer",
  "answerspec",
  "misconceptionanswers",
  "misconceptions",
  "seed",
  "key",
  "correctchoiceid",
  "correctanswer",
]);

function deepSanitizeForClient(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(deepSanitizeForClient);
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_RECURSIVE_KEYS.has(k.toLowerCase())) {
      continue;
    }
    clean[k] = deepSanitizeForClient(v);
  }
  return clean;
}

function getExplanationForConcept(
  conceptId: string,
  titleMap?: ReadonlyMap<string, { readonly studentTitle: string; readonly description: string }>,
  snapshot?: LearnerSnapshot,
  packExplanations?: PackExplanationsMap,
): ConceptExplanation & {
  readonly visuals?: Partial<Record<"picture" | "everyday" | "steps", VisualSpecDto>>;
} {
  const authored = EXPLANATIONS[conceptId];
  if (authored) return authored;
  if (
    packExplanations &&
    (packExplanations.picture || packExplanations.everyday || packExplanations.steps)
  ) {
    const info = titleMap?.get(conceptId);
    const title = info?.studentTitle ?? snapshot?.focus.studentTitle ?? "this skill";
    const fallbackSeg = [{ t: "text" as const, v: `Notice how ${title} works step by step.` }];
    const everyday = packExplanations.everyday?.body ?? fallbackSeg;
    return {
      conceptId,
      picture: packExplanations.picture?.body ?? everyday,
      everyday,
      steps: packExplanations.steps?.body ?? everyday,
      visuals: {
        ...(packExplanations.picture?.visual ? { picture: packExplanations.picture.visual } : {}),
        ...(packExplanations.everyday?.visual
          ? { everyday: packExplanations.everyday.visual }
          : {}),
        ...(packExplanations.steps?.visual ? { steps: packExplanations.steps.visual } : {}),
      },
    };
  }
  const info = titleMap?.get(conceptId);
  const title = info?.studentTitle ?? snapshot?.focus.studentTitle ?? "this skill";
  const desc = info?.description ?? title;
  return {
    conceptId,
    picture: [{ t: "text", v: `Think about ${title}: ${desc}` }],
    everyday: [{ t: "text", v: `Notice how ${title} works in real examples: ${desc}` }],
    steps: [{ t: "text", v: `Check one key idea in ${title} step by step: ${desc}` }],
  };
}

function parseHintRungFromAction(decision: NextStepOutput, requestedRung?: 1 | 2 | 3): 1 | 2 | 3 {
  if (requestedRung) return requestedRung;
  const r = decision.params.hintRung;
  if (r === 2) return 2;
  if (r === 3) return 3;
  return 1;
}

/**
 * Replaces, in place, every plan-written text (goal.banner's studentGoal and each registry
 * `textProps` prop) that reveals the on-screen item's answer. Returns the components changed.
 */
function guardPlanText(
  components: Array<{ c: ComponentId; props: unknown; content?: unknown }>,
  guard: AnswerGuard | undefined,
): ComponentId[] {
  if (!guard || (guard.numbers.length === 0 && guard.phrases.length === 0)) return [];
  const blocked: ComponentId[] = [];
  for (const comp of components) {
    if (comp.c === "goal.banner") {
      const content = (comp.content ?? {}) as { studentGoal?: unknown };
      if (
        typeof content.studentGoal === "string" &&
        textRevealsAnswer(content.studentGoal, guard)
      ) {
        comp.content = { ...content, studentGoal: SCREEN_COPY.leakGuardGoal };
        blocked.push(comp.c);
      }
      continue;
    }
    const textProps = getComponentSpec(comp.c)?.textProps;
    if (!textProps || !comp.props || typeof comp.props !== "object") continue;
    const props = { ...(comp.props as Record<string, unknown>) };
    let changed = false;
    for (const key of Object.keys(textProps)) {
      const v = props[key];
      if (typeof v === "string" && textRevealsAnswer(v, guard)) {
        props[key] = SCREEN_COPY.leakGuardLine;
        changed = true;
      }
    }
    if (changed) {
      comp.props = props;
      blocked.push(comp.c);
    }
  }
  return blocked;
}

function requireComponentSpec(id: ComponentId) {
  const spec = getComponentSpec(id);
  if (!spec) {
    throw new Error(`Unknown component ID in screen resolution: ${id}`);
  }
  return spec;
}

/**
 * Resolves an interpreter `Screen` directive array into a concrete, I9-redacted `ResolvedScreenDto`,
 * attaches runtime-injected components (`progress.dots`, `feedback.panel`, `label.ai_made`,
 * `button.dispute`), and derives authoritative item assistance via `computeAttemptAssistance`.
 */
export function resolveScreenStep(input: ScreenResolutionInput): ScreenResolutionResult {
  const resolvedComponents: Array<{
    c: ComponentId;
    v: number;
    props: unknown;
    content?: unknown;
  }> = [];

  const itemShownComponents: ShownComponentRecord[] = [];
  let hasItemOnScreen = false;
  let hasReflectOnScreen = false;
  let resolvedHint: RichTextDto | undefined;
  let resolvedExp:
    | {
        readonly route: "picture" | "everyday" | "steps";
        readonly body: RichTextDto;
        readonly visual?: VisualSpecDto;
      }
    | undefined;
  let resolvedWorkedExample:
    | {
        readonly steps: readonly RichTextDto[];
        readonly result: RichTextDto;
      }
    | undefined;

  const focusConceptId = input.decision.params.conceptId ?? input.snapshot.focus.conceptId;

  // 1. Runtime-injected top progress strip (§A6 / §B5)
  if (input.progress) {
    resolvedComponents.push({
      c: "progress.dots",
      v: 1,
      props: { mode: "dots" },
      content: {
        current: input.progress.current,
        total: input.progress.total,
        ...(input.progress.title ? { title: input.progress.title } : {}),
      },
    });
  }

  // 2. Runtime-injected feedback banner when an attempt outcome triggered this screen
  if (input.feedback) {
    resolvedComponents.push({
      c: "feedback.panel",
      v: 1,
      props: { voice: "detailed" },
      content: deepSanitizeForClient(input.feedback),
    });
  }

  const directives: ComponentDirective[] = [...input.abstractScreen.components];
  const needsRetryItemCard =
    input.item !== null &&
    input.item !== undefined &&
    input.decision.then === "RETRY_SAME_ITEM" &&
    !directives.some((d) => d.c === "item.card");

  const appendResolvedDirective = (dir: ComponentDirective) => {
    const spec = requireComponentSpec(dir.c);
    const props = (dir.props ?? {}) as Record<string, unknown>;

    if (dir.c === "goal.banner") {
      resolvedComponents.push({
        c: dir.c,
        v: spec.version,
        props,
        content: { studentGoal: input.studentGoal },
      });
      return;
    }

    if (dir.c === "item.card") {
      if (!input.item) return;
      hasItemOnScreen = true;
      const tpl = input.item.templateId
        ? TEMPLATES.find((t) => t.id === input.item?.templateId)
        : undefined;
      const visualRole = tpl?.visualRole ?? "prompt";

      resolvedComponents.push({
        c: "item.card",
        v: spec.version,
        props,
        content: {
          item: deepSanitizeForClient(input.item.itemView),
          visualRole,
          context: input.mode,
        },
      });

      itemShownComponents.push({
        c: "item.card",
        role: "item",
        isPromptVisual: visualRole === "prompt",
        ref: dir.ref,
      });

      if (input.item.isGeneratedContent) {
        resolvedComponents.push({
          c: "label.ai_made",
          v: 1,
          props: { tier: "T3" },
          content: { text: aiMadeLabel(input.classTeacherSees ?? false) },
        });
        resolvedComponents.push({
          c: "button.dispute",
          v: 1,
          props: { submitted: false },
          content: {
            itemInstanceId: input.item.itemView.id,
          },
        });
      }
      return;
    }

    if (dir.c === "hint.card") {
      const rung = parseHintRungFromAction(input.decision, input.requestedHintRung);
      const hintIdx = Math.min(
        Math.max(0, rung - 1),
        Math.max(0, (input.item?.hints.length ?? 1) - 1),
      );
      const segments: RichTextDto = [
        ...(input.item?.hints[hintIdx] ?? [
          {
            t: "text" as const,
            v: SCREEN_COPY.defaultHint,
          },
        ]),
      ];
      resolvedHint = segments;

      resolvedComponents.push({
        c: "hint.card",
        v: spec.version,
        props,
        content: {
          rung,
          segments,
          ...(props.withVisual && input.item?.itemView.visual
            ? { visual: deepSanitizeForClient(input.item.itemView.visual) }
            : {}),
        },
      });

      itemShownComponents.push({
        c: "hint.card",
        role: "scaffold",
        hintRung: rung,
        ref: dir.ref,
      });
      return;
    }

    if (dir.c === "explain.card" || dir.c === "explain.rephrase") {
      const refStr = dir.ref ?? "$explanation.everyday";
      const rawRoute = refStr.replace("$explanation.", "");
      const route: "picture" | "everyday" | "steps" =
        rawRoute === "picture" || rawRoute === "steps" ? rawRoute : "everyday";
      const packExplanations = input.packExplanations ?? input.item?.packExplanations;
      const exp = getExplanationForConcept(
        focusConceptId,
        input.conceptTitleById,
        input.snapshot,
        packExplanations,
      );
      const body: RichTextDto = serializeRichTextToDto(exp[route] ?? exp.everyday);
      const packRouteVisual = exp.visuals?.[route] ?? exp.visuals?.picture;
      const visual =
        packRouteVisual ??
        ((route === "picture" || Boolean(props.withVisual)) && input.item?.itemView.visual
          ? input.item.itemView.visual
          : undefined);
      resolvedExp = { route, body, visual };

      resolvedComponents.push({
        c: dir.c,
        v: spec.version,
        props,
        content: {
          title:
            route === "picture"
              ? SCREEN_COPY.routeAnotherWay
              : route === "steps"
                ? SCREEN_COPY.routeSteps
                : SCREEN_COPY.routeEveryday,
          body,
          ...(visual ? { visual: deepSanitizeForClient(visual) } : {}),
          source:
            packExplanations && (input.isPackT3 ?? input.item?.isGeneratedContent)
              ? "ai"
              : "authored",
          ctaLabel:
            input.decision.then === "RETRY_SAME_ITEM"
              ? SCREEN_COPY.ctaTryAgain
              : SCREEN_COPY.ctaTryItMyself,
        },
      });

      itemShownComponents.push({
        c: dir.c,
        role: "teach",
        ref: dir.ref,
      });
      return;
    }

    if (dir.c === "explain.refutation") {
      const refMcId = dir.ref?.startsWith("$misconception.")
        ? dir.ref.slice("$misconception.".length)
        : undefined;
      const mc = refMcId ? MISCONCEPTIONS_BY_ID[refMcId] : undefined;
      const packMc =
        !mc && refMcId
          ? (input.packMisconceptions?.[refMcId] ?? input.item?.packMisconceptions?.[refMcId])
          : undefined;
      const fallbackExp = getExplanationForConcept(
        focusConceptId,
        input.conceptTitleById,
        input.snapshot,
        input.packExplanations ?? input.item?.packExplanations,
      );

      resolvedComponents.push({
        c: "explain.refutation",
        v: spec.version,
        props,
        content: {
          temptingIdea: mc?.title ?? packMc?.title ?? SCREEN_COPY.misconceptionFallback,
          whyItSlips:
            mc?.studentFeedback ??
            packMc?.studentFeedback ??
            "Look closely at how the parts relate before putting them together.",
          trueIdea:
            packMc?.refutation ??
            (fallbackExp.everyday[0]?.t === "text" ? fallbackExp.everyday[0].v : undefined) ??
            "Check the key relationship carefully before trying again.",
          ctaLabel: SCREEN_COPY.ctaTryAgain,
        },
      });

      itemShownComponents.push({
        c: "explain.refutation",
        role: "teach",
        ref: dir.ref,
      });
      return;
    }

    if (dir.c === "worked_example.stepper") {
      const we = input.item?.workedExample ?? {
        steps: [
          [{ t: "text" as const, v: "Look carefully at the information given in the problem." }],
        ],
        result: [{ t: "text" as const, v: "Use each step in order to check the answer." }],
      };
      resolvedWorkedExample = we;

      resolvedComponents.push({
        c: "worked_example.stepper",
        v: spec.version,
        props,
        content: {
          title: SCREEN_COPY.workedExampleTitle,
          steps: we.steps,
          result: we.result,
          ...(props.withVisual && input.item?.itemView.visual
            ? { visual: deepSanitizeForClient(input.item.itemView.visual) }
            : {}),
          ctaLabel: SCREEN_COPY.workedExampleCta,
        },
      });

      itemShownComponents.push({
        c: "worked_example.stepper",
        role: "teach",
        ref: dir.ref,
      });
      return;
    }

    if (dir.c === "summary.card") {
      const sum = input.summary ?? {
        itemsDone: 0,
        sparksEarned: 0,
        changedSkills: [],
      };
      resolvedComponents.push({
        c: "summary.card",
        v: spec.version,
        props,
        content: {
          itemsDone: sum.itemsDone,
          changedSkills: sum.changedSkills,
          sparksEarned: sum.sparksEarned,
          ...(sum.nextConceptTitle !== undefined ? { nextConceptTitle: sum.nextConceptTitle } : {}),
          ...(sum.nextConceptStatus ? { nextConceptStatus: sum.nextConceptStatus } : {}),
        },
      });
      return;
    }

    if (dir.c === "reflect.confidence" || dir.c === "reflect.helped_most") {
      hasReflectOnScreen = true;
      resolvedComponents.push({
        c: dir.c,
        v: spec.version,
        props,
        content:
          dir.c === "reflect.confidence"
            ? { question: "How clear does this idea feel right now?" }
            : {
                question: SCREEN_COPY.helpedMostQuestion,
                options: [
                  { id: "picture", label: SCREEN_COPY.helpedPicture },
                  { id: "everyday", label: SCREEN_COPY.helpedEveryday },
                  { id: "steps", label: SCREEN_COPY.helpedSteps },
                  { id: "example", label: SCREEN_COPY.helpedExample },
                  { id: "hint", label: SCREEN_COPY.helpedHint },
                ],
              },
      });
      return;
    }

    resolvedComponents.push({
      c: dir.c,
      v: spec.version,
      props,
    });
  };

  for (const dir of directives) {
    appendResolvedDirective(dir);
  }

  if (needsRetryItemCard && input.item) {
    appendResolvedDirective({ c: "item.card", ref: "$item" });
  }

  // On-screen answer guard (I9, finding F1): plan-written text that states the answer of the item
  // on this screen, or one of its misconception answers, is replaced with a neutral authored line.
  const leaksBlocked = guardPlanText(resolvedComponents, input.item?.answerGuard);

  // Validate against ResolvedScreenSchema (enforces invariant I9 no answer/seed leaks)
  const resolvedScreen = ResolvedScreenSchema.parse(
    deepSanitizeForClient({
      mood: input.mood,
      components: resolvedComponents,
    }),
  ) as ResolvedScreenDto;

  const awaits: "answer" | "continue" | "choice" = hasItemOnScreen
    ? "answer"
    : hasReflectOnScreen
      ? "choice"
      : "continue";

  const computed = computeAttemptAssistance(itemShownComponents);

  return {
    step: {
      kind: "screen",
      stepSeq: input.stepSeq,
      context: input.mode,
      screen: resolvedScreen,
      source: input.planSource,
      awaits,
    },
    itemShownComponents,
    itemAssistanceLevel: computed.level,
    activeItemId: hasItemOnScreen && input.item ? input.item.itemView.id : null,
    leaksBlocked,
    hintSegmentsUsed: resolvedHint,
    explanationUsed: resolvedExp,
    workedExampleUsed: resolvedWorkedExample,
  };
}
