import { UNIT_BOSS_PERSONAS, generateItem, TEMPLATES, type Template } from "@gaps/content";
import type { UnitBossInfoDto } from "@gaps/contracts";
import {
  and,
  asc,
  bossBattles,
  chapters,
  cohorts,
  conceptBeliefs,
  conceptEdges,
  concepts,
  courses,
  eq,
  inArray,
  studentState,
  users,
  type DbClient,
} from "@gaps/db";
import {
  POLICY_VERSION,
  type Belief,
  type BeliefStatus,
  type ConceptId,
  type ConceptNode,
  type MisconceptionId,
} from "@gaps/domain";
import { areDraftsServable } from "../runtime-policy";

export interface LoadedCourseUnit {
  readonly id: string;
  readonly title: string;
  readonly ord: number;
}

export interface LoadedCourseConcept {
  readonly id: string;
  readonly unitId: string;
  readonly unitTitle: string;
  readonly unitOrd: number;
  readonly title: string;
  readonly studentTitle: string;
  readonly description: string;
  readonly gradeMin: number;
  readonly gradeMax: number;
  readonly topoOrder: number;
  readonly source: "curated" | "generated";
  readonly isBridge: boolean;
  readonly bridgeCourseId: string | null;
  readonly bridgeCourseTitle: string | null;
  readonly prereqIds: readonly string[];
}

export interface LoadedCourseGraph {
  readonly courseId: string;
  readonly units: readonly LoadedCourseUnit[];
  readonly ownConcepts: readonly LoadedCourseConcept[];
  readonly bridgeConcepts: readonly LoadedCourseConcept[];
  readonly allConcepts: readonly LoadedCourseConcept[];
  readonly edges: ReadonlyArray<{ readonly prereqId: string; readonly conceptId: string }>;
  readonly conceptIds: ReadonlySet<string>;
}

/** Non-negotiable 10: outside draft-enabled environments, only reviewed templates are servable. */
export function isTemplateServable(template: Template<unknown>): boolean {
  const { status, by, at } = template.review;
  if (status === "retired") return false;
  if (status === "reviewed" && Boolean(by) && Boolean(at)) return true;
  return areDraftsServable();
}

/** Resolves display persona for a unit boss without hardcoding unit IDs in server code. */
export function resolveUnitBossPersona(
  unitId: string,
  unitTitle: string,
): { readonly name: string; readonly title: string } {
  const authored = UNIT_BOSS_PERSONAS[unitId];
  if (authored) return authored;
  return {
    name: `${unitTitle} Guardian`,
    title: `${unitTitle} Boss`,
  };
}

/**
 * Checks whether a unit's concepts have enough servable T1 exact/keyed items
 * to fill an 8-item boss battle (T3 / free_text is never used in bosses).
 */
export function countServableT1ItemsForConcepts(
  unitConceptIds: readonly string[],
  minNeeded = 8,
): number {
  if (unitConceptIds.length === 0) return 0;
  const conceptSet = new Set(unitConceptIds);
  const eligibleTemplates = TEMPLATES.filter(
    (t) => conceptSet.has(t.conceptId) && isTemplateServable(t),
  );
  if (eligibleTemplates.length === 0) return 0;

  const uniqueKeys = new Set<string>();
  for (let seed = 1; seed <= 12 && uniqueKeys.size < minNeeded; seed++) {
    for (const tpl of eligibleTemplates) {
      if (uniqueKeys.size >= minNeeded) break;
      try {
        const item = generateItem(tpl, seed);
        uniqueKeys.add(`${tpl.id}:${JSON.stringify(item.prompt)}`);
      } catch {
        // Skip seeds that do not yield valid params
      }
    }
  }
  return uniqueKeys.size;
}

export function hasEnoughT1BossItems(unitConceptIds: readonly string[], minNeeded = 8): boolean {
  return countServableT1ItemsForConcepts(unitConceptIds, minNeeded) >= minNeeded;
}

/** Loads units, own concepts, incoming prerequisite edges, and external bridge concepts for a course. */
export async function loadCourseGraph(courseId: string, db: DbClient): Promise<LoadedCourseGraph> {
  const unitRows = await db
    .select()
    .from(chapters)
    .where(eq(chapters.courseId, courseId))
    .orderBy(asc(chapters.ord), asc(chapters.id));

  const units: LoadedCourseUnit[] = unitRows.map((u) => ({
    id: u.id,
    title: u.title,
    ord: u.ord,
  }));
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const unitIds = units.map((u) => u.id);

  if (unitIds.length === 0) {
    return {
      courseId,
      units: [],
      ownConcepts: [],
      bridgeConcepts: [],
      allConcepts: [],
      edges: [],
      conceptIds: new Set(),
    };
  }

  const conceptRows = await db
    .select()
    .from(concepts)
    .where(inArray(concepts.chapterId, unitIds))
    .orderBy(asc(concepts.topoOrder), asc(concepts.id));

  const ownIds = conceptRows.map((c) => c.id);
  const ownIdSet = new Set(ownIds);

  const edgeRows =
    ownIds.length > 0
      ? await db.select().from(conceptEdges).where(inArray(conceptEdges.conceptId, ownIds))
      : [];

  const prereqMap = new Map<string, string[]>();
  const externalPrereqIds = new Set<string>();
  for (const e of edgeRows) {
    const list = prereqMap.get(e.conceptId) ?? [];
    list.push(e.prereqId);
    prereqMap.set(e.conceptId, list);
    if (!ownIdSet.has(e.prereqId)) {
      externalPrereqIds.add(e.prereqId);
    }
  }

  const bridgeConcepts: LoadedCourseConcept[] = [];
  if (externalPrereqIds.size > 0) {
    const bridgeRows = await db
      .select({
        concept: concepts,
        chapter: chapters,
        course: courses,
      })
      .from(concepts)
      .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
      .innerJoin(courses, eq(chapters.courseId, courses.id))
      .where(inArray(concepts.id, [...externalPrereqIds]))
      .orderBy(asc(concepts.topoOrder), asc(concepts.id));

    for (const row of bridgeRows) {
      bridgeConcepts.push({
        id: row.concept.id,
        unitId: row.chapter.id,
        unitTitle: row.chapter.title,
        unitOrd: row.chapter.ord,
        title: row.concept.title,
        studentTitle: row.concept.studentTitle,
        description: row.concept.description,
        gradeMin: row.concept.gradeMin,
        gradeMax: row.concept.gradeMax,
        topoOrder: row.concept.topoOrder,
        source: row.concept.source === "generated" ? "generated" : "curated",
        isBridge: true,
        bridgeCourseId: row.course.id,
        bridgeCourseTitle: row.course.studentTitle,
        prereqIds: [],
      });
    }
  }

  const ownConcepts: LoadedCourseConcept[] = conceptRows.map((c) => {
    const unit = unitMap.get(c.chapterId);
    return {
      id: c.id,
      unitId: c.chapterId,
      unitTitle: unit?.title ?? c.chapterId,
      unitOrd: unit?.ord ?? 1,
      title: c.title,
      studentTitle: c.studentTitle,
      description: c.description,
      gradeMin: c.gradeMin,
      gradeMax: c.gradeMax,
      topoOrder: c.topoOrder,
      source: c.source === "generated" ? "generated" : "curated",
      isBridge: false,
      bridgeCourseId: null,
      bridgeCourseTitle: null,
      prereqIds: prereqMap.get(c.id) ?? [],
    };
  });

  const allConcepts = [...ownConcepts, ...bridgeConcepts];
  const conceptIds = new Set(allConcepts.map((c) => c.id));

  return {
    courseId,
    units,
    ownConcepts,
    bridgeConcepts,
    allConcepts,
    edges: edgeRows.map((e) => ({ prereqId: e.prereqId, conceptId: e.conceptId })),
    conceptIds,
  };
}

/** Converts a loaded course graph into pure domain ConceptNode descriptors. */
export function toDomainConcepts(graph: LoadedCourseGraph): readonly ConceptNode[] {
  return graph.allConcepts.map((c) => ({
    id: c.id,
    chapter: c.unitId,
    title: c.title,
    studentTitle: c.studentTitle,
    description: c.description,
    prerequisites: c.prereqIds,
    topoOrder: c.topoOrder,
    gradeMin: c.gradeMin,
    gradeMax: c.gradeMax,
    isBridge: c.isBridge,
  }));
}

/** Converts DB concept_beliefs rows into the partial map expected by domain functions. */
export function dbBeliefsToDomainMap(
  rows: readonly (typeof conceptBeliefs.$inferSelect)[],
): Partial<Record<ConceptId, Belief>> {
  const map: Partial<Record<ConceptId, Belief>> = {};
  for (const row of rows) {
    map[row.conceptId] = {
      conceptId: row.conceptId,
      status: (row.status as BeliefStatus) ?? "not_assessed",
      estimate: row.estimate !== null && row.estimate !== undefined ? Number(row.estimate) : null,
      reliability: (row.reliability as Belief["reliability"]) ?? "missing",
      demonstratedAt: row.demonstratedAt ? row.demonstratedAt.toISOString() : null,
      retainedAt: row.retainedAt ? row.retainedAt.toISOString() : null,
      firstNeedsSupportAt: row.firstNeedsSupportAt ? row.firstNeedsSupportAt.toISOString() : null,
      activeMisconceptionIds: (row.activeMisconceptionIds as MisconceptionId[]) ?? [],
      policyVersion: POLICY_VERSION,
      version: row.version ?? 0,
    };
  }
  return map;
}

/** Computes UnitBossInfoDto entries for eligible units in a world (omitting units without >= 8 T1 items). */
export function computeWorldBossInfos(
  worldId: string,
  graph: LoadedCourseGraph,
  beliefRows: readonly (typeof conceptBeliefs.$inferSelect)[],
  battles: readonly (typeof bossBattles.$inferSelect)[],
): UnitBossInfoDto[] {
  const beliefMap = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const result: UnitBossInfoDto[] = [];

  for (const unit of graph.units) {
    const unitConcepts = graph.ownConcepts.filter((c) => c.unitId === unit.id);
    const unitConceptIds = unitConcepts.map((c) => c.id);
    if (!hasEnoughT1BossItems(unitConceptIds, 8)) {
      continue;
    }

    let developingOrMasteredCount = 0;
    for (const cid of unitConceptIds) {
      const b = beliefMap.get(cid);
      if (
        b &&
        (b.status === "developing" || b.status === "demonstrated" || b.status === "retained")
      ) {
        developingOrMasteredCount++;
      }
    }

    const requiredCount = Math.max(1, Math.ceil(unitConceptIds.length / 2));
    const unlocked = developingOrMasteredCount >= requiredCount;
    const persona = resolveUnitBossPersona(unit.id, unit.title);
    const lastBattle = battles.find(
      (b) => b.unitId === unit.id && (b.worldId === worldId || b.worldId === null),
    );

    let status: UnitBossInfoDto["status"] = "locked";
    if (lastBattle?.status === "defeated") {
      status = "defeated";
    } else if (unlocked) {
      status = "ready";
    }

    result.push({
      unitId: unit.id,
      unitTitle: unit.title,
      worldId,
      name: persona.name,
      title: persona.title,
      unlocked,
      unlockRule: `Demonstrate or develop at least ${requiredCount} of ${unitConceptIds.length} ${unit.title} concepts`,
      status,
      totalConcepts: unitConceptIds.length,
      developingOrMasteredCount,
      lastResult:
        lastBattle && (lastBattle.status === "defeated" || lastBattle.status === "retreated")
          ? {
              correctN: lastBattle.correctN,
              totalN: (lastBattle.itemIds as string[])?.length || 8,
              status: lastBattle.status,
              at: lastBattle.createdAt.toISOString(),
            }
          : null,
    });
  }

  return result;
}

/** Resolves a student's effective level string from learnerLevel, cohort grade, or default "6". */
export async function deriveStudentLevel(db: DbClient, studentId: string): Promise<string> {
  const [stateRow] = await db
    .select({ learnerLevel: studentState.learnerLevel })
    .from(studentState)
    .where(eq(studentState.studentId, studentId))
    .limit(1);
  if (stateRow?.learnerLevel) {
    return stateRow.learnerLevel;
  }

  const [userRow] = await db
    .select({ cohortId: users.cohortId })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (userRow?.cohortId) {
    const [cohort] = await db
      .select({ grade: cohorts.grade })
      .from(cohorts)
      .where(and(eq(cohorts.id, userRow.cohortId)))
      .limit(1);
    if (cohort?.grade) {
      return String(cohort.grade);
    }
  }

  return "6";
}
