import { type LearnerLevelInput, courseOwnConcepts, entryConcept } from "./policy/l1";
import type { ConceptId, ConceptNode } from "./types";

export const QUICK_CHECK_MAX_ITEMS = 5;
export const QUICK_CHECK_DIFFICULTY = 2 as const;

export interface QuickCheckState {
  readonly level: LearnerLevelInput;
  readonly currentConceptId: ConceptId | null;
  readonly tested: readonly ConceptId[];
  readonly lowestMiss: ConceptId | null;
  readonly highestHit: ConceptId | null;
  readonly done: boolean;
  readonly startConceptId: ConceptId | null;
}

export function createQuickCheck(
  level: LearnerLevelInput,
  concepts: readonly ConceptNode[],
): QuickCheckState {
  return {
    level: level ?? null,
    currentConceptId: entryConcept(concepts, level),
    tested: [],
    lowestMiss: null,
    highestHit: null,
    done: false,
    startConceptId: null,
  };
}

function findOwnNode(id: ConceptId | null, own: readonly ConceptNode[]): ConceptNode | null {
  if (id === null) return null;
  return own.find((c) => c.id === id) ?? null;
}

function minByTopo(a: ConceptId | null, b: ConceptId, own: readonly ConceptNode[]): ConceptId {
  if (a === null) return b;
  const nodeA = findOwnNode(a, own);
  const nodeB = findOwnNode(b, own);
  if (!nodeA || !nodeB) return b;
  return nodeA.topoOrder <= nodeB.topoOrder ? a : b;
}

function maxByTopo(a: ConceptId | null, b: ConceptId, own: readonly ConceptNode[]): ConceptId {
  if (a === null) return b;
  const nodeA = findOwnNode(a, own);
  const nodeB = findOwnNode(b, own);
  if (!nodeA || !nodeB) return b;
  return nodeA.topoOrder >= nodeB.topoOrder ? a : b;
}

function nextAfter(conceptId: ConceptId | null, own: readonly ConceptNode[]): ConceptId | null {
  if (conceptId === null) return null;
  const idx = own.findIndex((c) => c.id === conceptId);
  if (idx < 0) return null;
  return own[idx + 1]?.id ?? conceptId;
}

/**
 * Advance Quick Check state by one answered item per SPEC §19.5 scoped to one course graph.
 * Max 5 items, difficulty 2, independent attempts; never selects bridge concepts from other courses.
 */
export function stepQuickCheck(
  state: QuickCheckState,
  correct: boolean,
  concepts: readonly ConceptNode[],
): QuickCheckState {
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
      startConceptId: entryConcept(own, state.level),
    };
  }

  const tested = [...state.tested, current.id];
  const testedSet = new Set<ConceptId>(tested);

  const highestHit = correct ? maxByTopo(state.highestHit, current.id, own) : state.highestHit;
  const lowestMiss = correct ? state.lowestMiss : minByTopo(state.lowestMiss, current.id, own);

  let nextConceptId: ConceptId | null = null;
  if (correct) {
    const candidate = own[currentIdx + 2];
    if (candidate && !testedSet.has(candidate.id)) {
      nextConceptId = candidate.id;
    }
  } else {
    const untestedPrereq = current.prerequisites.find(
      (pid) => ownIds.has(pid) && !testedSet.has(pid),
    );
    if (untestedPrereq !== undefined) {
      nextConceptId = untestedPrereq;
    }
  }

  const done = tested.length >= QUICK_CHECK_MAX_ITEMS || nextConceptId === null;
  const startConceptId = done
    ? (lowestMiss ?? nextAfter(highestHit, own) ?? entryConcept(own, state.level))
    : null;

  return {
    level: state.level,
    currentConceptId: done ? null : nextConceptId,
    tested,
    lowestMiss,
    highestHit,
    done,
    startConceptId,
  };
}

/** Run Quick Check to completion against a deterministic outcome predicate for a course graph. */
export function runQuickCheck(
  level: LearnerLevelInput,
  isCorrect: (conceptId: ConceptId) => boolean,
  concepts: readonly ConceptNode[],
): QuickCheckState {
  let state = createQuickCheck(level, concepts);
  while (!state.done && state.currentConceptId !== null) {
    state = stepQuickCheck(state, isCorrect(state.currentConceptId), concepts);
  }
  return state;
}
