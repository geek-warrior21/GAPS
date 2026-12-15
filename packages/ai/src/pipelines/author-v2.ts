import {
  AUTHOR_PROMPT_VERSION,
  type AuthorPackInput,
  type AuthorTopicMapInput,
  type BlindSolverInputSpec,
  BlindSolverOutputSchema,
  CRITIC_PROMPT_VERSION,
  ConceptModelV2Schema,
  type CriticOutput,
  CriticOutputSchema,
  ExplanationV2Schema,
  HookV2Schema,
  ItemV2Schema,
  type ItemV2,
  KNOWLEDGE_TYPES,
  type KnowledgeType,
  MisconceptionV2Schema,
  SOLVER_PROMPT_VERSION,
  type SnapshotGradeBand,
  TOPIC_FILE_STANDARD_V2,
  type TopicFileConceptV2,
  type TopicFileV2,
  validateTopicFileV2,
} from "@gaps/contracts";
import {
  verifyAnswerReasonPair,
  verifyKeyed,
  verifyOrderMatch,
  verifyQuantity,
  verifySetMatch,
} from "@gaps/domain";
import { z } from "zod";
import {
  AUTHOR_V2_CORE_MAX_OUTPUT_TOKENS,
  AUTHOR_V2_ITEMS_MAX_OUTPUT_TOKENS,
  buildAuthorPackV2CorePrompt,
  buildAuthorPackV2ItemsPrompt,
} from "../prompts/author";
import { buildCriticPrompt } from "../prompts/critic";
import { buildBlindSolverPrompt, isUnscoredItemKind } from "../prompts/solve-check";
import {
  buildAuthorTopicMapPrompt,
  type NormalizedTopicMap,
  TOPIC_MAP_PROMPT_VERSION,
  TopicMapOutputSchema,
  validateAuthorTopicMap,
} from "../prompts/topic-map";
import type { AuthorPipelineRunner, DroppedElementRecord, ItemSolverAudit } from "./author";

/** Call 1 output schema for split C5 v2 pack authoring. */
export const V2ConceptCoreOutputSchema = z.object({
  knowledgeType: z.enum(KNOWLEDGE_TYPES),
  involvesBodyOrTools: z.boolean().optional(),
  keyIdea: z.string().min(1).max(300),
  hook: HookV2Schema,
  explanations: z.array(ExplanationV2Schema).min(3).max(3),
  misconceptions: z.array(MisconceptionV2Schema).min(2).max(6),
  model: ConceptModelV2Schema,
});
export type V2ConceptCoreOutput = z.infer<typeof V2ConceptCoreOutputSchema>;

/** Call 2 output schema for split C5 v2 pack authoring. */
export const V2ConceptItemsOutputSchema = z.object({
  items: z.array(ItemV2Schema).min(1).max(30),
});
export type V2ConceptItemsOutput = z.infer<typeof V2ConceptItemsOutputSchema>;

export interface V2AuthorUsage {
  readonly calls: number;
  readonly inTok: number;
  readonly outTok: number;
}

export interface V2ConceptCheckOutcome {
  readonly ok: boolean;
  readonly concept: TopicFileConceptV2 | null;
  readonly dropped: readonly DroppedElementRecord[];
  readonly solverAudit: readonly ItemSolverAudit[];
  readonly criticOutput: CriticOutput | null;
  readonly codeProblems: readonly string[];
  readonly usage: V2AuthorUsage;
  readonly failureReason?: string;
}

export interface RunV2ConceptAuthorResult {
  readonly status: "ready" | "rejected";
  readonly tier: "T3" | "T4";
  readonly attempts: number;
  readonly concept: TopicFileConceptV2 | null;
  readonly dropped: readonly DroppedElementRecord[];
  readonly solverAudit: readonly ItemSolverAudit[];
  readonly criticOutput: CriticOutput | null;
  readonly usage: V2AuthorUsage;
  readonly failureReason?: string;
}

export interface RunV2TopicAuthorResult {
  readonly status: "ready" | "rejected";
  readonly map: NormalizedTopicMap | null;
  readonly topicFile: TopicFileV2 | null;
  readonly conceptResults: readonly {
    readonly conceptKey: string;
    readonly knowledgeType: KnowledgeType;
    readonly result: RunV2ConceptAuthorResult;
  }[];
  readonly promptVersions: {
    readonly map: string;
    readonly author: string;
    readonly solver: string;
    readonly critic: string;
  };
  readonly usage: V2AuthorUsage;
  readonly failureCode?: string;
  readonly failureReason?: string;
}

function addUsage(a: V2AuthorUsage, b?: { inTok: number; outTok: number }): V2AuthorUsage {
  if (!b) return { calls: a.calls + 1, inTok: a.inTok, outTok: a.outTok };
  return {
    calls: a.calls + 1,
    inTok: a.inTok + Math.max(0, b.inTok),
    outTok: a.outTok + Math.max(0, b.outTok),
  };
}

function mergeUsage(a: V2AuthorUsage, b: V2AuthorUsage): V2AuthorUsage {
  return {
    calls: a.calls + b.calls,
    inTok: a.inTok + b.inTok,
    outTok: a.outTok + b.outTok,
  };
}

/** Converts a scored v2 item to a BlindSolverInputSpec (never carries keys, I9). */
export function itemV2ToBlindSolverSpec(item: ItemV2): BlindSolverInputSpec | null {
  if (isUnscoredItemKind(item.kind)) return null;
  switch (item.kind) {
    case "choice":
      return { kind: "choice", options: item.options.map((o) => ({ id: o.id, label: o.label })) };
    case "multi_select":
      return {
        kind: "multi_select",
        options: item.options.map((o) => ({ id: o.id, label: o.label })),
      };
    case "order":
      return { kind: "order", options: item.options.map((o) => ({ id: o.id, label: o.label })) };
    case "match":
      return {
        kind: "match",
        leftItems: item.leftItems.map((l) => ({ id: l.id, label: l.label })),
        rightOptions: item.rightOptions.map((r) => ({ id: r.id, label: r.label })),
      };
    case "cloze":
      return {
        kind: "cloze",
        before: item.before,
        after: item.after,
        blankCount: item.blanks.length,
      };
    case "quantity":
      return { kind: "quantity", acceptedUnits: [...item.acceptedUnits] };
    case "worked_step": {
      const blankIdx = Math.max(
        0,
        item.steps.findIndex((s) => s.blank === true),
      );
      return {
        kind: "worked_step",
        steps: item.steps.map((s) => s.text),
        blankStepIndex: blankIdx,
        ...(item.options
          ? { options: item.options.map((o) => ({ id: o.id, label: o.label })) }
          : {}),
      };
    }
    case "text_pick":
      return {
        kind: "text_pick",
        selectionMode: item.mode === "order_events" ? "order" : "set",
        spans: (item.options ?? item.leftItems ?? []).map((s) => ({ id: s.id, label: s.label })),
      };
    case "exemplar_compare":
      return {
        kind: "exemplar_compare",
        exemplarIds: item.options.map((o) => o.id),
      };
    case "answer_reason":
      return {
        kind: "answer_reason",
        answerOptions: item.answerOptions.map((o) => ({ id: o.id, label: o.label })),
        reasonOptions: item.reasonOptions.map((o) => ({ id: o.id, label: o.label })),
      };
    default:
      return null;
  }
}

/** Deterministically checks a blind solver answer against a v2 item's server key. */
export function verifyV2ItemSolverAnswer(item: ItemV2, answer: unknown): boolean {
  if (isUnscoredItemKind(item.kind)) return true;
  switch (item.kind) {
    case "choice":
      return (
        typeof answer === "string" &&
        verifyKeyed({ kind: "choice", key: item.key }, answer).outcome === "correct"
      );
    case "multi_select":
      return (
        Array.isArray(answer) &&
        answer.every((x): x is string => typeof x === "string") &&
        verifyKeyed({ kind: "multi_select", key: [...item.key] }, answer).outcome === "correct"
      );
    case "order":
      return (
        Array.isArray(answer) &&
        answer.every((x): x is string => typeof x === "string") &&
        verifyKeyed({ kind: "order", key: [...item.key] }, answer).outcome === "correct"
      );
    case "match":
      return (
        answer !== null &&
        typeof answer === "object" &&
        !Array.isArray(answer) &&
        verifyKeyed({ kind: "match", key: item.key }, answer as Record<string, string>).outcome ===
          "correct"
      );
    case "cloze":
      return (
        Array.isArray(answer) &&
        answer.every((x): x is string => typeof x === "string") &&
        verifyKeyed({ kind: "cloze", blanks: item.blanks }, answer).outcome === "correct"
      );
    case "quantity": {
      const raw =
        typeof answer === "string"
          ? answer
          : answer && typeof answer === "object" && "value" in answer
            ? `${String((answer as { value: unknown }).value)} ${String((answer as { unit?: unknown }).unit ?? "")}`.trim()
            : "";
      return (
        verifyQuantity(
          { kind: "quantity", value: item.value, acceptedUnits: [...item.acceptedUnits] },
          raw,
        ).outcome === "correct"
      );
    }
    case "worked_step": {
      if (Array.isArray(item.key)) {
        if (!Array.isArray(answer) || !answer.every((x): x is string => typeof x === "string")) {
          return false;
        }
        return verifyOrderMatch(JSON.stringify(answer), item.key).outcome === "correct";
      }
      return (
        typeof answer === "string" && answer.trim().toLowerCase() === item.key.trim().toLowerCase()
      );
    }
    case "text_pick": {
      if (typeof item.key === "string") {
        const chosen = Array.isArray(answer) ? answer[0] : answer;
        return typeof chosen === "string" && chosen.trim() === item.key.trim();
      }
      if (Array.isArray(item.key)) {
        if (!Array.isArray(answer) || !answer.every((x): x is string => typeof x === "string")) {
          return false;
        }
        const raw = JSON.stringify(answer);
        const res =
          item.mode === "order_events"
            ? verifyOrderMatch(raw, item.key)
            : verifySetMatch(raw, item.key);
        return res.outcome === "correct";
      }
      if (answer && typeof answer === "object" && !Array.isArray(answer)) {
        return (
          verifyKeyed({ kind: "match", key: item.key }, answer as Record<string, string>)
            .outcome === "correct"
        );
      }
      return false;
    }
    case "exemplar_compare": {
      const chosen =
        typeof answer === "string"
          ? answer
          : answer && typeof answer === "object" && "chosenId" in answer
            ? String((answer as { chosenId: unknown }).chosenId)
            : "";
      return chosen === item.key;
    }
    case "answer_reason": {
      if (!answer || typeof answer !== "object") return false;
      const a = answer as { answerId?: unknown; reasonId?: unknown };
      if (typeof a.answerId !== "string" || typeof a.reasonId !== "string") return false;
      return (
        verifyAnswerReasonPair(
          JSON.stringify({ answer: a.answerId, reason: a.reasonId }),
          item.answerKey,
          item.reasonKey,
        ).outcome === "correct"
      );
    }
    default:
      return false;
  }
}

function wrapSingleConceptAsTopicFile(
  concept: TopicFileConceptV2,
  meta: {
    readonly slug: string;
    readonly title: string;
    readonly level: string;
    readonly subject: string;
  },
): TopicFileV2 {
  return {
    standard: TOPIC_FILE_STANDARD_V2,
    slug: meta.slug,
    title: meta.title,
    level: meta.level,
    subject: meta.subject,
    syllabusRef: "",
    source: "plan",
    provenance: {
      authorSource: "pipeline",
      modelLabel: "author-v2",
      promptVersion: AUTHOR_PROMPT_VERSION,
      date: new Date().toISOString().slice(0, 10),
    },
    concepts: [{ ...concept, prerequisites: [] }],
  };
}

/**
 * Checks ONE Content Standard v2 concept using the exact shared `validateTopicFileV2` rules
 * from `@gaps/contracts` (same rules as `content:check`), then blind solvers ×2 (skipping
 * unscored kinds) and critic (checking items, explanations, misconceptions, and model block).
 * After drops, re-runs `validateTopicFileV2` to verify role minimums and twins still hold.
 */
export async function checkV2ConceptKit(params: {
  readonly input: AuthorPackInput;
  readonly concept: TopicFileConceptV2;
  readonly subject: string;
  readonly slug: string;
  readonly runner: AuthorPipelineRunner;
  readonly solverRunner?: AuthorPipelineRunner;
  readonly criticRunner?: AuthorPipelineRunner;
  readonly solverTimeoutMs?: number;
  readonly criticTimeoutMs?: number;
}): Promise<V2ConceptCheckOutcome> {
  const dropped: DroppedElementRecord[] = [];
  const solverAudit: ItemSolverAudit[] = [];
  let usage: V2AuthorUsage = { calls: 0, inTok: 0, outTok: 0 };

  const meta = {
    slug: params.slug,
    title: params.input.topicTitle,
    level: String(params.input.gradeBand),
    subject: params.subject,
  };

  // Stage 1: shared Content Standard v2 code checks (exact same validator as pnpm content:check)
  const initialProblems = validateTopicFileV2(wrapSingleConceptAsTopicFile(params.concept, meta));
  const itemProblemIds = new Map<string, string[]>();
  const nonItemProblems: string[] = [];

  for (const p of initialProblems) {
    const itemMatch = /item "([^"]+)"/.exec(p);
    if (itemMatch?.[1]) {
      const id = itemMatch[1];
      const list = itemProblemIds.get(id) ?? [];
      list.push(p);
      itemProblemIds.set(id, list);
    } else {
      nonItemProblems.push(p);
    }
  }

  // Drop items with code-check violations (e.g., buggy answer equals key, hint leaks key)
  let survivingItems: ItemV2[] = [];
  for (const item of params.concept.items) {
    const reasons = itemProblemIds.get(item.id);
    if (reasons && reasons.length > 0) {
      dropped.push({ kind: "item", refId: item.id, stage: "code", reasons });
    } else {
      survivingItems.push(item);
    }
  }

  // Fatal concept-level code problems (e.g. model block mismatch, missing safetyNote, wrong knowledgeType)
  if (nonItemProblems.length > 0) {
    return {
      ok: false,
      concept: null,
      dropped,
      solverAudit,
      criticOutput: null,
      codeProblems: initialProblems,
      usage,
      failureReason: nonItemProblems[0] ?? "v2_code_check_failed",
    };
  }

  // Stage 2: Blind solver ×2 on every scored item (unscored kinds skip solving)
  const solverRunner = params.solverRunner ?? params.runner;
  const solverPassedItems: ItemV2[] = [];
  for (const item of survivingItems) {
    const spec = itemV2ToBlindSolverSpec(item);
    if (!spec) {
      solverPassedItems.push(item);
      continue;
    }

    const solverPrompt = buildBlindSolverPrompt({
      gradeBand: params.input.gradeBand,
      itemId: item.id,
      prompt: item.prompt,
      inputSpec: spec,
    });

    const call1 = await solverRunner.generate({
      purpose: "solve_check",
      system: solverPrompt.system,
      input: solverPrompt.input,
      schema: BlindSolverOutputSchema,
      maxOutputTokens: 300,
      temperature: 0.2,
      timeoutMs: params.solverTimeoutMs ?? 15000,
    });
    usage = addUsage(usage, call1.ok ? call1.usage : undefined);

    const call2 = await solverRunner.generate({
      purpose: "solve_check",
      system: solverPrompt.system,
      input: solverPrompt.input,
      schema: BlindSolverOutputSchema,
      maxOutputTokens: 300,
      temperature: 0.5,
      timeoutMs: params.solverTimeoutMs ?? 15000,
    });
    usage = addUsage(usage, call2.ok ? call2.usage : undefined);

    const c1Matched =
      call1.ok && !call1.value.ambiguous && verifyV2ItemSolverAnswer(item, call1.value.answer);
    const c2Matched =
      call2.ok && !call2.value.ambiguous && verifyV2ItemSolverAnswer(item, call2.value.answer);

    solverAudit.push({
      itemId: item.id,
      call1Ok: call1.ok,
      call1Ambiguous: call1.ok ? call1.value.ambiguous : false,
      call1Matched: c1Matched,
      call1Issue: call1.ok ? call1.value.issue : call1.reason,
      call2Ok: call2.ok,
      call2Ambiguous: call2.ok ? call2.value.ambiguous : false,
      call2Matched: c2Matched,
      call2Issue: call2.ok ? call2.value.issue : call2.reason,
    });

    if (c1Matched && c2Matched) {
      solverPassedItems.push(item);
    } else {
      const reasons: string[] = [];
      if (!call1.ok || !call2.ok) reasons.push("solver_call_failed");
      if ((call1.ok && call1.value.ambiguous) || (call2.ok && call2.value.ambiguous)) {
        reasons.push("solver_ambiguous");
      }
      if (!c1Matched || !c2Matched) reasons.push("solver_disagreed_with_key");
      dropped.push({ kind: "item", refId: item.id, stage: "solver", reasons });
    }
  }
  survivingItems = solverPassedItems;

  // Stage 3: Critic checks items, explanations, misconceptions, and model block
  const criticRunner = params.criticRunner ?? params.runner;
  const conceptForCritic: TopicFileConceptV2 = { ...params.concept, items: survivingItems };
  const criticPrompt = buildCriticPrompt({
    gradeBand: params.input.gradeBand,
    objective: params.input.objective,
    pack: {
      keyIdea: conceptForCritic.keyIdea,
      hook: conceptForCritic.hook.line,
      misconceptions: conceptForCritic.misconceptions.map((m) => ({
        id: m.id,
        title: m.title,
        studentFeedback: m.refutation.actually,
        teacherNote: m.teacherNote ?? m.refutation.because,
        refutation: m.refutation.actually,
        diagnosticItemId: survivingItems[0]?.id ?? "q-probe",
      })),
      explanations: conceptForCritic.explanations.map((e) => ({
        route: e.route,
        body: e.body,
      })),
      items: [],
      patterns: [],
      retrieval: [],
      challenge: [],
      knowledgeType: conceptForCritic.knowledgeType,
      involvesBodyOrTools: conceptForCritic.involvesBodyOrTools,
      model: conceptForCritic.model as unknown as Record<string, unknown>,
    },
  });

  const criticRes = await criticRunner.generate({
    purpose: "critic",
    system: criticPrompt.system,
    input: criticPrompt.input,
    schema: CriticOutputSchema,
    maxOutputTokens: 1200,
    timeoutMs: params.criticTimeoutMs ?? 30000,
  });
  usage = addUsage(usage, criticRes.ok ? criticRes.usage : undefined);

  if (!criticRes.ok) {
    return {
      ok: false,
      concept: null,
      dropped,
      solverAudit,
      criticOutput: null,
      codeProblems: initialProblems,
      usage,
      failureReason: `critic_${criticRes.reason}`,
    };
  }

  const criticOutput = criticRes.value;
  if (!criticOutput.packLevel.pass) {
    return {
      ok: false,
      concept: null,
      dropped,
      solverAudit,
      criticOutput,
      codeProblems: initialProblems,
      usage,
      failureReason: `critic_pack_failed:${criticOutput.packLevel.codes.join(",")}`,
    };
  }

  const failedItemIds = new Set<string>();
  for (const el of criticOutput.elements) {
    if (el.pass) continue;
    if (el.ref.startsWith("model:")) {
      return {
        ok: false,
        concept: null,
        dropped,
        solverAudit,
        criticOutput,
        codeProblems: initialProblems,
        usage,
        failureReason: `critic_model_failed:${el.codes.join(",") || el.ref}`,
      };
    }
    if (el.ref.startsWith("item:")) {
      const id = el.ref.slice("item:".length);
      failedItemIds.add(id);
      dropped.push({
        kind: "item",
        refId: id,
        stage: "critic",
        reasons: el.codes.length > 0 ? el.codes : [el.note || "critic_failed"],
      });
    }
  }

  survivingItems = survivingItems.filter((i) => !failedItemIds.has(i.id));
  const finalConcept: TopicFileConceptV2 = {
    ...params.concept,
    items: survivingItems,
  };

  // Stage 4: Re-run shared validateTopicFileV2 after drops to enforce role minimums & twins
  const postDropProblems = validateTopicFileV2(wrapSingleConceptAsTopicFile(finalConcept, meta));
  if (postDropProblems.length > 0) {
    return {
      ok: false,
      concept: null,
      dropped,
      solverAudit,
      criticOutput,
      codeProblems: postDropProblems,
      usage,
      failureReason: postDropProblems[0] ?? "v2_post_drop_minimums_failed",
    };
  }

  return {
    ok: true,
    concept: finalConcept,
    dropped,
    solverAudit,
    criticOutput,
    codeProblems: [],
    usage,
  };
}

/**
 * Runs split C5 (Call 1: core+model, Call 2: items) + shared v2 checks + blind solvers + critic
 * for ONE concept. Regenerates once if post-drop minimums or checks fail, else rejects (T4).
 */
export async function runV2ConceptAuthorPipeline(params: {
  readonly input: AuthorPackInput;
  readonly subject: string;
  readonly slug: string;
  readonly verifiability: "keyed" | "open";
  readonly prerequisites: readonly string[];
  readonly minutes: 5 | 10 | 15;
  readonly authorRunner: AuthorPipelineRunner;
  readonly solverRunner?: AuthorPipelineRunner;
  readonly criticRunner?: AuthorPipelineRunner;
  readonly timeoutMs?: number;
  readonly solverTimeoutMs?: number;
  readonly criticTimeoutMs?: number;
}): Promise<RunV2ConceptAuthorResult> {
  let totalUsage: V2AuthorUsage = { calls: 0, inTok: 0, outTok: 0 };
  let lastDropped: readonly DroppedElementRecord[] = [];
  let lastSolverAudit: readonly ItemSolverAudit[] = [];
  let lastCriticOutput: CriticOutput | null = null;
  let lastFailureReason = "author_v2_rejected";

  for (const attemptNum of [1, 2] as const) {
    const corePrompt = buildAuthorPackV2CorePrompt(params.input);
    const coreRes = await params.authorRunner.generate({
      purpose: "author",
      system: corePrompt.system,
      input: corePrompt.input,
      schema: V2ConceptCoreOutputSchema,
      maxOutputTokens: AUTHOR_V2_CORE_MAX_OUTPUT_TOKENS,
      timeoutMs: params.timeoutMs ?? 60000,
    });
    totalUsage = addUsage(totalUsage, coreRes.ok ? coreRes.usage : undefined);

    if (!coreRes.ok) {
      lastFailureReason = `author_core_${coreRes.reason}`;
      continue;
    }

    const core = coreRes.value;
    if (params.input.knowledgeType && core.knowledgeType !== params.input.knowledgeType) {
      lastFailureReason = `knowledge_type_mismatch:expected_${params.input.knowledgeType}_got_${core.knowledgeType}`;
      continue;
    }

    const itemsPrompt = buildAuthorPackV2ItemsPrompt(params.input, {
      keyIdea: core.keyIdea,
      knowledgeType: core.knowledgeType,
      misconceptionIds: core.misconceptions.map((m) => m.id),
      modelSummary: `${core.model.type} model block`,
    });
    const itemsRes = await params.authorRunner.generate({
      purpose: "author",
      system: itemsPrompt.system,
      input: itemsPrompt.input,
      schema: V2ConceptItemsOutputSchema,
      maxOutputTokens: AUTHOR_V2_ITEMS_MAX_OUTPUT_TOKENS,
      timeoutMs: params.timeoutMs ?? 60000,
    });
    totalUsage = addUsage(totalUsage, itemsRes.ok ? itemsRes.usage : undefined);

    if (!itemsRes.ok) {
      lastFailureReason = `author_items_${itemsRes.reason}`;
      continue;
    }

    const assembledConcept: TopicFileConceptV2 = {
      key: params.input.conceptKey,
      title: params.input.conceptTitle,
      studentTitle: params.input.studentTitle,
      objective: params.input.objective,
      knowledgeType: core.knowledgeType,
      ...(core.involvesBodyOrTools !== undefined
        ? { involvesBodyOrTools: core.involvesBodyOrTools }
        : {}),
      verifiability: params.verifiability,
      prerequisites: [...params.prerequisites],
      minutes: params.minutes,
      keyIdea: core.keyIdea,
      hook: core.hook,
      explanations: core.explanations,
      misconceptions: core.misconceptions,
      model: core.model,
      items: itemsRes.value.items,
    };

    const checked = await checkV2ConceptKit({
      input: params.input,
      concept: assembledConcept,
      subject: params.subject,
      slug: params.slug,
      runner: params.authorRunner,
      ...(params.solverRunner ? { solverRunner: params.solverRunner } : {}),
      ...(params.criticRunner ? { criticRunner: params.criticRunner } : {}),
      ...(params.solverTimeoutMs !== undefined ? { solverTimeoutMs: params.solverTimeoutMs } : {}),
      ...(params.criticTimeoutMs !== undefined ? { criticTimeoutMs: params.criticTimeoutMs } : {}),
    });
    totalUsage = mergeUsage(totalUsage, checked.usage);
    lastDropped = checked.dropped;
    lastSolverAudit = checked.solverAudit;
    lastCriticOutput = checked.criticOutput;

    if (checked.ok && checked.concept) {
      return {
        status: "ready",
        tier: "T3",
        attempts: attemptNum,
        concept: checked.concept,
        dropped: checked.dropped,
        solverAudit: checked.solverAudit,
        criticOutput: checked.criticOutput,
        usage: totalUsage,
      };
    }
    lastFailureReason = checked.failureReason ?? "v2_check_failed";
  }

  return {
    status: "rejected",
    tier: "T4",
    attempts: 2,
    concept: null,
    dropped: lastDropped,
    solverAudit: lastSolverAudit,
    criticOutput: lastCriticOutput,
    usage: totalUsage,
    failureReason: lastFailureReason,
  };
}

/**
 * Runs C4 (map-2.0) + per-concept split C5/C6/C7 (v2) with zero learner fields (I14).
 * Rejects the topic if fewer than 3 concepts survive. Supports resumability via
 * `existingConceptsByKey` and `onConceptDone`.
 */
export async function runV2TopicAuthorPipeline(params: {
  readonly mapInput: AuthorTopicMapInput;
  readonly slug: string;
  readonly subject: string;
  readonly gradeBand: SnapshotGradeBand;
  readonly locale?: string;
  readonly fallbackCategoryId: string;
  readonly fallbackIcon: string;
  readonly knownCuratedConceptIds: ReadonlySet<string>;
  readonly exploreCategoryIds: ReadonlySet<string>;
  readonly iconIds: ReadonlySet<string>;
  readonly authorRunner: AuthorPipelineRunner;
  readonly solverRunner?: AuthorPipelineRunner;
  readonly criticRunner?: AuthorPipelineRunner;
  readonly existingConceptsByKey?: ReadonlyMap<string, TopicFileConceptV2>;
  readonly onConceptDone?: (concept: TopicFileConceptV2, usage: V2AuthorUsage) => Promise<void>;
  readonly mapTimeoutMs?: number;
  readonly authorTimeoutMs?: number;
}): Promise<RunV2TopicAuthorResult> {
  const promptVersions = {
    map: TOPIC_MAP_PROMPT_VERSION,
    author: AUTHOR_PROMPT_VERSION,
    solver: SOLVER_PROMPT_VERSION,
    critic: CRITIC_PROMPT_VERSION,
  };
  let totalUsage: V2AuthorUsage = { calls: 0, inTok: 0, outTok: 0 };

  const mapPrompt = buildAuthorTopicMapPrompt(params.mapInput);
  const mapRes = await params.authorRunner.generate({
    purpose: "topic_map",
    system: mapPrompt.system,
    input: mapPrompt.input,
    schema: TopicMapOutputSchema,
    maxOutputTokens: 1400,
    timeoutMs: params.mapTimeoutMs ?? 15000,
  });
  totalUsage = addUsage(totalUsage, mapRes.ok ? mapRes.usage : undefined);

  if (!mapRes.ok) {
    return {
      status: "rejected",
      map: null,
      topicFile: null,
      conceptResults: [],
      promptVersions,
      usage: totalUsage,
      failureCode: "map_generation_failed",
      failureReason: mapRes.reason,
    };
  }

  const mapValidation = validateAuthorTopicMap(mapRes.value, {
    exploreCategoryIds: params.exploreCategoryIds,
    iconIds: params.iconIds,
    fallbackCategoryId: params.fallbackCategoryId,
    fallbackIcon: params.fallbackIcon,
    knownCuratedConceptIds: params.knownCuratedConceptIds,
  });

  if (!mapValidation.ok) {
    return {
      status: "rejected",
      map: null,
      topicFile: null,
      conceptResults: [],
      promptVersions,
      usage: totalUsage,
      failureCode: mapValidation.code,
      failureReason: mapValidation.reason,
    };
  }

  const normalizedMap = mapValidation.value;
  const conceptResults: Array<{
    readonly conceptKey: string;
    readonly knowledgeType: KnowledgeType;
    readonly result: RunV2ConceptAuthorResult;
  }> = [];
  const survivingConcepts: TopicFileConceptV2[] = [];

  for (let idx = 0; idx < normalizedMap.concepts.length; idx += 1) {
    const c = normalizedMap.concepts[idx]!;
    const cached = params.existingConceptsByKey?.get(c.key);
    if (cached) {
      survivingConcepts.push(cached);
      conceptResults.push({
        conceptKey: c.key,
        knowledgeType: cached.knowledgeType,
        result: {
          status: "ready",
          tier: "T3",
          attempts: 0,
          concept: cached,
          dropped: [],
          solverAudit: [],
          criticOutput: null,
          usage: { calls: 0, inTok: 0, outTok: 0 },
        },
      });
      continue;
    }

    const packInput: AuthorPackInput = {
      gradeBand: params.gradeBand,
      locale: params.locale ?? "en-IN",
      topicTitle: normalizedMap.topic,
      conceptKey: c.key,
      conceptTitle: c.title,
      studentTitle: c.studentTitle,
      objective: c.objective,
      knowledgeType: c.knowledgeType,
      earlierConcepts: normalizedMap.concepts.slice(0, idx).map((prev) => ({
        key: prev.key,
        title: prev.title,
      })),
    };

    const res = await runV2ConceptAuthorPipeline({
      input: packInput,
      subject: params.subject,
      slug: params.slug,
      verifiability: c.verifiability,
      prerequisites: c.prerequisites,
      minutes: c.minutes,
      authorRunner: params.authorRunner,
      ...(params.solverRunner ? { solverRunner: params.solverRunner } : {}),
      ...(params.criticRunner ? { criticRunner: params.criticRunner } : {}),
      ...(params.authorTimeoutMs !== undefined ? { timeoutMs: params.authorTimeoutMs } : {}),
    });
    totalUsage = mergeUsage(totalUsage, res.usage);
    conceptResults.push({ conceptKey: c.key, knowledgeType: c.knowledgeType, result: res });

    if (res.status === "ready" && res.concept) {
      survivingConcepts.push(res.concept);
      if (params.onConceptDone) {
        await params.onConceptDone(res.concept, res.usage);
      }
    }
  }

  // Founder rule (Part 2): a topic with fewer than 3 surviving concepts is rejected.
  if (survivingConcepts.length < 3) {
    return {
      status: "rejected",
      map: normalizedMap,
      topicFile: null,
      conceptResults,
      promptVersions,
      usage: totalUsage,
      failureCode: "v2_too_few_concepts",
      failureReason: `Only ${survivingConcepts.length} concept(s) survived v2 checks (minimum 3 required).`,
    };
  }

  // Filter prerequisites to surviving concepts or curated ids
  const survivingKeys = new Set(survivingConcepts.map((c) => c.key));
  const cleanedConcepts = survivingConcepts.map((c) => ({
    ...c,
    prerequisites: c.prerequisites.filter(
      (p) => survivingKeys.has(p) || params.knownCuratedConceptIds.has(p),
    ),
  }));

  const topicFile: TopicFileV2 = {
    standard: TOPIC_FILE_STANDARD_V2,
    slug: params.slug,
    title: normalizedMap.topic,
    level: String(params.gradeBand),
    subject: params.subject,
    syllabusRef: "",
    source: "plan",
    icon: normalizedMap.icon,
    provenance: {
      authorSource: "pipeline",
      modelLabel: "author-v2",
      promptVersion: AUTHOR_PROMPT_VERSION,
      date: new Date().toISOString().slice(0, 10),
    },
    concepts: cleanedConcepts,
  };

  const finalProblems = validateTopicFileV2(topicFile);
  if (finalProblems.length > 0) {
    return {
      status: "rejected",
      map: normalizedMap,
      topicFile: null,
      conceptResults,
      promptVersions,
      usage: totalUsage,
      failureCode: "v2_topic_validation_failed",
      failureReason: finalProblems[0] ?? "Final TopicFileV2 validation failed",
    };
  }

  return {
    status: "ready",
    map: normalizedMap,
    topicFile,
    conceptResults,
    promptVersions,
    usage: totalUsage,
  };
}
