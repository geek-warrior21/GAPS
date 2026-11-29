import type { Belief, BeliefStatus, ConceptId, ConceptNode, UnitId } from "../types";

export type LearnerLevelInput = number | string | null | undefined;
export type Grade = number;

function parseNumericLevel(level: LearnerLevelInput): number | null {
  if (typeof level === "number" && Number.isFinite(level)) {
    return level;
  }
  if (typeof level === "string") {
    const trimmed = level.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      return Number.isFinite(parsed) ? parsed : null;
    }
  }
  return null;
}

/** Filters to non-bridge concepts within the course ordered by topoOrder ascending. */
export function courseOwnConcepts(concepts: readonly ConceptNode[]): ConceptNode[] {
  return concepts.filter((c) => !c.isBridge).sort((a, b) => a.topoOrder - b.topoOrder);
}

/**
 * Pure entry point selector for a course and learner level:
 * returns the first non-bridge concept in topological order whose grade range
 * contains the numeric level; otherwise falls back to the course's first concept.
 */
export function entryConcept(
  courseConcepts: readonly ConceptNode[],
  level: LearnerLevelInput,
): ConceptId | null {
  const own = courseOwnConcepts(courseConcepts);
  if (own.length === 0) {
    return null;
  }
  const numericLevel = parseNumericLevel(level);
  if (numericLevel !== null) {
    const match = own.find(
      (c) =>
        (c.gradeMin === null || c.gradeMin === undefined || c.gradeMin <= numericLevel) &&
        (c.gradeMax === null || c.gradeMax === undefined || c.gradeMax >= numericLevel) &&
        ((c.gradeMin !== undefined && c.gradeMin !== null) ||
          (c.gradeMax !== undefined && c.gradeMax !== null)),
    );
    if (match) {
      return match.id;
    }
  }
  return own[0]!.id;
}

export function getConceptNode(id: ConceptId, concepts: readonly ConceptNode[]): ConceptNode {
  const node = concepts.find((c) => c.id === id);
  if (!node) {
    throw new Error(`Unknown conceptId: ${id}`);
  }
  return node;
}

export function getUnitConcepts(
  unitId: UnitId,
  concepts: readonly ConceptNode[],
): readonly ConceptNode[] {
  return concepts.filter((c) => c.chapter === unitId && !c.isBridge);
}

export const getChapterConcepts = getUnitConcepts;

/**
 * World progress = concepts at demonstrated or retained (E1), or confident on the
 * practice track (E2), over the course's own (non-bridge) concept count.
 */
export function computeWorldProgress(
  beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>,
  courseConcepts: readonly ConceptNode[],
  confidentPracticeIds?: ReadonlySet<ConceptId>,
): { readonly done: number; readonly total: number } {
  const own = courseOwnConcepts(courseConcepts);
  let done = 0;
  for (const c of own) {
    const status = beliefs[c.id]?.status;
    if (status === "demonstrated" || status === "retained" || confidentPracticeIds?.has(c.id)) {
      done++;
    }
  }
  return { done, total: own.length };
}

/**
 * L1 focus selector scoped to a world's course concepts.
 * Bridge concepts from other courses never become the world's focus.
 * Concepts before startConceptId left not_assessed stay untouched and are not assumed mastered.
 */
export function focusConcept(
  world: {
    readonly level?: LearnerLevelInput;
    readonly grade?: number | null;
    readonly startConceptId: ConceptId | null;
  },
  beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>,
  courseConcepts: readonly ConceptNode[],
): ConceptId | "COURSE_COMPLETE" {
  const own = courseOwnConcepts(courseConcepts);
  if (own.length === 0) {
    return "COURSE_COMPLETE";
  }

  const startValid =
    world.startConceptId !== null && own.some((c) => c.id === world.startConceptId);
  const startId = startValid
    ? world.startConceptId
    : entryConcept(own, world.level ?? world.grade ?? null);
  const startNode = startId ? own.find((c) => c.id === startId) : own[0];
  const startTopo = startNode?.topoOrder ?? own[0]!.topoOrder;

  const support = own.find((c) => beliefs[c.id]?.status === "needs_support");
  if (support) {
    return support.id;
  }

  const developing = own.find(
    (c) => c.topoOrder >= startTopo && beliefs[c.id]?.status === "developing",
  );
  if (developing) {
    return developing.id;
  }

  const ahead = own.find((c) => {
    if (c.topoOrder < startTopo) {
      return false;
    }
    const status: BeliefStatus = beliefs[c.id]?.status ?? "not_assessed";
    return status !== "demonstrated" && status !== "retained";
  });

  return ahead ? ahead.id : "COURSE_COMPLETE";
}
