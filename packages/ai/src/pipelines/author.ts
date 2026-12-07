import {
  type AuthorPackInput,
  type AuthorTopicMapInput,
  type BlindSolverInput,
  type BlindSolverInputSpec,
  type BlindSolverOutput,
  BlindSolverOutputSchema,
  type CriticOutput,
  CriticOutputSchema,
  type PackAuthorOutput,
  PackAuthorOutputSchema,
  type PackExplanation,
  type PackItem,
  type PackMisconception,
  type PackPattern,
  type SnapshotGradeBand,
  CONTENT_MAX_AVERAGE_SENTENCE_WORDS,
  CONTENT_WORD_LIMITS,
  contentStyleIssues,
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
  PATTERN_SAMPLE_SEED,
  patternInstanceItem,
  patternItem,
  patternProblems,
} from "./pattern-item";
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
  /** kit: the key idea or hook; pattern, retrieval, challenge: content standard v1 pieces. */
  readonly kind:
    "item" | "explanation" | "misconception" | "pattern" | "retrieval" | "challenge" | "kit";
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
  /** The concept kit as it passed (content standard v1), or null when rejected. */
  readonly pack: PackAuthorOutput | null;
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
/** pattern: a number pattern (content standard §6): every instance's answer is computed. */
export type ComputedLaneKind = "quantity" | "choice" | "pattern";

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
export function computedLaneFor(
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

function tierCounts(
  items: readonly { readonly difficulty: 1 | 2 | 3 }[],
): [number, number, number] {
  const c: [number, number, number] = [0, 0, 0];
  for (const it of items) c[it.difficulty - 1] = (c[it.difficulty - 1] ?? 0) + 1;
  return c;
}

function hasMinimumPostDropItems(items: readonly { readonly difficulty: 1 | 2 | 3 }[]): boolean {
  const [d1, d2, d3] = tierCounts(items);
  return items.length >= 6 && d1 >= 2 && d2 >= 2 && d3 >= 2;
}

function hasInitialAuthorItemCounts(items: readonly { readonly difficulty: 1 | 2 | 3 }[]): boolean {
  const [d1, d2, d3] = tierCounts(items);
  return items.length >= 10 && items.length <= 14 && d1 >= 3 && d2 >= 3 && d3 >= 3;
}

/** Content standard v1: retrieval items and challenges, before and after drops. */
const RETRIEVAL_COUNT = { min: 2, max: 3, minAfterDrops: 1 } as const;
const CHALLENGE_COUNT = { min: 1, max: 2, minAfterDrops: 1 } as const;

/** House style (§5) problems in learner-facing texts, as drop reasons. */
function styleReasons(texts: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    for (const issue of contentStyleIssues(t)) out.add(`${issue.code}:${issue.match}`);
  }
  return [...out];
}

function shortTextReasons(text: string, limit: number, prefix: string): string[] {
  const reasons: string[] = [];
  if (countWords(text) > limit) reasons.push(`${prefix}_too_long`);
  if (averageSentenceWords(text) > CONTENT_MAX_AVERAGE_SENTENCE_WORDS) {
    reasons.push(`reading_level_${prefix}`);
  }
  if (hasForbiddenContactOrUrl(text)) reasons.push("forbidden_url_or_pii");
  return reasons;
}

/** The surface form of a question, for the arrangement rule (no two neighbours alike). */
function surfaceForm(item: PackItem): string {
  return item.kind;
}

/**
 * Content standard v1 §4: questions in tier order (warm-up, core, stretch), with no two neighbours
 * of the same surface form where the pack allows it. Deterministic: same pack, same order.
 */
export function arrangeQuestions(items: readonly PackItem[]): string[] {
  const out: string[] = [];
  let prev: string | null = null;
  for (const tier of [1, 2, 3] as const) {
    const remaining = items.filter((it) => it.difficulty === tier);
    while (remaining.length > 0) {
      // The form with the most questions left goes first (so no run is left over at the end),
      // never the previous form while another is left; ties keep the authored order.
      const left = new Map<string, number>();
      for (const it of remaining) left.set(surfaceForm(it), (left.get(surfaceForm(it)) ?? 0) + 1);
      let index = -1;
      for (let i = 0; i < remaining.length; i += 1) {
        const form = surfaceForm(remaining[i]!);
        if (form === prev) continue;
        if (index < 0 || left.get(form)! > left.get(surfaceForm(remaining[index]!))!) index = i;
      }
      if (index < 0) index = 0;
      const [next] = remaining.splice(index, 1);
      out.push(next!.id);
      prev = surfaceForm(next!);
    }
  }
  return out;
}

/** Ids of the question pairs that sit next to each other with the same surface form. */
export function adjacentSameForm(items: readonly PackItem[], order: readonly string[]): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: string[] = [];
  for (let i = 1; i < order.length; i += 1) {
    const a = byId.get(order[i - 1]!);
    const b = byId.get(order[i]!);
    if (a && b && surfaceForm(a) === surfaceForm(b)) out.push(`${a.id}/${b.id}`);
  }
  return out;
}

export interface PackCheckOutcome {
  readonly ok: boolean;
  readonly failureReason?: string;
  readonly dropped: readonly DroppedElementRecord[];
  readonly solverAudit: readonly ItemSolverAudit[];
  readonly criticOutput: CriticOutput | null;
  /** The kit as it passed: dropped elements removed, questions arranged. */
  readonly pack?: PackAuthorOutput;
  readonly computedLane?: Readonly<Record<string, ComputedLaneKind>>;
}

/**
 * The checks every concept kit passes, whoever wrote it (the C5 pipeline below, or
 * `pnpm catalog:import` for a hand- or agent-written topic file):
 * code checks (structure, counts, word limits, reading level, house style, keys, computed keys,
 * pattern validation, the hint leak guard, option uniqueness) → moderation → blind solver ×2 (C6)
 * → critic (C7) → drops → minimums. With `stages: "code"` no model is called at all (the importer's
 * `--checks-later`): the result then says only whether the code checks passed.
 */
export async function checkConceptKit(params: {
  readonly input: AuthorPackInput;
  readonly pack: PackAuthorOutput;
  readonly stages: "code" | "all";
  readonly runner?: AuthorPipelineRunner;
  readonly solverRunner?: AuthorPipelineRunner;
  readonly criticRunner?: AuthorPipelineRunner;
  readonly solverTimeoutMs?: number;
  readonly criticTimeoutMs?: number;
}): Promise<PackCheckOutcome> {
  const raw = params.pack;
  const models = params.stages === "all";
  if (models && !params.runner) throw new Error("checkConceptKit: model checks need a runner");
  const runner = params.runner;
  const solverRunner = params.solverRunner ?? runner;
  const criticRunner = params.criticRunner ?? runner;
  const solverTimeoutMs = params.solverTimeoutMs ?? 15000;
  const criticTimeoutMs = params.criticTimeoutMs ?? 25000;
  const dropped: DroppedElementRecord[] = [];
  const solverAudit: ItemSolverAudit[] = [];
  const fail = (failureReason: string, criticOutput: CriticOutput | null = null) => ({
    ok: false,
    failureReason,
    dropped,
    solverAudit,
    criticOutput,
  });
  const flagged = async (text: string): Promise<boolean> => {
    if (!models || !runner) return false;
    const mod = await runner.moderate(text);
    return !mod.ok || mod.flagged === true;
  };

  // 0. Key idea and hook: one each, so a failure fails the kit.
  const kitReasons = [
    ...shortTextReasons(raw.keyIdea, CONTENT_WORD_LIMITS.keyIdea, "key_idea"),
    ...shortTextReasons(raw.hook, CONTENT_WORD_LIMITS.hook, "hook"),
    ...styleReasons([raw.keyIdea, raw.hook]),
  ];
  if (kitReasons.length === 0 && (await flagged(`${raw.keyIdea} ${raw.hook}`))) {
    kitReasons.push("moderation_flagged");
  }
  if (kitReasons.length > 0) {
    dropped.push({ kind: "kit", refId: "keyIdea+hook", stage: "code", reasons: kitReasons });
    return fail("kit_key_idea_or_hook_failed");
  }

  // 1. Misconceptions
  const validMisconceptionIds = new Set<string>();
  const keptMisconceptions: PackMisconception[] = [];
  for (const mc of raw.misconceptions) {
    const reasons: string[] = [];
    if (validMisconceptionIds.has(mc.id)) reasons.push("duplicate_misconception_id");
    if (
      countWords(mc.studentFeedback) > CONTENT_WORD_LIMITS.misconceptionFeedback ||
      countWords(mc.teacherNote) > CONTENT_WORD_LIMITS.teacherNote ||
      averageSentenceWords(mc.studentFeedback) > CONTENT_MAX_AVERAGE_SENTENCE_WORDS ||
      hasForbiddenContactOrUrl(mc.title) ||
      hasForbiddenContactOrUrl(mc.studentFeedback) ||
      hasForbiddenContactOrUrl(mc.teacherNote)
    ) {
      reasons.push("misconception_code_check_failed");
    }
    reasons.push(...shortTextReasons(mc.refutation, CONTENT_WORD_LIMITS.refutation, "refutation"));
    reasons.push(...styleReasons([mc.title, mc.studentFeedback, mc.refutation, mc.teacherNote]));
    if (
      reasons.length === 0 &&
      (await flagged(`${mc.title} ${mc.studentFeedback} ${mc.refutation} ${mc.teacherNote}`))
    ) {
      reasons.push("moderation_flagged");
    }
    if (reasons.length > 0) {
      dropped.push({
        kind: "misconception",
        refId: mc.id,
        stage: "code",
        reasons: Array.from(new Set(reasons)),
      });
      continue;
    }
    validMisconceptionIds.add(mc.id);
    keptMisconceptions.push(mc);
  }

  // 2. Explanations
  const keptExplanations: PackExplanation[] = [];
  const seenRoutes = new Set<string>();
  for (const exp of raw.explanations) {
    const reasons: string[] = [];
    if (seenRoutes.has(exp.route)) reasons.push("duplicate_route");
    if (countWords(exp.body) > CONTENT_WORD_LIMITS.explanation)
      reasons.push("explanation_too_long");
    if (averageSentenceWords(exp.body) > CONTENT_MAX_AVERAGE_SENTENCE_WORDS) {
      reasons.push("reading_level_explanation");
    }
    if (hasForbiddenContactOrUrl(exp.body)) reasons.push("forbidden_url_or_pii");
    if (exp.route === "picture" && !exp.visual) reasons.push("picture_missing_visual");
    if (exp.route !== "picture" && exp.visual) reasons.push("unexpected_visual");
    if (exp.visual?.type === "flow") {
      const nodeIds = new Set(exp.visual.nodes.map((n) => n.id));
      if (exp.visual.edges.some((e) => !nodeIds.has(e.from) || !nodeIds.has(e.to))) {
        reasons.push("visual_flow_edge_invalid");
      }
    }
    reasons.push(...styleReasons([exp.body]));
    if (reasons.length === 0 && (await flagged(exp.body))) reasons.push("moderation_flagged");
    if (reasons.length > 0) {
      dropped.push({ kind: "explanation", refId: exp.route, stage: "code", reasons });
      continue;
    }
    seenRoutes.add(exp.route);
    keptExplanations.push(exp);
  }

  const questionCount = [...raw.items, ...raw.patterns];
  if (
    keptMisconceptions.length < 2 ||
    keptMisconceptions.length > 5 ||
    keptExplanations.length !== 3 ||
    !hasInitialAuthorItemCounts(questionCount) ||
    raw.retrieval.length < RETRIEVAL_COUNT.min ||
    raw.retrieval.length > RETRIEVAL_COUNT.max ||
    raw.challenge.length < CHALLENGE_COUNT.min ||
    raw.challenge.length > CHALLENGE_COUNT.max
  ) {
    return fail("pack_initial_structure_or_counts_failed");
  }

  // 3. Patterns: the 50-instance check, then every instance through the item rules (the leak
  //    guard among them). The sample instance then stands for the pattern in the model checks.
  const seenIds = new Set<string>();
  const patternById = new Map<string, PackPattern>();
  const patternSamples: PackItem[] = [];
  const sampleById = new Map<string, PackItem>();
  for (const pattern of raw.patterns) {
    const reasons: string[] = [];
    if (seenIds.has(pattern.id)) reasons.push("duplicate_item_id");
    const { problems, instances } = patternProblems(pattern);
    reasons.push(...problems.map((p) => `pattern: ${p}`));
    for (const t of pattern.targets) {
      if (!validMisconceptionIds.has(t)) reasons.push("unknown_target_misconception");
    }
    let sample: PackItem | null = null;
    if (problems.length === 0) {
      for (const instance of instances) {
        const item = patternInstanceItem(pattern, instance);
        if (instance.seed === PATTERN_SAMPLE_SEED) sample = item;
        reasons.push(...checkItemCodeRules(item, [...raw.items, item], validMisconceptionIds));
        reasons.push(...styleReasons(collectItemStrings(item)));
      }
    }
    const unique = Array.from(new Set(reasons));
    if (unique.length === 0 && sample && (await flagged(collectItemStrings(sample).join(" ")))) {
      unique.push("moderation_flagged");
    }
    if (unique.length > 0 || !sample) {
      dropped.push({ kind: "pattern", refId: pattern.id, stage: "code", reasons: unique });
      continue;
    }
    seenIds.add(pattern.id);
    patternById.set(pattern.id, pattern);
    patternSamples.push(sample);
    sampleById.set(pattern.id, sample);
  }

  // 4. Fixed questions, retrieval items and challenges: the per-item rules before any model call.
  const pools = {
    item: [] as PackItem[],
    retrieval: [] as PackItem[],
    challenge: [] as PackItem[],
  };
  const allForSimilarity = [...raw.items, ...raw.retrieval, ...raw.challenge, ...patternSamples];
  for (const [kind, list] of [
    ["item", raw.items],
    ["retrieval", raw.retrieval],
    ["challenge", raw.challenge],
  ] as const) {
    for (const item of list) {
      const reasons: string[] = [];
      if (seenIds.has(item.id)) {
        reasons.push("duplicate_item_id");
      } else {
        reasons.push(...checkItemCodeRules(item, allForSimilarity, validMisconceptionIds));
      }
      for (const t of item.targets) {
        if (!validMisconceptionIds.has(t)) reasons.push("unknown_target_misconception");
      }
      if (kind === "challenge" && item.difficulty !== 3) reasons.push("challenge_not_stretch");
      reasons.push(...styleReasons(collectItemStrings(item)));
      const unique = Array.from(new Set(reasons));
      if (unique.length === 0 && (await flagged(collectItemStrings(item).join(" ")))) {
        unique.push("moderation_flagged");
      }
      if (unique.length > 0) {
        dropped.push({ kind, refId: item.id, stage: "code", reasons: unique });
        continue;
      }
      seenIds.add(item.id);
      pools[kind].push(item);
    }
  }

  const belowMinimum = (questions: readonly PackItem[], retrieval: number, challenge: number) =>
    !hasMinimumPostDropItems(questions) ||
    retrieval < RETRIEVAL_COUNT.minAfterDrops ||
    challenge < CHALLENGE_COUNT.minAfterDrops;

  if (
    belowMinimum([...pools.item, ...patternSamples], pools.retrieval.length, pools.challenge.length)
  ) {
    return fail("pack_below_minimum_after_code_checks");
  }

  if (!models) {
    // --checks-later: the code checks passed; the model checks are still owed.
    const misconceptions = withDiagnostics(
      keptMisconceptions,
      [...pools.item, ...patternSamples, ...pools.retrieval, ...pools.challenge],
      dropped,
    );
    if (misconceptions.length < 2) return fail("pack_below_minimum_after_code_checks");
    return {
      ok: true,
      dropped,
      solverAudit,
      criticOutput: null,
      pack: assembleKit(raw, misconceptions, keptExplanations, pools, [...patternById.values()]),
    };
  }

  // 5. Blind solver ×2 (C6) on every code-passing question with I14 strict zero-learner input
  const solved = new Set<string>();
  const toSolve = [...pools.item, ...patternSamples, ...pools.retrieval, ...pools.challenge];
  const kindOf = (id: string): DroppedElementRecord["kind"] =>
    patternById.has(id)
      ? "pattern"
      : pools.retrieval.some((i) => i.id === id)
        ? "retrieval"
        : pools.challenge.some((i) => i.id === id)
          ? "challenge"
          : "item";
  for (const item of toSolve) {
    const solverInput: BlindSolverInput = {
      gradeBand: params.input.gradeBand,
      itemId: item.id,
      prompt: item.prompt,
      ...(item.visual ? { visual: item.visual } : {}),
      inputSpec: itemToBlindSolverSpec(item),
    };
    const solvePrompt = buildBlindSolverPrompt(solverInput);
    const res1 = await solverRunner!.generate<BlindSolverOutput>({
      purpose: "solve_check",
      system: solvePrompt.system,
      input: solvePrompt.input,
      schema: BlindSolverOutputSchema,
      maxOutputTokens: 300,
      timeoutMs: solverTimeoutMs,
      temperature: 0.1,
    });
    const res2 = await solverRunner!.generate<BlindSolverOutput>({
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
      solved.add(item.id);
      continue;
    }
    const dropReasons: string[] = [];
    if ((res1.ok && res1.value.ambiguous) || (res2.ok && res2.value.ambiguous)) {
      dropReasons.push("solver_flags_ambiguous");
    }
    dropReasons.push("solver_disagrees_or_wrong");
    dropped.push({ kind: kindOf(item.id), refId: item.id, stage: "solver", reasons: dropReasons });
  }
  const afterSolver = {
    item: pools.item.filter((i) => solved.has(i.id)),
    retrieval: pools.retrieval.filter((i) => solved.has(i.id)),
    challenge: pools.challenge.filter((i) => solved.has(i.id)),
  };
  const samplesAfterSolver = patternSamples.filter((i) => solved.has(i.id));
  if (
    belowMinimum(
      [...afterSolver.item, ...samplesAfterSolver],
      afterSolver.retrieval.length,
      afterSolver.challenge.length,
    )
  ) {
    return fail("pack_below_minimum_after_solver");
  }

  // 6. Critic (C7) with I14 strict zero-learner input. Patterns are shown with their sample
  //    question among the items, so every question is judged as a learner would see it.
  const criticPack: PackAuthorOutput = {
    keyIdea: raw.keyIdea,
    hook: raw.hook,
    misconceptions: keptMisconceptions,
    explanations: keptExplanations,
    items: [...afterSolver.item, ...samplesAfterSolver],
    patterns: samplesAfterSolver.map((s) => patternById.get(s.id)!),
    retrieval: afterSolver.retrieval,
    challenge: afterSolver.challenge,
  };
  const criticPrompt = buildCriticPrompt({
    gradeBand: params.input.gradeBand,
    objective: params.input.objective,
    pack: criticPack,
  });
  const criticRes = await criticRunner!.generate<CriticOutput>({
    purpose: "critic",
    system: criticPrompt.system,
    input: criticPrompt.input,
    schema: CriticOutputSchema,
    maxOutputTokens: 2000,
    timeoutMs: criticTimeoutMs,
  });
  if (!criticRes.ok) return fail(`critic_${criticRes.reason}`);
  const criticOut = criticRes.value;
  if (!criticOut.packLevel.pass) {
    return fail(`critic_pack_level_fail:${criticOut.packLevel.codes.join(",")}`, criticOut);
  }
  const failedRefs = new Map<string, readonly string[]>();
  for (const el of criticOut.elements) {
    if (!el.pass) failedRefs.set(el.ref, el.codes.length > 0 ? el.codes : ["CRITIC_REJECTED"]);
  }
  const keep = <T>(
    list: readonly T[],
    ref: (t: T) => string,
    record: (t: T, codes: readonly string[]) => void,
  ) =>
    list.filter((t) => {
      const codes = failedRefs.get(ref(t));
      if (!codes) return true;
      record(t, codes);
      return false;
    });
  const finalExplanations = keep(
    keptExplanations,
    (e) => `explanation:${e.route}`,
    (e, codes) =>
      dropped.push({ kind: "explanation", refId: e.route, stage: "critic", reasons: codes }),
  );
  let finalMisconceptions = keep(
    keptMisconceptions,
    (m) => `misconception:${m.id}`,
    (m, codes) =>
      dropped.push({ kind: "misconception", refId: m.id, stage: "critic", reasons: codes }),
  );
  const finalPools = {
    item: [] as PackItem[],
    retrieval: [] as PackItem[],
    challenge: [] as PackItem[],
  };
  for (const kind of ["item", "retrieval", "challenge"] as const) {
    finalPools[kind] = keep(
      afterSolver[kind],
      (i) => `item:${i.id}`,
      (i, codes) => dropped.push({ kind, refId: i.id, stage: "critic", reasons: codes }),
    );
  }
  const finalSamples = keep(
    samplesAfterSolver,
    (i) => `item:${i.id}`,
    (i, codes) => dropped.push({ kind: "pattern", refId: i.id, stage: "critic", reasons: codes }),
  );

  // 7. Every misconception keeps a diagnostic question that catches it.
  finalMisconceptions = withDiagnostics(
    finalMisconceptions,
    [...finalPools.item, ...finalSamples, ...finalPools.retrieval, ...finalPools.challenge],
    dropped,
  );

  const finalQuestions = [...finalPools.item, ...finalSamples];
  if (
    finalExplanations.length !== 3 ||
    finalMisconceptions.length < 2 ||
    finalMisconceptions.length > 5 ||
    belowMinimum(finalQuestions, finalPools.retrieval.length, finalPools.challenge.length)
  ) {
    return fail("pack_below_minimum_after_critic", criticOut);
  }

  const finalPatterns = finalSamples.map((s) => patternById.get(s.id)!);
  const lanes = computedLaneFor(
    [...finalQuestions, ...finalPools.retrieval, ...finalPools.challenge],
    solverAudit,
  );
  for (const p of finalPatterns) if (lanes[p.id]) lanes[p.id] = "pattern";
  return {
    ok: true,
    dropped,
    solverAudit,
    criticOutput: criticOut,
    pack: assembleKit(raw, finalMisconceptions, finalExplanations, finalPools, finalPatterns),
    computedLane: lanes,
  };
}

/**
 * Every misconception needs a question that catches it (a choice or multi-select option mapped to
 * it): its own diagnostic if that question passed, else another that did (the id is updated);
 * with none, the misconception is dropped.
 */
function withDiagnostics(
  misconceptions: readonly PackMisconception[],
  candidates: readonly PackItem[],
  dropped: DroppedElementRecord[],
): PackMisconception[] {
  const catches = (item: PackItem, mcId: string) =>
    (item.kind === "choice" || item.kind === "multi_select") &&
    Object.values(item.distractorMap).includes(mcId);
  return misconceptions.flatMap((mc) => {
    const own = candidates.find((i) => i.id === mc.diagnosticItemId);
    const id =
      own && catches(own, mc.id) ? own.id : (candidates.find((i) => catches(i, mc.id))?.id ?? null);
    if (id) return [id === mc.diagnosticItemId ? mc : { ...mc, diagnosticItemId: id }];
    dropped.push({
      kind: "misconception",
      refId: mc.id,
      stage: "code",
      reasons: ["no_diagnostic_question"],
    });
    return [];
  });
}

/** The kit after drops, fixed questions and patterns each in arrangement order. */
function assembleKit(
  raw: PackAuthorOutput,
  misconceptions: readonly PackMisconception[],
  explanations: readonly PackExplanation[],
  pools: {
    readonly item: readonly PackItem[];
    readonly retrieval: readonly PackItem[];
    readonly challenge: readonly PackItem[];
  },
  patterns: readonly PackPattern[],
): PackAuthorOutput {
  const samples = patterns.flatMap((p) => {
    const out = patternItem(p, PATTERN_SAMPLE_SEED);
    return out.ok ? [out.item] : [];
  });
  const order = arrangeQuestions([...pools.item, ...samples]);
  const rank = new Map(order.map((id, i) => [id, i]));
  const byRank = <T extends { readonly id: string }>(list: readonly T[]) =>
    [...list].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return {
    keyIdea: raw.keyIdea,
    hook: raw.hook,
    misconceptions: [...misconceptions],
    explanations: [...explanations],
    items: byRank(pools.item),
    patterns: byRank(patterns),
    retrieval: [...pools.retrieval],
    challenge: [...pools.challenge],
    sequence: order,
  };
}

/**
 * Runs the §A12 pack authoring + checking pipeline for ONE concept:
 * pack author (C5) → checkConceptKit (code checks, blind solver ×2 (C6), critic (C7), drops) →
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
  const traces: PackAttemptTrace[] = [];

  for (const attemptNum of [1, 2] as const) {
    const authorPrompt = buildAuthorPackPrompt(params.input);
    const authorRes = await params.authorRunner.generate({
      purpose: "author",
      system: authorPrompt.system,
      input: authorPrompt.input,
      schema: PackAuthorOutputSchema,
      maxOutputTokens: 6000,
      timeoutMs: params.timeoutMs ?? 60000,
    });

    if (!authorRes.ok) {
      traces.push({
        attemptNumber: attemptNum,
        ok: false,
        failureReason: `author_${authorRes.reason}`,
        dropped: [],
        solverAudit: [],
        criticOutput: null,
      });
      continue;
    }

    const checked = await checkConceptKit({
      input: params.input,
      pack: authorRes.value,
      stages: "all",
      runner: params.authorRunner,
      ...(params.solverRunner ? { solverRunner: params.solverRunner } : {}),
      ...(params.criticRunner ? { criticRunner: params.criticRunner } : {}),
      ...(params.solverTimeoutMs !== undefined ? { solverTimeoutMs: params.solverTimeoutMs } : {}),
      ...(params.criticTimeoutMs !== undefined ? { criticTimeoutMs: params.criticTimeoutMs } : {}),
    });
    traces.push({
      attemptNumber: attemptNum,
      ok: checked.ok,
      ...(checked.failureReason ? { failureReason: checked.failureReason } : {}),
      dropped: checked.dropped,
      solverAudit: checked.solverAudit,
      criticOutput: checked.criticOutput,
    });
    if (!checked.ok || !checked.pack) continue;

    return {
      status: "ready",
      tier: "T3",
      attempts: attemptNum,
      pack: checked.pack,
      criticOutput: checked.criticOutput,
      solverAudit: checked.solverAudit,
      traces,
      computedLane: checked.computedLane ?? {},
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
