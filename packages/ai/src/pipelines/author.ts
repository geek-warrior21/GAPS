import {
  type AuthorPackInput,
  type AuthorTopicMapInput,
  type BlindSolverInput,
  type BlindSolverInputSpec,
  type BlindSolverOutput,
  BlindSolverOutputSchema,
  type CriticInput,
  type CriticOutput,
  CriticOutputSchema,
  type PackAuthorOutput,
  PackAuthorOutputSchema,
  type PackExplanation,
  type PackItem,
  type PackMisconception,
  type SnapshotGradeBand,
} from "@gaps/contracts";
import {
  cmp,
  eq,
  evaluateArithmeticExpression,
  normalizeClozeToken,
  parseAnswer,
  type Rational,
  verifyKeyed,
  verifyQuantity,
} from "@gaps/domain";
import { countWords } from "../guards";
import { buildAuthorPackPrompt } from "../prompts/author";
import { buildCriticPrompt } from "../prompts/critic";
import { buildBlindSolverPrompt } from "../prompts/solve-check";
import {
  buildAuthorTopicMapPrompt,
  type NormalizedTopicMap,
  TopicMapOutputSchema,
  validateAuthorTopicMap,
} from "../prompts/topic-map";
import type { GenerateRequest, GenerateResult, ModerationResult } from "../types";

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_RE = /(?:\+?91[\s-]?)?[6-9]\d{9}\b|\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/;
const URL_RE = /\bhttps?:\/\/[^\s]+|\bwww\.[^\s]+/i;
const FORBIDDEN_OPTION_TEXT_RE = /\b(?:all|none)\s+of\s+the\s+above\b/i;

export interface AuthorPipelineRunner {
  generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
  moderate(text: string): Promise<ModerationResult>;
}

export interface DroppedElementRecord {
  readonly kind: "item" | "explanation" | "misconception";
  readonly refId: string;
  readonly stage: "code" | "solver" | "critic";
  readonly reasons: readonly string[];
}

export interface ItemSolverAudit {
  readonly itemId: string;
  readonly call1Ok: boolean;
  readonly call1Ambiguous: boolean;
  readonly call1Matched: boolean;
  readonly call1Issue?: string | null;
  readonly call2Ok: boolean;
  readonly call2Ambiguous: boolean;
  readonly call2Matched: boolean;
  readonly call2Issue?: string | null;
}

export interface PackAttemptTrace {
  readonly attemptNumber: 1 | 2;
  readonly ok: boolean;
  readonly failureReason?: string;
  readonly dropped: readonly DroppedElementRecord[];
  readonly solverAudit: readonly ItemSolverAudit[];
  readonly criticOutput: CriticOutput | null;
}

export interface RunPackAuthorPipelineResult {
  readonly status: "ready" | "rejected";
  readonly tier: "T3" | "T4";
  readonly attempts: number;
  readonly pack: {
    readonly misconceptions: readonly PackMisconception[];
    readonly explanations: readonly PackExplanation[];
    readonly items: readonly PackItem[];
  } | null;
  readonly criticOutput: CriticOutput | null;
  readonly solverAudit: readonly ItemSolverAudit[];
  readonly traces: readonly PackAttemptTrace[];
  readonly failureReason?: string;
  /**
   * Final items that entered the computed lane (§A20.14): the computed key equals the author's
   * key, both blind solvers agreed, and every check passed. Item id → lane case.
   */
  readonly computedLane?: Readonly<Record<string, ComputedLaneKind>>;
}

export interface RunAuthorTopicPipelineResult {
  readonly status: "ready" | "rejected";
  readonly map: NormalizedTopicMap | null;
  readonly conceptPacks: readonly {
    readonly conceptKey: string;
    readonly result: RunPackAuthorPipelineResult;
  }[];
  readonly failureReason?: string;
  readonly failureCode?: string;
}

function hasForbiddenContactOrUrl(text: string): boolean {
  return URL_RE.test(text) || EMAIL_RE.test(text) || PHONE_RE.test(text);
}

function splitSentences(text: string): string[] {
  return text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Computes mean sentence word length; caps at 14 words per §A12 reading-level rule. */
export function averageSentenceWords(text: string): number {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return 0;
  const totalWords = sentences.reduce((acc, s) => acc + countWords(s), 0);
  return totalWords / sentences.length;
}

function tokenizeForJaccard(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
  return new Set(tokens);
}

/** Token Jaccard similarity in [0, 1]; must be < 0.8 between worked examples and items (§A12). */
export function tokenJaccard(a: string, b: string): number {
  const setA = tokenizeForJaccard(a);
  const setB = tokenizeForJaccard(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function parseExactRationalString(raw: string): Rational | null {
  const cleaned = raw.trim().replace(/^\+/, "");
  const parsed = parseAnswer(cleaned);
  if (!parsed) return null;
  if (
    parsed.kind === "integer" ||
    parsed.kind === "fraction" ||
    parsed.kind === "mixed" ||
    parsed.kind === "decimal"
  ) {
    const val = parsed.value;
    if (typeof val === "object" && !Array.isArray(val) && "n" in val && "d" in val) {
      return val;
    }
  }
  return null;
}

/**
 * Computed lane for a choice item (§A20.14, E1.2). A choice item with an expression must have
 * numeric options only, exactly one of which equals the expression's exact value, and that
 * option must be the author's key. Anything else is a mismatch: the item is dropped and logged.
 */
function choiceExpressionIssue(item: Extract<PackItem, { kind: "choice" }>): string | null {
  if (item.expression === undefined) return null;
  const values = item.options.map((o) => parseExactRationalString(o.label));
  if (values.some((v) => v === null)) return "choice_expression_non_numeric_options";
  const target = evaluateArithmeticExpression(item.expression);
  if (!target) return "choice_expression_mismatch";
  const matching = item.options.filter((_, i) => eq(values[i]!, target));
  if (matching.length !== 1 || matching[0]!.id !== item.key) return "choice_expression_mismatch";
  return null;
}

/** Which computed-lane case an item is, or null (§A20.14, E1.2); apply only to items that passed every check. */
export type ComputedLaneKind = "quantity" | "choice";

export function computedLaneKind(item: PackItem): ComputedLaneKind | null {
  if (item.kind === "quantity") {
    if (item.expression === undefined) return null;
    const key = parseExactRationalString(item.value);
    const computed = evaluateArithmeticExpression(item.expression);
    return key && computed && eq(key, computed) ? "quantity" : null;
  }
  if (item.kind === "choice") {
    return item.expression !== undefined && choiceExpressionIssue(item) === null ? "choice" : null;
  }
  return null;
}

/** Final items in the computed lane: a computed case whose two blind solves both matched the key. */
function computedLaneFor(
  items: readonly PackItem[],
  audit: readonly ItemSolverAudit[],
): Record<string, ComputedLaneKind> {
  const bothAgreed = new Set(
    audit.filter((a) => a.call1Matched && a.call2Matched).map((a) => a.itemId),
  );
  const out: Record<string, ComputedLaneKind> = {};
  for (const item of items) {
    const lane = computedLaneKind(item);
    if (lane && bothAgreed.has(item.id)) out[item.id] = lane;
  }
  return out;
}

function collectItemStrings(item: PackItem): string[] {
  const texts = [
    item.prompt,
    ...item.hints,
    item.workedExample.prompt,
    ...item.workedExample.steps,
    item.workedExample.result,
  ];
  if (item.kind === "choice" || item.kind === "multi_select" || item.kind === "order") {
    texts.push(...item.options.map((o) => o.label));
  } else if (item.kind === "match") {
    texts.push(...item.leftItems.map((l) => l.label), ...item.rightOptions.map((r) => r.label));
  } else if (item.kind === "cloze") {
    texts.push(item.before, item.after, ...(item.wordBank ?? []), ...item.blanks.flat());
  } else if (item.kind === "quantity") {
    texts.push(item.value, ...item.acceptedUnits);
  }
  return texts;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWholeToken(haystack: string, needle: string): boolean {
  const cleanNeedle = needle.trim().toLowerCase();
  if (!cleanNeedle) return false;
  const normHaystack = haystack.toLowerCase();
  const escaped = escapeRegex(cleanNeedle);
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, "i");
  return re.test(normHaystack);
}

function extractChoiceKeyLabels(item: PackItem): string[] {
  if (item.kind === "choice") {
    const opt = item.options.find((o) => o.id === item.key);
    return opt ? [opt.label] : [];
  }
  if (item.kind === "multi_select") {
    const keySet = new Set(item.key);
    return item.options.filter((o) => keySet.has(o.id)).map((o) => o.label);
  }
  return [];
}

function checkKeyLeakInText(text: string, item: PackItem, target: "stem" | "hint"): boolean {
  const lower = text.toLowerCase();
  if (/\b(?:the\s+)?(?:correct\s+)?answer\s+is\b/i.test(lower)) {
    return true;
  }
  if (item.kind === "choice") {
    const keyLabel = extractChoiceKeyLabels(item)[0];
    if (keyLabel) {
      const cleanLabel = keyLabel.trim();
      const distractorLabels = item.options
        .filter((o) => o.id !== item.key)
        .map((o) => o.label.trim().toLowerCase());
      const distAppears = distractorLabels.some(
        (d) => d.length >= 2 && containsWholeToken(lower, d),
      );
      if (target === "hint" && cleanLabel.length >= 3 && containsWholeToken(lower, cleanLabel)) {
        return true;
      }
      if (
        target === "stem" &&
        cleanLabel.length >= 3 &&
        containsWholeToken(lower, cleanLabel) &&
        !distAppears
      ) {
        return true;
      }
      if (
        target === "hint" &&
        new RegExp(`\\b(?:choose|pick|select)\\s+${escapeRegex(item.key)}\\b`, "i").test(lower)
      ) {
        return true;
      }
    }
  } else if (item.kind === "multi_select") {
    const keyLabels = extractChoiceKeyLabels(item);
    if (
      target === "hint" &&
      keyLabels.some((lbl) => lbl.trim().length >= 3 && containsWholeToken(lower, lbl))
    ) {
      return true;
    }
  } else if (item.kind === "cloze") {
    for (const acceptedList of item.blanks) {
      for (const variant of acceptedList) {
        if (variant.trim().length >= 2 && containsWholeToken(lower, variant)) {
          return true;
        }
      }
    }
  } else if (item.kind === "quantity") {
    for (const unit of item.acceptedUnits) {
      const comboSpaced = `${item.value.trim()} ${unit.trim()}`.toLowerCase();
      const comboTight = `${item.value.trim()}${unit.trim()}`.toLowerCase();
      if (lower.includes(comboSpaced) || lower.includes(comboTight)) {
        return true;
      }
    }
    if (
      target === "hint" &&
      new RegExp(`(?:=|equals|value\\s+is)\\s*${escapeRegex(item.value.trim())}\\b`, "i").test(
        lower,
      )
    ) {
      return true;
    }
  }
  return false;
}

function checkItemCodeRules(
  item: PackItem,
  allItems: readonly PackItem[],
  validMisconceptionIds: ReadonlySet<string>,
): string[] {
  const issues: string[] = [];

  if (countWords(item.prompt) > 50) {
    issues.push("prompt_too_long");
  }
  if (averageSentenceWords(item.prompt) > 14) {
    issues.push("reading_level_prompt");
  }
  if (item.hints.length !== 3) {
    issues.push("hints_count_invalid");
  }
  for (const h of item.hints) {
    if (countWords(h) > 40 || averageSentenceWords(h) > 14) {
      issues.push("hint_length_or_reading_level");
    }
  }

  const allStrings = collectItemStrings(item);
  if (allStrings.some((s) => hasForbiddenContactOrUrl(s))) {
    issues.push("forbidden_url_or_pii");
  }
  if (allStrings.some((s) => FORBIDDEN_OPTION_TEXT_RE.test(s))) {
    issues.push("forbidden_all_or_none_above");
  }

  // Visual validation (§A12: visual data parses and internal references resolve)
  if (item.visual && item.visual.type === "flow") {
    const nodeIds = new Set(item.visual.nodes.map((n) => n.id));
    for (const edge of item.visual.edges) {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
        issues.push("visual_flow_edge_invalid");
      }
    }
  }

  // Worked example sibling similarity check (token Jaccard < 0.8 against every item)
  if (allItems.some((other) => tokenJaccard(other.prompt, item.workedExample.prompt) >= 0.8)) {
    issues.push("worked_example_too_similar");
  }

  // Stem & hint answer leak checks
  const stemText =
    item.kind === "cloze" ? `${item.prompt} ${item.before} ${item.after}` : item.prompt;
  if (checkKeyLeakInText(stemText, item, "stem")) {
    issues.push("answer_in_stem");
  }
  if (item.hints.some((h) => checkKeyLeakInText(h, item, "hint"))) {
    issues.push("hint_gives_answer");
  }

  // Kind-specific structural & distractor checks
  if (item.kind === "choice" || item.kind === "multi_select" || item.kind === "order") {
    if (item.options.length < 3 || item.options.length > 5) {
      issues.push("options_count_invalid");
    }
    const optIds = new Set<string>();
    const normLabels = new Set<string>();
    for (const opt of item.options) {
      if (optIds.has(opt.id)) issues.push("duplicate_option_id");
      optIds.add(opt.id);
      const norm = normalizeClozeToken(opt.label);
      if (!norm || normLabels.has(norm)) {
        issues.push("duplicate_or_empty_option_label");
      }
      normLabels.add(norm);
    }

    if (item.kind === "choice") {
      if (!optIds.has(item.key)) {
        issues.push("choice_key_not_in_options");
      }
      const expressionIssue = choiceExpressionIssue(item);
      if (expressionIssue) issues.push(expressionIssue);
      for (const opt of item.options) {
        if (opt.id === item.key) continue;
        const mapped = item.distractorMap[opt.id];
        if (!mapped || (mapped !== "careless" && !validMisconceptionIds.has(mapped))) {
          issues.push("missing_or_invalid_distractor_map");
        }
      }
    } else if (item.kind === "multi_select") {
      const keySet = new Set(item.key);
      if (keySet.size === 0 || keySet.size >= item.options.length) {
        issues.push("multi_select_key_size_invalid");
      }
      for (const k of keySet) {
        if (!optIds.has(k)) issues.push("multi_select_key_not_in_options");
      }
      for (const opt of item.options) {
        if (keySet.has(opt.id)) continue;
        const mapped = item.distractorMap[opt.id];
        if (!mapped || (mapped !== "careless" && !validMisconceptionIds.has(mapped))) {
          issues.push("missing_or_invalid_distractor_map");
        }
      }
    } else {
      const keySet = new Set(item.key);
      if (
        item.key.length !== item.options.length ||
        keySet.size !== item.options.length ||
        item.key.some((k) => !optIds.has(k))
      ) {
        issues.push("order_key_invalid_permutation");
      }
    }
  } else if (item.kind === "match") {
    const leftIds = new Set(item.leftItems.map((l) => l.id));
    const rightIds = new Set(item.rightOptions.map((r) => r.id));
    if (leftIds.size !== item.leftItems.length || rightIds.size !== item.rightOptions.length) {
      issues.push("match_duplicate_ids");
    }
    const leftLabels = new Set(item.leftItems.map((l) => normalizeClozeToken(l.label)));
    const rightLabels = new Set(item.rightOptions.map((r) => normalizeClozeToken(r.label)));
    if (
      leftLabels.size !== item.leftItems.length ||
      rightLabels.size !== item.rightOptions.length
    ) {
      issues.push("match_duplicate_labels");
    }
    for (const lid of leftIds) {
      const target = item.key[lid];
      if (!target || !rightIds.has(target)) {
        issues.push("match_key_invalid");
      }
    }
  } else if (item.kind === "cloze") {
    if (!item.before.trim() && !item.after.trim()) {
      issues.push("cloze_missing_sentence");
    }
    if (item.blanks.length === 0) {
      issues.push("cloze_missing_blanks");
    }
  } else if (item.kind === "quantity") {
    const keyRational = parseExactRationalString(item.value);
    if (!keyRational) {
      issues.push("quantity_invalid_rational");
    } else {
      if (item.interval) {
        const minR = parseExactRationalString(item.interval.min);
        const maxR = parseExactRationalString(item.interval.max);
        if (!minR || !maxR || cmp(keyRational, minR) < 0 || cmp(keyRational, maxR) > 0) {
          issues.push("quantity_interval_invalid");
        }
      }
      if (item.expression !== undefined) {
        const evalResult = evaluateArithmeticExpression(item.expression);
        if (!evalResult || !eq(evalResult, keyRational)) {
          issues.push("quantity_expression_mismatch");
        }
      }
    }
  }

  return Array.from(new Set(issues));
}

export function itemToBlindSolverSpec(item: PackItem): BlindSolverInputSpec {
  switch (item.kind) {
    case "choice":
    case "multi_select":
    case "order":
      return { kind: item.kind, options: item.options };
    case "match":
      return {
        kind: "match",
        leftItems: item.leftItems,
        rightOptions: item.rightOptions,
      };
    case "cloze":
      return {
        kind: "cloze",
        before: item.before,
        after: item.after,
        ...(item.wordBank ? { wordBank: item.wordBank } : {}),
        blankCount: item.blanks.length,
      };
    case "quantity":
      return {
        kind: "quantity",
        acceptedUnits: item.acceptedUnits,
      };
  }
}

export function verifyPackItemAnswer(item: PackItem, rawAnswer: unknown): boolean {
  if (item.kind === "quantity") {
    if (
      typeof rawAnswer !== "string" &&
      (!rawAnswer ||
        typeof rawAnswer !== "object" ||
        !("value" in rawAnswer) ||
        !("unit" in rawAnswer))
    ) {
      return false;
    }
    const coerced =
      typeof rawAnswer === "string"
        ? rawAnswer
        : {
            value: String((rawAnswer as { value: unknown }).value ?? ""),
            unit: String((rawAnswer as { unit: unknown }).unit ?? ""),
          };
    const res = verifyQuantity(
      {
        kind: "quantity",
        value: item.value,
        acceptedUnits: item.acceptedUnits,
        ...(item.interval ? { interval: item.interval } : {}),
      },
      coerced,
    );
    return res.outcome === "correct";
  }

  if (item.kind === "choice") {
    return (
      verifyKeyed({ kind: "choice", key: item.key, distractorMap: item.distractorMap }, rawAnswer)
        .outcome === "correct"
    );
  }
  if (item.kind === "multi_select") {
    return (
      verifyKeyed(
        { kind: "multi_select", key: item.key, distractorMap: item.distractorMap },
        rawAnswer,
      ).outcome === "correct"
    );
  }
  if (item.kind === "order") {
    return verifyKeyed({ kind: "order", key: item.key }, rawAnswer).outcome === "correct";
  }
  if (item.kind === "match") {
    return verifyKeyed({ kind: "match", key: item.key }, rawAnswer).outcome === "correct";
  }
  return verifyKeyed({ kind: "cloze", blanks: item.blanks }, rawAnswer).outcome === "correct";
}

function hasMinimumPostDropItems(items: readonly PackItem[]): boolean {
  if (items.length < 6) return false;
  let d1 = 0;
  let d2 = 0;
  let d3 = 0;
  for (const it of items) {
    if (it.difficulty === 1) d1++;
    else if (it.difficulty === 2) d2++;
    else d3++;
  }
  return d1 >= 2 && d2 >= 2 && d3 >= 2;
}

function hasInitialAuthorItemCounts(items: readonly PackItem[]): boolean {
  if (items.length < 10 || items.length > 14) return false;
  let d1 = 0;
  let d2 = 0;
  let d3 = 0;
  for (const it of items) {
    if (it.difficulty === 1) d1++;
    else if (it.difficulty === 2) d2++;
    else d3++;
  }
  return d1 >= 3 && d2 >= 3 && d3 >= 3;
}

/**
 * Runs the §A12 pack authoring + checking pipeline for ONE concept:
 * pack author (C5) → code checks → blind solver ×2 (C6) → critic (C7) → drops →
 * minimums met? store as T3 : regenerate once : reject (T4).
 */
export async function runPackAuthorPipeline(params: {
  readonly input: AuthorPackInput;
  readonly authorRunner: AuthorPipelineRunner;
  readonly solverRunner?: AuthorPipelineRunner;
  readonly criticRunner?: AuthorPipelineRunner;
  readonly timeoutMs?: number;
  readonly solverTimeoutMs?: number;
  readonly criticTimeoutMs?: number;
}): Promise<RunPackAuthorPipelineResult> {
  const solverRunner = params.solverRunner ?? params.authorRunner;
  const criticRunner = params.criticRunner ?? params.authorRunner;
  const timeoutMs = params.timeoutMs ?? 60000;
  const solverTimeoutMs = params.solverTimeoutMs ?? 15000;
  const criticTimeoutMs = params.criticTimeoutMs ?? 25000;

  const traces: PackAttemptTrace[] = [];

  for (const attemptNum of [1, 2] as const) {
    const dropped: DroppedElementRecord[] = [];
    const solverAudit: ItemSolverAudit[] = [];

    const authorPrompt = buildAuthorPackPrompt(params.input);
    const authorRes = await params.authorRunner.generate({
      purpose: "author",
      system: authorPrompt.system,
      input: authorPrompt.input,
      schema: PackAuthorOutputSchema,
      maxOutputTokens: 4000,
      timeoutMs,
    });

    if (!authorRes.ok) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: `author_${authorRes.reason}`,
        dropped,
        solverAudit,
        criticOutput: null,
      });
      continue;
    }

    const rawPack: PackAuthorOutput = authorRes.value;

    // 1. Misconception count & field code checks
    const validMisconceptionIds = new Set<string>();
    const keptMisconceptions: PackMisconception[] = [];
    for (const mc of rawPack.misconceptions) {
      if (
        validMisconceptionIds.has(mc.id) ||
        countWords(mc.studentFeedback) > 40 ||
        countWords(mc.teacherNote) > 25 ||
        averageSentenceWords(mc.studentFeedback) > 14 ||
        hasForbiddenContactOrUrl(mc.title) ||
        hasForbiddenContactOrUrl(mc.studentFeedback) ||
        hasForbiddenContactOrUrl(mc.teacherNote)
      ) {
        dropped.push({
          kind: "misconception",
          refId: mc.id,
          stage: "code",
          reasons: ["misconception_code_check_failed"],
        });
        continue;
      }
      const mod = await params.authorRunner.moderate(
        `${mc.title} ${mc.studentFeedback} ${mc.teacherNote}`,
      );
      if (!mod.ok || mod.flagged) {
        dropped.push({
          kind: "misconception",
          refId: mc.id,
          stage: "code",
          reasons: ["moderation_flagged"],
        });
        continue;
      }
      validMisconceptionIds.add(mc.id);
      keptMisconceptions.push(mc);
    }

    // 2. Explanation code checks
    const keptExplanations: PackExplanation[] = [];
    const seenRoutes = new Set<string>();
    for (const exp of rawPack.explanations) {
      const reasons: string[] = [];
      if (seenRoutes.has(exp.route)) reasons.push("duplicate_route");
      if (countWords(exp.body) > 90) reasons.push("explanation_too_long");
      if (averageSentenceWords(exp.body) > 14) reasons.push("reading_level_explanation");
      if (hasForbiddenContactOrUrl(exp.body)) reasons.push("forbidden_url_or_pii");
      if (exp.route === "picture" && !exp.visual) reasons.push("picture_missing_visual");
      if (exp.route !== "picture" && exp.visual) reasons.push("unexpected_visual");
      if (exp.visual?.type === "flow") {
        const nodeIds = new Set(exp.visual.nodes.map((n) => n.id));
        if (exp.visual.edges.some((e) => !nodeIds.has(e.from) || !nodeIds.has(e.to))) {
          reasons.push("visual_flow_edge_invalid");
        }
      }
      if (reasons.length === 0) {
        const mod = await params.authorRunner.moderate(exp.body);
        if (!mod.ok || mod.flagged) reasons.push("moderation_flagged");
      }
      if (reasons.length > 0) {
        dropped.push({
          kind: "explanation",
          refId: exp.route,
          stage: "code",
          reasons,
        });
        continue;
      }
      seenRoutes.add(exp.route);
      keptExplanations.push(exp);
    }

    if (
      keptMisconceptions.length < 2 ||
      keptMisconceptions.length > 5 ||
      keptExplanations.length !== 3 ||
      !hasInitialAuthorItemCounts(rawPack.items)
    ) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: "pack_initial_structure_or_counts_failed",
        dropped,
        solverAudit,
        criticOutput: null,
      });
      continue;
    }

    // 3. Per-item deterministic code checks (drops failures BEFORE any solver/critic call!)
    const seenItemIds = new Set<string>();
    const codePassedItems: PackItem[] = [];
    for (const item of rawPack.items) {
      const reasons: string[] = [];
      if (seenItemIds.has(item.id)) {
        reasons.push("duplicate_item_id");
      } else {
        reasons.push(...checkItemCodeRules(item, rawPack.items, validMisconceptionIds));
      }
      if (reasons.length === 0) {
        const mod = await params.authorRunner.moderate(collectItemStrings(item).join(" "));
        if (!mod.ok || mod.flagged) reasons.push("moderation_flagged");
      }
      if (reasons.length > 0) {
        dropped.push({
          kind: "item",
          refId: item.id,
          stage: "code",
          reasons,
        });
        continue;
      }
      seenItemIds.add(item.id);
      codePassedItems.push(item);
    }

    if (!hasMinimumPostDropItems(codePassedItems)) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: "pack_below_minimum_after_code_checks",
        dropped,
        solverAudit,
        criticOutput: null,
      });
      continue;
    }

    // 4. Blind solver ×2 (C6) on each code-passing item with I14 strict zero-learner input
    const solverPassedItems: PackItem[] = [];
    for (const item of codePassedItems) {
      const solverInput: BlindSolverInput = {
        gradeBand: params.input.gradeBand,
        itemId: item.id,
        prompt: item.prompt,
        ...(item.visual ? { visual: item.visual } : {}),
        inputSpec: itemToBlindSolverSpec(item),
      };
      const solvePrompt = buildBlindSolverPrompt(solverInput);

      const res1 = await solverRunner.generate<BlindSolverOutput>({
        purpose: "solve_check",
        system: solvePrompt.system,
        input: solvePrompt.input,
        schema: BlindSolverOutputSchema,
        maxOutputTokens: 300,
        timeoutMs: solverTimeoutMs,
        temperature: 0.1,
      });
      const res2 = await solverRunner.generate<BlindSolverOutput>({
        purpose: "solve_check",
        system: solvePrompt.system,
        input: solvePrompt.input,
        schema: BlindSolverOutputSchema,
        maxOutputTokens: 300,
        timeoutMs: solverTimeoutMs,
        temperature: 0.5,
      });

      const call1Matched =
        res1.ok && !res1.value.ambiguous && verifyPackItemAnswer(item, res1.value.answer);
      const call2Matched =
        res2.ok && !res2.value.ambiguous && verifyPackItemAnswer(item, res2.value.answer);

      solverAudit.push({
        itemId: item.id,
        call1Ok: res1.ok,
        call1Ambiguous: res1.ok ? res1.value.ambiguous : true,
        call1Matched,
        call1Issue: res1.ok ? res1.value.issue : res1.reason,
        call2Ok: res2.ok,
        call2Ambiguous: res2.ok ? res2.value.ambiguous : true,
        call2Matched,
        call2Issue: res2.ok ? res2.value.issue : res2.reason,
      });

      if (call1Matched && call2Matched) {
        solverPassedItems.push(item);
      } else {
        const dropReasons: string[] = [];
        if ((res1.ok && res1.value.ambiguous) || (res2.ok && res2.value.ambiguous)) {
          dropReasons.push("solver_flags_ambiguous");
        }
        if (!call1Matched || !call2Matched) {
          dropReasons.push("solver_disagrees_or_wrong");
        }
        dropped.push({
          kind: "item",
          refId: item.id,
          stage: "solver",
          reasons: Array.from(new Set(dropReasons)),
        });
      }
    }

    if (!hasMinimumPostDropItems(solverPassedItems)) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: "pack_below_minimum_after_solver",
        dropped,
        solverAudit,
        criticOutput: null,
      });
      continue;
    }

    // 5. Critic (C7) with I14 strict zero-learner input
    const criticPack: PackAuthorOutput = {
      misconceptions: keptMisconceptions,
      explanations: keptExplanations,
      items: solverPassedItems,
    };
    const criticInput: CriticInput = {
      gradeBand: params.input.gradeBand,
      objective: params.input.objective,
      pack: criticPack,
    };
    const criticPrompt = buildCriticPrompt(criticInput);
    const criticRes = await criticRunner.generate<CriticOutput>({
      purpose: "critic",
      system: criticPrompt.system,
      input: criticPrompt.input,
      schema: CriticOutputSchema,
      maxOutputTokens: 2000,
      timeoutMs: criticTimeoutMs,
    });

    if (!criticRes.ok) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: `critic_${criticRes.reason}`,
        dropped,
        solverAudit,
        criticOutput: null,
      });
      continue;
    }

    const criticOut = criticRes.value;
    if (!criticOut.packLevel.pass) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: `critic_pack_level_fail:${criticOut.packLevel.codes.join(",")}`,
        dropped,
        solverAudit,
        criticOutput: criticOut,
      });
      continue;
    }

    const failedRefs = new Map<string, readonly string[]>();
    for (const el of criticOut.elements) {
      if (!el.pass) {
        failedRefs.set(el.ref, el.codes.length > 0 ? el.codes : ["CRITIC_REJECTED"]);
      }
    }

    const finalExplanations = keptExplanations.filter((exp) => {
      const codes = failedRefs.get(`explanation:${exp.route}`);
      if (codes) {
        dropped.push({
          kind: "explanation",
          refId: exp.route,
          stage: "critic",
          reasons: codes,
        });
        return false;
      }
      return true;
    });

    const finalMisconceptions = keptMisconceptions.filter((mc) => {
      const codes = failedRefs.get(`misconception:${mc.id}`);
      if (codes) {
        dropped.push({
          kind: "misconception",
          refId: mc.id,
          stage: "critic",
          reasons: codes,
        });
        return false;
      }
      return true;
    });

    const finalItems = solverPassedItems.filter((item) => {
      const codes = failedRefs.get(`item:${item.id}`);
      if (codes) {
        dropped.push({
          kind: "item",
          refId: item.id,
          stage: "critic",
          reasons: codes,
        });
        return false;
      }
      return true;
    });

    const minimumsMet =
      finalExplanations.length === 3 &&
      finalMisconceptions.length >= 2 &&
      finalMisconceptions.length <= 5 &&
      hasMinimumPostDropItems(finalItems);

    if (!minimumsMet) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: "pack_below_minimum_after_critic",
        dropped,
        solverAudit,
        criticOutput: criticOut,
      });
      continue;
    }

    traces.push({
      attemptNumber: attemptNum,
      ok: true,
      dropped,
      solverAudit,
      criticOutput: criticOut,
    });

    return {
      status: "ready",
      tier: "T3",
      attempts: attemptNum,
      pack: {
        misconceptions: finalMisconceptions,
        explanations: finalExplanations,
        items: finalItems,
      },
      criticOutput: criticOut,
      solverAudit,
      traces,
      computedLane: computedLaneFor(finalItems, solverAudit),
    };
  }

  return {
    status: "rejected",
    tier: "T4",
    attempts: traces.length,
    pack: null,
    criticOutput: traces[traces.length - 1]?.criticOutput ?? null,
    solverAudit: traces[traces.length - 1]?.solverAudit ?? [],
    traces,
    failureReason: traces[traces.length - 1]?.failureReason ?? "author_rejected",
  };
}

/**
 * Runs topic map (C4) + per-concept pack authoring (§A12) using strictly zero-learner-data inputs (I14).
 */
export async function runAuthorTopicPipeline(params: {
  readonly mapInput: AuthorTopicMapInput;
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
  readonly mapTimeoutMs?: number;
  readonly authorTimeoutMs?: number;
}): Promise<RunAuthorTopicPipelineResult> {
  const mapPrompt = buildAuthorTopicMapPrompt(params.mapInput);
  const mapRes = await params.authorRunner.generate({
    purpose: "topic_map",
    system: mapPrompt.system,
    input: mapPrompt.input,
    schema: TopicMapOutputSchema,
    maxOutputTokens: 1400,
    timeoutMs: params.mapTimeoutMs ?? 15000,
  });

  if (!mapRes.ok) {
    return {
      status: "rejected",
      map: null,
      conceptPacks: [],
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
      conceptPacks: [],
      failureCode: mapValidation.code,
      failureReason: mapValidation.reason,
    };
  }

  const normalizedMap = mapValidation.value;
  const conceptPacks: Array<{
    readonly conceptKey: string;
    readonly result: RunPackAuthorPipelineResult;
  }> = [];

  for (let idx = 0; idx < normalizedMap.concepts.length; idx++) {
    const concept = normalizedMap.concepts[idx]!;
    const packInput: AuthorPackInput = {
      gradeBand: params.gradeBand,
      locale: params.locale ?? "en-IN",
      topicTitle: normalizedMap.topic,
      conceptKey: concept.key,
      conceptTitle: concept.title,
      studentTitle: concept.studentTitle,
      objective: concept.objective,
      earlierConcepts: normalizedMap.concepts.slice(0, idx).map((prev) => ({
        key: prev.key,
        title: prev.title,
      })),
    };

    const result = await runPackAuthorPipeline({
      input: packInput,
      authorRunner: params.authorRunner,
      solverRunner: params.solverRunner,
      criticRunner: params.criticRunner,
      timeoutMs: params.authorTimeoutMs,
    });
    conceptPacks.push({ conceptKey: concept.key, result });
  }

  const readyCount = conceptPacks.filter((p) => p.result.status === "ready").length;
  if (readyCount === 0) {
    return {
      status: "rejected",
      map: normalizedMap,
      conceptPacks,
      failureCode: conceptPacks[0]?.result.failureReason ?? "all_packs_rejected",
      failureReason: "No concept pack passed §A12 verification",
    };
  }

  return {
    status: "ready",
    map: normalizedMap,
    conceptPacks,
  };
}
