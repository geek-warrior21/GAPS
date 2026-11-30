import type { ItemViewDto, RichTextDto, SessionMode, StepDto } from "@gaps/contracts";
import { CONCEPTS_BY_ID, MISCONCEPTIONS, shouldRequireSimplestForm } from "@gaps/content";
import { type Belief, type ConceptId, parseAnswer } from "@gaps/domain";
import type { StatusType } from "@/components/ui/StatusIcon";

export type HelpRouteKey = "picture" | "everyday" | "steps";

export interface AnotherWayOption {
  readonly route: HelpRouteKey | "rephrase";
  readonly label: string;
}

export interface ProgressDotsState {
  readonly total: number;
  readonly activeIndex: number;
}

export interface ParsedFractionDisplay {
  readonly whole?: string;
  readonly n: string;
  readonly d: string;
}

/**
 * Checks whether the current raw answer parses validly according to the item's
 * AnswerSpec grammar so the Check button stays disabled until input parses cleanly.
 */
export function isAnswerParseable(input: ItemViewDto["input"], rawValue: string): boolean {
  const trimmed = rawValue.trim();
  if (!trimmed) return false;

  if (input.kind === "choice") {
    return Boolean(input.choices?.some((opt) => opt.id === trimmed));
  }

  if (input.kind === "comparison") {
    return trimmed === "<" || trimmed === "=" || trimmed === ">";
  }

  const parsed = parseAnswer(
    trimmed,
    input.choices ? { choiceIds: input.choices.map((opt) => opt.id) } : undefined,
  );
  if (!parsed) return false;

  switch (input.kind) {
    case "number":
      return parsed.kind === "integer";
    case "decimal":
      return parsed.kind === "decimal" || parsed.kind === "integer";
    case "fraction":
      return parsed.kind === "fraction" || parsed.kind === "integer" || parsed.kind === "mixed";
    case "mixed":
      return parsed.kind === "mixed" || parsed.kind === "fraction" || parsed.kind === "integer";
    case "order":
      return parsed.kind === "order";
    default:
      return false;
  }
}

/**
 * Extracts concatenated plain prompt text cleanly for hint/format derivation.
 */
export function flattenRichText(segments: RichTextDto): string {
  return segments
    .map((seg) => {
      if (seg.t === "text" || seg.t === "math") return seg.v;
      if (seg.t === "frac") return `${seg.n}/${seg.d}`;
      if (seg.t === "mixed") return `${seg.w} ${seg.n}/${seg.d}`;
      return " ";
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses fraction or mixed-number raw strings for clean stacked Frac display
 * in feedback rows ("Your answer").
 */
export function parseFractionDisplayParts(rawValue: string): ParsedFractionDisplay | null {
  const trimmed = rawValue.trim();
  const mixed = /^(-?\d+)\s+(\d+)\/(\d+)$/.exec(trimmed);
  if (mixed) {
    return { whole: mixed[1] ?? "", n: mixed[2] ?? "", d: mixed[3] ?? "" };
  }
  const frac = /^(-?\d+)\/(\d+)$/.exec(trimmed);
  if (frac) {
    return { n: frac[1] ?? "", d: frac[2] ?? "" };
  }
  return null;
}

export function getMisconceptionFeedback(misconceptionId?: string | null): string | null {
  if (!misconceptionId) return null;
  const entry = MISCONCEPTIONS.find((m) => m.id === misconceptionId);
  return entry?.studentFeedback ?? null;
}

/**
 * Strips redundant leading "Not yet!" when the feedback card heading already reads
 * "Not yet. Here's a hint." so body prose stays natural without repetition.
 */
export function normalizeNotYetBodyText(rawText: string): string {
  return rawText.replace(/^not yet!?\s*/i, "").trim();
}

/**
 * Concise 15px format instruction shown under the question visual inside the card.
 */
export function getFormatHint(item: ItemViewDto): string {
  const promptLower = flattenRichText(item.prompt).toLowerCase();

  switch (item.input.kind) {
    case "fraction": {
      if (promptLower.includes("improper")) {
        return "Write your answer as an improper fraction.";
      }
      if (promptLower.includes("simplest")) {
        return "Write your answer in simplest form.";
      }
      if (!shouldRequireSimplestForm(item.conceptId)) {
        return "Write your answer as a fraction.";
      }
      return "Write your answer in simplest form.";
    }
    case "mixed":
      return "Write your answer as a mixed number.";
    case "number":
      return "Write your answer as a whole number.";
    case "decimal":
      return "Write your answer as a decimal.";
    case "comparison":
      return "Tap <, =, or > to compare.";
    case "choice":
      return "Choose the best answer.";
    case "multi_select":
      return "Select every option that applies.";
    case "order":
      return "Arrange from smallest to largest.";
    case "match":
      return "Match each item on the left to its pair.";
    case "cloze":
      return "Fill in the missing blank.";
    case "quantity":
      return "Enter the number and choose the matching unit.";
  }
}

export function getConceptStudentTitle(conceptId?: string | null): string {
  if (!conceptId) return "Practice";
  return CONCEPTS_BY_ID[conceptId as ConceptId]?.studentTitle ?? conceptId;
}

export function getSessionModeSubtitle(mode: SessionMode): string | null {
  switch (mode) {
    case "quest":
      return "Quest session";
    case "boss":
      return "Boss battle";
    case "quick_check":
      return "Quick check";
    case "diagnostic":
      return "Diagnostic session";
    case "review":
      return "Review";
    case "explore":
      return "Explore";
    case "learn":
    case "solve_followup":
    case "lesson":
      return null;
  }
}

/**
 * Computes clean dot count and active dot index without inflating on retries.
 */
export function getProgressDots(
  mode: SessionMode,
  seenItemCount: number,
  stepSeq: number,
): ProgressDotsState {
  const defaultTotal = mode === "boss" ? 8 : 5;
  const effectiveIndex = Math.max(
    0,
    seenItemCount > 0 ? seenItemCount - 1 : Math.max(0, stepSeq - 1),
  );
  const total = Math.max(defaultTotal, effectiveIndex + 1);
  return {
    total,
    activeIndex: Math.min(effectiveIndex, total - 1),
  };
}

/**
 * Returns alternative explanation routes shown inside "Another way".
 * Only appends "Say it differently" when AI rephrase is permitted for this learner/session.
 */
export function getAnotherWayOptions(opts?: { allowAiRephrase?: boolean }): AnotherWayOption[] {
  const base: AnotherWayOption[] = [
    { route: "picture", label: "Picture" },
    { route: "everyday", label: "Everyday example" },
    { route: "steps", label: "Step by step" },
  ];
  if (opts?.allowAiRephrase) {
    base.push({ route: "rephrase", label: "Say it differently" });
  }
  return base;
}

/**
 * Extracts initial orderable string tokens for `order` inputs if absent from `choices`.
 */
export function getInitialOrderTokens(item: ItemViewDto): string[] {
  if (item.input.choices && item.input.choices.length > 0) {
    return item.input.choices.map((c) => flattenRichText(c.label) || c.id);
  }
  const fromPrompt = item.prompt
    .filter((seg): seg is Extract<RichTextDto[number], { t: "frac" }> => seg.t === "frac")
    .map((seg) => `${seg.n}/${seg.d}`);
  return fromPrompt;
}

export function extractItemFromStep(step: StepDto | null | undefined): ItemViewDto | null {
  if (!step) return null;
  if (step.kind === "item" || step.kind === "feedback_then_retry" || step.kind === "clarify") {
    return step.item;
  }
  if (step.kind === "screen") {
    const itemComp = step.screen.components.find((comp) => comp.c === "item.card");
    const content = itemComp?.content as { item?: ItemViewDto } | undefined;
    if (content?.item) {
      return content.item;
    }
  }
  return null;
}

export function extractScreenComponents(step: StepDto | null | undefined) {
  return step?.kind === "screen" ? step.screen.components : [];
}

export function isSummaryStep(step: StepDto | null | undefined): boolean {
  if (!step) return false;
  if (step.kind === "summary") return true;
  return step.kind === "screen" && step.screen.components.some((comp) => comp.c === "summary.card");
}

export function isItemStep(step: StepDto): boolean {
  return extractItemFromStep(step) !== null;
}

/**
 * Determines solely from authoritative server belief change whether a skill
 * just reached demonstrated or retained.
 */
export function didBeliefLightUp(
  previousStatus: StatusType,
  nextBelief?: Pick<Belief, "status"> | null,
): "demonstrated" | "retained" | null {
  if (!nextBelief) return null;
  if (
    nextBelief.status === "demonstrated" &&
    previousStatus !== "demonstrated" &&
    previousStatus !== "retained"
  ) {
    return "demonstrated";
  }
  if (nextBelief.status === "retained" && previousStatus !== "retained") {
    return "retained";
  }
  return null;
}

/**
 * Formats Sparks breakdown strictly from the authoritative sparksAwarded total.
 */
export function formatLitUpSparksBreakdown(
  sparksAwarded: number,
  targetStatus: "demonstrated" | "retained",
): string {
  if (sparksAwarded <= 0) {
    return "Skill milestone reached";
  }
  if (targetStatus === "demonstrated") {
    if (sparksAwarded === 22) return "2 for a right answer, 20 for a new skill";
    if (sparksAwarded === 40) return "10 for a right answer, 30 for a new skill";
    if (sparksAwarded === 20) return "20 for a new skill";
    if (sparksAwarded === 30) return "30 for a new skill";
  }
  if (targetStatus === "retained") {
    if (sparksAwarded === 52) return "2 for a right answer, 50 for locking it in";
    if (sparksAwarded === 60) return "10 for a right answer, 50 for locking it in";
    if (sparksAwarded === 50) return "50 for locking a skill in";
  }
  return `${sparksAwarded} Sparks earned for this step`;
}

/**
 * Ensures Session Summary never displays scores out of a total ("X/Y") or time spent.
 */
export function formatSummaryEncouragement(note?: string | null): string {
  if (!note) return "Every question builds stronger understanding.";
  if (/\d+\s*\/\s*\d+/.test(note) || /score|minute|min|sec|timer/i.test(note)) {
    return "You put in steady practice today.";
  }
  return note;
}

export function getHintButtonLabel(hintRungUsed: number): string {
  if (hintRungUsed === 0) return "Show me a hint (1 of 3)";
  if (hintRungUsed === 1) return "Show me a hint (2 of 3)";
  if (hintRungUsed === 2) return "Show me a hint (3 of 3)";
  return "Show me an example";
}

export interface BossSessionMeta {
  readonly chapterId: string;
  readonly name: string;
}

const BOSS_NAMES_BY_CHAPTER: Readonly<Record<string, string>> = {
  A: "The Equal Splitter",
  B: "The Cross Multiplier",
  C: "The Real-World Riddle",
};

export function getBossMetaForConcept(conceptId?: string | null): BossSessionMeta {
  const chapterId =
    (conceptId ? CONCEPTS_BY_ID[conceptId as ConceptId]?.chapterId : undefined) ?? "A";
  return {
    chapterId,
    name: BOSS_NAMES_BY_CHAPTER[chapterId] ?? `Chapter ${chapterId} Boss`,
  };
}
