import { type Rng, createRng, hashStringToSeed } from "../rng";
import type {
  AttemptOutcome,
  Belief,
  BeliefStatus,
  ConceptId,
  ConceptNode,
  UnitId,
} from "../types";
import {
  type LearnerLevelInput,
  courseOwnConcepts,
  entryConcept,
  focusConcept,
  getUnitConcepts,
} from "./l1";

export const LEARN_SESSION_BUDGET_SECONDS = 15 * 60;
export const BOSS_BATTLE_ITEM_COUNT = 8;
export const BOSS_BATTLE_PASS_SCORE = 6;
export const BOSS_BATTLE_DIFFICULTY = 2 as const;

export interface DueReviewItem {
  readonly conceptId: ConceptId;
  readonly dueAt: string;
}

export interface LearnSessionOpenPlan {
  readonly budgetSeconds: number;
  readonly firstAction: "RETRIEVAL_REVIEW" | "LEARN_FOCUS";
  readonly reviewConceptId: ConceptId | null;
}

/**
 * Plan start of a Learn session per SPEC §19.6:
 * 15-minute budget; if a review is due for another concept, serve one RETRIEVAL_REVIEW first.
 */
export function planLearnSessionOpen(
  focusConceptId: ConceptId | "COURSE_COMPLETE" | "STRAND_COMPLETE",
  dueReviews: readonly DueReviewItem[],
): LearnSessionOpenPlan {
  const otherDue = [...dueReviews]
    .filter((r) => r.conceptId !== focusConceptId)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  if (otherDue) {
    return {
      budgetSeconds: LEARN_SESSION_BUDGET_SECONDS,
      firstAction: "RETRIEVAL_REVIEW",
      reviewConceptId: otherDue.conceptId,
    };
  }
  return {
    budgetSeconds: LEARN_SESSION_BUDGET_SECONDS,
    firstAction: "LEARN_FOCUS",
    reviewConceptId: null,
  };
}

export function targetDifficulty(
  status: BeliefStatus,
  consecutiveIndependentCorrect: number,
): 1 | 2 | 3 {
  if (status === "not_assessed" || status === "needs_support") {
    return 1;
  }
  if (consecutiveIndependentCorrect >= 2) {
    return 3;
  }
  return 2;
}

export interface TemplateCandidate {
  readonly id: string;
  readonly difficulty: 1 | 2 | 3;
  readonly reviewed: boolean;
}

/**
 * Choose a template per SPEC §19.6:
 * - only reviewed templates when requireReviewed is true
 * - prefer target difficulty (fallback to nearest available difficulty)
 * - prefer a template not used in the last 3 items
 */
export function selectTemplate<T extends TemplateCandidate>(
  candidates: readonly T[],
  recentTemplateIds: readonly string[],
  desiredDifficulty: 1 | 2 | 3,
  rng: Rng,
  requireReviewed = true,
): T | null {
  const allowed = requireReviewed ? candidates.filter((c) => c.reviewed) : [...candidates];
  if (allowed.length === 0) {
    return null;
  }
  const recentSet = new Set(recentTemplateIds.slice(-3));
  const nonRecent = allowed.filter((c) => !recentSet.has(c.id));
  const pool = nonRecent.length > 0 ? nonRecent : allowed;

  const exactDiff = pool.filter((c) => c.difficulty === desiredDifficulty);
  if (exactDiff.length > 0) {
    return rng.pick(exactDiff);
  }
  const sortedByDiff = [...pool].sort(
    (a, b) =>
      Math.abs(a.difficulty - desiredDifficulty) - Math.abs(b.difficulty - desiredDifficulty),
  );
  const closest = sortedByDiff[0];
  if (!closest) {
    return null;
  }
  const bestDistance = Math.abs(closest.difficulty - desiredDifficulty);
  const nearestGroup = sortedByDiff.filter(
    (c) => Math.abs(c.difficulty - desiredDifficulty) === bestDistance,
  );
  return rng.pick(nearestGroup);
}

/**
 * Draw a deterministic non-repeating seed excluding keys seen in the last 7 days.
 */
export function drawFreshSeed<P>(
  templateId: string,
  seenKeys7Days: ReadonlySet<string>,
  generateForSeed: (seed: number) => P | null,
  rng: Rng,
  maxAttempts = 50,
): { readonly seed: number; readonly params: P } | null {
  for (let i = 0; i < maxAttempts; i++) {
    const seed = rng.int(1, 0x7fff_fffe);
    if (seenKeys7Days.has(`${templateId}#${seed}`)) {
      continue;
    }
    const params = generateForSeed(seed);
    if (params !== null) {
      return { seed, params };
    }
  }
  return null;
}

export interface QuestSlot {
  readonly slotIndex: number;
  readonly kind: "review" | "focus" | "stretch";
  readonly conceptId: ConceptId;
  readonly worldId?: string;
  readonly assistanceAllowed: true;
  readonly maxTries: 2;
}

export interface MultiWorldQuestSlot extends QuestSlot {
  readonly worldId: string;
}

export interface DailyQuestPlan {
  readonly studentId: string;
  readonly istDate: string;
  readonly slots: readonly QuestSlot[];
}

export interface MultiWorldDailyQuestPlan {
  readonly studentId: string;
  readonly istDate: string;
  readonly slots: readonly MultiWorldQuestSlot[];
}

function isDevelopingOrBetter(status: BeliefStatus | undefined): boolean {
  return status === "developing" || status === "demonstrated" || status === "retained";
}

function findStretchConcept(
  focus: ConceptId,
  beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>,
  concepts: readonly ConceptNode[],
): ConceptId {
  const own = courseOwnConcepts(concepts);
  const focusNode = own.find((c) => c.id === focus);
  const focusTopo = focusNode?.topoOrder ?? -Infinity;
  const candidate = own.find((c) => {
    if (c.id === focus || c.topoOrder <= focusTopo) {
      return false;
    }
    const status = beliefs[c.id]?.status;
    if (status === "demonstrated" || status === "retained") {
      return false;
    }
    return c.prerequisites.every((pid) => isDevelopingOrBetter(beliefs[pid]?.status));
  });
  return candidate ? candidate.id : focus;
}

function resolveWorldFocusId(
  world: { readonly level: LearnerLevelInput; readonly startConceptId: ConceptId | null },
  beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>,
  concepts: readonly ConceptNode[],
): ConceptId | null {
  const own = courseOwnConcepts(concepts);
  if (own.length === 0) return null;
  const resolved = focusConcept(world, beliefs, own);
  if (resolved !== "COURSE_COMPLETE") {
    return resolved;
  }
  return own[own.length - 1]?.id ?? entryConcept(own, world.level);
}

/**
 * Single-course Daily Quest helper (preserves unit test ergonomics while parameterized over concepts).
 */
export function composeDailyQuest(input: {
  readonly studentId: string;
  readonly istDate: string;
  readonly level?: LearnerLevelInput;
  readonly grade?: number;
  readonly startConceptId: ConceptId | null;
  readonly beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>;
  readonly dueReviewConceptIds: readonly ConceptId[];
  readonly concepts: readonly ConceptNode[];
  readonly worldId?: string;
}): DailyQuestPlan {
  const own = courseOwnConcepts(input.concepts);
  const level = input.level ?? input.grade ?? null;
  const hasAnyEvidence = own.some((c) => {
    const st = input.beliefs[c.id]?.status;
    return st !== undefined && st !== "not_assessed";
  });

  const makeSlot = (
    slotIndex: number,
    kind: QuestSlot["kind"],
    conceptId: ConceptId,
  ): QuestSlot => ({
    slotIndex,
    kind,
    conceptId,
    ...(input.worldId ? { worldId: input.worldId } : {}),
    assistanceAllowed: true,
    maxTries: 2,
  });

  const entry = input.startConceptId ?? entryConcept(own, level);
  if (!entry) {
    return { studentId: input.studentId, istDate: input.istDate, slots: [] };
  }

  if (!hasAnyEvidence && input.dueReviewConceptIds.length === 0) {
    return {
      studentId: input.studentId,
      istDate: input.istDate,
      slots: [
        makeSlot(0, "focus", entry),
        makeSlot(1, "focus", entry),
        makeSlot(2, "focus", entry),
      ],
    };
  }

  const rng = createRng(hashStringToSeed(`${input.studentId}:${input.istDate}:quest`));
  const focusId =
    resolveWorldFocusId({ level, startConceptId: input.startConceptId }, input.beliefs, own) ??
    entry;

  const slots: QuestSlot[] = [];
  const reviewIds = input.dueReviewConceptIds.slice(0, 2);
  for (const cid of reviewIds) {
    slots.push(makeSlot(slots.length, "review", cid));
  }

  const focusCount = reviewIds.length === 0 ? 3 : 2;
  for (let i = 0; i < focusCount; i++) {
    slots.push(makeSlot(slots.length, "focus", focusId));
  }

  const stretchId = findStretchConcept(focusId, input.beliefs, own);
  slots.push(makeSlot(slots.length, "stretch", stretchId));

  rng.next();
  return { studentId: input.studentId, istDate: input.istDate, slots };
}

export interface WorldQuestSource {
  readonly worldId: string;
  readonly courseId: string;
  readonly status: "active" | "paused" | "archived";
  readonly level: LearnerLevelInput;
  readonly startConceptId: ConceptId | null;
  readonly lastOpenedAtMs: number | null;
  readonly createdAtMs: number;
  readonly concepts: readonly ConceptNode[];
  /** Higher first (E5: a class-assigned world, when configured); default 0. */
  readonly priority?: number;
  /** E5: a teacher's focus concept, used instead of the computed focus while set. */
  readonly focusConceptId?: ConceptId;
}

export interface MultiWorldDueReviewInput {
  readonly conceptId: ConceptId;
  readonly dueAt: string;
}

/**
 * Multi-world Daily Quest composer (Worlds Amendment to SPEC §19.6):
 * - Ignores paused/archived worlds and worlds without concepts.
 * - Up to 2 due reviews across all active worlds, oldest due first (E1 only).
 * - Focus items from the 2 most recently opened active worlds: 1 each (2 if only 1 world).
 *   Worlds with a higher `priority` come first (E5: class-assigned worlds), and a world's
 *   `focusConceptId`, when set to one of its own concepts, replaces the computed focus.
 * - 1 stretch item from the most recently opened world (or another focus from the 2nd world).
 * - Result: 3-5 items tagged with worldId; empty if 0 active worlds.
 */
export function composeMultiWorldDailyQuest(input: {
  readonly studentId: string;
  readonly istDate: string;
  readonly worlds: readonly WorldQuestSource[];
  readonly beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>;
  readonly dueReviews: readonly MultiWorldDueReviewInput[];
}): MultiWorldDailyQuestPlan {
  const activeWorlds = input.worlds
    .filter((w) => w.status === "active" && courseOwnConcepts(w.concepts).length > 0)
    .sort((a, b) => {
      const aPriority = a.priority ?? 0;
      const bPriority = b.priority ?? 0;
      if (aPriority !== bPriority) return bPriority - aPriority;
      const aOpened = a.lastOpenedAtMs ?? -Infinity;
      const bOpened = b.lastOpenedAtMs ?? -Infinity;
      if (aOpened !== bOpened) return bOpened - aOpened;
      if (a.createdAtMs !== b.createdAtMs) return b.createdAtMs - a.createdAtMs;
      return a.worldId.localeCompare(b.worldId);
    });

  if (activeWorlds.length === 0) {
    return {
      studentId: input.studentId,
      istDate: input.istDate,
      slots: [],
    };
  }

  const worldOwnConceptSets = new Map<string, Set<ConceptId>>(
    activeWorlds.map((w) => [w.worldId, new Set(courseOwnConcepts(w.concepts).map((c) => c.id))]),
  );

  const slots: MultiWorldQuestSlot[] = [];
  const pushSlot = (worldId: string, kind: QuestSlot["kind"], conceptId: ConceptId) => {
    slots.push({
      slotIndex: slots.length,
      worldId,
      kind,
      conceptId,
      assistanceAllowed: true,
      maxTries: 2,
    });
  };

  // 1. Up to 2 due reviews across all active worlds, oldest due first.
  const sortedReviews = [...input.dueReviews].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const usedReviewConcepts = new Set<ConceptId>();
  let reviewsAdded = 0;
  for (const rev of sortedReviews) {
    if (reviewsAdded >= 2) break;
    if (usedReviewConcepts.has(rev.conceptId)) continue;
    const ownerWorld = activeWorlds.find((w) =>
      worldOwnConceptSets.get(w.worldId)?.has(rev.conceptId),
    );
    if (!ownerWorld) continue;
    usedReviewConcepts.add(rev.conceptId);
    pushSlot(ownerWorld.worldId, "review", rev.conceptId);
    reviewsAdded++;
  }

  const focusFor = (w: WorldQuestSource, own: readonly ConceptNode[]): ConceptId =>
    w.focusConceptId && own.some((c) => c.id === w.focusConceptId)
      ? w.focusConceptId
      : resolveWorldFocusId(
          { level: w.level, startConceptId: w.startConceptId },
          input.beliefs,
          own,
        )!;

  // 2. Focus items from the 2 most recently opened active worlds.
  const w1 = activeWorlds[0]!;
  const w2 = activeWorlds[1];
  const own1 = courseOwnConcepts(w1.concepts);
  const focus1 = focusFor(w1, own1);

  if (!w2) {
    pushSlot(w1.worldId, "focus", focus1);
    pushSlot(w1.worldId, "focus", focus1);
    const stretch1 = findStretchConcept(focus1, input.beliefs, own1);
    pushSlot(w1.worldId, "stretch", stretch1);
  } else {
    const own2 = courseOwnConcepts(w2.concepts);
    const focus2 = focusFor(w2, own2);
    pushSlot(w1.worldId, "focus", focus1);
    pushSlot(w2.worldId, "focus", focus2);
    const stretch1 = findStretchConcept(focus1, input.beliefs, own1);
    if (stretch1 !== focus1) {
      pushSlot(w1.worldId, "stretch", stretch1);
    } else {
      pushSlot(w2.worldId, "focus", focus2);
    }
  }

  // Keep seed touch deterministic per (student, istDate)
  const rng = createRng(hashStringToSeed(`${input.studentId}:${input.istDate}:multi-world-quest`));
  rng.next();

  return {
    studentId: input.studentId,
    istDate: input.istDate,
    slots,
  };
}

export function canUnlockChapterBoss(
  unitId: UnitId,
  beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>,
  concepts: readonly ConceptNode[],
): boolean {
  const unitConcepts = getUnitConcepts(unitId, concepts);
  if (unitConcepts.length === 0) return false;
  const threshold = Math.ceil(unitConcepts.length / 2);
  const activeCount = unitConcepts.filter((c) =>
    isDevelopingOrBetter(beliefs[c.id]?.status),
  ).length;
  return activeCount >= threshold;
}

export const canUnlockUnitBoss = canUnlockChapterBoss;

export function canStartBossToday(lastBossIstDate: string | null, todayIstDate: string): boolean {
  return lastBossIstDate !== todayIstDate;
}

export interface BossItemSlot {
  readonly index: number;
  readonly conceptId: ConceptId;
  readonly difficulty: typeof BOSS_BATTLE_DIFFICULTY;
  readonly helpAllowed: false;
}

export interface BossBattlePlan {
  readonly chapter: UnitId;
  readonly items: readonly BossItemSlot[];
}

/**
 * Compose an 8-item Boss Battle for a unit per SPEC §19.6:
 * spread evenly over the unit's concepts, weighted toward developing concepts, difficulty 2.
 */
export function composeBossBattle(input: {
  readonly studentId: string;
  readonly istDate: string;
  readonly chapter: UnitId;
  readonly beliefs: Partial<Record<ConceptId, Pick<Belief, "status">>>;
  readonly concepts: readonly ConceptNode[];
}): BossBattlePlan {
  const unitConcepts = getUnitConcepts(input.chapter, input.concepts);
  if (unitConcepts.length === 0) {
    throw new RangeError(`Cannot compose boss battle for empty unit ${input.chapter}`);
  }
  const rng = createRng(
    hashStringToSeed(`${input.studentId}:${input.chapter}:${input.istDate}:boss`),
  );

  const selected: ConceptId[] = unitConcepts.slice(0, BOSS_BATTLE_ITEM_COUNT).map((c) => c.id);

  const weightedPool: ConceptId[] = [];
  for (const c of unitConcepts) {
    const status = input.beliefs[c.id]?.status ?? "not_assessed";
    const weight = status === "developing" ? 3 : 1;
    for (let w = 0; w < weight; w++) {
      weightedPool.push(c.id);
    }
  }

  while (selected.length < BOSS_BATTLE_ITEM_COUNT) {
    selected.push(rng.pick(weightedPool));
  }

  const ordered = rng.shuffle(selected);
  return {
    chapter: input.chapter,
    items: ordered.map((conceptId, index) => ({
      index,
      conceptId,
      difficulty: BOSS_BATTLE_DIFFICULTY,
      helpAllowed: false,
    })),
  };
}

export const composeUnitBossBattle = composeBossBattle;

export function evaluateBossBattle(
  outcomes: readonly AttemptOutcome[],
  options?: { readonly requireComplete?: boolean },
): {
  readonly score: number;
  readonly total: number;
  readonly completed: boolean;
  readonly defeated: boolean;
} {
  if (outcomes.length > BOSS_BATTLE_ITEM_COUNT) {
    throw new RangeError(
      `Boss battle cannot exceed ${BOSS_BATTLE_ITEM_COUNT} items, received ${outcomes.length}`,
    );
  }
  const isResolved = (o: AttemptOutcome): boolean => o === "correct" || o === "incorrect";
  const resolvedOutcomes = outcomes.filter(isResolved);
  const resolvedCount = resolvedOutcomes.length;
  const completed =
    outcomes.length === BOSS_BATTLE_ITEM_COUNT && resolvedCount === BOSS_BATTLE_ITEM_COUNT;

  if (options?.requireComplete && !completed) {
    throw new RangeError(
      `Boss battle requires exactly ${BOSS_BATTLE_ITEM_COUNT} resolved items, received ${resolvedCount}`,
    );
  }
  const score = resolvedOutcomes.filter((o) => o === "correct").length;
  return {
    score,
    total: resolvedCount,
    completed,
    defeated: completed && score >= BOSS_BATTLE_PASS_SCORE,
  };
}
