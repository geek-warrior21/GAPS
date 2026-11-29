import { type LearnerLevelInput, courseOwnConcepts, entryConcept } from "./policy/l1";
import type { BeliefStatus, ConceptId, ConceptNode } from "./types";

export const DEFAULT_DIAGNOSTIC_MAX_ITEMS = 5;

export interface DiagnosticItemResult {
  readonly conceptId: ConceptId;
  readonly correct: boolean;
  readonly misconceptionId?: string;
}

export interface DiagnosticState {
  readonly level: LearnerLevelInput;
  readonly currentConceptId: ConceptId | null;
  readonly itemSeq: number;
  readonly maxItems: number;
  readonly history: readonly DiagnosticItemResult[];
  readonly testedConceptIds: readonly ConceptId[];
  readonly gaps: readonly ConceptId[];
  readonly strengths: readonly ConceptId[];
  readonly done: boolean;
  readonly recommendedStartConceptId: ConceptId | null;
}

export interface CreateDiagnosticOptions {
  readonly level?: LearnerLevelInput;
  readonly grade?: number;
  readonly maxItems?: number;
  readonly existingBeliefs?: Partial<Record<ConceptId, BeliefStatus>>;
  readonly concepts: readonly ConceptNode[];
}

function minByTopo(a: ConceptId | null, b: ConceptId, own: readonly ConceptNode[]): ConceptId {
  if (a === null) return b;
  const nodeA = own.find((c) => c.id === a);
  const nodeB = own.find((c) => c.id === b);
  if (!nodeA || !nodeB) return b;
  return nodeA.topoOrder <= nodeB.topoOrder ? a : b;
}

function maxByTopo(a: ConceptId | null, b: ConceptId, own: readonly ConceptNode[]): ConceptId {
  if (a === null) return b;
  const nodeA = own.find((c) => c.id === a);
  const nodeB = own.find((c) => c.id === b);
  if (!nodeA || !nodeB) return b;
  return nodeA.topoOrder >= nodeB.topoOrder ? a : b;
}

/**
 * Initializes a diagnostic assessment tailored to learner level and prior knowledge
 * over a course's non-bridge concept graph.
 */
export function createDiagnostic(options: CreateDiagnosticOptions): DiagnosticState {
  const {
    level,
    grade,
    maxItems = DEFAULT_DIAGNOSTIC_MAX_ITEMS,
    existingBeliefs = {},
    concepts,
  } = options;
  const resolvedLevel = level ?? grade ?? null;
  const own = courseOwnConcepts(concepts);

  let startId: ConceptId | null = entryConcept(own, resolvedLevel);
  if (startId) {
    const startStatus = existingBeliefs[startId];
    if (startStatus === "demonstrated" || startStatus === "retained") {
      const unassessed = own.find((c) => {
        const s = existingBeliefs[c.id];
        return !s || s === "not_assessed";
      });
      if (unassessed) {
        startId = unassessed.id;
      }
    }
  }

  return {
    level: resolvedLevel,
    currentConceptId: startId,
    itemSeq: 1,
    maxItems,
    history: [],
    testedConceptIds: [],
    gaps: [],
    strengths: [],
    done: startId === null,
    recommendedStartConceptId: null,
  };
}

/**
 * Advance diagnostic state by evaluating a student response over the course's graph.
 */
export function stepDiagnostic(
  state: DiagnosticState,
  result: { correct: boolean; misconceptionId?: string },
  concepts: readonly ConceptNode[],
): DiagnosticState {
  if (state.done || state.currentConceptId === null) {
    return state;
  }

  const own = courseOwnConcepts(concepts);
  const ownIds = new Set(own.map((c) => c.id));
  const currentIdx = own.findIndex((c) => c.id === state.currentConceptId);
  const current = currentIdx >= 0 ? own[currentIdx] : undefined;
  if (!current) {
    return {
      ...state,
      currentConceptId: null,
      done: true,
      recommendedStartConceptId: entryConcept(own, state.level),
    };
  }

  const correct = result.correct;
  const itemResult: DiagnosticItemResult = {
    conceptId: current.id,
    correct,
    ...(result.misconceptionId ? { misconceptionId: result.misconceptionId } : {}),
  };

  const history = [...state.history, itemResult];
  const testedConceptIds = [...state.testedConceptIds, current.id];
  const testedSet = new Set<ConceptId>(testedConceptIds);

  const gaps = correct ? state.gaps : [...state.gaps, current.id];
  const strengths = correct ? [...state.strengths, current.id] : state.strengths;

  let nextConceptId: ConceptId | null = null;
  if (correct) {
    const dependent = own.find((c) => c.prerequisites.includes(current.id) && !testedSet.has(c.id));
    if (dependent) {
      nextConceptId = dependent.id;
    } else {
      const skipTwo = own[currentIdx + 2];
      if (skipTwo && !testedSet.has(skipTwo.id)) {
        nextConceptId = skipTwo.id;
      } else {
        const forward = own.find((c) => c.topoOrder > current.topoOrder && !testedSet.has(c.id));
        if (forward) {
          nextConceptId = forward.id;
        }
      }
    }
  } else {
    const untestedPrereq = current.prerequisites.find(
      (pid) => ownIds.has(pid) && !testedSet.has(pid),
    );
    if (untestedPrereq !== undefined) {
      nextConceptId = untestedPrereq;
    } else {
      const earlier = own
        .filter((c) => c.topoOrder < current.topoOrder && !testedSet.has(c.id))
        .sort((a, b) => b.topoOrder - a.topoOrder);
      if (earlier.length > 0) {
        nextConceptId = earlier[0]!.id;
      }
    }
  }

  const isDone = testedConceptIds.length >= state.maxItems || nextConceptId === null;

  let recommendedStartConceptId: ConceptId | null = null;
  if (isDone) {
    if (gaps.length > 0) {
      recommendedStartConceptId = gaps.reduce<ConceptId>(
        (lowest, curr) => minByTopo(lowest, curr, own),
        gaps[0]!,
      );
    } else if (strengths.length > 0) {
      const highestHit = strengths.reduce<ConceptId>(
        (highest, curr) => maxByTopo(highest, curr, own),
        strengths[0]!,
      );
      const hitIdx = own.findIndex((c) => c.id === highestHit);
      const next = hitIdx >= 0 ? own[hitIdx + 1] : undefined;
      recommendedStartConceptId = next?.id ?? highestHit;
    } else {
      recommendedStartConceptId = entryConcept(own, state.level);
    }
  }

  return {
    level: state.level,
    currentConceptId: isDone ? null : nextConceptId,
    itemSeq: state.itemSeq + 1,
    maxItems: state.maxItems,
    history,
    testedConceptIds,
    gaps,
    strengths,
    done: isDone,
    recommendedStartConceptId,
  };
}

/**
 * Projects initial concept belief statuses from diagnostic results over a course graph.
 */
export function projectDiagnosticBeliefs(
  state: DiagnosticState,
  concepts: readonly ConceptNode[],
): Record<ConceptId, { status: BeliefStatus; reliability: "missing" | "supported" }> {
  const result: Record<ConceptId, { status: BeliefStatus; reliability: "missing" | "supported" }> =
    {};
  const gapSet = new Set(state.gaps);
  const strengthSet = new Set(state.strengths);

  for (const c of courseOwnConcepts(concepts)) {
    if (gapSet.has(c.id)) {
      result[c.id] = { status: "needs_support", reliability: "supported" };
    } else if (strengthSet.has(c.id)) {
      result[c.id] = { status: "developing", reliability: "supported" };
    } else {
      result[c.id] = { status: "not_assessed", reliability: "missing" };
    }
  }

  return result;
}
