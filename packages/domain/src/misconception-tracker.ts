import type { ConceptId, MisconceptionId } from "./types";
import {
  MISCONCEPTION_CATALOG,
  matchMisconception,
  valuesEqual,
  type MisconceptionMap,
  type MisconceptionValue,
} from "./misconceptions";

export type MisconceptionConfidence = "unclassified" | "low" | "medium" | "high";

export interface MisconceptionDetectionResult {
  readonly primaryMisconceptionId: MisconceptionId | null;
  readonly candidates: readonly MisconceptionId[];
  readonly confidence: MisconceptionConfidence;
  readonly evidenceCount: number;
  readonly isRecurring: boolean;
  readonly explanationHint?: string;
}

export interface AttemptMisconceptionEvidence {
  readonly outcome: "correct" | "incorrect" | "unparseable" | "not_simplified";
  readonly misconceptionId?: MisconceptionId;
}

export type HeuristicMatcher = (
  conceptId: ConceptId,
  rawAnswer: string,
  parsedCandidate?: MisconceptionValue,
) => readonly MisconceptionId[];

/**
 * Generic deterministic heuristic helper using optional domain-injected rules.
 * Concept-specific heuristics live in @gaps/content rather than packages/domain.
 */
export function detectHeuristicMisconceptions(
  conceptId: ConceptId,
  rawAnswer: string,
  parsedCandidate?: MisconceptionValue,
  heuristicMatcher?: HeuristicMatcher,
): MisconceptionId[] {
  if (!heuristicMatcher) {
    return [];
  }
  return [...heuristicMatcher(conceptId, rawAnswer, parsedCandidate)];
}

/**
 * Detects misconception candidates and calculates confidence based on current attempt
 * and past attempts on this concept.
 * Invariant: Does not treat a single incorrect answer as definitive proof (confidence = "low").
 */
export function detectMisconception(
  conceptId: ConceptId,
  candidateValue: MisconceptionValue,
  correctValue: MisconceptionValue,
  misconceptionMap?: MisconceptionMap,
  history: readonly AttemptMisconceptionEvidence[] = [],
  rawAnswer = "",
  heuristicMatcher?: HeuristicMatcher,
): MisconceptionDetectionResult {
  // Never attribute a misconception to a correct answer (R1).
  if (valuesEqual(candidateValue, correctValue)) {
    return {
      primaryMisconceptionId: null,
      candidates: [],
      confidence: "unclassified",
      evidenceCount: 0,
      isRecurring: false,
    };
  }

  const candidates: MisconceptionId[] = [];

  // 1. Template-mapped matching
  const directMatch = matchMisconception(candidateValue, correctValue, misconceptionMap);
  if (directMatch) {
    candidates.push(directMatch);
  }

  // 2. Caller-provided content heuristics when template map did not yield a match
  if (candidates.length === 0) {
    const heuristicMatches = detectHeuristicMisconceptions(
      conceptId,
      rawAnswer,
      candidateValue,
      heuristicMatcher,
    );
    for (const hId of heuristicMatches) {
      if (!candidates.includes(hId)) {
        candidates.push(hId);
      }
    }
  }

  if (candidates.length === 0) {
    return {
      primaryMisconceptionId: null,
      candidates: [],
      confidence: "unclassified",
      evidenceCount: 0,
      isRecurring: false,
    };
  }

  const primary = candidates[0]!;

  // 3. Evidence count from past attempts on this concept
  const pastMatches = history.filter(
    (a) => a.outcome === "incorrect" && a.misconceptionId === primary,
  ).length;

  const totalEvidence = pastMatches + 1;

  const confidence: MisconceptionConfidence =
    totalEvidence >= 3 ? "high" : totalEvidence >= 2 ? "medium" : "low";

  const isRecurring = totalEvidence >= 2;

  const meta = MISCONCEPTION_CATALOG[primary];
  const explanationHint = meta ? `Pattern observed: ${meta.pattern}` : undefined;

  return {
    primaryMisconceptionId: primary,
    candidates,
    confidence,
    evidenceCount: totalEvidence,
    isRecurring,
    explanationHint,
  };
}

/**
 * Reconciles active misconceptions for a concept belief state.
 * - If an independent attempt is correct, clears active misconceptions.
 * - If misconception is confirmed with recurring evidence (medium/high), marks as active.
 */
export function reconcileActiveMisconceptions(
  currentActiveIds: readonly MisconceptionId[],
  detection: MisconceptionDetectionResult,
  wasCorrect: boolean,
  isIndependent: boolean,
): readonly MisconceptionId[] {
  if (wasCorrect && isIndependent) {
    return [];
  }

  if (!detection.primaryMisconceptionId) {
    return currentActiveIds;
  }

  if (detection.isRecurring || currentActiveIds.includes(detection.primaryMisconceptionId)) {
    if (!currentActiveIds.includes(detection.primaryMisconceptionId)) {
      return [...currentActiveIds, detection.primaryMisconceptionId];
    }
  }

  return currentActiveIds;
}
