import { SERVER_TEXT, fillText } from "../server-text";
import { refText } from "../message-ref";
import { readMethodSettings } from "@gaps/intelligence";
import { loadV2ConceptFromDb } from "../method-v2/sync-v2";
import {
  advanceMethodV1LiveStep,
  isMethodV1LiveSession,
  processMethodV1LiveAttempt,
  requestMethodV1LiveHelp,
  startMethodV1LiveSession,
} from "../method-v2/live-engine";
import { SERVER_ERRORS } from "../server-errors";
import {
  CONCEPTS_BY_ID,
  CURRICULUM_TOPICS,
  EXPLANATIONS,
  LESSON_REGISTRY,
  TEMPLATES,
  getConceptHeuristicMisconceptions,
  matchCuratedConceptByProblemText,
  type Template,
} from "@gaps/content";
import {
  type AnswerSpec,
  type Belief,
  type CheckedAttempt,
  type ConceptId,
  type ConceptNode,
  type DiagnosticState,
  type KeyedAnswerSpec,
  type MisconceptionId,
  type MisconceptionMap,
  type MisconceptionValue,
  type QuantityAnswerSpec,
  type QuickCheckState,
  type RationalAcceptKind,
  type RationalForm,
  type TeachingAction,
  DAILY_SPARKS_CAP,
  MISCONCEPTION_CATALOG,
  POLICY_VERSION,
  buildComebackCard,
  composeMultiWorldDailyQuest,
  createDiagnostic,
  createQuickCheck,
  createRng,
  detectMisconception,
  focusConcept,
  makeId,
  rational,
  reconcileActiveMisconceptions,
  replayTransitions,
  selectAdaptiveActivity,
  stepDiagnostic,
  stepQuickCheck,
  toIstDateString,
  toPublicBelief,
  verify,
  verifyKeyed,
  verifyQuantity,
  type IdEntity,
  parseEvidenceGrade,
} from "@gaps/domain";
import {
  and,
  asc,
  attempts,
  chapters,
  cohorts,
  conceptBeliefs,
  conceptEdges,
  concepts as conceptsTable,
  contentPacks,
  courses,
  createStudentRepo,
  desc,
  eq,
  inArray,
  findOrCreateItemInstance,
  getDb,
  getItemInstance,
  getStudentWorld,
  gte,
  itemInstances,
  events,
  learningSessions,
  listCourses,
  listStudentWorlds,
  packExplanations,
  packItems,
  packMisconceptions,
  quests,
  sparksLedger,
  sql,
  type DbClient,
  loadLiveSessionIds,
  withoutLivePendingTries,
} from "@gaps/db";
import type { LearnerSnapshot, LessonPlan, PlanBasis, PlannerMode } from "@gaps/contracts/intel";
import {
  computeAttemptAssistance,
  createInitialRuntimeState,
  nextStep as evaluateIntelNextStep,
  type IntelRuntimeEvent,
  type IntelRuntimeState,
  type NextStepOutput,
  type ShownComponentRecord,
} from "@gaps/intelligence";
import { evidenceGradeForStudentItem } from "../intel/class-approval";
import { isQualifyingAttempt, noteQualifyingAnswer } from "../intel/trust-eval";
import type {
  ComebackCardDto,
  ItemViewDto,
  LearningSessionDto,
  QuestDto,
  QuestSlot,
  RequestHelpRequest,
  RequestHelpResponse,
  RichTextDto,
  SolveInitRequest,
  SolveInitResponse,
  StartSessionRequest,
  StartSessionResponse,
  StepDto,
  SubmitAttemptRequest,
  SubmitAttemptResponse,
  UnitBossInfoDto,
  VisualSpecDto,
  WorldsHomeResponse,
  BeliefStatus,
} from "@gaps/contracts";
import { PackPatternSchema } from "@gaps/contracts";
import { patternItem } from "@gaps/ai";
import { checkStudentAiPermission, isTopicRequestEntryAllowed } from "../ai/gateway";
import { isCatalogSearchOnlyLearner } from "../explore/tier";
import { getLearnerAudience } from "../learn/audience";
import { getStudentOnboardingAndAiStatus } from "../auth/welcome";
import { bumpLearnerStateVersion, lockLearner, withLearnerLock } from "./learner-lock";
import { classTeacherCohortFor } from "../classes/teacher-context";
import { ESCALATE_WITHOUT_TEACHER, escalateLearner } from "./escalation";
import { awardSpecSparks } from "./sparks";
import { aiMadeLabel, SCREEN_COPY } from "../copy";
import { renderComebackMessage } from "../comeback";
import { log } from "../log";
import { settlePendingTries } from "./pending-tries";
import {
  currentSessionItemSeed,
  newSessionItemSeed,
  nextItemRng,
  storedSessionItemSeed,
  withSessionItemSeed,
} from "./item-rng";
import { isPackServable } from "../runtime-policy";
import { ensureContentApprovals } from "../content-review/approvals";
import { isLessonServable, servableBankItems } from "../content-review/servable";
import {
  bankItemSpec,
  curatedItemView,
  lessonItemSpec,
  serializeForDb,
  templateItemSpec,
} from "./curated-items";

import { getCatalogSuggestions } from "../worlds/catalog";
import {
  computeWorldBossInfos,
  dbBeliefsToDomainMap,
  deriveStudentLevel,
  hasEnoughT1BossItems,
  isTemplateServable,
  loadCourseGraph,
  resolveUnitBossPersona,
  toDomainConcepts,
  type LoadedCourseGraph,
} from "../worlds/course-graph";
import { assignedFocusFor, questAssignedWorldsFirst } from "../worlds/assigned-focus";
import {
  metPracticeOnlyConcepts,
  prefersPackItems,
  queryServablePackItems,
  queueAuthorJobIfNeeded,
  withoutMetPracticeOnly,
} from "../worlds/item-supply";
import { getSolveWithMeAccess } from "../solve/eligibility";
import { MODEL_OFF_NOTICE, startSolveChat, type SolveChatDeps } from "../solve/chat";
import { buildWorldSummaryDto, markWorldOpened, metPracticeOnlyFor } from "../worlds/service";
import {
  syncPracticeStatusOnAttemptTx,
  syncReflectPedagogyTx,
  syncSessionPedagogyOnAttemptTx,
} from "../intel/pedagogy-sync";
import {
  buildSessionSnapshot,
  enqueuePlanAheadForWorld,
  enqueuePlanRefreshForSession,
  findAndActivateReadyModelPlan,
  getOrCompileSessionPlan,
  resolveStudentIntelContext,
} from "../intel/plan-store";
import {
  buildResolvedItemPayload,
  buildRulesExplanationScreenStep,
  buildRulesItemScreenStep,
  buildRulesRetryScreenStep,
  buildRulesSummaryScreenStep,
  buildRulesWorkedExampleScreenStep,
  extractItemViewFromStep,
  isIntelRuntimeMode,
  mergeShownComponentsForItem,
  recordIntelDecisionTrace,
} from "../intel/runtime-helper";
import {
  buildPackClientInput,
  buildPackPromptSegments,
  buildPackServerKey,
  ensureGeneratedCourseAuthoredOnOpen,
  packHints,
  packWorkedExample,
} from "../intel/author";
import {
  resolveScreenStep,
  type FeedbackBannerSpec,
  type PackExplanationsMap,
  type PackMisconceptionsMap,
  type ResolvedItemPayload,
} from "../intel/screen-resolver";
import { runShadowDryRunStep, type ShadowCursor } from "../intel/shadow";

export class EngineError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "ENGINE_ERROR") {
    super(message);
    this.name = "EngineError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function generateDomainId(entity: IdEntity): string {
  const rng = createRng(Math.floor(Math.random() * 2147483647));
  return makeId(entity, Date.now(), rng);
}

/**
 * Returns a timestamp strictly after any prior trace, attempt, or event in `sessionId`
 * so Postgres `now()` vs Node clock skew and sub-millisecond ties cannot invert chronology.
 */
async function nextMonotonicSessionTimestamp(db: DbClient, sessionId: string): Promise<Date> {
  const rows = await db.execute(sql`
    SELECT GREATEST(
      (SELECT MAX(created_at) FROM decision_traces WHERE session_id = ${sessionId}),
      (SELECT MAX(created_at) FROM attempts WHERE session_id = ${sessionId}),
      (SELECT MAX(created_at) FROM events WHERE session_id = ${sessionId})
    ) AS max_ts
  `);
  const raw = (rows as unknown as Array<{ max_ts?: unknown }>)[0]?.max_ts;
  const maxMs = raw instanceof Date ? raw.getTime() : typeof raw === "string" ? Date.parse(raw) : 0;
  return new Date(Math.max(Date.now(), Number.isFinite(maxMs) ? maxMs + 1 : 0));
}

function buildSwitchedRuntimeState(
  oldState: IntelRuntimeState,
  newPlan: LessonPlan,
  liveStepSeq: number,
): IntelRuntimeState {
  const sameFocus = newPlan.scope.conceptId === oldState.focusConceptId;
  const skipLeadingPreview =
    sameFocus && newPlan.arc[0]?.action === "PREVIEW" && newPlan.arc.length > 2;
  return {
    ...oldState,
    stepSeq: liveStepSeq,
    focusConceptId: newPlan.scope.conceptId,
    beatIndex: skipLeadingPreview ? 1 : 0,
    beatItemsDone: 0,
    beatIndependentCorrectDone: 0,
    beatEmittedOnce: false,
    consecutiveNoValidMoveCount: 0,
    pendingInsertFor: undefined,
    ...(sameFocus
      ? {}
      : {
          incorrectOnConcept: 0,
          consecutiveIndependentCorrect: 0,
          prereqRouteTaken: false,
          hintRungShown: 0,
          difficulty: 1,
        }),
  };
}

/**
 * In `on` mode, promotes and switches to a ready model plan ONLY when a beat boundary is crossed.
 * Never switches mid-beat, during retry, during open moves, or during help overlays (§A10, §B7).
 */
async function maybeSwitchIntelPlanAtBeatBoundary(
  db: DbClient,
  params: {
    readonly intelMode: "off" | "shadow" | "on";
    readonly tryAgain?: boolean;
    readonly rawDecision: NextStepOutput;
    readonly previousRuntimeState: IntelRuntimeState;
    readonly studentId: string;
    readonly worldId: string | null | undefined;
    readonly conceptId: ConceptId;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly snapshot: LearnerSnapshot;
    readonly currentPlanId: string;
    readonly allowBetaComponents: boolean;
    readonly nextFocusCandidate?: ConceptId;
  },
): Promise<{
  readonly plan: LessonPlan;
  readonly planId: string;
  readonly basis: PlanBasis;
  readonly source: "plan";
  readonly decision: NextStepOutput;
} | null> {
  if (params.intelMode !== "on" || params.tryAgain || !params.worldId) {
    return null;
  }
  const crossedBeatBoundary =
    params.rawDecision.action !== "ADVANCE" &&
    params.rawDecision.beatId !== undefined &&
    params.rawDecision.state.beatIndex > params.previousRuntimeState.beatIndex;
  if (!crossedBeatBoundary) {
    return null;
  }

  let switched = await findAndActivateReadyModelPlan(db, {
    studentId: params.studentId,
    worldId: params.worldId,
    conceptId: params.conceptId,
    mode: params.mode,
    contentVersion: params.contentVersion,
    snapshot: params.snapshot,
    allowBetaComponents: params.allowBetaComponents,
    excludePlanId: params.currentPlanId,
  });

  if (!switched && params.nextFocusCandidate && params.nextFocusCandidate !== params.conceptId) {
    const nextSnap: LearnerSnapshot = {
      ...params.snapshot,
      focus: { ...params.snapshot.focus, conceptId: params.nextFocusCandidate },
    };
    switched = await findAndActivateReadyModelPlan(db, {
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: params.nextFocusCandidate,
      mode: params.mode,
      contentVersion: params.contentVersion,
      snapshot: nextSnap,
      allowBetaComponents: params.allowBetaComponents,
      excludePlanId: params.currentPlanId,
    });
  }

  if (!switched) {
    return null;
  }

  const adaptedState = buildSwitchedRuntimeState(
    params.rawDecision.state,
    switched.plan,
    params.previousRuntimeState.stepSeq,
  );
  const adaptedSnapshot: LearnerSnapshot =
    switched.plan.scope.conceptId === params.snapshot.focus.conceptId
      ? params.snapshot
      : {
          ...params.snapshot,
          focus: { ...params.snapshot.focus, conceptId: switched.plan.scope.conceptId },
        };

  const switchedDecision = evaluateIntelNextStep(
    switched.plan,
    adaptedState,
    { type: "continue" },
    {
      snapshot: adaptedSnapshot,
      basis: switched.basis,
      cohortAllowBeta: params.allowBetaComponents,
      contentVersion: params.contentVersion,
      aiRephraseAllowed: false,
    },
  );

  return {
    plan: switched.plan,
    planId: switched.planId,
    basis: switched.basis,
    source: "plan",
    decision: switchedDecision,
  };
}

/**
 * I9 kill switches: when the learner's effective intel mode is no longer `on` (intel_kill_switch,
 * llm_kill_switch, the monthly AI budget spent, or the class rolled back to off or shadow), a
 * session running a model plan continues on the rules plan from its next step. Returns null when
 * nothing changes.
 */
async function rulesPlanIfNoLongerOn(
  db: DbClient,
  params: {
    readonly intelMode: "off" | "shadow" | "on";
    readonly planSource: "plan" | "rules";
    readonly studentId: string;
    readonly worldId: string | null | undefined;
    readonly conceptId: ConceptId;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly snapshot: LearnerSnapshot;
    readonly allowBetaComponents: boolean;
    readonly sessionId: string;
    readonly runtimeState: IntelRuntimeState;
  },
): Promise<{
  readonly plan: LessonPlan;
  readonly planId: string;
  readonly basis: PlanBasis;
  readonly state: IntelRuntimeState;
} | null> {
  if (params.planSource !== "plan" || params.intelMode === "on" || !params.worldId) return null;
  const rules = await getOrCompileSessionPlan(db, {
    studentId: params.studentId,
    worldId: params.worldId,
    conceptId: params.conceptId,
    mode: params.mode,
    contentVersion: params.contentVersion,
    snapshot: params.snapshot,
    beliefIndependentN: 0,
    allowBetaComponents: params.allowBetaComponents,
    intelMode: "off",
    sessionId: params.sessionId,
    enqueueRefreshOnMiss: false,
  });
  log.info("intel.rules_forced", { intelMode: params.intelMode });
  return {
    plan: rules.plan,
    planId: rules.planId,
    basis: rules.basis,
    state: buildSwitchedRuntimeState(params.runtimeState, rules.plan, params.runtimeState.stepSeq),
  };
}

/** Handles all 4 §A10 mid-session replan triggers, capped at 2 replans per session. */
async function triggerIntelReplansIfNeeded(
  db: DbClient,
  params: {
    readonly intelMode: "off" | "shadow" | "on";
    readonly isDone: boolean;
    readonly decision: NextStepOutput;
    readonly replansUsed: number;
    readonly studentId: string;
    readonly worldId: string | null | undefined;
    readonly conceptId: ConceptId;
    readonly mode: string;
    readonly sessionId: string;
    readonly planId: string;
    readonly resolveNextFocusConceptId?: () => Promise<ConceptId>;
  },
): Promise<number> {
  if (params.decision.enqueueReplan === "no_valid_moves") {
    log.warn("intel.plan.quality_no_valid_moves", {
      sessionId: params.sessionId,
      planId: params.planId,
      beatId: params.decision.beatId ?? null,
      situation: params.decision.situation,
    });
  }

  if (
    params.isDone ||
    (params.intelMode !== "on" && params.intelMode !== "shadow") ||
    !params.worldId ||
    params.replansUsed >= 2
  ) {
    return params.replansUsed;
  }

  let trigger: string | null = null;
  if (params.decision.enqueueReplan === "concept_demonstrated") {
    trigger = "concept_demonstrated";
  } else if (params.decision.reasonCode === "R8_ESCALATE") {
    trigger = "escalate";
  } else if (params.decision.enqueueReplan === "arc_exhausted") {
    trigger = "arc_exhausted";
  } else if (params.decision.enqueueReplan === "no_valid_moves") {
    trigger = "no_valid_moves";
  }

  if (!trigger) {
    return params.replansUsed;
  }

  const targetConceptId =
    trigger === "concept_demonstrated" && params.resolveNextFocusConceptId
      ? await params.resolveNextFocusConceptId()
      : params.conceptId;

  const nextUsed = params.replansUsed + 1;
  const enqueued = await enqueuePlanRefreshForSession(db, {
    studentId: params.studentId,
    worldId: params.worldId,
    conceptId: targetConceptId,
    mode: params.mode,
    trigger,
    sessionId: params.sessionId,
    replansLeft: Math.max(0, 2 - nextUsed),
    dedupeSuffix: `r${nextUsed}`,
  });

  return enqueued ? nextUsed : params.replansUsed;
}

/** On-screen answer guard (finding F1): log and count each replaced plan line; never its text. */
async function recordLeaksBlocked(
  db: DbClient,
  studentId: string,
  sessionId: string | null,
  leaks: readonly string[],
): Promise<void> {
  if (leaks.length === 0) return;
  log.warn("leak_blocked", { components: leaks, count: leaks.length });
  await db.insert(events).values({
    id: generateDomainId("event"),
    studentId,
    sessionId,
    type: "leak_blocked",
    payload: { components: [...leaks] },
  });
}

/** The item seed stored in a session's counters (legacy sessions: derived from the id). */
async function readSessionItemSeed(db: DbClient, sessionId: string): Promise<number> {
  const [row] = await db
    .select({ counters: learningSessions.counters })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .limit(1);
  return storedSessionItemSeed(sessionId, row?.counters ?? null);
}

export { serializeForDb };

export function deserializeAnswerSpec(raw: unknown): AnswerSpec {
  if (!raw || typeof raw !== "object") return raw as AnswerSpec;
  const spec = raw as Record<string, unknown>;
  if (spec.kind === "rational") {
    const val = spec.value as { n: string | number; d: string | number };
    return {
      kind: "rational",
      value: rational(BigInt(val.n), BigInt(val.d)),
      accept: spec.accept as readonly RationalAcceptKind[] | undefined,
      form: (spec.form as RationalForm) ?? "any",
    };
  }
  if (spec.kind === "integer") {
    return {
      kind: "integer",
      value: BigInt(spec.value as string | number),
    };
  }
  if (spec.kind === "decimal") {
    const val = spec.value as { n: string | number; d: string | number };
    return {
      kind: "decimal",
      value: rational(BigInt(val.n), BigInt(val.d)),
    };
  }
  return spec as unknown as AnswerSpec;
}

export function deserializeMisconceptions(raw: unknown): MisconceptionMap {
  if (!raw || typeof raw !== "object") return {};
  const map: MisconceptionMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === "object" && "n" in v && "d" in v) {
      const ratObj = v as { n: string | number; d: string | number };
      map[k as MisconceptionId] = rational(BigInt(ratObj.n), BigInt(ratObj.d));
    } else {
      map[k as MisconceptionId] = v as MisconceptionValue;
    }
  }
  return map;
}

function findStaticTemplatesForConcept(conceptId: string): readonly Template<unknown>[] {
  const all = TEMPLATES.filter((t) => t.conceptId === conceptId);
  if (all.length === 0) return [];
  const servable = all.filter((t) => isTemplateServable(t));
  if (servable.length === 0) {
    throw new EngineError(SERVER_ERRORS.practiceNotAvailable, 404);
  }
  return servable;
}

interface ConceptDbRecord {
  readonly id: string;
  readonly chapterId: string;
  readonly title: string;
  readonly studentTitle: string;
  readonly description: string;
  readonly courseId: string;
  readonly courseKind: string;
  readonly courseStatus: string;
  readonly courseTitle: string;
}

async function getConceptDbRecord(
  db: DbClient,
  conceptId: string,
): Promise<ConceptDbRecord | null> {
  const rows = await db
    .select({
      id: conceptsTable.id,
      chapterId: conceptsTable.chapterId,
      title: conceptsTable.title,
      studentTitle: conceptsTable.studentTitle,
      description: conceptsTable.description,
      courseId: chapters.courseId,
      courseKind: courses.kind,
      courseStatus: courses.status,
      courseTitle: courses.studentTitle,
    })
    .from(conceptsTable)
    .innerJoin(chapters, eq(conceptsTable.chapterId, chapters.id))
    .innerJoin(courses, eq(chapters.courseId, courses.id))
    .where(eq(conceptsTable.id, conceptId))
    .limit(1);
  return rows[0] ?? null;
}

function buildGenericExplanation(concept: Pick<ConceptDbRecord, "studentTitle" | "description">): {
  readonly picture: RichTextDto;
  readonly everyday: RichTextDto;
  readonly steps: RichTextDto;
} {
  return {
    picture: [{ t: "text", v: `Think about ${concept.studentTitle}: ${concept.description}` }],
    everyday: [
      {
        t: "text",
        v: `Notice how ${concept.studentTitle} works in real examples: ${concept.description}`,
      },
    ],
    steps: [
      {
        t: "text",
        v: `Check one key idea in ${concept.studentTitle} step by step: ${concept.description}`,
      },
    ],
  };
}

async function resolveItemTierInfo(
  db: DbClient,
  item: {
    readonly source?: string | null;
    readonly packItemId?: string | null;
    readonly templateId: string;
  },
  courseKind?: string | null,
  /** The learner, for class approval (E1.4); omitted where only the tier matters. */
  studentId?: string | null,
): Promise<{
  readonly contentTier: "T1" | "T3";
  readonly isT3: boolean;
  /** The grade an attempt on this item gets now (D-I1 explicit; I21 for AI-made items). */
  readonly evidenceGrade: "E1" | "E2";
}> {
  if (item.packItemId) {
    const [row] = await db
      .select({
        itemTier: packItems.tier,
        packTier: contentPacks.tier,
        trustStatus: packItems.trustStatus,
      })
      .from(packItems)
      .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
      .where(eq(packItems.id, item.packItemId))
      .limit(1);
    if (row) {
      const effectiveTier: "T1" | "T3" =
        row.itemTier === "T1" || row.packTier === "T1" ? "T1" : "T3";
      // I21: an AI-made item's grade comes from its earned trust, or the learner's class approval
      // while it is in practice (§A20.14).
      const evidenceGrade = await evidenceGradeForStudentItem(
        db,
        studentId,
        item.packItemId,
        row.trustStatus,
      );
      return { contentTier: effectiveTier, isT3: effectiveTier === "T3", evidenceGrade };
    }
  }
  const isLegacyGen = courseKind === "generated" || item.templateId.startsWith("dyn_");
  return isLegacyGen
    ? { contentTier: "T3", isT3: true, evidenceGrade: "E2" }
    : { contentTier: "T1", isT3: false, evidenceGrade: "E1" };
}

async function loadConceptPackContentForResolution(
  db: DbClient,
  conceptId: string,
  mode: "learn" | "review" | "explore" | "quest" | "boss" | "quick_check" | "diagnostic",
): Promise<{
  readonly packExplanations?: PackExplanationsMap;
  readonly packMisconceptions?: PackMisconceptionsMap;
  readonly isPackT3: boolean;
}> {
  const packs = await db
    .select({
      id: contentPacks.id,
      tier: contentPacks.tier,
      reviewStatus: contentPacks.reviewStatus,
    })
    .from(contentPacks)
    .where(eq(contentPacks.conceptId, conceptId))
    .orderBy(desc(contentPacks.createdAt));

  const primary = packs.find(
    (p) =>
      isPackServable({ tier: p.tier, reviewStatus: p.reviewStatus }) &&
      (p.tier === "T1" || (p.tier === "T3" && mode !== "boss" && mode !== "quick_check")),
  );
  if (!primary) {
    return { isPackT3: false };
  }

  const [expRows, mcRows] = await Promise.all([
    db
      .select({
        route: packExplanations.route,
        body: packExplanations.body,
        visual: packExplanations.visual,
      })
      .from(packExplanations)
      .where(eq(packExplanations.packId, primary.id)),
    db
      .select({
        code: packMisconceptions.code,
        title: packMisconceptions.title,
        studentFeedback: packMisconceptions.studentFeedback,
        refutation: packMisconceptions.refutation,
      })
      .from(packMisconceptions)
      .where(eq(packMisconceptions.packId, primary.id)),
  ]);

  const expMap: Record<
    "picture" | "everyday" | "steps",
    { readonly body: RichTextDto; readonly visual?: VisualSpecDto | null }
  > = {} as Record<
    "picture" | "everyday" | "steps",
    { readonly body: RichTextDto; readonly visual?: VisualSpecDto | null }
  >;
  for (const row of expRows) {
    if (row.route === "picture" || row.route === "everyday" || row.route === "steps") {
      expMap[row.route] = {
        body: Array.isArray(row.body)
          ? (row.body as RichTextDto)
          : [{ t: "text", v: String(row.body ?? "") }],
        visual: (row.visual as VisualSpecDto | null) ?? null,
      };
    }
  }

  const mcMap: Record<
    string,
    { readonly title: string; readonly studentFeedback: string; readonly refutation?: string }
  > = {};
  for (const mc of mcRows) {
    mcMap[mc.code] = {
      title: mc.title,
      studentFeedback: mc.studentFeedback,
      ...(mc.refutation ? { refutation: mc.refutation } : {}),
    };
  }

  return {
    ...(Object.keys(expMap).length > 0 ? { packExplanations: expMap } : {}),
    ...(Object.keys(mcMap).length > 0 ? { packMisconceptions: mcMap } : {}),
    isPackT3: primary.tier === "T3",
  };
}

type PackItemRow = typeof packItems.$inferSelect;

/** The pool a pack item is drawn from, by role (content standard v1); never empty if rows aren't. */
function packPoolFor(
  rows: readonly PackItemRow[],
  context: string,
  targetDiff: 1 | 2 | 3 | undefined,
  packRole?: "retrieval" | "challenge",
): readonly PackItemRow[] {
  const preferred = packRole
    ? rows.filter((r) => r.role === packRole)
    : context === "review"
      ? rows.filter((r) => r.role === "retrieval")
      : rows.filter((r) => r.role === "question" || (r.role === "challenge" && targetDiff === 3));
  return preferred.length > 0 ? preferred : rows;
}

/** Patterns are instantiated with a seed drawn from 1 to this. */
const PATTERN_SEED_MAX = 1_000_000;

/** What an item instance stores for a pack row: the row itself, or a pattern's fresh instance. */
function servedPackItem(
  row: PackItemRow,
  rng: { int(min: number, max: number): number },
): {
  readonly seed: number;
  readonly promptSegments: RichTextDto;
  readonly clientInput: ItemViewDto["input"];
  readonly key: unknown;
  readonly distractorMap: unknown;
  readonly hints: unknown;
  readonly workedExample: unknown;
} {
  const pattern = row.pattern ? PackPatternSchema.safeParse(row.pattern) : null;
  if (pattern?.success) {
    const seed = rng.int(1, PATTERN_SEED_MAX);
    const out = patternItem(pattern.data, seed);
    if (out.ok) {
      return {
        seed,
        promptSegments: buildPackPromptSegments(out.item),
        clientInput: buildPackClientInput(out.item),
        key: buildPackServerKey(out.item),
        distractorMap: "distractorMap" in out.item ? out.item.distractorMap : {},
        hints: packHints(out.item),
        workedExample: packWorkedExample(out.item),
      };
    }
    // Never expected (every stored pattern passed the 50-instance check): serve the sample.
    log.warn("pack_pattern_instance_failed", { packItemId: row.id, seed });
  }
  return {
    seed: 1,
    promptSegments: extractPackPromptSegments(row.prompt),
    clientInput: extractPackClientInput(row.prompt, row.kind),
    key: row.key,
    distractorMap: row.distractorMap,
    hints: row.hints,
    workedExample: row.workedExample,
  };
}

function extractPackPromptSegments(rawPrompt: unknown): RichTextDto {
  if (rawPrompt && typeof rawPrompt === "object" && !Array.isArray(rawPrompt)) {
    const obj = rawPrompt as { segments?: unknown; text?: unknown };
    if (Array.isArray(obj.segments)) {
      return obj.segments as RichTextDto;
    }
    if (typeof obj.text === "string") {
      return [{ t: "text", v: obj.text }];
    }
  }
  if (Array.isArray(rawPrompt)) {
    return rawPrompt as RichTextDto;
  }
  return [{ t: "text", v: SERVER_TEXT.answerCarefully }];
}

function extractPackClientInput(rawPrompt: unknown, itemKind: string): ItemViewDto["input"] {
  if (rawPrompt && typeof rawPrompt === "object" && !Array.isArray(rawPrompt)) {
    const obj = rawPrompt as { input?: unknown };
    if (obj.input && typeof obj.input === "object") {
      return obj.input as ItemViewDto["input"];
    }
  }
  if (itemKind === "quantity") {
    // No stored units: a free-text unit field. (An empty list would mean "no unit", §A20.14.)
    return { kind: "quantity" };
  }
  if (itemKind === "cloze") {
    return { kind: "cloze", blankCount: 1 };
  }
  return { kind: "choice", choices: [] };
}

interface UnifiedVerifyResult {
  readonly outcome: "correct" | "incorrect" | "unparseable" | "not_simplified";
  readonly misconceptionId?: string | null;
  readonly verifierVersion: string;
  readonly parsed?: unknown;
  readonly isPackOrKeyed: boolean;
}

export function verifyStoredItemAnswer(
  rawAnswerSpec: unknown,
  rawInput: string,
  misconceptions: MisconceptionMap,
): UnifiedVerifyResult {
  const obj = (rawAnswerSpec && typeof rawAnswerSpec === "object" ? rawAnswerSpec : {}) as Record<
    string,
    unknown
  >;
  const kind = obj.kind;

  if (kind === "quantity") {
    let inputVal: string | { readonly value: string | number; readonly unit: string } = rawInput;
    const trimmed = rawInput.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as { value?: unknown; unit?: unknown };
        if (
          parsed &&
          typeof parsed === "object" &&
          (typeof parsed.value === "string" || typeof parsed.value === "number") &&
          typeof parsed.unit === "string"
        ) {
          inputVal = { value: parsed.value, unit: parsed.unit };
        }
      } catch {
        // Fall through to verifyQuantity string parsing
      }
    }
    const qRes = verifyQuantity(obj as unknown as QuantityAnswerSpec, inputVal);
    return {
      outcome: qRes.outcome,
      verifierVersion: qRes.verifierVersion,
      parsed: { kind: "quantity", value: rawInput },
      isPackOrKeyed: true,
    };
  }

  if (kind === "multi_select" || kind === "match" || kind === "cloze" || "key" in obj) {
    const kRes = verifyKeyed(obj as unknown as KeyedAnswerSpec, rawInput);
    return {
      outcome: kRes.outcome,
      misconceptionId: kRes.misconceptionId ?? null,
      verifierVersion: kRes.verifierVersion,
      parsed: { kind: String(kind ?? "keyed"), value: rawInput },
      isPackOrKeyed: true,
    };
  }

  const answerSpec = deserializeAnswerSpec(rawAnswerSpec);
  const vRes = verify(answerSpec, rawInput, misconceptions);
  return {
    outcome: vRes.outcome,
    misconceptionId: vRes.misconceptionId ?? null,
    verifierVersion: vRes.verifierVersion,
    parsed: vRes.parsed,
    isPackOrKeyed: false,
  };
}

/**
 * Resolves or creates a playable item step for a concept:
 * - Concepts with static T1 templates in @gaps/content use reviewed parameterized T1 items.
 * - Concepts from curated courses without T1 templates (e.g. interactive lessons / bank items) or
 *   generated open-topic courses build a structured choice item via bank, authored lesson check,
 *   or DynamicCurriculum fallback.
 */
const VALID_ITM_ULID_RE = /^itm_[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;

export async function createStepFromItem(
  db: DbClient,
  conceptId: ConceptId,
  stepSeq: number,
  preferredTemplateId?: string,
  context: "learn" | "review" | "quest" | "boss" | "quick_check" | "diagnostic" = "learn",
  targetDiff?: 1 | 2 | 3,
  studentId?: string,
  avoidTemplateIds?: readonly string[],
  progressMeta?: {
    readonly bossHp?: number;
    readonly currentProgress?: number;
    readonly totalProgress?: number;
    readonly title?: string;
  },
  /** Content standard v1: the beat asks for the kit's retrieval or challenge questions. */
  packRole?: "retrieval" | "challenge",
): Promise<{ itemInstanceId: string; step: StepDto }> {
  // Session 12: review-queue approvals decide which curated content production may serve.
  await ensureContentApprovals(db);
  // Seeded item selection: every draw below comes from the session's item seed (item-rng.ts).
  const rng = nextItemRng(stepSeq);
  const staticTemplates = findStaticTemplatesForConcept(conceptId);
  const avoidSet = new Set(avoidTemplateIds ?? []);

  if (staticTemplates.length > 0) {
    let template: Template<unknown>;
    if (preferredTemplateId) {
      const found = staticTemplates.find((t) => t.id === preferredTemplateId);
      template = found ?? rng.pick(staticTemplates);
    } else if (targetDiff !== undefined) {
      const matchingDiff = staticTemplates.filter((t) => t.difficulty === targetDiff);
      const diffPool = matchingDiff.length > 0 ? matchingDiff : staticTemplates;
      const freshInDiff = diffPool.filter((t) => !avoidSet.has(t.id));
      const pool = freshInDiff.length > 0 ? freshInDiff : diffPool;
      template = rng.pick(pool);
    } else {
      const freshAll = staticTemplates.filter((t) => !avoidSet.has(t.id));
      const pool = freshAll.length > 0 ? freshAll : staticTemplates;
      template = rng.pick(pool);
    }

    const seed = rng.int(1, 100000);
    const spec = templateItemSpec(template, seed);
    const createdItem = await findOrCreateItemInstance(db, {
      id: generateDomainId("itemInstance"),
      templateId: spec.templateId,
      templateVersion: spec.templateVersion,
      seed,
      conceptId,
      prompt: spec.prompt,
      answer: serializeForDb(spec.answer),
      misconceptionAnswers: spec.misconceptionAnswers,
      hints: spec.hints,
      workedExample: spec.workedExample,
      visual: spec.visual,
    });

    return {
      itemInstanceId: createdItem.id,
      step: buildRulesItemScreenStep({
        stepSeq,
        context,
        item: curatedItemView(
          {
            ...spec,
            prompt: createdItem.prompt as RichTextDto,
            visual: (createdItem.visual as VisualSpecDto | null) ?? null,
          },
          createdItem.id,
          conceptId,
        ),
        ...progressMeta,
      }),
    };
  }

  // Never serve non-T1 items in boss battles
  if (context === "boss") {
    throw new EngineError("Boss battles require T1 exact or keyed items", 404, "NO_T1_BOSS_ITEMS");
  }

  // AI-made items replace a fixed curated set (bank or lesson check) that cannot reach
  // "demonstrated" (item-supply.ts), so a thin concept fills up as its pack items earn trust.
  const packFirst = prefersPackItems(
    conceptId,
    (await queryServablePackItems(db, conceptId, context)).length,
  );

  // Fallback 1: authored assessment items in the item bank (each servable under runtime policy)
  const bankItems = servableBankItems(conceptId);
  if (!packFirst && bankItems.length > 0) {
    const spec = bankItemSpec(rng.pick(bankItems));
    const fields = {
      seed: spec.seed,
      conceptId,
      prompt: spec.prompt,
      answer: serializeForDb(spec.answer),
      misconceptionAnswers: spec.misconceptionAnswers,
      hints: spec.hints,
      workedExample: spec.workedExample,
      visual: null,
      templateVersion: spec.templateVersion,
    };
    let createdItem = await findOrCreateItemInstance(db, {
      ...fields,
      id: generateDomainId("itemInstance"),
      templateId: spec.templateId,
    });
    if (!VALID_ITM_ULID_RE.test(createdItem.id) || !Array.isArray(createdItem.prompt)) {
      createdItem = await findOrCreateItemInstance(db, {
        ...fields,
        id: generateDomainId("itemInstance"),
        templateId: `ses_${spec.templateId}`,
      });
    }

    return {
      itemInstanceId: createdItem.id,
      step: buildRulesItemScreenStep({
        stepSeq,
        context,
        item: curatedItemView(
          { ...spec, prompt: createdItem.prompt as RichTextDto },
          createdItem.id,
          conceptId,
        ),
        ...progressMeta,
      }),
    };
  }

  // Fallback 2: the authored lesson for this concept: its check, else its predict question
  const matchingTopic = CURRICULUM_TOPICS.find((t) => t.conceptId === conceptId);
  const matchingLesson = matchingTopic ? LESSON_REGISTRY[matchingTopic.defaultLessonId] : undefined;
  const lessonSpec =
    !packFirst && matchingLesson && isLessonServable(matchingLesson)
      ? lessonItemSpec(matchingLesson, conceptId)
      : null;
  if (lessonSpec) {
    const createdItem = await findOrCreateItemInstance(db, {
      id: generateDomainId("itemInstance"),
      templateId: lessonSpec.templateId,
      templateVersion: lessonSpec.templateVersion,
      seed: lessonSpec.seed,
      conceptId,
      prompt: lessonSpec.prompt,
      answer: serializeForDb(lessonSpec.answer),
      misconceptionAnswers: lessonSpec.misconceptionAnswers,
      hints: lessonSpec.hints,
      workedExample: lessonSpec.workedExample,
      visual: null,
    });
    return {
      itemInstanceId: createdItem.id,
      step: buildRulesItemScreenStep({
        stepSeq,
        context,
        item: curatedItemView(
          { ...lessonSpec, prompt: createdItem.prompt as RichTextDto },
          createdItem.id,
          conceptId,
        ),
        ...progressMeta,
      }),
    };
  }

  // Fallback 3: DB concept — select from active servable pack_items (§A12 / §A20.2 / §A20.6)
  const conceptDb = await getConceptDbRecord(db, conceptId);
  if (!conceptDb) {
    throw new EngineError(`Unknown concept ${conceptId}`, 404, "CONCEPT_NOT_FOUND");
  }

  let servablePackItems = await queryServablePackItems(db, conceptId, context);
  if (
    servablePackItems.length === 0 &&
    conceptDb.courseKind === "generated" &&
    conceptDb.courseStatus === "ready"
  ) {
    await ensureGeneratedCourseAuthoredOnOpen(db, {
      courseId: conceptDb.courseId,
      courseKind: conceptDb.courseKind,
      courseStatus: conceptDb.courseStatus,
    });
    servablePackItems = await queryServablePackItems(db, conceptId, context);
  }

  if (servablePackItems.length === 0) {
    throw new EngineError(SERVER_ERRORS.practiceNotAvailable, 404, "NO_PACK_ITEMS");
  }

  // Content standard v1: review prefers the kit's retrieval items, other practice its questions;
  // challenges join stretch (difficulty 3) practice.
  const rolePool = packPoolFor(servablePackItems, context, targetDiff, packRole);
  const freshPool = rolePool.filter((p) => !avoidSet.has(`pack:${p.id}`));
  const basePool = freshPool.length > 0 ? freshPool : rolePool;
  let picked = basePool[0]!;
  if (preferredTemplateId) {
    const matched = servablePackItems.find(
      (p) => `pack:${p.id}` === preferredTemplateId || p.itemRefId === preferredTemplateId,
    );
    picked = matched ?? rng.pick(basePool);
  } else if (targetDiff !== undefined) {
    const matchingDiff = basePool.filter((p) => p.difficulty === targetDiff);
    const pool = matchingDiff.length > 0 ? matchingDiff : basePool;
    picked = rng.pick(pool);
  } else {
    picked = rng.pick(basePool);
  }

  // A number pattern (content standard §6) is served as a fresh instance: the pattern plus a seed,
  // its answer computed by code. Trust and disputes stay with the pattern's row (packItemId).
  const served = servedPackItem(picked, rng);
  const promptSegments = served.promptSegments;
  const clientInput = served.clientInput;
  const itemId = generateDomainId("itemInstance");
  const createdItem = await findOrCreateItemInstance(db, {
    id: itemId,
    source: "pack",
    packItemId: picked.id,
    templateId: `pack:${picked.id}`,
    templateVersion: 1,
    seed: served.seed,
    conceptId,
    prompt: serializeForDb(promptSegments),
    answer: serializeForDb(served.key),
    misconceptionAnswers: serializeForDb(served.distractorMap) as Record<string, unknown>,
    hints: serializeForDb(served.hints),
    workedExample: serializeForDb(served.workedExample),
    visual: serializeForDb(picked.visual) ?? null,
  });

  const tierInfo = await resolveItemTierInfo(db, createdItem, conceptDb.courseKind);

  return {
    itemInstanceId: createdItem.id,
    step: buildRulesItemScreenStep({
      stepSeq,
      context,
      item: {
        id: createdItem.id,
        conceptId,
        prompt: promptSegments,
        input: clientInput,
        ...(createdItem.visual ? { visual: createdItem.visual as VisualSpecDto } : {}),
      },
      isGeneratedContent: tierInfo.isT3,
      ...(tierInfo.isT3
        ? {
            aiMadeText: aiMadeLabel(
              studentId ? await classTeacherSees(db, studentId, null, conceptId) : false,
            ),
          }
        : {}),
      ...progressMeta,
    }),
  };
}

/** Returns eligible unit bosses for a specific student world. Units without >= 8 T1 items return no boss at all. */
export async function getWorldBosses(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<UnitBossInfoDto[]> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }

  const studentRepo = createStudentRepo(studentId, db);
  const [graph, beliefRows, scopedBattles, allBattles] = await Promise.all([
    loadCourseGraph(worldRow.course.id, db),
    studentRepo.getConceptBeliefs(),
    studentRepo.listBossBattles(worldId),
    studentRepo.listBossBattles(),
  ]);

  const battles = scopedBattles.length > 0 ? scopedBattles : allBattles;
  return computeWorldBossInfos(worldId, graph, beliefRows, battles);
}

class WorldNotFoundEngineError extends EngineError {
  constructor() {
    super("World not found", 404, "WORLD_NOT_FOUND");
  }
}

/** Starts a boss battle inside a specific world and eligible unit. */
/**
 * startUnitBossBattle under the per-learner lock (SPEC §19.8, I7 follow-up A5): abandoning the active
 * session and creating the new one happen in one transaction, so two simultaneous starts can
 * never leave two active sessions.
 */
export async function startUnitBossBattle(
  studentId: string,
  unitId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  return withLearnerLock(db, studentId, (tx) =>
    withSessionItemSeed(newSessionItemSeed(), () =>
      startUnitBossBattleUnlocked(studentId, unitId, worldId, tx),
    ),
  );
}

async function startUnitBossBattleUnlocked(
  studentId: string,
  unitId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError(SERVER_ERRORS.worldArchived, 409, "WORLD_ARCHIVED");
  }

  const bosses = await getWorldBosses(studentId, worldId, db);
  const boss = bosses.find((b) => b.unitId === unitId);
  if (!boss) {
    throw new EngineError(`No boss battle available for unit ${unitId}`, 404, "BOSS_NOT_FOUND");
  }
  if (!boss.unlocked) {
    throw new EngineError(`Boss battle is locked: ${boss.unlockRule}`, 409, "BOSS_LOCKED");
  }

  const graph = await loadCourseGraph(worldRow.course.id, db);
  const unitConcepts = graph.ownConcepts.filter((c) => c.unitId === unitId);
  const eligibleConcepts = unitConcepts
    .filter((c) => hasEnoughT1BossItems([c.id], 1))
    .map((c) => c.id);

  if (eligibleConcepts.length === 0 || !hasEnoughT1BossItems(eligibleConcepts, 8)) {
    throw new EngineError(
      `Unit ${unitId} does not have enough T1 exact or keyed items for a boss battle`,
      404,
      "NO_T1_BOSS_ITEMS",
    );
  }

  const studentRepo = createStudentRepo(studentId, db);
  await settlePendingTries(db, studentId, await studentRepo.abandonActiveSessions());
  await markWorldOpened(studentId, worldId, db);

  const firstConcept = eligibleConcepts[0]!;
  const persona = resolveUnitBossPersona(unitId, boss.unitTitle);

  const { itemInstanceId, step } = await createStepFromItem(
    db,
    firstConcept,
    1,
    undefined,
    "boss",
    2,
    studentId,
    undefined,
    {
      bossHp: 8,
      currentProgress: 1,
      totalProgress: 8,
      title: persona.name,
    },
  );

  const sessionId = generateDomainId("session");
  const bossId = generateDomainId("boss");

  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: "boss",
    focusConceptId: firstConcept,
    status: "active",
    budgetS: 1200,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      itemSeed: currentSessionItemSeed() ?? undefined,
      bossId,
      worldId,
      unitId,
      unitTitle: boss.unitTitle,
      bossName: persona.name,
      conceptIds: eligibleConcepts,
      totalN: 0,
      correctN: 0,
      missedConceptIds: [],
      itemAssistance: {},
    },
  });

  await studentRepo.createBossBattle({
    id: bossId,
    unitId,
    worldId,
    sessionId,
    itemIds: [itemInstanceId],
    correctN: 0,
    status: "active",
  });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "boss",
      focusConceptId: firstConcept,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

/**
 * Deterministic multi-world Daily Quest for today (Asia/Kolkata):
 * built on first request of the day across active ready worlds and kept for the day.
 * Returns null if the student has zero active ready worlds.
 */
export async function getDailyQuest(
  studentId: string,
  db: DbClient = getDb(),
): Promise<QuestDto | null> {
  const studentRepo = createStudentRepo(studentId, db);
  const today = toIstDateString(new Date().toISOString());

  const existingQuest = await studentRepo.getQuest(today);
  if (existingQuest) {
    return {
      id: existingQuest.id,
      questDate: existingQuest.questDate,
      status: existingQuest.status as QuestDto["status"],
      slots: existingQuest.slots as QuestSlot[],
      completedAt: existingQuest.completedAt?.toISOString() ?? null,
    };
  }

  const allWorlds = await listStudentWorlds(db, studentId, { status: "active" });
  const activeReadyWorlds = allWorlds.filter((w) => w.course.status === "ready");
  if (activeReadyWorlds.length === 0) {
    return null;
  }

  const [beliefRows, dueReviews, studentLevel] = await Promise.all([
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
  ]);

  const beliefMap = dbBeliefsToDomainMap(beliefRows);
  const assignedFirst = questAssignedWorldsFirst();
  const graphs = await Promise.all(
    activeReadyWorlds.map(
      async (w) => [w.world.id, await loadCourseGraph(w.course.id, db)] as const,
    ),
  );
  const graphByWorld = new Map<string, LoadedCourseGraph>(graphs);
  const conceptTitles = new Map<string, string>();
  const worldMetaById = new Map(activeReadyWorlds.map((w) => [w.world.id, w]));
  // A practice-only concept whose items the learner has met is never a quest focus again.
  const metPracticeOnly = await metPracticeOnlyFor(
    db,
    studentId,
    graphs.map(([, g]) => g),
  );

  const worldInputs = activeReadyWorlds
    .map((w) => {
      const graph = graphByWorld.get(w.world.id)!;
      if (graph.ownConcepts.length === 0) return null;
      for (const c of graph.ownConcepts) {
        conceptTitles.set(c.id, c.studentTitle);
      }

      return {
        worldId: w.world.id,
        courseId: w.course.id,
        status: w.world.status as "active",
        level: studentLevel,
        startConceptId: w.world.startConceptId,
        lastOpenedAtMs: w.world.lastOpenedAt ? w.world.lastOpenedAt.getTime() : null,
        createdAtMs: w.world.createdAt.getTime(),
        concepts: toDomainConcepts(graph).filter((c) => !metPracticeOnly.has(c.id)),
        // E5: assigned worlds come first (config) and keep the teacher's focus until demonstrated.
        priority: assignedFirst && w.world.assignmentId !== null ? 1 : 0,
        focusConceptId:
          (assignedFocusFor(
            w.world,
            (id) => beliefMap[id as ConceptId]?.status,
            new Set(graph.ownConcepts.map((c) => c.id).filter((id) => !metPracticeOnly.has(id))),
          ) as ConceptId | null) ?? undefined,
      };
    })
    .filter((w): w is NonNullable<typeof w> => w !== null);

  if (worldInputs.length === 0) {
    return null;
  }

  const composed = composeMultiWorldDailyQuest({
    studentId,
    istDate: today,
    worlds: worldInputs,
    beliefs: beliefMap,
    dueReviews: dueReviews.map((r) => ({
      conceptId: r.conceptId,
      dueAt: r.dueAt.toISOString(),
    })),
  });

  if (!composed || composed.slots.length === 0) {
    return null;
  }

  const questSlots: QuestSlot[] = composed.slots.map((s) => {
    const wMeta = worldMetaById.get(s.worldId);
    const cTitle = conceptTitles.get(s.conceptId) ?? s.conceptId;
    const prefix = s.kind === "review" ? "Review" : s.kind === "stretch" ? "Stretch" : "Focus";
    return {
      slotId: `slot_${s.slotIndex + 1}_${s.kind}`,
      worldId: s.worldId,
      worldTitle: wMeta?.course.studentTitle ?? null,
      worldIcon: wMeta?.course.icon ?? null,
      worldColour: wMeta?.category.colour ?? null,
      title: `${prefix}: ${cTitle}`,
      kind: s.kind,
      conceptId: s.conceptId,
      completed: false,
    };
  });

  const questId = generateDomainId("quest");
  const [inserted] = await db
    .insert(quests)
    .values({
      id: questId,
      studentId,
      questDate: today,
      status: "in_progress",
      slots: questSlots as unknown as Record<string, unknown>[],
    })
    .onConflictDoNothing({ target: [quests.studentId, quests.questDate] })
    .returning();

  const stored = inserted ?? (await studentRepo.getQuest(today));
  if (!stored) {
    throw new EngineError("Failed to create daily quest", 500, "QUEST_CREATE_FAILED");
  }

  return {
    id: stored.id,
    questDate: stored.questDate,
    status: stored.status as QuestDto["status"],
    slots: stored.slots as QuestSlot[],
    completedAt: stored.completedAt?.toISOString() ?? null,
  };
}

/**
 * startDailyQuestSession under the per-learner lock (SPEC §19.8, I7 follow-up A5): abandoning the active
 * session and creating the new one happen in one transaction, so two simultaneous starts can
 * never leave two active sessions.
 */
export async function startDailyQuestSession(
  studentId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  return withLearnerLock(db, studentId, (tx) =>
    withSessionItemSeed(newSessionItemSeed(), () => startDailyQuestSessionUnlocked(studentId, tx)),
  );
}

async function startDailyQuestSessionUnlocked(
  studentId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const studentRepo = createStudentRepo(studentId, db);
  const quest = await getDailyQuest(studentId, db);

  if (!quest || quest.slots.length === 0) {
    throw new EngineError(SERVER_ERRORS.addWorldForQuest, 400, "NO_ACTIVE_WORLDS");
  }

  // Resume active quest session if today's quest is already in progress.
  const activeSession = await studentRepo.getActiveSession();
  const counters = (activeSession?.counters as Record<string, unknown> | null) ?? {};
  if (
    activeSession &&
    activeSession.mode === "quest" &&
    activeSession.status === "active" &&
    activeSession.currentStep &&
    counters.questId === quest.id
  ) {
    return {
      session: {
        id: activeSession.id,
        studentId: activeSession.studentId,
        worldId: activeSession.worldId ?? null,
        mode: "quest",
        focusConceptId: (activeSession.focusConceptId as ConceptId) ?? null,
        status: "active",
        budgetS: activeSession.budgetS,
        stepSeq: activeSession.stepSeq,
        startedAt: activeSession.startedAt.toISOString(),
      },
      initialStep: activeSession.currentStep as StepDto,
    };
  }

  if (quest.status === "completed") {
    const firstSlot = quest.slots[0]!;
    return {
      session: {
        id: generateDomainId("session"),
        studentId,
        worldId: firstSlot.worldId ?? null,
        mode: "quest",
        focusConceptId: firstSlot.conceptId ?? null,
        status: "completed",
        budgetS: 600,
        stepSeq: quest.slots.length,
        startedAt: new Date().toISOString(),
      },
      initialStep: buildRulesSummaryScreenStep({
        stepSeq: quest.slots.length,
        context: "quest",
        line: SCREEN_COPY.questDoneLine,
        itemsDone: quest.slots.length,
        sparksEarned: 0,
        changedSkills: await summarySkillRows(
          db,
          studentId,
          Array.from(
            new Set(quest.slots.map((s) => s.conceptId).filter((c): c is ConceptId => Boolean(c))),
          ),
        ),
        note: SCREEN_COPY.questDoneLine,
      }),
    };
  }

  await settlePendingTries(db, studentId, await studentRepo.abandonActiveSessions());
  const firstSlot = quest.slots.find((s) => !s.completed) ?? quest.slots[0]!;
  if (!firstSlot.conceptId) {
    throw new EngineError("Quest slot is missing conceptId", 500, "QUEST_INVALID_SLOT");
  }

  const { step } = await createStepFromItem(
    db,
    firstSlot.conceptId,
    1,
    undefined,
    "quest",
    undefined,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const slotIndex = quest.slots.findIndex((s) => s.slotId === firstSlot.slotId);

  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId: firstSlot.worldId ?? null,
    mode: "quest",
    focusConceptId: firstSlot.conceptId,
    status: "active",
    budgetS: 600,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      itemSeed: currentSessionItemSeed() ?? undefined,
      questId: quest.id,
      slotIndex: Math.max(slotIndex, 0),
      slots: quest.slots,
      completedSteps: 0,
      correctN: 0,
      itemAssistance: {},
    },
  });

  await studentRepo.updateQuest(quest.id, { sessionId });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "quest",
      focusConceptId: firstSlot.conceptId,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

/** Runs Quick Check independently per world using that world's course concept graph. */
/**
 * startWorldQuickCheck under the per-learner lock (SPEC §19.8, I7 follow-up A5): abandoning the active
 * session and creating the new one happen in one transaction, so two simultaneous starts can
 * never leave two active sessions.
 */
export async function startWorldQuickCheck(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  return withLearnerLock(db, studentId, (tx) =>
    withSessionItemSeed(newSessionItemSeed(), () =>
      startWorldQuickCheckUnlocked(studentId, worldId, tx),
    ),
  );
}

async function startWorldQuickCheckUnlocked(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError(SERVER_ERRORS.worldArchived, 409, "WORLD_ARCHIVED");
  }
  if (worldRow.course.status !== "ready") {
    throw new EngineError(SERVER_ERRORS.worldNotReady, 409, "COURSE_NOT_READY");
  }

  const graph = await loadCourseGraph(worldRow.course.id, db);
  if (graph.ownConcepts.length === 0) {
    throw new EngineError("Course has no concepts yet", 400, "EMPTY_COURSE");
  }

  const studentRepo = createStudentRepo(studentId, db);
  await settlePendingTries(db, studentId, await studentRepo.abandonActiveSessions());
  await markWorldOpened(studentId, worldId, db);

  const studentLevel = await deriveStudentLevel(db, studentId);
  const domainConcepts = toDomainConcepts(graph);
  const qc = createQuickCheck(studentLevel, domainConcepts);
  const startConceptId = qc.currentConceptId ?? graph.ownConcepts[0]!.id;

  const { step } = await createStepFromItem(
    db,
    startConceptId,
    1,
    undefined,
    "quick_check",
    2,
    studentId,
  );

  const sessionId = generateDomainId("session");
  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: "quick_check",
    focusConceptId: startConceptId,
    status: "active",
    budgetS: 600,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      itemSeed: currentSessionItemSeed() ?? undefined,
      worldId,
      courseId: worldRow.course.id,
      quickCheckState: qc,
      completedSteps: 0,
      correctN: 0,
      itemAssistance: {},
    },
  });

  return {
    session: {
      id: createdSession.id,
      studentId: createdSession.studentId,
      worldId: createdSession.worldId,
      mode: "quick_check",
      focusConceptId: startConceptId,
      status: "active",
      budgetS: createdSession.budgetS,
      stepSeq: createdSession.stepSeq,
      startedAt: createdSession.startedAt.toISOString(),
    },
    initialStep: step,
  };
}

export async function initSolveWithMe(
  studentId: string,
  req: SolveInitRequest,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  deps: Omit<SolveChatDeps, "env"> = {},
): Promise<SolveInitResponse> {
  // E4.1: one eligibility rule (server/solve/eligibility.ts). Guided mode is the authored
  // explanation with no model call; E4.2 opens a recall-first chat thread on top of it for
  // learners the table allows, and falls back to guided mode whenever a gate refuses.
  const access = await getSolveWithMeAccess(studentId, db, env);
  if (!access.allowed) {
    throw new EngineError(access.message, 403, access.code);
  }

  const allConcepts = await db
    .select()
    .from(conceptsTable)
    .orderBy(asc(conceptsTable.topoOrder), asc(conceptsTable.id));
  if (allConcepts.length === 0) {
    throw new EngineError("No concepts configured yet", 500, "NO_CONCEPTS");
  }

  let chosenConcept =
    (req.conceptId ? allConcepts.find((c) => c.id === req.conceptId) : undefined) ?? undefined;

  if (!chosenConcept && req.text) {
    const matchedCuratedId = matchCuratedConceptByProblemText(req.text);
    if (matchedCuratedId) {
      chosenConcept = allConcepts.find((c) => c.id === matchedCuratedId);
    }
  }

  if (!chosenConcept && req.text) {
    const tokens = req.text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    let bestScore = 0;
    for (const c of allConcepts) {
      const hay = `${c.title} ${c.studentTitle} ${c.description}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        chosenConcept = c;
      }
    }
  }

  if (!chosenConcept) {
    const studentWorlds = await listStudentWorlds(db, studentId);
    const focusId = studentWorlds.find((w) => w.world.focusConceptId)?.world.focusConceptId;
    chosenConcept =
      (focusId ? allConcepts.find((c) => c.id === focusId) : undefined) ?? allConcepts[0]!;
  }

  const expObj = EXPLANATIONS[chosenConcept.id] ?? buildGenericExplanation(chosenConcept);

  const threadId = `slv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const initialStep = buildRulesExplanationScreenStep({
    stepSeq: 1,
    context: "solve_followup",
    route: "picture",
    body: [...expObj.picture] as RichTextDto,
    source: "authored",
  });

  const guided: SolveInitResponse = {
    threadId,
    conceptId: chosenConcept.id,
    conceptTitle: chosenConcept.studentTitle,
    restated: req.text
      ? fillText(SERVER_TEXT.restatedProblem, { text: req.text })
      : fillText(SERVER_TEXT.restatedConcept, { title: chosenConcept.studentTitle }),
    problemType: req.problemType ?? "arithmetic",
    initialStep,
    mode: "guided",
    notice: null,
    noticeRef: null,
  };
  if (access.mode !== "chat") {
    // Session 10: with the model off, one line from en.json; the screen offers practice.
    return access.modelOff
      ? { ...guided, notice: refText(MODEL_OFF_NOTICE), noticeRef: MODEL_OFF_NOTICE }
      : guided;
  }
  if (!req.text?.trim()) return guided;

  const chat = await startSolveChat({
    studentId,
    text: req.text,
    conceptId: chosenConcept.id,
    db,
    deps: { ...deps, env },
  });
  if (chat.mode === "guided") {
    return {
      ...guided,
      notice: chat.notice ? refText(chat.notice) : null,
      noticeRef: chat.notice,
    };
  }
  return { ...guided, threadId: chat.threadId, restated: chat.restated, mode: "chat" };
}

const ITEM_DELIVERY_ACTIONS = new Set([
  "DIAGNOSE",
  "RETRIEVAL_REVIEW",
  "REVIEW_PREREQUISITE",
  "GUIDED_PRACTICE",
  "INDEPENDENT_PRACTICE",
  "CHALLENGE",
  "REQUEST_REVIEW",
]);

function getActionPreferenceTemplates(
  plan: LessonPlan,
  currentItemTemplateId?: string,
): string | undefined {
  const prefs = plan.itemPolicy?.preferTemplates ?? [];
  if (prefs.length === 0) return undefined;
  return prefs.find((t) => t !== currentItemTemplateId) ?? prefs[0];
}

async function materializeItemPayloadForIntel(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly fallbackConceptId: ConceptId;
    readonly stepSeq: number;
    readonly decision: NextStepOutput;
    readonly mode: "learn" | "review" | "explore";
    readonly courseKind: string;
    readonly plan: LessonPlan;
    readonly currentItemTemplateId?: string;
    readonly avoidTemplateIds?: readonly string[];
  },
): Promise<ResolvedItemPayload | null> {
  if (!ITEM_DELIVERY_ACTIONS.has(params.decision.action)) {
    return null;
  }
  const targetConceptId = (params.decision.params.conceptId ??
    params.fallbackConceptId) as ConceptId;
  const stepCtx = params.mode === "review" ? "review" : "learn";
  const preferredTpl = getActionPreferenceTemplates(params.plan, params.currentItemTemplateId);
  const { itemInstanceId, step: rawStep } = await createStepFromItem(
    db,
    targetConceptId,
    params.stepSeq,
    preferredTpl,
    stepCtx,
    params.decision.params.difficulty,
    params.studentId,
    params.avoidTemplateIds,
    undefined,
    params.decision.action === "RETRIEVAL_REVIEW"
      ? "retrieval"
      : params.decision.action === "CHALLENGE"
        ? "challenge"
        : undefined,
  );
  const [itemRow, packContent] = await Promise.all([
    getItemInstance(db, itemInstanceId),
    loadConceptPackContentForResolution(db, targetConceptId, params.mode),
  ]);
  const rawView = extractItemViewFromStep(rawStep);
  if (!itemRow || !rawView) return null;
  const tierInfo = await resolveItemTierInfo(db, itemRow, params.courseKind);
  return buildResolvedItemPayload(itemRow, rawView.input, tierInfo.isT3, packContent);
}

export type StartLearningSessionOptions = StartSessionRequest;

/**
 * startLearningSession under the per-learner lock (SPEC §19.8, I7 follow-up A5): abandoning the active
 * session and creating the new one happen in one transaction, so two simultaneous starts can
 * never leave two active sessions.
 */
export async function startLearningSession(
  studentId: string,
  options: StartLearningSessionOptions,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  return withLearnerLock(db, studentId, (tx) =>
    withSessionItemSeed(newSessionItemSeed(), () =>
      startLearningSessionUnlocked(studentId, options, tx),
    ),
  );
}

async function startLearningSessionUnlocked(
  studentId: string,
  options: StartLearningSessionOptions,
  db: DbClient = getDb(),
): Promise<StartSessionResponse> {
  if (options.mode === "quest") {
    return startDailyQuestSession(studentId, db);
  }
  if (options.mode === "quick_check") {
    if (!options.worldId) {
      throw new EngineError("worldId is required for quick_check", 400, "WORLD_ID_REQUIRED");
    }
    return startWorldQuickCheck(studentId, options.worldId, db);
  }
  if (options.mode === "boss") {
    if (!options.worldId) {
      throw new EngineError("worldId is required for boss battles", 400, "WORLD_ID_REQUIRED");
    }
    const worldRow = await getStudentWorld(db, studentId, options.worldId);
    if (!worldRow) throw new WorldNotFoundEngineError();
    const graph = await loadCourseGraph(worldRow.course.id, db);
    const requestedConcept = options.conceptId ?? options.focusConceptId;
    const matchedConcept = requestedConcept
      ? graph.ownConcepts.find((c) => c.id === requestedConcept)
      : undefined;
    const bosses = await getWorldBosses(studentId, options.worldId, db);
    const unitId =
      matchedConcept?.unitId ?? bosses.find((b) => b.unlocked)?.unitId ?? bosses[0]?.unitId;
    if (!unitId) {
      throw new EngineError("No eligible boss unit in this world", 404, "BOSS_NOT_FOUND");
    }
    return startUnitBossBattle(studentId, unitId, options.worldId, db);
  }

  const studentRepo = createStudentRepo(studentId, db);
  await settlePendingTries(db, studentId, await studentRepo.abandonActiveSessions());

  if (options.mode === "diagnostic") {
    const studentWorlds = await listStudentWorlds(db, studentId);
    const targetWorld =
      (options.worldId ? await getStudentWorld(db, studentId, options.worldId) : undefined) ??
      studentWorlds.find((w) => w.world.status === "active" && w.course.status === "ready");
    if (!targetWorld) {
      throw new EngineError(SERVER_ERRORS.addWorldForCheck, 400, "NO_ACTIVE_WORLDS");
    }

    const [graph, existingBeliefsList, studentLevel] = await Promise.all([
      loadCourseGraph(targetWorld.course.id, db),
      studentRepo.getConceptBeliefs(),
      deriveStudentLevel(db, studentId),
    ]);
    const domainConcepts = toDomainConcepts(graph);
    const existingBeliefs: Partial<Record<ConceptId, Belief["status"]>> = {};
    for (const b of existingBeliefsList) {
      existingBeliefs[b.conceptId] = b.status as Belief["status"];
    }

    const diag = createDiagnostic({
      level: studentLevel,
      existingBeliefs,
      concepts: domainConcepts,
    });
    const focusConceptId = diag.currentConceptId ?? graph.ownConcepts[0]?.id;
    if (!focusConceptId) {
      throw new EngineError("World course has no concepts yet", 400, "EMPTY_COURSE");
    }

    await markWorldOpened(studentId, targetWorld.world.id, db);
    const { step } = await createStepFromItem(
      db,
      focusConceptId,
      1,
      undefined,
      "diagnostic",
      undefined,
      studentId,
    );
    const sessionId = generateDomainId("session");
    const createdSession = await studentRepo.createSession({
      id: sessionId,
      worldId: targetWorld.world.id,
      mode: "diagnostic",
      focusConceptId,
      status: "active",
      budgetS: options.budgetS ?? 900,
      stepSeq: 1,
      currentStep: serializeForDb(step) as Record<string, unknown>,
      counters: {
        itemSeed: currentSessionItemSeed() ?? undefined,
        startedFromPwa: Boolean(options.startedFromPwa),
        worldId: targetWorld.world.id,
        courseId: targetWorld.course.id,
        diagnosticState: diag,
        completedSteps: 0,
        correctN: 0,
      },
    });

    return {
      session: {
        id: createdSession.id,
        studentId: createdSession.studentId,
        worldId: createdSession.worldId,
        mode: "diagnostic",
        focusConceptId,
        status: "active",
        budgetS: createdSession.budgetS,
        stepSeq: createdSession.stepSeq,
        startedAt: createdSession.startedAt.toISOString(),
      },
      initialStep: step,
    };
  }

  // learn / review / explore / solve_followup require a valid worldId owned by the student
  if (
    (options.mode === "learn" || options.mode === "review" || options.mode === "explore") &&
    !options.worldId
  ) {
    throw new EngineError(
      `worldId is required for ${options.mode} sessions`,
      400,
      "WORLD_ID_REQUIRED",
    );
  }

  const worldId = options.worldId;
  if (!worldId) {
    throw new EngineError("worldId is required", 400, "WORLD_ID_REQUIRED");
  }

  const worldRow = await getStudentWorld(db, studentId, worldId);
  if (!worldRow) {
    throw new WorldNotFoundEngineError();
  }
  if (worldRow.world.status === "archived") {
    throw new EngineError(SERVER_ERRORS.worldArchived, 409, "WORLD_ARCHIVED");
  }
  if (worldRow.course.status !== "ready") {
    throw new EngineError(
      worldRow.course.status === "preparing"
        ? SERVER_ERRORS.worldGettingReady
        : SERVER_ERRORS.worldUnavailable,
      409,
      "COURSE_NOT_READY",
    );
  }

  const [beliefRows, studentLevel, intelCtx] = await Promise.all([
    studentRepo.getConceptBeliefs(),
    deriveStudentLevel(db, studentId),
    resolveStudentIntelContext(db, studentId),
  ]);

  // §A20.6: Ensure pre-I6 generated courses are authored before snapshot/session start.
  await ensureGeneratedCourseAuthoredOnOpen(db, {
    courseId: worldRow.course.id,
    courseKind: worldRow.course.kind,
    courseStatus: worldRow.course.status,
    gradeBand: studentLevel,
  });

  const graph = await loadCourseGraph(worldRow.course.id, db);

  if (graph.ownConcepts.length === 0) {
    throw new EngineError(SERVER_ERRORS.worldNoConcepts, 400, "EMPTY_COURSE");
  }

  const requestedConceptId = options.conceptId ?? options.focusConceptId;
  let focusConceptId: ConceptId;

  if (requestedConceptId) {
    if (!graph.conceptIds.has(requestedConceptId)) {
      throw new EngineError(
        `Concept ${requestedConceptId} does not belong to this world`,
        400,
        "CONCEPT_NOT_IN_WORLD",
      );
    }
    focusConceptId = requestedConceptId;
  } else {
    // A practice-only concept whose items the learner has met is never the focus again.
    const met = await metPracticeOnlyConcepts(
      db,
      studentId,
      graph.ownConcepts.map((c) => c.id),
    );
    const domainConcepts = toDomainConcepts(graph).filter((c) => !met.has(c.id));
    const beliefMap = dbBeliefsToDomainMap(beliefRows);
    // E5: a teacher's focus concept leads until the learner demonstrates it.
    const assignedFocus = assignedFocusFor(
      worldRow.world,
      (id) => beliefMap[id as ConceptId]?.status,
      new Set(graph.ownConcepts.map((c) => c.id).filter((id) => !met.has(id))),
    );
    const computed =
      (assignedFocus as ConceptId | null) ??
      focusConcept(
        { level: studentLevel, startConceptId: worldRow.world.startConceptId },
        beliefMap,
        domainConcepts,
      );
    focusConceptId = computed === "COURSE_COMPLETE" ? graph.ownConcepts[0]!.id : computed;
  }

  await markWorldOpened(studentId, worldId, db);

  // Show–Guide–Solo (method-1.0) in live sessions for any concept with Content Standard v2 content.
  const methodSettings = readMethodSettings();
  if (methodSettings.enabled && (options.mode === "learn" || options.mode === "explore")) {
    const loadedV2 = await loadV2ConceptFromDb(db, focusConceptId);
    if (loadedV2) {
      return startMethodV1LiveSession({
        db,
        studentId,
        worldId,
        focusConceptId,
        mode: options.mode,
        budgetS: options.budgetS ?? 900,
        loadedV2,
        settings: methodSettings,
        startedFromPwa: Boolean(options.startedFromPwa),
      });
    }
  }

  // A concept with too few questions to be demonstrated gets one author job (item-supply.ts).
  await queueAuthorJobIfNeeded(db, focusConceptId);

  const sessionId = generateDomainId("session");

  if (isIntelRuntimeMode(options.mode)) {
    const beliefMap = dbBeliefsToDomainMap(beliefRows);
    const focusNode = graph.allConcepts.find((c) => c.id === focusConceptId);
    const focusBeliefRow = beliefRows.find((b) => b.conceptId === focusConceptId);
    const entryMode =
      options.mode === "explore"
        ? "explore"
        : options.mode === "review"
          ? "review"
          : worldRow.world.lastOpenedAt
            ? "continue"
            : "start";

    const snapshot = await buildSessionSnapshot(db, {
      studentId,
      worldId,
      conceptId: focusConceptId,
      mode: options.mode,
      entry: entryMode,
      budgetSeconds: options.budgetS ?? 900,
      graph,
      beliefsMap: beliefMap,
      courseKind: worldRow.course.kind,
      aiRephraseAllowed: false,
    });

    const compiled = await getOrCompileSessionPlan(db, {
      studentId,
      worldId,
      conceptId: focusConceptId,
      mode: options.mode,
      contentVersion: worldRow.course.contentVersion,
      snapshot,
      beliefIndependentN: focusBeliefRow?.independentN ?? 0,
      allowBetaComponents: intelCtx.allowBetaComponents,
      intelMode: intelCtx.intelMode,
      sessionId,
    });

    const initRuntime = createInitialRuntimeState(snapshot);
    const decision = evaluateIntelNextStep(
      compiled.plan,
      initRuntime,
      { type: "session_start" },
      {
        snapshot,
        basis: compiled.basis,
        cohortAllowBeta: intelCtx.allowBetaComponents,
        contentVersion: worldRow.course.contentVersion,
        aiRephraseAllowed: false,
      },
    );

    const [itemPayload, packContent] = await Promise.all([
      materializeItemPayloadForIntel(db, {
        studentId,
        fallbackConceptId: focusConceptId,
        stepSeq: 1,
        decision,
        mode: options.mode,
        courseKind: worldRow.course.kind,
        plan: compiled.plan,
      }),
      loadConceptPackContentForResolution(db, focusConceptId, options.mode),
    ]);

    const titleById = new Map(
      graph.allConcepts.map((c) => [
        c.id,
        { studentTitle: c.studentTitle, description: c.description },
      ]),
    );

    const resolved = resolveScreenStep({
      classTeacherSees: await classTeacherSees(db, studentId, worldId, focusConceptId),
      decision,
      abstractScreen: decision.screen,
      snapshot,
      stepSeq: 1,
      mode: options.mode,
      planSource: compiled.source,
      studentGoal: compiled.plan.studentGoal,
      mood: compiled.plan.voice.mood,
      progress: { current: 1, total: 5, title: focusNode?.studentTitle },
      item: itemPayload,
      packExplanations: packContent.packExplanations,
      packMisconceptions: packContent.packMisconceptions,
      isPackT3: packContent.isPackT3,
      conceptTitleById: titleById,
    });
    await recordLeaksBlocked(db, studentId, null, resolved.leaksBlocked);

    const returnedStep: StepDto = resolved.step;

    const itemAssistanceComponents: Record<string, ShownComponentRecord[]> = {};
    if (resolved.activeItemId) {
      itemAssistanceComponents[resolved.activeItemId] = [...resolved.itemShownComponents];
    }

    const createdSession = await studentRepo.createSession({
      id: sessionId,
      worldId,
      mode: options.mode,
      focusConceptId,
      planId: compiled.planId,
      status: "active",
      budgetS: options.budgetS,
      stepSeq: 1,
      currentStep: serializeForDb(resolved.step) as Record<string, unknown>,
      beatCursor: serializeForDb(decision.state) as Record<string, unknown>,
      moveUses: serializeForDb(decision.state.moveUses) as Record<string, unknown>,
      caps: serializeForDb({
        maxExplanations: compiled.plan.pacing.maxExplanations,
        breakAfterMisses: compiled.plan.pacing.breakAfterMisses,
      }) as Record<string, unknown>,
      counters: serializeForDb({
        itemSeed: currentSessionItemSeed() ?? undefined,
        startedFromPwa: Boolean(options.startedFromPwa),
        worldId,
        courseId: worldRow.course.id,
        courseKind: worldRow.course.kind,
        contentVersion: worldRow.course.contentVersion,
        intelSnapshot: snapshot,
        intelBasis: compiled.basis,
        intelPlanId: compiled.planId,
        intelPlan: compiled.plan,
        intelPlanSource: compiled.source,
        replansUsed: 0,
        activeItemStartStepSeq: resolved.activeItemId ? 1 : 0,
        completedSteps: 0,
        correctN: 0,
        consecutiveIndependentCorrect: 0,
        consecutiveIncorrect: 0,
        remediationCount: 0,
        recentTemplateIds: [],
        prereqRouteTaken: false,
        itemAssistance: {},
        itemAssistanceComponents,
      }) as Record<string, unknown>,
    });

    await recordIntelDecisionTrace(studentRepo, {
      id: generateDomainId("decision"),
      sessionId,
      decision,
      planId: compiled.planId,
      stepSeq: 1,
      conceptId: focusConceptId,
      unitId: focusNode?.unitId ?? worldRow.course.id,
      mode: options.mode,
      snapshotHash: compiled.basisHash,
    });

    if (intelCtx.intelMode === "shadow") {
      const shadowRun = await runShadowDryRunStep(db, {
        studentId,
        sessionId,
        worldId,
        conceptId: focusConceptId,
        mode: options.mode,
        contentVersion: worldRow.course.contentVersion,
        unitId: focusNode?.unitId ?? worldRow.course.id,
        stepSeq: 1,
        snapshot,
        runtimeEvent: { type: "session_start" },
        shadowCursor: null,
        allowBetaComponents: intelCtx.allowBetaComponents,
      });
      if (shadowRun.nextCursor) {
        await studentRepo.updateSession(sessionId, {
          counters: serializeForDb({
            ...(createdSession.counters as Record<string, unknown>),
            shadowCursor: shadowRun.nextCursor,
          }) as Record<string, unknown>,
        });
      }
    }

    return {
      session: {
        id: createdSession.id,
        studentId: createdSession.studentId,
        worldId: createdSession.worldId,
        mode: createdSession.mode as LearningSessionDto["mode"],
        focusConceptId: (createdSession.focusConceptId as ConceptId) ?? null,
        status: "active",
        budgetS: createdSession.budgetS,
        stepSeq: createdSession.stepSeq,
        startedAt: createdSession.startedAt.toISOString(),
      },
      initialStep: returnedStep,
    };
  }

  const context = "learn" as const;
  const { step } = await createStepFromItem(
    db,
    focusConceptId,
    1,
    undefined,
    context,
    undefined,
    studentId,
  );

  const createdSession = await studentRepo.createSession({
    id: sessionId,
    worldId,
    mode: options.mode,
    focusConceptId,
    status: "active",
    budgetS: options.budgetS,
    stepSeq: 1,
    currentStep: serializeForDb(step) as Record<string, unknown>,
    counters: {
      itemSeed: currentSessionItemSeed() ?? undefined,
      startedFromPwa: Boolean(options.startedFromPwa),
      worldId,
      courseId: worldRow.course.id,
      courseKind: worldRow.course.kind,
      completedSteps: 0,
      correctN: 0,
      consecutiveIndependentCorrect: 0,
      consecutiveIncorrect: 0,
      remediationCount: 0,
      recentTemplateIds: [],
      prereqRouteTaken: false,
      activeItemStartStepSeq: 1,
    },
  });

  const sessionDto: LearningSessionDto = {
    id: createdSession.id,
    studentId: createdSession.studentId,
    worldId: createdSession.worldId,
    mode: createdSession.mode as LearningSessionDto["mode"],
    focusConceptId: (createdSession.focusConceptId as ConceptId) ?? null,
    status: "active",
    budgetS: createdSession.budgetS,
    stepSeq: createdSession.stepSeq,
    startedAt: createdSession.startedAt.toISOString(),
  };

  return {
    session: sessionDto,
    initialStep: step,
  };
}

/**
 * Summary "changed skills" rows from the learner's stored beliefs (every status a learner sees
 * traces back to evidence); a concept with no evidence yet is `not_assessed`.
 */
async function summarySkillRows(
  db: DbClient,
  studentId: string,
  conceptIds: readonly string[],
): Promise<Array<{ conceptId: ConceptId; title: string; status: BeliefStatus }>> {
  if (conceptIds.length === 0) return [];
  const [beliefRows, conceptRows] = await Promise.all([
    db
      .select({ conceptId: conceptBeliefs.conceptId, status: conceptBeliefs.status })
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, studentId),
          inArray(conceptBeliefs.conceptId, [...conceptIds]),
        ),
      ),
    db
      .select({ id: conceptsTable.id, studentTitle: conceptsTable.studentTitle })
      .from(conceptsTable)
      .where(inArray(conceptsTable.id, [...conceptIds])),
  ]);
  const statusById = new Map(beliefRows.map((r) => [r.conceptId, r.status as BeliefStatus]));
  const titleById = new Map(conceptRows.map((r) => [r.id, r.studentTitle]));
  return conceptIds.map((cid) => ({
    conceptId: cid as ConceptId,
    title: titleById.get(cid) ?? CONCEPTS_BY_ID[cid as ConceptId]?.studentTitle ?? cid,
    status: statusById.get(cid) ?? "not_assessed",
  }));
}

/**
 * D-I4 / F4: the AI-made label tells a learner to tell their teacher only where a class teacher
 * sees this work (a class learner on school subjects); elsewhere disputes go to Gaps staff.
 */
async function classTeacherSees(
  db: DbClient,
  studentId: string,
  worldId: string | null | undefined,
  conceptId: string | null | undefined,
): Promise<boolean> {
  return (await classTeacherCohortFor(studentId, { worldId, conceptId }, db)) !== null;
}

export async function processSessionAttempt(
  studentId: string,
  sessionId: string,
  payload: SubmitAttemptRequest,
  rootDb: DbClient = getDb(),
): Promise<SubmitAttemptResponse> {
  // Seeded item selection: the session's stored item seed (set once at creation, so it is read
  // before the locks).
  // Session 12: review approvals, loaded before the locks (servability checks read them).
  await ensureContentApprovals();
  const itemSeed = await readSessionItemSeed(rootDb, sessionId);
  return withSessionItemSeed(itemSeed, () =>
    rootDb.transaction(async (tx) => {
      const db = tx as unknown as DbClient;
      // Per-learner lock first, then the per-session lock (SPEC §19.8; lock order never inverts).
      await lockLearner(tx, studentId);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
      );

      const studentRepo = createStudentRepo(studentId, db);
      const session = await studentRepo.getSession(sessionId);

      if (!session) {
        throw new EngineError("Learning session not found", 404, "SESSION_NOT_FOUND");
      }

      // 1. Idempotency check FIRST
      const existingAttempt = await db
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.sessionId, sessionId),
            eq(attempts.clientAttemptId, payload.clientAttemptId),
          ),
        )
        .limit(1);

      if (existingAttempt[0]) {
        const cached = existingAttempt[0].response as Record<string, unknown> | null;
        if (cached && Object.keys(cached).length > 0) {
          return cached as unknown as SubmitAttemptResponse;
        }
        const sparksTotal = await studentRepo.getSparksTotal();
        const storedStep = (session.currentStep as StepDto | null) ?? null;
        const reconstructed: SubmitAttemptResponse = {
          attemptId: existingAttempt[0].id,
          outcome: existingAttempt[0].outcome as SubmitAttemptResponse["outcome"],
          misconceptionId: existingAttempt[0].misconceptionId as MisconceptionId | null,
          feedback: SERVER_TEXT.answerAlreadyRecorded,
          tryAgain: false,
          teachingAction: "INDEPENDENT_PRACTICE",
          nextStep: session.status === "completed" ? null : storedStep,
          sparksAwarded: 0,
          totalSparks: sparksTotal,
          comebackCard: null,
          sessionCompleted: session.status === "completed",
        };
        await db
          .update(attempts)
          .set({ response: serializeForDb(reconstructed) as Record<string, unknown> })
          .where(eq(attempts.id, existingAttempt[0].id));
        return reconstructed;
      }

      if (isMethodV1LiveSession(session)) {
        return processMethodV1LiveAttempt(db, studentId, session, payload);
      }

      if (session.status !== "active") {
        throw new EngineError(SERVER_ERRORS.sessionInactive, 400, "SESSION_INACTIVE");
      }

      const currentCounters = (session.counters as Record<string, unknown> | null) ?? {};

      // 2. Validate active item matches payload (extracts from both Screen and legacy Step shapes)
      const currentStepItem =
        extractItemViewFromStep(session.currentStep) ??
        (currentCounters.pendingRetryItemView as ItemViewDto | undefined) ??
        null;
      if (!currentStepItem?.id) {
        throw new EngineError("No active item in current step", 409, "NO_ACTIVE_ITEM");
      }
      if (payload.itemInstanceId !== currentStepItem.id) {
        throw new EngineError(
          "Submitted item does not match the current session item",
          409,
          "ITEM_MISMATCH",
        );
      }

      const item = await getItemInstance(db, payload.itemInstanceId);
      if (!item) {
        throw new EngineError("Item instance not found", 404, "ITEM_NOT_FOUND");
      }

      const conceptId = item.conceptId as ConceptId;
      const misconceptions = deserializeMisconceptions(item.misconceptionAnswers);

      const isDiagnostic = session.mode === "diagnostic";
      const isBoss = session.mode === "boss";
      const isQuickCheck = session.mode === "quick_check";
      const isQuest = session.mode === "quest";

      const activeItemStartStepSeq =
        typeof currentCounters.activeItemStartStepSeq === "number" &&
        currentCounters.activeItemStartStepSeq > 0
          ? currentCounters.activeItemStartStepSeq
          : session.stepSeq;

      const priorStepAttempts = await db
        .select({ outcome: attempts.outcome })
        .from(attempts)
        .where(
          and(
            eq(attempts.sessionId, sessionId),
            gte(attempts.stepSeq, activeItemStartStepSeq),
            eq(attempts.itemInstanceId, item.id),
          ),
        );
      const priorSubstantiveIncorrect = priorStepAttempts.filter(
        (a) => a.outcome === "incorrect",
      ).length;
      const maxTries = isDiagnostic || isBoss || isQuickCheck ? 1 : 2;
      if (priorSubstantiveIncorrect >= maxTries) {
        throw new EngineError(SERVER_ERRORS.itemAlreadyResolved, 409, "ITEM_ALREADY_RESOLVED");
      }
      const effectiveTryNo: 1 | 2 = priorSubstantiveIncorrect === 0 ? 1 : 2;

      // 4. Exact / keyed / quantity verification & misconception matching
      const verifyResult = verifyStoredItemAnswer(item.answer, payload.rawAnswer, misconceptions);
      const outcome = verifyResult.outcome;

      const allStudentAttempts = await studentRepo.getAllAttempts();
      const conceptAttempts = allStudentAttempts.filter((a) => a.conceptId === conceptId);

      let detection: ReturnType<typeof detectMisconception> = {
        primaryMisconceptionId: null,
        candidates: [],
        confidence: "unclassified",
        evidenceCount: 0,
        isRecurring: false,
      };

      let misconceptionId: string | null = verifyResult.misconceptionId ?? null;
      if (!verifyResult.isPackOrKeyed && outcome === "incorrect") {
        const answerSpec = deserializeAnswerSpec(item.answer);

        let candidateVal: MisconceptionValue = payload.rawAnswer;
        const parsedObj = verifyResult.parsed as { value?: unknown } | undefined;
        if (parsedObj?.value !== undefined) {
          const val = parsedObj.value;
          if (typeof val === "string") {
            candidateVal = val;
          } else if (val && typeof val === "object" && "n" in val && "d" in val) {
            candidateVal = val as MisconceptionValue;
          }
        }

        let correctVal: MisconceptionValue = rational(1n, 1n);
        if (answerSpec.kind === "order") {
          correctVal = answerSpec.value[0] ?? payload.rawAnswer;
        } else if (answerSpec.kind === "choice") {
          correctVal = answerSpec.value;
        } else {
          correctVal = answerSpec.value;
        }

        detection = detectMisconception(
          conceptId,
          candidateVal,
          correctVal,
          misconceptions,
          conceptAttempts.map((a) => ({
            outcome: a.outcome as "correct" | "incorrect" | "unparseable" | "not_simplified",
            misconceptionId: a.misconceptionId ? (a.misconceptionId as MisconceptionId) : undefined,
          })),
          payload.rawAnswer,
          getConceptHeuristicMisconceptions,
        );
        misconceptionId = detection.primaryMisconceptionId ?? verifyResult.misconceptionId ?? null;
      } else if (outcome !== "incorrect") {
        misconceptionId = null;
      }

      const isFormatRetry = outcome === "unparseable" || outcome === "not_simplified";
      const isResolved =
        !isFormatRetry &&
        (isDiagnostic || isBoss || isQuickCheck || outcome === "correct" || effectiveTryNo >= 2);
      const tryAgain = !isResolved;

      const questSlotsForAttempt = (currentCounters.slots as QuestSlot[] | undefined) ?? [];
      const slotIndexForAttempt = (currentCounters.slotIndex as number | undefined) ?? 0;
      const attemptWorldId = isQuest
        ? (questSlotsForAttempt[slotIndexForAttempt]?.worldId ?? session.worldId ?? null)
        : (session.worldId ?? null);

      // Authoritative evidence grade & content tier (§A5 / invariant I13)
      const conceptMeta = await getConceptDbRecord(db, conceptId);
      const tierInfo = await resolveItemTierInfo(db, item, conceptMeta?.courseKind, studentId);
      const isGeneratedContent = tierInfo.isT3;
      const contentTier: "T1" | "T3" = tierInfo.contentTier;
      const evidenceGrade: "E1" | "E2" = tierInfo.evidenceGrade;

      // Authoritative assistance from what was shown on screen with the item (invariant I18)
      const shownComponentsMap =
        (currentCounters.itemAssistanceComponents as
          Record<string, ShownComponentRecord[]> | undefined) ?? {};
      const shownOnItem = shownComponentsMap[item.id] ?? [];
      const assistanceComputed = computeAttemptAssistance(shownOnItem);
      const effectiveAssistance = assistanceComputed.level;
      const assistanceSource = [...assistanceComputed.source];

      const attemptId = generateDomainId("attempt");
      const attemptCreatedAt = await nextMonotonicSessionTimestamp(db, sessionId);
      await studentRepo.recordAttempt({
        id: attemptId,
        sessionId,
        worldId: attemptWorldId,
        clientAttemptId: payload.clientAttemptId,
        stepSeq: session.stepSeq,
        itemInstanceId: item.id,
        conceptId,
        rawAnswer: payload.rawAnswer,
        parsed: (serializeForDb(verifyResult.parsed) as Record<string, unknown>) ?? null,
        outcome,
        misconceptionId,
        assistanceLevel: effectiveAssistance,
        assistanceSource,
        evidenceGrade,
        contentTier,
        tryNo: effectiveTryNo,
        isReview: session.mode === "review",
        mode: session.mode,
        verifierVersion: verifyResult.verifierVersion,
        latencyMs: payload.latencyMs,
        createdAt: attemptCreatedAt,
      });

      // E1.3: a qualifying answer on an AI-made item may queue its trust evaluation (debounced;
      // the job runs later, never a model call here).
      if (
        item.packItemId &&
        isQualifyingAttempt({
          tryNo: effectiveTryNo,
          assistance: effectiveAssistance,
          mode: session.mode,
          outcome,
        })
      ) {
        await noteQualifyingAnswer(db, {
          packItemId: item.packItemId,
          studentId,
          attemptId,
        });
      }

      // 5. Update Belief State (E1 only; E2 updates practice_status separately per I13)
      let updatedBelief: ReturnType<typeof toPublicBelief> | undefined;
      let comebackCardDto: ComebackCardDto | null = null;
      let sparksAwarded = 0;
      let reconciledMisconceptions: readonly MisconceptionId[] = [];
      let justBecameDemonstrated = false;
      let justBecameRetained = false;

      // Beliefs are recomputed from stored evidence when an item resolves. A first-try miss with a
      // retry open is pending (R19: it changes no belief) until its item resolves or its session
      // ends (settlePendingTries); the live write, the regrade and the replay all apply this one
      // rule (@gaps/db replay.ts, withoutLivePendingTries).
      if (isResolved && !isDiagnostic && !isBoss) {
        if (evidenceGrade === "E2") {
          await syncPracticeStatusOnAttemptTx(db, { studentId, conceptId });
          if (outcome === "correct" && effectiveAssistance === 0) {
            const istToday = toIstDateString(attemptCreatedAt.toISOString());
            const istStartUtc = new Date(`${istToday}T00:00:00+05:30`);
            const [todayRow] = await db
              .select({ total: sql<number>`coalesce(sum(${sparksLedger.amount}), 0)::int` })
              .from(sparksLedger)
              .where(
                and(
                  eq(sparksLedger.studentId, studentId),
                  gte(sparksLedger.createdAt, istStartUtc),
                ),
              );
            const todaySparks = todayRow?.total ?? 0;
            const grant = Math.min(5, Math.max(0, DAILY_SPARKS_CAP - todaySparks));
            if (grant > 0) {
              const spk = await studentRepo.awardSparks(attemptId, "e2_practice_correct", grant);
              if (spk.awarded) sparksAwarded += grant;
            }
          }
        } else {
          const storedConceptAttempts = await db
            .select({
              attemptId: attempts.id,
              studentId: attempts.studentId,
              sessionId: attempts.sessionId,
              clientAttemptId: attempts.clientAttemptId,
              itemInstanceId: attempts.itemInstanceId,
              templateId: itemInstances.templateId,
              conceptId: attempts.conceptId,
              mode: attempts.mode,
              outcome: attempts.outcome,
              misconceptionId: attempts.misconceptionId,
              assistance: attempts.assistanceLevel,
              evidenceGrade: attempts.evidenceGrade,
              contentTier: attempts.contentTier,
              tryNo: attempts.tryNo,
              isReview: attempts.isReview,
              verifierVersion: attempts.verifierVersion,
              at: attempts.createdAt,
            })
            .from(attempts)
            .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
            .where(and(eq(attempts.studentId, studentId), eq(attempts.conceptId, conceptId)))
            .orderBy(asc(attempts.createdAt), asc(attempts.id));

          const liveSessionIds = await loadLiveSessionIds(db, studentId);
          const updatedAttempts: CheckedAttempt[] = storedConceptAttempts.map((row) => ({
            attemptId: row.attemptId,
            studentId: row.studentId,
            sessionId: row.sessionId,
            clientAttemptId: row.clientAttemptId,
            itemInstanceId: row.itemInstanceId,
            templateId: row.templateId,
            conceptId: row.conceptId as ConceptId,
            mode: row.mode as CheckedAttempt["mode"],
            outcome: row.outcome as CheckedAttempt["outcome"],
            misconceptionId: row.misconceptionId
              ? (row.misconceptionId as MisconceptionId)
              : undefined,
            assistance: (row.assistance >= 0 && row.assistance <= 3 ? row.assistance : 0) as
              0 | 1 | 2 | 3,
            tryNo: (row.tryNo === 1 || row.tryNo === 2 ? row.tryNo : 1) as 1 | 2,
            isReview: row.isReview,
            evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
            contentTier: (row.contentTier as "T1" | "T2" | "T3") ?? "T1",
            verifierVersion: (row.verifierVersion as "verify-1.0") || "verify-1.0",
            at: row.at.toISOString(),
          }));
          const beliefAttempts = withoutLivePendingTries(updatedAttempts, liveSessionIds);

          const staticCount = TEMPLATES.filter((t) => t.conceptId === conceptId).length;
          const transitionHistory = replayTransitions(conceptId, beliefAttempts, {
            templatesForConcept: staticCount > 0 ? Math.min(3, staticCount) : 3,
          });
          const newState = transitionHistory.state;
          updatedBelief = toPublicBelief(newState);

          const existingBelief = await studentRepo.getConceptBelief(conceptId);
          justBecameDemonstrated =
            newState.status === "demonstrated" &&
            existingBelief?.status !== "demonstrated" &&
            existingBelief?.status !== "retained";
          justBecameRetained =
            newState.status === "retained" && existingBelief?.status !== "retained";

          reconciledMisconceptions = reconcileActiveMisconceptions(
            (existingBelief?.activeMisconceptionIds as MisconceptionId[]) ?? [],
            detection,
            outcome === "correct",
            effectiveAssistance === 0,
          );

          const eligibleIndependent = newState.history.filter((a) => a.assistance === 0);

          await studentRepo.upsertConceptBelief({
            studentId,
            conceptId,
            status: newState.status,
            estimate: newState.estimate ? String(newState.estimate) : null,
            reliability: newState.reliability,
            demonstratedAt: newState.demonstratedAt ? new Date(newState.demonstratedAt) : null,
            retainedAt: newState.retainedAt ? new Date(newState.retainedAt) : null,
            firstNeedsSupportAt: newState.firstNeedsSupportAt
              ? new Date(newState.firstNeedsSupportAt)
              : null,
            lastEvidenceAt: new Date(),
            activeMisconceptionIds: [...reconciledMisconceptions],
            independentN: eligibleIndependent.length,
            independentCorrectN: eligibleIndependent.filter((a) => a.outcome === "correct").length,
          });

          // SPEC §19.7: +10 independent / +5 assisted correct, +30 demonstrated, +50 retained.
          if (outcome === "correct") {
            sparksAwarded += await awardSpecSparks(
              db,
              studentId,
              "correct",
              attemptId,
              attemptCreatedAt,
              effectiveAssistance,
            );
          }
          if (justBecameRetained) {
            sparksAwarded += await awardSpecSparks(
              db,
              studentId,
              "retained",
              attemptId,
              attemptCreatedAt,
            );
          }

          if (justBecameDemonstrated) {
            sparksAwarded += await awardSpecSparks(
              db,
              studentId,
              "demonstrated",
              attemptId,
              attemptCreatedAt,
            );

            const now = new Date();
            await studentRepo.scheduleReview({
              id: `rev_warmup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              conceptId,
              kind: "warmup",
              dueAt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
            });
            await studentRepo.scheduleReview({
              id: `rev_retention_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              conceptId,
              kind: "retention",
              dueAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
            });
          }

          // SPEC §19.7: a Comeback Card when a concept becomes demonstrated OR retained and
          // first_needs_support_at is at least 24 hours earlier (buildComebackCard applies the rule).
          if (justBecameDemonstrated || justBecameRetained) {
            const conceptRow = await getConceptDbRecord(db, conceptId);
            const achievedAt =
              (justBecameRetained ? newState.retainedAt : newState.demonstratedAt) ??
              newState.lastEvidenceAt ??
              new Date().toISOString();
            const comebackData = buildComebackCard({
              conceptId,
              studentTitle: conceptRow?.studentTitle ?? conceptId,
              status: newState.status,
              firstNeedsSupportAt: newState.firstNeedsSupportAt,
              achievedAt,
              demonstratedAt: newState.demonstratedAt,
              history: updatedAttempts,
            });

            if (comebackData) {
              const cardMessage = renderComebackMessage(comebackData);
              const cardId = `cmk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
              const insertedCard = await studentRepo.createComebackCard({
                id: cardId,
                conceptId,
                transitionEventId: attemptId,
                pastAttemptIds: [...comebackData.pastAttemptIds],
                presentAttemptIds: [...comebackData.presentAttemptIds],
                message: {
                  headline: SERVER_TEXT.comebackHeadline,
                  story: cardMessage,
                  pastPrompt: `Initial practice on ${comebackData.pastDate}`,
                  presentPrompt:
                    newState.status === "retained" ? `Remembered today!` : `Demonstrated today!`,
                },
              });

              comebackCardDto = {
                id: insertedCard.id,
                conceptId,
                message: insertedCard.message as ComebackCardDto["message"],
                pastAttemptIds: insertedCard.pastAttemptIds,
                presentAttemptIds: insertedCard.presentAttemptIds,
                createdAt: insertedCard.createdAt.toISOString(),
              };
            }
          }
        }
      }

      // 6. Teaching Action & Next Step
      let teachingAction: TeachingAction = "INDEPENDENT_PRACTICE";
      let nextStep: StepDto | null = null;
      let sessionCompleted = false;
      let escalationMessage: string | undefined;

      const completedSteps = isResolved
        ? ((currentCounters.completedSteps as number) ?? 0) + 1
        : ((currentCounters.completedSteps as number) ?? 0);
      const correctN =
        outcome === "correct"
          ? ((currentCounters.correctN as number) ?? 0) + 1
          : ((currentCounters.correctN as number) ?? 0);

      const consecutiveIndependentCorrect =
        outcome === "correct" && effectiveAssistance === 0
          ? ((currentCounters.consecutiveIndependentCorrect as number) ?? 0) + 1
          : outcome === "incorrect"
            ? 0
            : ((currentCounters.consecutiveIndependentCorrect as number) ?? 0);

      const consecutiveIncorrect =
        outcome === "incorrect"
          ? ((currentCounters.consecutiveIncorrect as number) ?? 0) + 1
          : outcome === "correct"
            ? 0
            : ((currentCounters.consecutiveIncorrect as number) ?? 0);

      let remediationCount = (currentCounters.remediationCount as number) ?? 0;
      const recentTemplateIds = [...((currentCounters.recentTemplateIds as string[]) ?? [])];
      if (item.templateId && !recentTemplateIds.includes(item.templateId)) {
        recentTemplateIds.push(item.templateId);
        if (recentTemplateIds.length > 3) recentTemplateIds.shift();
      }
      const prereqRouteTaken = (currentCounters.prereqRouteTaken as boolean) ?? false;

      const packContentForAttempt = await loadConceptPackContentForResolution(
        db,
        conceptId,
        session.mode as
          "learn" | "review" | "explore" | "quest" | "boss" | "quick_check" | "diagnostic",
      );

      let feedback = "Spot on! That's correct.";
      if (outcome === "not_simplified") {
        feedback = "Not yet! That answer is equivalent, but can be simplified further.";
      } else if (outcome === "unparseable") {
        feedback = "Not quite clear! Check your answer format and try again.";
      } else if (outcome === "incorrect") {
        const curatedMc = misconceptionId ? MISCONCEPTION_CATALOG[misconceptionId] : undefined;
        const packMc = misconceptionId
          ? packContentForAttempt.packMisconceptions?.[misconceptionId]
          : undefined;
        if (tryAgain) {
          feedback = "Not yet! Take another look and give it another try.";
        } else if (curatedMc) {
          feedback = `Not yet! Tip: ${curatedMc.pattern}. Let's keep going.`;
        } else if (packMc) {
          feedback = `Not yet! Tip: ${packMc.studentFeedback}`;
        } else {
          feedback = "Not yet! Let's see how this one works and move forward.";
        }
      }

      const sessionWorldId = (currentCounters.worldId as string | undefined) ?? session.worldId;
      const loadSessionGraph = async (): Promise<{
        graph: LoadedCourseGraph | null;
        domainConcepts: readonly ConceptNode[];
      }> => {
        if (sessionWorldId) {
          const wRow = await getStudentWorld(db, studentId, sessionWorldId);
          if (wRow) {
            const g = await loadCourseGraph(wRow.course.id, db);
            return { graph: g, domainConcepts: toDomainConcepts(g) };
          }
        }
        if (typeof currentCounters.courseId === "string") {
          const g = await loadCourseGraph(currentCounters.courseId, db);
          return { graph: g, domainConcepts: toDomainConcepts(g) };
        }
        return { graph: null, domainConcepts: [] };
      };

      const sessionSparksBefore =
        typeof currentCounters.sessionSparksEarned === "number"
          ? currentCounters.sessionSparksEarned
          : 0;
      const sessionSparksNext = sessionSparksBefore + sparksAwarded;
      const changedSkillsMap =
        (currentCounters.changedSkills as
          | Array<{
              conceptId: string;
              title: string;
              status: "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
            }>
          | undefined) ?? [];
      const nextChangedSkills = [...changedSkillsMap];
      if (updatedBelief) {
        const idx = nextChangedSkills.findIndex((s) => s.conceptId === conceptId);
        const skillEntry = {
          conceptId,
          title: conceptMeta?.studentTitle ?? conceptId,
          status: updatedBelief.status,
        };
        if (idx >= 0) nextChangedSkills[idx] = skillEntry;
        else nextChangedSkills.push(skillEntry);
      }

      if (isIntelRuntimeMode(session.mode) && currentCounters.intelPlan && session.beatCursor) {
        const intelPlan = currentCounters.intelPlan as LessonPlan;
        const intelSnapshot = currentCounters.intelSnapshot as LearnerSnapshot;
        const intelBasis = currentCounters.intelBasis as NonNullable<
          typeof currentCounters.intelBasis
        >;
        const intelPlanId =
          typeof currentCounters.intelPlanId === "string"
            ? currentCounters.intelPlanId
            : (session.planId ?? "pln_rules");
        const contentVersion =
          typeof currentCounters.contentVersion === "number" ? currentCounters.contentVersion : 1;
        const courseKind =
          typeof currentCounters.courseKind === "string" ? currentCounters.courseKind : "curated";

        const storedBeat = session.beatCursor as unknown as IntelRuntimeState;
        const runtimeState: IntelRuntimeState = {
          ...storedBeat,
          stepSeq: session.stepSeq,
          shownComponentsOnItem: [...shownOnItem],
          ...(updatedBelief ? { focusStatus: updatedBelief.status } : {}),
        };

        const intelEvent: IntelRuntimeEvent = {
          type: "attempt",
          outcome,
          tryNo: effectiveTryNo,
          assistance: effectiveAssistance,
          misconceptionId: misconceptionId ?? undefined,
          isReview: session.mode === "review",
          justBecameDemonstrated,
        };

        const [{ graph }, intelCtx] = await Promise.all([
          loadSessionGraph(),
          resolveStudentIntelContext(db, studentId),
        ]);
        let activeIntelPlan = intelPlan;
        let activeIntelPlanId = intelPlanId;
        let activeIntelBasis = intelBasis as PlanBasis;
        let activePlanSource: "rules" | "plan" =
          currentCounters.intelPlanSource === "plan" ? "plan" : "rules";
        let decisionState = runtimeState;
        const forcedRules = await rulesPlanIfNoLongerOn(db, {
          intelMode: intelCtx.intelMode,
          planSource: activePlanSource,
          studentId,
          worldId: attemptWorldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: isIntelRuntimeMode(session.mode) ? session.mode : "learn",
          contentVersion,
          snapshot: intelSnapshot,
          allowBetaComponents: intelCtx.allowBetaComponents,
          sessionId,
          runtimeState,
        });
        if (forcedRules) {
          activeIntelPlan = forcedRules.plan;
          activeIntelPlanId = forcedRules.planId;
          activeIntelBasis = forcedRules.basis;
          activePlanSource = "rules";
          decisionState = forcedRules.state;
        }

        let rawDecision = evaluateIntelNextStep(activeIntelPlan, decisionState, intelEvent, {
          snapshot: intelSnapshot,
          basis: activeIntelBasis,
          cohortAllowBeta: intelCtx.allowBetaComponents,
          contentVersion,
          aiRephraseAllowed: false,
        });

        const switched = await maybeSwitchIntelPlanAtBeatBoundary(db, {
          intelMode: intelCtx.intelMode,
          tryAgain,
          rawDecision,
          previousRuntimeState: runtimeState,
          studentId,
          worldId: attemptWorldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: isIntelRuntimeMode(session.mode) ? session.mode : "learn",
          contentVersion,
          snapshot: intelSnapshot,
          currentPlanId: activeIntelPlanId,
          allowBetaComponents: intelCtx.allowBetaComponents,
        });
        if (switched) {
          activeIntelPlan = switched.plan;
          activeIntelPlanId = switched.planId;
          activeIntelBasis = switched.basis;
          activePlanSource = "plan";
          rawDecision = switched.decision;
        }

        const reachMaxItems =
          !tryAgain && completedSteps >= 6 && ITEM_DELIVERY_ACTIONS.has(rawDecision.action);
        const decision: NextStepOutput = reachMaxItems
          ? {
              ...rawDecision,
              action: "ADVANCE",
              then: "END",
              screen: {
                components: [
                  {
                    c: "summary.card",
                    ref: "$summary",
                    props: { line: SERVER_TEXT.everyTryMoved },
                  },
                ],
              },
            }
          : rawDecision;

        teachingAction = decision.action as TeachingAction;
        if (decision.action === "REQUEST_REVIEW") {
          escalationMessage = (
            await escalateLearner(db, {
              studentId,
              sessionId,
              worldId: attemptWorldId,
              conceptId: session.focusConceptId ?? conceptId,
              now: new Date(),
            })
          ).message;
        }
        if (
          decision.action === "EXPLAIN" ||
          decision.action === "WORKED_EXAMPLE" ||
          decision.action === "VISUALIZE"
        ) {
          remediationCount += 1;
        }

        // A practice-only concept (too few items to demonstrate, item-supply.ts): once the learner
        // has met its items the session ends instead of looping on them.
        const practiceOnlyMet =
          !tryAgain && (await metPracticeOnlyConcepts(db, studentId, [conceptId])).has(conceptId);
        const isDone = (decision.action === "ADVANCE" && !tryAgain) || practiceOnlyMet;
        sessionCompleted = isDone;
        const targetSeq = session.stepSeq + 1;

        const currentItemPayload = buildResolvedItemPayload(
          item,
          currentStepItem.input,
          isGeneratedContent,
          packContentForAttempt,
        );

        let nextItemPayload: ResolvedItemPayload | null = null;
        if (tryAgain) {
          nextItemPayload = currentItemPayload;
        } else if (!isDone) {
          nextItemPayload = await materializeItemPayloadForIntel(db, {
            studentId,
            fallbackConceptId: (session.focusConceptId as ConceptId) ?? conceptId,
            stepSeq: targetSeq,
            decision,
            mode: session.mode,
            courseKind,
            plan: activeIntelPlan,
            currentItemTemplateId: item.templateId,
            avoidTemplateIds: recentTemplateIds,
          });
        }

        let feedbackBanner: FeedbackBannerSpec | null = null;
        if (outcome === "not_simplified") {
          feedbackBanner = {
            variant: "not_simplified",
            heading: "Simplest form",
            message: feedback,
            previousAnswer: payload.rawAnswer,
          };
        } else if (outcome === "unparseable") {
          feedbackBanner = {
            variant: "clarify",
            heading: "Check format",
            message: feedback,
            previousAnswer: payload.rawAnswer,
          };
        } else if (tryAgain) {
          feedbackBanner = {
            variant: "not_yet",
            heading: "Not yet. Here's a hint.",
            message: feedback,
            previousAnswer: payload.rawAnswer,
            ...(decision.params.hintRung ? { hintRungUsed: decision.params.hintRung } : {}),
          };
        } else if (decision.action === "REQUEST_REVIEW") {
          feedbackBanner = {
            variant: "escalate",
            message: escalationMessage ?? ESCALATE_WITHOUT_TEACHER,
          };
        }

        const titleById = new Map(
          (graph?.allConcepts ?? []).map((c) => [
            c.id,
            { studentTitle: c.studentTitle, description: c.description },
          ]),
        );

        const resolved = resolveScreenStep({
          classTeacherSees: await classTeacherSees(
            db,
            studentId,
            attemptWorldId,
            session.focusConceptId ?? conceptId,
          ),
          decision,
          abstractScreen: decision.screen,
          snapshot: intelSnapshot,
          stepSeq: targetSeq,
          mode: session.mode,
          planSource: activePlanSource,
          studentGoal: activeIntelPlan.studentGoal,
          mood: activeIntelPlan.voice.mood,
          progress: {
            current: Math.min(5, Math.max(1, completedSteps + (tryAgain ? 0 : 1))),
            total: 5,
            title: conceptMeta?.studentTitle,
          },
          item: tryAgain ? currentItemPayload : (nextItemPayload ?? currentItemPayload),
          packExplanations:
            nextItemPayload?.packExplanations ?? packContentForAttempt.packExplanations,
          packMisconceptions:
            nextItemPayload?.packMisconceptions ?? packContentForAttempt.packMisconceptions,
          isPackT3: Boolean(nextItemPayload?.isGeneratedContent ?? packContentForAttempt.isPackT3),
          feedback: feedbackBanner,
          summary: isDone
            ? {
                itemsDone: completedSteps,
                sparksEarned: sessionSparksNext,
                changedSkills: nextChangedSkills,
              }
            : null,
          conceptTitleById: titleById,
        });
        await recordLeaksBlocked(db, studentId, sessionId, resolved.leaksBlocked);

        const nextActiveItemId = resolved.activeItemId;
        const updatedShownMap: Record<string, ShownComponentRecord[]> = { ...shownComponentsMap };
        if (nextActiveItemId) {
          // When advancing to a fresh item step (!tryAgain and new item step), start its screen component log clean;
          // on tryAgain / same active item step, accumulate shown components.
          updatedShownMap[nextActiveItemId] = tryAgain
            ? mergeShownComponentsForItem(
                updatedShownMap[nextActiveItemId] ?? [],
                resolved.itemShownComponents,
              )
            : [...resolved.itemShownComponents];
        }

        const nextItemStartSeq =
          nextActiveItemId && nextActiveItemId !== item.id ? targetSeq : activeItemStartStepSeq;

        nextStep = resolved.step;

        const effectivePersistedSeq = targetSeq;

        const keepPendingRetry = !isResolved && decision.then === "RETRY_OR_CONTINUE";

        const resolvedUnitId =
          graph?.allConcepts.find((c) => c.id === (decision.params.conceptId ?? conceptId))
            ?.unitId ??
          conceptMeta?.chapterId ??
          (typeof currentCounters.courseId === "string" ? currentCounters.courseId : conceptId);

        const traceCreatedAt = new Date(Math.max(Date.now(), attemptCreatedAt.getTime() + 1));

        const shadowRun =
          intelCtx.intelMode === "shadow" && attemptWorldId && isIntelRuntimeMode(session.mode)
            ? await runShadowDryRunStep(db, {
                studentId,
                sessionId,
                worldId: attemptWorldId,
                conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
                mode: session.mode,
                contentVersion,
                unitId: resolvedUnitId,
                stepSeq: effectivePersistedSeq,
                triggerEventId: attemptId,
                snapshot: intelSnapshot,
                runtimeEvent: intelEvent,
                shadowCursor: (currentCounters.shadowCursor as ShadowCursor | null) ?? null,
                allowBetaComponents: intelCtx.allowBetaComponents,
                createdAt: traceCreatedAt,
              })
            : null;

        const replansUsedBefore =
          typeof currentCounters.replansUsed === "number" ? currentCounters.replansUsed : 0;
        const replansUsedNext = await triggerIntelReplansIfNeeded(db, {
          intelMode: intelCtx.intelMode,
          isDone,
          decision,
          replansUsed: replansUsedBefore,
          studentId,
          worldId: attemptWorldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: session.mode,
          sessionId,
          planId: activeIntelPlanId,
          resolveNextFocusConceptId: async () => {
            if (!attemptWorldId || !graph) return conceptId;
            const [wRow, latestBeliefs, lvl] = await Promise.all([
              getStudentWorld(db, studentId, attemptWorldId),
              studentRepo.getConceptBeliefs(),
              deriveStudentLevel(db, studentId),
            ]);
            const next = focusConcept(
              { level: lvl, startConceptId: wRow?.world.startConceptId ?? null },
              dbBeliefsToDomainMap(latestBeliefs),
              await withoutMetPracticeOnly(db, studentId, toDomainConcepts(graph)),
            );
            return next === "COURSE_COMPLETE" ? conceptId : next;
          },
        });

        const updatedCounters = {
          ...currentCounters,
          intelPlanId: activeIntelPlanId,
          intelPlan: activeIntelPlan,
          intelBasis: activeIntelBasis,
          intelPlanSource: activePlanSource,
          replansUsed: replansUsedNext,
          ...(shadowRun ? { shadowCursor: shadowRun.nextCursor } : {}),
          completedSteps,
          correctN,
          consecutiveIndependentCorrect,
          consecutiveIncorrect,
          remediationCount,
          recentTemplateIds,
          prereqRouteTaken: decision.state.prereqRouteTaken,
          sessionSparksEarned: sessionSparksNext,
          changedSkills: nextChangedSkills,
          activeItemStartStepSeq: nextItemStartSeq,
          itemAssistanceComponents: updatedShownMap,
          ...(keepPendingRetry
            ? {
                pendingRetryItemId: item.id,
                pendingRetryItemView: currentStepItem,
              }
            : {
                pendingRetryItemId: null,
                pendingRetryItemView: null,
              }),
        };

        await studentRepo.updateSession(sessionId, {
          status: isDone ? "completed" : "active",
          ...(isDone ? { endedAt: new Date() } : {}),
          planId: activeIntelPlanId,
          stepSeq: effectivePersistedSeq,
          currentStep: serializeForDb(resolved.step) as Record<string, unknown>,
          beatCursor: serializeForDb(decision.state) as Record<string, unknown>,
          moveUses: serializeForDb(decision.state.moveUses) as Record<string, unknown>,
          counters: serializeForDb(updatedCounters) as Record<string, unknown>,
        });

        await recordIntelDecisionTrace(studentRepo, {
          id: generateDomainId("decision"),
          sessionId,
          triggerEventId: attemptId,
          decision,
          planId: activeIntelPlanId,
          stepSeq: effectivePersistedSeq,
          conceptId: decision.params.conceptId ?? conceptId,
          unitId: resolvedUnitId,
          mode: session.mode,
          createdAt: traceCreatedAt,
        });

        await syncSessionPedagogyOnAttemptTx(db, {
          studentId,
          sessionId,
          conceptId,
          mode: session.mode,
          newAttemptId: attemptId,
          now: new Date(Math.max(Date.now(), traceCreatedAt.getTime() + 1)),
        });

        if (isDone && attemptWorldId) {
          await enqueuePlanAheadForWorld(db, {
            studentId,
            worldId: attemptWorldId,
            conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
            mode: session.mode,
          });
        }
      } else if (tryAgain) {
        teachingAction = isFormatRetry ? "ASK_CLARIFICATION" : "GIVE_HINT";
        nextStep = buildRulesRetryScreenStep({
          stepSeq: session.stepSeq,
          context: session.mode,
          item: currentStepItem,
          variant: isFormatRetry
            ? outcome === "not_simplified"
              ? "not_simplified"
              : "clarify"
            : "not_yet",
          feedbackText: feedback,
          previousAnswer: payload.rawAnswer,
          isGeneratedContent,
          ...(isGeneratedContent
            ? {
                aiMadeText: aiMadeLabel(
                  await classTeacherSees(
                    db,
                    studentId,
                    attemptWorldId,
                    session.focusConceptId ?? conceptId,
                  ),
                ),
              }
            : {}),
        });
        await studentRepo.updateSession(sessionId, {
          currentStep: serializeForDb(nextStep) as Record<string, unknown>,
        });
      } else if (isDiagnostic) {
        const rawDiag = currentCounters.diagnosticState as DiagnosticState;
        const { graph, domainConcepts } = await loadSessionGraph();
        const nextDiagState = stepDiagnostic(
          rawDiag,
          {
            correct: outcome === "correct",
            misconceptionId: misconceptionId ?? undefined,
          },
          domainConcepts,
        );

        if (nextDiagState.done) {
          teachingAction = "ADVANCE";
          sessionCompleted = true;
          nextStep = null;

          const recStart =
            nextDiagState.recommendedStartConceptId ?? graph?.ownConcepts[0]?.id ?? null;
          if (sessionWorldId && recStart) {
            const { worlds } = await import("@gaps/db");
            await db
              .update(worlds)
              .set({
                focusConceptId: recStart,
                startConceptId: recStart,
                lastOpenedAt: new Date(),
              })
              .where(and(eq(worlds.id, sessionWorldId), eq(worlds.studentId, studentId)));
          }

          await studentRepo.updateSession(sessionId, {
            status: "completed",
            endedAt: new Date(),
            counters: {
              ...currentCounters,
              diagnosticState: nextDiagState,
              completedSteps,
              correctN,
            },
          });
          await settlePendingTries(db, studentId, [sessionId]);
        } else {
          const nextSeq = session.stepSeq + 1;
          const nextConcept =
            nextDiagState.currentConceptId ?? graph?.ownConcepts[0]?.id ?? conceptId;
          const { step } = await createStepFromItem(
            db,
            nextConcept,
            nextSeq,
            undefined,
            "diagnostic",
            undefined,
            studentId,
          );
          nextStep = step;
          teachingAction = outcome === "correct" ? "ADVANCE" : "REVIEW_PREREQUISITE";

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              diagnosticState: nextDiagState,
              completedSteps,
              correctN,
            },
          });
        }
      } else if (isBoss) {
        teachingAction = outcome === "correct" ? "ADVANCE" : "GIVE_HINT";
        const bossId = currentCounters.bossId as string;
        const unitId = (currentCounters.unitId as string) || "";
        const bossName = (currentCounters.bossName as string) || "The Boss";
        const bossConceptIds = (currentCounters.conceptIds as string[] | undefined) ?? [conceptId];
        const correctCount =
          ((currentCounters.correctN as number) ?? 0) + (outcome === "correct" ? 1 : 0);
        const totalCount = ((currentCounters.totalN as number) ?? 0) + 1;
        const missedConceptIds = [...((currentCounters.missedConceptIds as string[]) ?? [])];
        if (outcome !== "correct") {
          missedConceptIds.push(item.conceptId);
        }

        if (totalCount >= 8) {
          sessionCompleted = true;
          const isDefeated = correctCount >= 6;
          sparksAwarded += await awardSpecSparks(db, studentId, "boss_finish", bossId, new Date());
          if (isDefeated) {
            sparksAwarded += await awardSpecSparks(db, studentId, "boss_win", bossId, new Date());
          }

          await studentRepo.updateBossBattle(bossId, {
            status: isDefeated ? "defeated" : "retreated",
            correctN: correctCount,
          });

          const uniqueMissed = Array.from(new Set(missedConceptIds));
          const dbConceptNames: string[] = [];
          for (const cid of uniqueMissed) {
            const row = await getConceptDbRecord(db, cid);
            dbConceptNames.push(row?.studentTitle ?? cid);
          }

          const note = isDefeated
            ? `Victory! You defeated ${bossName} with ${correctCount}/8 correct!`
            : `Good effort! You answered ${correctCount}/8 correctly. Practise ${dbConceptNames.join(", ")} before challenging again.`;
          const shortBossLine = isDefeated
            ? `Victory! You defeated ${bossName} with ${correctCount}/8 correct!`
            : `Good try! Practise the skills below and challenge ${bossName} again.`;
          const summaryConcepts = uniqueMissed.length > 0 ? uniqueMissed : [conceptId];

          nextStep = buildRulesSummaryScreenStep({
            stepSeq: session.stepSeq + 1,
            context: "boss",
            line: shortBossLine,
            itemsDone: 8,
            sparksEarned: sparksAwarded,
            changedSkills: await summarySkillRows(db, studentId, summaryConcepts),
            note,
            boss: {
              chapterId: unitId,
              bossName,
              defeated: isDefeated,
              weakConcepts: summaryConcepts.slice(0, 2).map((cid) => ({
                conceptId: cid,
                status: "developing" as const,
              })),
            },
          });

          await studentRepo.updateSession(sessionId, {
            status: "completed",
            endedAt: new Date(),
            counters: {
              ...currentCounters,
              totalN: totalCount,
              correctN: correctCount,
              missedConceptIds,
            },
          });
          await settlePendingTries(db, studentId, [sessionId]);
        } else {
          const nextSeq = session.stepSeq + 1;
          const nextConcept = bossConceptIds[totalCount % bossConceptIds.length]!;
          const { itemInstanceId, step } = await createStepFromItem(
            db,
            nextConcept,
            nextSeq,
            undefined,
            "boss",
            2,
            studentId,
            undefined,
            {
              bossHp: Math.max(0, 8 - totalCount),
              currentProgress: totalCount + 1,
              totalProgress: 8,
              title: bossName,
            },
          );
          nextStep = step;

          const currentBoss = await studentRepo.getBossBattle(unitId, sessionWorldId ?? undefined);
          if (currentBoss) {
            await studentRepo.updateBossBattle(bossId, {
              itemIds: [...(currentBoss.itemIds ?? []), itemInstanceId],
            });
          }

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              totalN: totalCount,
              correctN: correctCount,
              missedConceptIds,
            },
          });
        }
      } else if (isQuest) {
        teachingAction = outcome === "correct" ? "ADVANCE" : "GIVE_HINT";
        const questId = currentCounters.questId as string;
        const slotIndex = (currentCounters.slotIndex as number) ?? 0;
        const questSlots = [...((currentCounters.slots as QuestSlot[]) ?? [])];

        if (questSlots[slotIndex]) {
          questSlots[slotIndex] = { ...questSlots[slotIndex]!, completed: true };
          await studentRepo.updateQuest(questId, {
            slots: questSlots as unknown as Record<string, unknown>[],
          });
        }

        const nextSlotIndex = slotIndex + 1;
        if (nextSlotIndex >= questSlots.length) {
          sessionCompleted = true;
          await studentRepo.updateQuest(questId, {
            status: "completed",
            completedAt: new Date(),
          });

          sparksAwarded += await awardSpecSparks(db, studentId, "quest", questId, new Date());

          const questConcepts = Array.from(
            new Set(questSlots.map((s) => s.conceptId).filter((c): c is ConceptId => Boolean(c))),
          );
          nextStep = buildRulesSummaryScreenStep({
            stepSeq: session.stepSeq + 1,
            context: "quest",
            line: SCREEN_COPY.questCompleteLine,
            itemsDone: questSlots.length,
            sparksEarned: sparksAwarded,
            changedSkills: await summarySkillRows(db, studentId, questConcepts),
            note: SCREEN_COPY.questCompleteLine,
          });

          await studentRepo.updateSession(sessionId, {
            status: "completed",
            endedAt: new Date(),
            counters: {
              ...currentCounters,
              slotIndex: nextSlotIndex,
              slots: questSlots,
            },
          });
          await settlePendingTries(db, studentId, [sessionId]);
        } else {
          const nextSeq = session.stepSeq + 1;
          const nextSlot = questSlots[nextSlotIndex]!;
          const nextConcept = nextSlot.conceptId ?? conceptId;
          const { step } = await createStepFromItem(
            db,
            nextConcept,
            nextSeq,
            undefined,
            "quest",
            undefined,
            studentId,
          );
          nextStep = step;

          await studentRepo.updateSession(sessionId, {
            worldId: nextSlot.worldId ?? session.worldId,
            focusConceptId: nextConcept,
            stepSeq: nextSeq,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              slotIndex: nextSlotIndex,
              slots: questSlots,
            },
          });
        }
      } else if (isQuickCheck) {
        teachingAction = outcome === "correct" ? "ADVANCE" : "REVIEW_PREREQUISITE";
        const { graph, domainConcepts } = await loadSessionGraph();
        const rawQcState = currentCounters.quickCheckState as QuickCheckState | undefined;
        const qcState: QuickCheckState = rawQcState ?? {
          level: "6",
          tested: [conceptId],
          lowestMiss: null,
          highestHit: null,
          currentConceptId: conceptId,
          done: false,
          startConceptId: null,
        };

        const nextQc = stepQuickCheck(qcState, outcome === "correct", domainConcepts);

        if (!nextQc.done && nextQc.currentConceptId) {
          const nextSeq = session.stepSeq + 1;
          const { step } = await createStepFromItem(
            db,
            nextQc.currentConceptId,
            nextSeq,
            undefined,
            "quick_check",
            2,
            studentId,
          );
          nextStep = step;

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            focusConceptId: nextQc.currentConceptId,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              quickCheckState: nextQc,
              completedSteps,
              correctN,
            },
          });
        } else {
          sessionCompleted = true;
          const recStart = nextQc.startConceptId ?? graph?.ownConcepts[0]?.id ?? conceptId;
          const now = new Date();
          if (sessionWorldId) {
            const { worlds } = await import("@gaps/db");
            await db
              .update(worlds)
              .set({
                focusConceptId: recStart,
                startConceptId: recStart,
                quickCheckDoneAt: now,
                lastOpenedAt: now,
              })
              .where(and(eq(worlds.id, sessionWorldId), eq(worlds.studentId, studentId)));
          }

          const recMeta = await getConceptDbRecord(db, recStart);
          nextStep = buildRulesSummaryScreenStep({
            stepSeq: session.stepSeq + 1,
            context: "quick_check",
            line: SERVER_TEXT.quickCheckComplete,
            itemsDone: nextQc.tested.length,
            sparksEarned: sparksAwarded,
            changedSkills: [
              {
                conceptId: recStart,
                title: recMeta?.studentTitle ?? recStart,
                status: "developing" as const,
              },
            ],
            note: fillText(SERVER_TEXT.quickCheckStartPoint, {
              title: recMeta?.studentTitle ?? recStart,
            }),
          });

          await studentRepo.updateSession(sessionId, {
            status: "completed",
            endedAt: now,
            counters: {
              ...currentCounters,
              quickCheckState: nextQc,
              completedSteps,
              correctN,
            },
          });
          await settlePendingTries(db, studentId, [sessionId]);
        }
      } else {
        // Adaptive Question Selection inside this world (including bridge prerequisites for R7)
        const existingBeliefs = await studentRepo.getConceptBeliefs();
        const beliefMap = new Map(existingBeliefs.map((b) => [b.conceptId, b]));

        const prereqRows = await db
          .select({ prereqId: conceptEdges.prereqId })
          .from(conceptEdges)
          .where(eq(conceptEdges.conceptId, conceptId));

        const prerequisiteBeliefs: Belief[] = prereqRows.map((e) => {
          const b = beliefMap.get(e.prereqId);
          return {
            conceptId: e.prereqId,
            status: (b?.status as Belief["status"]) ?? "not_assessed",
            estimate: b?.estimate ? Number(b.estimate) : null,
            reliability: (b?.reliability as Belief["reliability"]) ?? "missing",
            demonstratedAt: b?.demonstratedAt ? b.demonstratedAt.toISOString() : null,
            retainedAt: b?.retainedAt ? b.retainedAt.toISOString() : null,
            firstNeedsSupportAt: b?.firstNeedsSupportAt
              ? b.firstNeedsSupportAt.toISOString()
              : null,
            activeMisconceptionIds: (b?.activeMisconceptionIds as MisconceptionId[]) ?? [],
            policyVersion: POLICY_VERSION,
            version: b?.version ?? 1,
          };
        });

        const currentBeliefObj: Belief = {
          conceptId,
          status:
            updatedBelief?.status ??
            (beliefMap.get(conceptId)?.status as Belief["status"]) ??
            "not_assessed",
          estimate: updatedBelief
            ? 0.5
            : beliefMap.get(conceptId)?.estimate
              ? Number(beliefMap.get(conceptId)!.estimate)
              : null,
          reliability:
            updatedBelief?.reliability ??
            (beliefMap.get(conceptId)?.reliability as Belief["reliability"]) ??
            "missing",
          demonstratedAt:
            updatedBelief?.demonstratedAt ??
            (beliefMap.get(conceptId)?.demonstratedAt
              ? beliefMap.get(conceptId)!.demonstratedAt!.toISOString()
              : null),
          retainedAt:
            updatedBelief?.retainedAt ??
            (beliefMap.get(conceptId)?.retainedAt
              ? beliefMap.get(conceptId)!.retainedAt!.toISOString()
              : null),
          firstNeedsSupportAt:
            updatedBelief?.firstNeedsSupportAt ??
            (beliefMap.get(conceptId)?.firstNeedsSupportAt
              ? beliefMap.get(conceptId)!.firstNeedsSupportAt!.toISOString()
              : null),
          activeMisconceptionIds: [...reconciledMisconceptions],
          policyVersion: POLICY_VERSION,
          version: 1,
        };

        const rng = createRng(Date.now() ^ 0xa5a5a5a5);
        const staticTpls = TEMPLATES.filter(
          (t) => t.conceptId === conceptId && isTemplateServable(t),
        );
        const candidateTemplates =
          staticTpls.length > 0
            ? staticTpls.map((t) => ({
                id: t.id,
                difficulty: t.difficulty,
                reviewed: t.review.status === "reviewed",
              }))
            : [{ id: item.templateId, difficulty: 2 as const, reviewed: false }];

        const adaptiveDecision = selectAdaptiveActivity(
          {
            focusConceptId: conceptId,
            belief: currentBeliefObj,
            prerequisiteBeliefs,
            recentAttempts: conceptAttempts.map((a) => ({
              conceptId: a.conceptId,
              outcome: a.outcome as "correct" | "incorrect" | "unparseable" | "not_simplified",
              assistance: a.assistanceLevel ?? 0,
              tryNo: a.tryNo ?? 1,
              misconceptionId: a.misconceptionId ?? undefined,
            })),
            consecutiveIndependentCorrect,
            consecutiveIncorrect,
            activeMisconceptions: reconciledMisconceptions,
            recentTemplateIds,
            remediationCount,
            sessionMode: session.mode as "learn" | "review",
            prereqRouteTaken,
          },
          candidateTemplates,
          rng,
        );

        // A practice-only concept (too few items to demonstrate, item-supply.ts): once the learner
        // has met its items the session moves on instead of looping on them.
        const practiceOnlyMet = (await metPracticeOnlyConcepts(db, studentId, [conceptId])).has(
          conceptId,
        );
        if (adaptiveDecision.sessionCompleted || completedSteps >= 5 || practiceOnlyMet) {
          teachingAction = "ADVANCE";
          sessionCompleted = true;
          nextStep = null;
          await studentRepo.updateSession(sessionId, {
            status: "completed",
            endedAt: new Date(),
            counters: {
              ...currentCounters,
              completedSteps,
              correctN,
              consecutiveIndependentCorrect,
              consecutiveIncorrect,
              remediationCount,
              recentTemplateIds,
              prereqRouteTaken,
            },
          });
          await settlePendingTries(db, studentId, [sessionId]);
        } else if (adaptiveDecision.action === "EXPLAIN") {
          teachingAction = "EXPLAIN";
          remediationCount += 1;
          const route = adaptiveDecision.explanationRoute ?? "picture";
          const authoredExp = EXPLANATIONS[conceptId];
          const conceptDb = authoredExp ? null : await getConceptDbRecord(db, conceptId);
          const exp =
            authoredExp ??
            buildGenericExplanation(
              conceptDb ?? { studentTitle: conceptId, description: SERVER_TEXT.reviewKeyConcept },
            );
          const nextSeq = session.stepSeq + 1;
          nextStep = buildRulesExplanationScreenStep({
            stepSeq: nextSeq,
            context: session.mode,
            route,
            body: [...exp[route]] as RichTextDto,
            visual: (item.visual as VisualSpecDto) ?? undefined,
            source: "authored",
          });

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(nextStep) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              completedSteps,
              correctN,
              consecutiveIndependentCorrect,
              consecutiveIncorrect,
              remediationCount,
              recentTemplateIds,
              prereqRouteTaken,
            },
          });
        } else if (adaptiveDecision.action === "WORKED_EXAMPLE") {
          teachingAction = "WORKED_EXAMPLE";
          remediationCount += 1;
          const nextSeq = session.stepSeq + 1;
          const we = item.workedExample as { steps?: RichTextDto[]; result?: RichTextDto } | null;
          nextStep = buildRulesWorkedExampleScreenStep({
            stepSeq: nextSeq,
            context: session.mode,
            steps: we?.steps ?? [],
            result: we?.result ?? [{ t: "text", v: SERVER_TEXT.completeSteps }],
          });

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(nextStep) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              completedSteps,
              correctN,
              consecutiveIndependentCorrect,
              consecutiveIncorrect,
              remediationCount,
              recentTemplateIds,
              prereqRouteTaken,
            },
          });
        } else if (adaptiveDecision.action === "REVIEW_PREREQUISITE") {
          teachingAction = "REVIEW_PREREQUISITE";
          const nextSeq = session.stepSeq + 1;
          const targetConceptId = adaptiveDecision.targetConceptId;
          const { step } = await createStepFromItem(
            db,
            targetConceptId,
            nextSeq,
            adaptiveDecision.preferredTemplateId,
            "learn",
            adaptiveDecision.targetDifficulty,
            studentId,
          );
          nextStep = step;

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              completedSteps,
              correctN,
              consecutiveIndependentCorrect,
              consecutiveIncorrect,
              remediationCount,
              recentTemplateIds,
              prereqRouteTaken: true,
            },
          });
        } else {
          teachingAction = "INDEPENDENT_PRACTICE";
          const nextSeq = session.stepSeq + 1;
          const { step } = await createStepFromItem(
            db,
            conceptId,
            nextSeq,
            adaptiveDecision.preferredTemplateId,
            "learn",
            adaptiveDecision.targetDifficulty,
            studentId,
          );
          nextStep = step;

          await studentRepo.updateSession(sessionId, {
            stepSeq: nextSeq,
            currentStep: serializeForDb(step) as Record<string, unknown>,
            counters: {
              ...currentCounters,
              completedSteps,
              correctN,
              consecutiveIndependentCorrect,
              consecutiveIncorrect,
              remediationCount,
              recentTemplateIds,
              prereqRouteTaken,
            },
          });
        }
      }

      const sparksTotal = await studentRepo.getSparksTotal();
      const stateVersion = await bumpLearnerStateVersion(tx, studentId);

      const response: SubmitAttemptResponse = {
        attemptId,
        outcome,
        misconceptionId,
        feedback,
        tryAgain,
        teachingAction,
        nextStep,
        belief: updatedBelief
          ? {
              ...updatedBelief,
              activeMisconceptionIds: [...updatedBelief.activeMisconceptionIds],
            }
          : undefined,
        sparksAwarded,
        totalSparks: sparksTotal,
        comebackCard: comebackCardDto,
        sessionCompleted,
        stateVersion,
        ...(teachingAction === "REQUEST_REVIEW" || teachingAction === "REVIEW_PREREQUISITE"
          ? { escalationMessage: escalationMessage ?? ESCALATE_WITHOUT_TEACHER }
          : {}),
      };

      await db
        .update(attempts)
        .set({ response: serializeForDb(response) as Record<string, unknown> })
        .where(eq(attempts.id, attemptId));

      return response;
    }),
  );
}

export async function requestSessionHelp(
  studentId: string,
  sessionId: string,
  req: RequestHelpRequest,
  rootDb: DbClient = getDb(),
): Promise<RequestHelpResponse> {
  // Seeded item selection: the session's stored item seed (set once at creation, so it is read
  // before the locks).
  const itemSeed = await readSessionItemSeed(rootDb, sessionId);
  return withSessionItemSeed(itemSeed, () =>
    rootDb.transaction(async (tx) => {
      const db = tx as unknown as DbClient;
      // Per-learner lock first, then the per-session lock (SPEC §19.8; lock order never inverts).
      await lockLearner(tx, studentId);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
      );

      const studentRepo = createStudentRepo(studentId, db);
      const session = await studentRepo.getSession(sessionId);

      if (!session) {
        throw new EngineError("Active session not found", 404);
      }
      if (session.status !== "active") {
        // An old tab on an ended session (the client shows a short line and a way Home).
        throw new EngineError(SERVER_ERRORS.sessionInactive, 400, "SESSION_INACTIVE");
      }
      // SPEC §26 S16: a Boss Battle serves no hints, explanations or worked examples.
      if (session.mode === "boss") {
        throw new EngineError(SERVER_ERRORS.helpNotInBoss, 409, "HELP_NOT_AVAILABLE");
      }

      if (isMethodV1LiveSession(session)) {
        return requestMethodV1LiveHelp(db, studentId, session, req);
      }

      const counters = (session.counters as Record<string, unknown>) ?? {};
      const currentStepItem =
        extractItemViewFromStep(session.currentStep) ??
        (counters.pendingRetryItemView as ItemViewDto | undefined) ??
        null;
      if (!currentStepItem?.id) {
        throw new EngineError("No active item in current step", 400);
      }

      const item = await getItemInstance(db, currentStepItem.id);
      if (!item) {
        throw new EngineError("Item not found", 404);
      }

      const [conceptMeta, packContentForHelp] = await Promise.all([
        getConceptDbRecord(db, item.conceptId),
        loadConceptPackContentForResolution(
          db,
          item.conceptId,
          session.mode as
            "learn" | "review" | "explore" | "quest" | "boss" | "quick_check" | "diagnostic",
        ),
      ]);
      const tierInfo = await resolveItemTierInfo(db, item, conceptMeta?.courseKind);
      const isGeneratedContent = tierInfo.isT3;

      let computedAssistanceLevel = 1;
      let responsePayload: RequestHelpResponse;
      let addedComponents: ShownComponentRecord[] = [];
      let screenStep: StepDto | undefined;

      if (req.kind === "hint") {
        const hints = (item.hints as unknown[]) ?? [];
        const rung = (req.rung && req.rung >= 1 && req.rung <= 3 ? req.rung : 1) as 1 | 2 | 3;
        const rungIndex = Math.min(Math.max(rung - 1, 0), Math.max(hints.length - 1, 0));
        const hintContent = hints[rungIndex] ?? [{ t: "text", v: SERVER_TEXT.readPromptCarefully }];
        addedComponents = [{ c: "hint.card", role: "scaffold", hintRung: rung }];
        responsePayload = {
          kind: "hint",
          content: hintContent,
          assistanceLevel: rung,
        };
      } else if (req.kind === "worked_example") {
        addedComponents = [{ c: "worked_example.stepper", role: "teach" }];
        responsePayload = {
          kind: "worked_example",
          content: item.workedExample,
          assistanceLevel: 3,
        };
      } else if (req.kind === "explanation") {
        const conceptId = item.conceptId;
        const authored = EXPLANATIONS[conceptId];
        const dbConcept = authored ? null : conceptMeta;
        const fallbackExp = buildGenericExplanation(
          dbConcept ?? { studentTitle: conceptId, description: SERVER_TEXT.reviewCoreIdea },
        );
        const route = req.route ?? "picture";
        const packExp =
          packContentForHelp.packExplanations?.[route] ??
          packContentForHelp.packExplanations?.everyday;
        const content = authored ? authored[route] : (packExp?.body ?? fallbackExp[route]);
        addedComponents = [{ c: "explain.card", role: "teach" }];
        responsePayload = {
          kind: "explanation",
          content,
          assistanceLevel: 2,
        };
      } else {
        throw new EngineError("Unsupported help kind", 400);
      }

      const existingMap =
        (counters.itemAssistanceComponents as Record<string, ShownComponentRecord[]> | undefined) ??
        {};
      const updatedForItem = mergeShownComponentsForItem(
        existingMap[item.id] ?? [],
        addedComponents,
      );
      const computed = computeAttemptAssistance(updatedForItem);
      computedAssistanceLevel = Math.max(computed.level, responsePayload.assistanceLevel);

      const itemAssistance = (counters.itemAssistance as Record<string, number>) ?? {};
      const currentAssistance = itemAssistance[item.id] ?? 0;
      const updatedItemAssistance = {
        ...itemAssistance,
        [item.id]: Math.max(currentAssistance, computedAssistanceLevel),
      };
      const updatedComponentsMap = {
        ...existingMap,
        [item.id]: updatedForItem,
      };

      const helpEventId = generateDomainId("event");
      const helpCreatedAt = await nextMonotonicSessionTimestamp(db, sessionId);
      await studentRepo.recordEvent({
        id: helpEventId,
        sessionId,
        type: "help_requested",
        payload: {
          kind: req.kind,
          ...(req.route ? { route: req.route } : {}),
          ...(req.rung ? { rung: req.rung } : {}),
          itemInstanceId: item.id,
          conceptId: item.conceptId,
        },
        createdAt: helpCreatedAt,
      });

      let nextSeq = session.stepSeq;
      let nextCurrentStep: unknown = session.currentStep;
      let nextBeatCursor = session.beatCursor;
      let nextMoveUses = session.moveUses;
      const extraCounters: Record<string, unknown> = {};

      if (isIntelRuntimeMode(session.mode) && counters.intelPlan && session.beatCursor) {
        nextSeq = session.stepSeq + 1;
        const intelPlan = counters.intelPlan as LessonPlan;
        const intelSnapshot = counters.intelSnapshot as LearnerSnapshot;
        const intelBasis = counters.intelBasis as NonNullable<typeof counters.intelBasis>;
        const intelPlanId =
          typeof counters.intelPlanId === "string"
            ? counters.intelPlanId
            : (session.planId ?? "pln_rules");
        const intelPlanSource: "plan" | "rules" =
          counters.intelPlanSource === "plan" ? "plan" : "rules";
        const contentVersion =
          typeof counters.contentVersion === "number" ? counters.contentVersion : 1;

        const intelCtx = await resolveStudentIntelContext(db, studentId);
        const runtimeState = {
          ...(session.beatCursor as unknown as IntelRuntimeState),
          stepSeq: session.stepSeq,
          shownComponentsOnItem: updatedForItem,
        };
        const helpEvent: IntelRuntimeEvent = {
          type: "help",
          kind: req.kind === "explanation" ? "explain" : req.kind,
          route: req.route,
        };
        const decision = evaluateIntelNextStep(intelPlan, runtimeState, helpEvent, {
          snapshot: intelSnapshot,
          basis: intelBasis as NonNullable<Parameters<typeof evaluateIntelNextStep>[3]["basis"]>,
          cohortAllowBeta: intelCtx.allowBetaComponents,
          contentVersion,
          aiRephraseAllowed: false,
        });

        const resolvedItemPayload = buildResolvedItemPayload(
          item,
          currentStepItem.input,
          isGeneratedContent,
          packContentForHelp,
        );
        const completedSteps =
          typeof counters.completedSteps === "number" ? counters.completedSteps : 0;
        const resolved = resolveScreenStep({
          classTeacherSees: await classTeacherSees(
            db,
            studentId,
            session.worldId,
            session.focusConceptId,
          ),
          decision,
          abstractScreen:
            req.kind === "hint"
              ? {
                  components: [
                    ...decision.screen.components,
                    ...(decision.screen.components.some((c) => c.c === "item.card")
                      ? []
                      : [{ c: "item.card" as const, ref: "$item" as const }]),
                  ],
                }
              : decision.screen,
          snapshot: intelSnapshot,
          stepSeq: nextSeq,
          mode: session.mode,
          planSource: intelPlanSource,
          studentGoal: intelPlan.studentGoal,
          mood: intelPlan.voice.mood,
          progress: {
            current: Math.min(5, Math.max(1, completedSteps + 1)),
            total: 5,
            title: conceptMeta?.studentTitle,
          },
          item: resolvedItemPayload,
          packExplanations: packContentForHelp.packExplanations,
          packMisconceptions: packContentForHelp.packMisconceptions,
          isPackT3: packContentForHelp.isPackT3,
          requestedHintRung: req.kind === "hint" ? ((req.rung ?? 1) as 1 | 2 | 3) : undefined,
        });
        await recordLeaksBlocked(db, studentId, sessionId, resolved.leaksBlocked);

        screenStep = resolved.step;
        nextBeatCursor = serializeForDb(decision.state);
        nextMoveUses = serializeForDb(decision.state.moveUses);
        nextCurrentStep = serializeForDb(resolved.step);
        if (!resolved.activeItemId) {
          extraCounters.pendingRetryItemId = item.id;
          extraCounters.pendingRetryItemView = currentStepItem;
        }

        if (intelCtx.intelMode === "shadow" && session.worldId) {
          const shadowRun = await runShadowDryRunStep(db, {
            studentId,
            sessionId,
            worldId: session.worldId,
            conceptId: (session.focusConceptId as ConceptId) ?? item.conceptId,
            mode: session.mode,
            contentVersion,
            unitId: conceptMeta?.chapterId ?? (counters.courseId as string) ?? item.conceptId,
            stepSeq: nextSeq,
            triggerEventId: helpEventId,
            snapshot: intelSnapshot,
            runtimeEvent: helpEvent,
            shadowCursor: (counters.shadowCursor as ShadowCursor | null) ?? null,
            allowBetaComponents: intelCtx.allowBetaComponents,
          });
          extraCounters.shadowCursor = shadowRun.nextCursor;
        }

        await recordIntelDecisionTrace(studentRepo, {
          id: generateDomainId("decision"),
          sessionId,
          triggerEventId: helpEventId,
          decision,
          planId: intelPlanId,
          stepSeq: nextSeq,
          conceptId: item.conceptId,
          unitId: conceptMeta?.chapterId ?? (counters.courseId as string) ?? item.conceptId,
          mode: session.mode,
          createdAt: new Date(Math.max(Date.now(), helpCreatedAt.getTime() + 1)),
        });
      }

      await db
        .update(learningSessions)
        .set({
          stepSeq: nextSeq,
          currentStep: nextCurrentStep as Record<string, unknown>,
          beatCursor: nextBeatCursor as Record<string, unknown>,
          moveUses: nextMoveUses as Record<string, unknown>,
          counters: serializeForDb({
            ...counters,
            ...extraCounters,
            itemAssistance: updatedItemAssistance,
            itemAssistanceComponents: updatedComponentsMap,
          }) as Record<string, unknown>,
        })
        .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.studentId, studentId)));

      return {
        ...responsePayload,
        ...(screenStep ? { step: screenStep } : {}),
      };
    }),
  );
}

function buildWeekRhythm(attemptDates: readonly Date[], now: Date = new Date()) {
  const activeDates = new Set(attemptDates.map((d) => toIstDateString(d.toISOString())));
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
  const days: Array<{ date: string; label: string; active: boolean }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    const istDate = toIstDateString(dt.toISOString());
    const [y, m, d] = istDate.split("-").map((n) => Number.parseInt(n, 10));
    const utcDay = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
    days.push({
      date: istDate,
      label: labels[utcDay] ?? "Day",
      active: activeDates.has(istDate),
    });
  }
  return days;
}

type MethodResumePhase = "preview" | "show" | "guide" | "solo" | "reflect" | "advance";

const METHOD_RESUME_PHASES = new Set<string>([
  "preview",
  "show",
  "guide",
  "solo",
  "reflect",
  "advance",
]);

function parseMethodResumePhase(value: unknown): MethodResumePhase | null {
  return typeof value === "string" && METHOD_RESUME_PHASES.has(value)
    ? (value as MethodResumePhase)
    : null;
}

function computeBestRunDays(istDates: readonly string[]): number {
  if (istDates.length === 0) return 0;
  const uniqueDays = Array.from(new Set(istDates))
    .map((dateStr) => {
      const [y, m, d] = dateStr.split("-").map((n) => Number.parseInt(n, 10));
      return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
    })
    .sort((a, b) => a - b);
  let best = 1;
  let run = 1;
  for (let i = 1; i < uniqueDays.length; i++) {
    if (uniqueDays[i] === uniqueDays[i - 1]! + 1) {
      run++;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }
  return best;
}

function computeMistakesFixedCount(
  attemptRows: ReadonlyArray<{
    readonly conceptId: string;
    readonly outcome: string;
    readonly misconceptionId: string | null;
    readonly createdAt: Date;
    readonly stepSeq: number;
  }>,
): number {
  const byConcept = new Map<
    string,
    typeof attemptRows extends ReadonlyArray<infer T> ? T[] : never
  >();
  for (const a of attemptRows) {
    const list = byConcept.get(a.conceptId) ?? [];
    list.push(a);
    byConcept.set(a.conceptId, list);
  }
  let fixed = 0;
  for (const list of byConcept.values()) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.stepSeq - b.stepSeq);
    let openMisconception = false;
    for (const a of list) {
      if (a.misconceptionId !== null) {
        openMisconception = true;
      } else if (a.outcome === "correct" && openMisconception) {
        fixed++;
        openMisconception = false;
      }
    }
  }
  return fixed;
}

function estimateMinutesThisWeek(
  sessionRows: ReadonlyArray<{
    readonly id: string;
    readonly status: string;
    readonly startedAt: Date;
    readonly endedAt: Date | null;
  }>,
  attemptRows: ReadonlyArray<{ readonly sessionId: string; readonly createdAt: Date }>,
  weekIstDates: ReadonlySet<string>,
): number {
  const attemptsBySession = new Map<string, Date[]>();
  for (const a of attemptRows) {
    const dtStr = toIstDateString(a.createdAt.toISOString());
    if (!weekIstDates.has(dtStr)) continue;
    const list = attemptsBySession.get(a.sessionId) ?? [];
    list.push(a.createdAt);
    attemptsBySession.set(a.sessionId, list);
  }

  let totalMinutes = 0;
  for (const s of sessionRows) {
    const startIst = toIstDateString(s.startedAt.toISOString());
    const endIst = s.endedAt ? toIstDateString(s.endedAt.toISOString()) : null;
    const sessionAttempts = attemptsBySession.get(s.id) ?? [];
    const inWeek =
      weekIstDates.has(startIst) ||
      (endIst !== null && weekIstDates.has(endIst)) ||
      sessionAttempts.length > 0;
    if (!inWeek) continue;

    if (s.endedAt) {
      const diffMins = Math.round((s.endedAt.getTime() - s.startedAt.getTime()) / 60_000);
      totalMinutes += Math.max(1, Math.min(45, diffMins));
    } else if (sessionAttempts.length > 0) {
      const times = sessionAttempts.map((d) => d.getTime());
      const minMs = Math.min(s.startedAt.getTime(), ...times);
      const maxMs = Math.max(...times);
      const diffMins = Math.round((maxMs - minMs) / 60_000);
      totalMinutes += Math.max(1, Math.min(45, diffMins));
    }
  }
  return totalMinutes;
}

/** Worlds-first Home payload for students (continue card, mixed quest, active worlds, suggestions if < 3 active). */
export async function getWorldsHome(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<WorldsHomeResponse> {
  const now = new Date();
  const studentRepo = createStudentRepo(studentId, db);
  const profile = await studentRepo.getProfile();
  if (!profile) {
    throw new EngineError("Student profile not found", 404);
  }

  const state = await studentRepo.ensureStudentState();
  const [
    worldRows,
    beliefRows,
    dueReviews,
    cards,
    activeSessionRow,
    dailyQuest,
    allAttempts,
    sessionRows,
    recentSparksRows,
    studentLevel,
    aiPermission,
    onboardingStatus,
    cohortRow,
  ] = await Promise.all([
    listStudentWorlds(db, studentId),
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(now),
    studentRepo.getComebackCards(),
    studentRepo.getActiveSession(),
    getDailyQuest(studentId, db),
    studentRepo.getAllAttempts(),
    db
      .select({
        id: learningSessions.id,
        worldId: learningSessions.worldId,
        mode: learningSessions.mode,
        status: learningSessions.status,
        focusConceptId: learningSessions.focusConceptId,
        counters: learningSessions.counters,
        startedAt: learningSessions.startedAt,
        endedAt: learningSessions.endedAt,
      })
      .from(learningSessions)
      .where(eq(learningSessions.studentId, studentId))
      .orderBy(desc(learningSessions.startedAt)),
    db.select().from(sparksLedger).where(eq(sparksLedger.studentId, studentId)),
    deriveStudentLevel(db, studentId),
    checkStudentAiPermission(studentId, db, env),
    getStudentOnboardingAndAiStatus(studentId, db, env),
    profile.cohortId
      ? db
          .select({ name: cohorts.name })
          .from(cohorts)
          .where(eq(cohorts.id, profile.cohortId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const dueConceptSet = new Set(dueReviews.map((r) => r.conceptId));
  const graphs = await Promise.all(
    Array.from(new Set(worldRows.map((w) => w.course.id))).map(
      async (cid) => [cid, await loadCourseGraph(cid, db)] as const,
    ),
  );
  const graphByCourse = new Map(graphs);
  const metAll = await metPracticeOnlyFor(
    db,
    studentId,
    graphs.map(([, g]) => g),
  );

  const lastStudiedByWorld = new Map<string, Date>();
  const touchWorldActivity = (worldId: string | null, dt: Date | null | undefined) => {
    if (!worldId || !dt) return;
    const prev = lastStudiedByWorld.get(worldId);
    if (!prev || dt.getTime() > prev.getTime()) {
      lastStudiedByWorld.set(worldId, dt);
    }
  };
  for (const s of sessionRows) {
    touchWorldActivity(s.worldId, s.endedAt ?? s.startedAt);
  }
  for (const a of allAttempts) {
    touchWorldActivity(a.worldId, a.createdAt);
  }

  const worldSummaries = worldRows.map((row) =>
    buildWorldSummaryDto(
      row,
      graphByCourse.get(row.course.id)!,
      beliefRows,
      dueConceptSet,
      studentLevel,
      metAll,
      lastStudiedByWorld.get(row.world.id) ?? null,
    ),
  );

  const activeWorlds = worldSummaries.filter((w) => w.status === "active");
  const continueWorld =
    activeWorlds.find((w) => w.courseStatus === "ready") ?? activeWorlds[0] ?? null;

  const activeSession = activeSessionRow
    ? {
        id: activeSessionRow.id,
        mode: activeSessionRow.mode,
        focusConceptId: activeSessionRow.focusConceptId ?? null,
        stepSeq: activeSessionRow.stepSeq,
      }
    : null;

  const profileSettings =
    profile.settings && typeof profile.settings === "object"
      ? (profile.settings as Record<string, unknown>)
      : {};
  const persistedMethodV1 =
    profileSettings.methodV1 && typeof profileSettings.methodV1 === "object"
      ? (profileSettings.methodV1 as Record<string, unknown>)
      : {};
  const resumeByConcept =
    persistedMethodV1.resumePhaseByConcept &&
    typeof persistedMethodV1.resumePhaseByConcept === "object"
      ? (persistedMethodV1.resumePhaseByConcept as Record<string, unknown>)
      : {};
  const activeSessionMethodV1 =
    activeSessionRow?.counters && typeof activeSessionRow.counters === "object"
      ? ((activeSessionRow.counters as Record<string, unknown>).methodV1 as
          Record<string, unknown> | undefined)
      : undefined;
  const continueResumePhase =
    (activeSessionRow?.worldId === continueWorld?.id
      ? parseMethodResumePhase(activeSessionMethodV1?.phase)
      : null) ??
    (continueWorld?.next
      ? parseMethodResumePhase(resumeByConcept[continueWorld.next.conceptId])
      : null);

  const suggestions =
    activeWorlds.length < 3
      ? (await getCatalogSuggestions(studentId, studentLevel, db, env)).suggestions
      : undefined;

  const todayIst = toIstDateString(now.toISOString());
  const recentAwarded = recentSparksRows
    .filter((s) => toIstDateString(s.createdAt.toISOString()) === todayIst)
    .reduce((acc, s) => acc + s.amount, 0);

  const weekRhythm = buildWeekRhythm(
    allAttempts.map((a) => a.createdAt),
    now,
  );
  const weekIstDates = new Set(weekRhythm.map((d) => d.date));
  const daysLearnedThisWeek = weekRhythm.filter((d) => d.active).length;
  const allAttemptIstDates = allAttempts.map((a) => toIstDateString(a.createdAt.toISOString()));
  const bestRunDays = computeBestRunDays(allAttemptIstDates);
  const minutesThisWeek = estimateMinutesThisWeek(sessionRows, allAttempts, weekIstDates);
  const lessonsFinished = sessionRows.filter((s) => s.status === "completed").length;

  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const conceptLookup = new Map<
    string,
    { studentTitle: string; worldId: string | null; worldTitle: string | null }
  >();
  for (const row of worldRows) {
    const graph = graphByCourse.get(row.course.id);
    if (!graph) continue;
    for (const c of graph.ownConcepts) {
      if (!conceptLookup.has(c.id)) {
        conceptLookup.set(c.id, {
          studentTitle: c.studentTitle,
          worldId: row.world.id,
          worldTitle: row.course.studentTitle,
        });
      }
    }
  }
  const recentWins = beliefRows
    .filter((b) => b.status === "demonstrated" || b.status === "retained")
    .map((b) => {
      const masteredAtDate = b.retainedAt ?? b.demonstratedAt ?? b.lastEvidenceAt;
      if (!masteredAtDate || masteredAtDate.getTime() < sevenDaysAgoMs) return null;
      const info = conceptLookup.get(b.conceptId);
      const fallbackConcept = CONCEPTS_BY_ID[b.conceptId as ConceptId];
      return {
        conceptId: b.conceptId as ConceptId,
        studentTitle: info?.studentTitle ?? fallbackConcept?.studentTitle ?? b.conceptId,
        worldId: info?.worldId ?? null,
        worldTitle: info?.worldTitle ?? null,
        masteredAt: masteredAtDate.toISOString(),
      };
    })
    .filter((w): w is NonNullable<typeof w> => w !== null)
    .sort((a, b) => Date.parse(b.masteredAt) - Date.parse(a.masteredAt))
    .slice(0, 6);

  const mistakesFixedCount = computeMistakesFixedCount(allAttempts);

  return {
    student: {
      id: profile.id,
      displayName: profile.displayName,
      cohortName: cohortRow[0]?.name ?? null,
      audience: await getLearnerAudience(studentId, db),
      sparksTotal: state.sparksTotal,
      onboardedAt: state.onboardedAt ? state.onboardedAt.toISOString() : null,
      learnerLevel: state.learnerLevel ?? null,
    },
    continue: continueWorld
      ? {
          worldId: continueWorld.id,
          worldTitle: continueWorld.title,
          worldIcon: continueWorld.icon,
          worldColour: continueWorld.colour,
          next: continueWorld.next,
          resumePhase: continueResumePhase,
          activeSession,
        }
      : null,
    quest: dailyQuest,
    worlds: worldSummaries,
    ...(suggestions !== undefined ? { suggestions } : {}),
    aiAllowed: aiPermission.allowed && (await isTopicRequestEntryAllowed(studentId, db, env)),
    catalogSearchOnly: await isCatalogSearchOnlyLearner(studentId, db),
    aiNoticeUpgradePending: onboardingStatus.ai.aiNoticeUpgradePending,
    comebackCards: cards.slice(0, 3).map((c) => ({
      id: c.id,
      conceptId: c.conceptId,
      message: c.message as ComebackCardDto["message"],
      pastAttemptIds: c.pastAttemptIds,
      presentAttemptIds: c.presentAttemptIds,
      seenAt: c.seenAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    })),
    sparks: {
      total: state.sparksTotal,
      recentAwarded,
    },
    weekRhythm,
    dashboard: {
      reviewsDueToday: dueReviews.length,
      streakAndTime: {
        daysLearnedThisWeek,
        bestRunDays,
        minutesThisWeek,
        lessonsFinished,
      },
      achievements: {
        sparksTotal: state.sparksTotal,
        comebackCardsCount: cards.length,
        recentWins,
        mistakesFixedCount,
      },
    },
  };
}

export type AdvanceSessionOptions = {
  readonly reflectChoice?: "picture" | "everyday" | "steps" | "example" | "hint";
  readonly reflectConfidence?: "lost" | "getting_there" | "got_it";
};

export async function advanceLearningSessionStep(
  studentId: string,
  sessionId: string,
  rootDb: DbClient = getDb(),
  options: AdvanceSessionOptions = {},
): Promise<{ step: StepDto; sessionCompleted?: boolean }> {
  // Seeded item selection: the session's stored item seed (set once at creation, so it is read
  // before the locks).
  const itemSeed = await readSessionItemSeed(rootDb, sessionId);
  return withSessionItemSeed(itemSeed, () =>
    rootDb.transaction(async (tx) => {
      const db = tx as unknown as DbClient;
      // Per-learner lock first, then the per-session lock (SPEC §19.8; lock order never inverts).
      await lockLearner(tx, studentId);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('session'), hashtext(${sessionId}))`,
      );

      const studentRepo = createStudentRepo(studentId, db);
      const session = await studentRepo.getSession(sessionId);
      if (!session) {
        throw new EngineError("Active session not found", 404);
      }
      if (session.status !== "active") {
        // An old tab on an ended session (the client shows a short line and a way Home).
        throw new EngineError(SERVER_ERRORS.sessionInactive, 400, "SESSION_INACTIVE");
      }

      if (isMethodV1LiveSession(session)) {
        return advanceMethodV1LiveStep(db, studentId, session);
      }

      let conceptId = session.focusConceptId;
      if (!conceptId && session.worldId) {
        const worldRow = await getStudentWorld(db, studentId, session.worldId);
        if (worldRow) {
          const graph = await loadCourseGraph(worldRow.course.id, db);
          conceptId = graph.ownConcepts[0]?.id ?? null;
        }
      }
      if (!conceptId) {
        const firstCourses = await listCourses(db, { status: "ready" });
        if (firstCourses[0]) {
          const graph = await loadCourseGraph(firstCourses[0].id, db);
          conceptId = graph.ownConcepts[0]?.id ?? null;
        }
      }
      if (!conceptId) {
        throw new EngineError("No concept available to advance session", 400, "CONCEPT_NOT_FOUND");
      }

      const counters = (session.counters as Record<string, unknown>) ?? {};
      const conceptMeta = await getConceptDbRecord(db, conceptId);
      const nextSeq = session.stepSeq + 1;
      const stepCreatedAt = await nextMonotonicSessionTimestamp(db, sessionId);

      if (options.reflectChoice && conceptMeta) {
        await studentRepo.recordEvent({
          id: generateDomainId("event"),
          sessionId,
          type: "reflect_submitted",
          payload: {
            unitId: conceptMeta.chapterId,
            conceptId,
            choice: options.reflectChoice,
            ...(options.reflectConfidence ? { confidence: options.reflectConfidence } : {}),
            stepSeq: session.stepSeq,
            mode: session.mode,
          },
          createdAt: stepCreatedAt,
        });
        await syncReflectPedagogyTx(db, {
          studentId,
          conceptId,
          choice: options.reflectChoice,
          now: stepCreatedAt,
        });
      }

      if (isIntelRuntimeMode(session.mode) && counters.intelPlan && session.beatCursor) {
        const intelPlan = counters.intelPlan as LessonPlan;
        const intelSnapshot = counters.intelSnapshot as LearnerSnapshot;
        const intelBasis = counters.intelBasis as NonNullable<typeof counters.intelBasis>;
        const intelPlanId =
          typeof counters.intelPlanId === "string"
            ? counters.intelPlanId
            : (session.planId ?? "pln_rules");
        const intelPlanSource: "plan" | "rules" =
          counters.intelPlanSource === "plan" ? "plan" : "rules";
        const contentVersion =
          typeof counters.contentVersion === "number" ? counters.contentVersion : 1;
        const courseKind =
          typeof counters.courseKind === "string" ? counters.courseKind : "curated";

        const pendingRetryItemView = counters.pendingRetryItemView as ItemViewDto | undefined;
        if (pendingRetryItemView) {
          const storedItem = await getItemInstance(db, pendingRetryItemView.id);
          if (storedItem) {
            const [retryTierInfo, retryPackContent] = await Promise.all([
              resolveItemTierInfo(db, storedItem, courseKind),
              loadConceptPackContentForResolution(db, storedItem.conceptId, session.mode),
            ]);
            const itemPayload = buildResolvedItemPayload(
              storedItem,
              pendingRetryItemView.input,
              retryTierInfo.isT3,
              retryPackContent,
            );
            const completedSteps =
              typeof counters.completedSteps === "number" ? counters.completedSteps : 0;
            const retryDecision: NextStepOutput = {
              situation: "session_start",
              situationClass: "progress",
              action: "INDEPENDENT_PRACTICE",
              params: { conceptId },
              screen: { components: [{ c: "item.card", ref: "$item" }] },
              source: "plan",
              reasonCode: "RESUME_ITEM_AFTER_HELP",
              fallbackUsed: false,
              state: {
                ...(session.beatCursor as unknown as IntelRuntimeState),
                stepSeq: nextSeq,
              },
            };
            const resolved = resolveScreenStep({
              classTeacherSees: await classTeacherSees(
                db,
                studentId,
                session.worldId,
                session.focusConceptId,
              ),
              decision: retryDecision,
              abstractScreen: retryDecision.screen,
              snapshot: intelSnapshot,
              stepSeq: nextSeq,
              mode: session.mode,
              planSource: intelPlanSource,
              studentGoal: intelPlan.studentGoal,
              mood: intelPlan.voice.mood,
              progress: {
                current: Math.min(5, Math.max(1, completedSteps + 1)),
                total: 5,
                title: conceptMeta?.studentTitle,
              },
              item: itemPayload,
              packExplanations: retryPackContent.packExplanations,
              packMisconceptions: retryPackContent.packMisconceptions,
              isPackT3: retryPackContent.isPackT3,
            });
            await recordLeaksBlocked(db, studentId, sessionId, resolved.leaksBlocked);
            await studentRepo.updateSession(sessionId, {
              stepSeq: nextSeq,
              currentStep: serializeForDb(resolved.step) as Record<string, unknown>,
              counters: {
                ...counters,
                pendingRetryItemId: null,
                pendingRetryItemView: null,
              },
            });
            return { step: resolved.step, sessionCompleted: false };
          }
        }

        const intelCtx = await resolveStudentIntelContext(db, studentId);
        const runtimeState = {
          ...(session.beatCursor as unknown as IntelRuntimeState),
          stepSeq: session.stepSeq,
        };
        let activeIntelPlan = intelPlan;
        let activeIntelPlanId = intelPlanId;
        let activeIntelBasis = intelBasis as PlanBasis;
        let activePlanSource = intelPlanSource;
        let decisionState: IntelRuntimeState = runtimeState;
        const forcedRules = await rulesPlanIfNoLongerOn(db, {
          intelMode: intelCtx.intelMode,
          planSource: activePlanSource,
          studentId,
          worldId: session.worldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: session.mode,
          contentVersion,
          snapshot: intelSnapshot,
          allowBetaComponents: intelCtx.allowBetaComponents,
          sessionId,
          runtimeState,
        });
        if (forcedRules) {
          activeIntelPlan = forcedRules.plan;
          activeIntelPlanId = forcedRules.planId;
          activeIntelBasis = forcedRules.basis;
          activePlanSource = "rules";
          decisionState = forcedRules.state;
        }

        let decision = evaluateIntelNextStep(
          activeIntelPlan,
          decisionState,
          { type: "continue" },
          {
            snapshot: intelSnapshot,
            basis: activeIntelBasis,
            cohortAllowBeta: intelCtx.allowBetaComponents,
            contentVersion,
            aiRephraseAllowed: false,
          },
        );

        const switched = await maybeSwitchIntelPlanAtBeatBoundary(db, {
          intelMode: intelCtx.intelMode,
          rawDecision: decision,
          previousRuntimeState: runtimeState,
          studentId,
          worldId: session.worldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: session.mode,
          contentVersion,
          snapshot: intelSnapshot,
          currentPlanId: activeIntelPlanId,
          allowBetaComponents: intelCtx.allowBetaComponents,
        });
        if (switched) {
          activeIntelPlan = switched.plan;
          activeIntelPlanId = switched.planId;
          activeIntelBasis = switched.basis;
          activePlanSource = "plan";
          decision = switched.decision;
        }

        const isDone = decision.action === "ADVANCE";
        const [itemPayload, continuePackContent] = await Promise.all([
          isDone
            ? Promise.resolve(null)
            : materializeItemPayloadForIntel(db, {
                studentId,
                fallbackConceptId: conceptId,
                stepSeq: nextSeq,
                decision,
                mode: session.mode,
                courseKind,
                plan: activeIntelPlan,
              }),
          loadConceptPackContentForResolution(db, conceptId, session.mode),
        ]);

        const completedSteps =
          typeof counters.completedSteps === "number" ? counters.completedSteps : 0;
        const sparksEarned =
          typeof counters.sessionSparksEarned === "number" ? counters.sessionSparksEarned : 0;
        const changedSkills =
          (counters.changedSkills as
            | Array<{
                conceptId: string;
                title: string;
                status:
                  "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained";
              }>
            | undefined) ?? [];

        const resolved = resolveScreenStep({
          classTeacherSees: await classTeacherSees(
            db,
            studentId,
            session.worldId,
            session.focusConceptId,
          ),
          decision,
          abstractScreen: decision.screen,
          snapshot: intelSnapshot,
          stepSeq: nextSeq,
          mode: session.mode,
          planSource: activePlanSource,
          studentGoal: activeIntelPlan.studentGoal,
          mood: activeIntelPlan.voice.mood,
          progress: {
            current: Math.min(5, Math.max(1, completedSteps + 1)),
            total: 5,
            title: conceptMeta?.studentTitle,
          },
          item: itemPayload,
          packExplanations: itemPayload?.packExplanations ?? continuePackContent.packExplanations,
          packMisconceptions:
            itemPayload?.packMisconceptions ?? continuePackContent.packMisconceptions,
          isPackT3: Boolean(itemPayload?.isGeneratedContent ?? continuePackContent.isPackT3),
          summary: isDone ? { itemsDone: completedSteps, sparksEarned, changedSkills } : null,
        });
        await recordLeaksBlocked(db, studentId, sessionId, resolved.leaksBlocked);

        const shownMap =
          (counters.itemAssistanceComponents as
            Record<string, ShownComponentRecord[]> | undefined) ?? {};
        const nextShownMap: Record<string, ShownComponentRecord[]> = { ...shownMap };
        if (resolved.activeItemId) {
          nextShownMap[resolved.activeItemId] = [...resolved.itemShownComponents];
        }

        const returnedStep: StepDto = resolved.step;

        const resolvedUnitId = conceptMeta?.chapterId ?? (counters.courseId as string) ?? conceptId;

        const shadowRun =
          intelCtx.intelMode === "shadow" && session.worldId
            ? await runShadowDryRunStep(db, {
                studentId,
                sessionId,
                worldId: session.worldId,
                conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
                mode: session.mode,
                contentVersion,
                unitId: resolvedUnitId,
                stepSeq: nextSeq,
                snapshot: intelSnapshot,
                runtimeEvent: { type: "continue" },
                shadowCursor: (counters.shadowCursor as ShadowCursor | null) ?? null,
                allowBetaComponents: intelCtx.allowBetaComponents,
              })
            : null;

        const replansUsedBefore =
          typeof counters.replansUsed === "number" ? counters.replansUsed : 0;
        const replansUsedNext = await triggerIntelReplansIfNeeded(db, {
          intelMode: intelCtx.intelMode,
          isDone,
          decision,
          replansUsed: replansUsedBefore,
          studentId,
          worldId: session.worldId,
          conceptId: (session.focusConceptId as ConceptId) ?? conceptId,
          mode: session.mode,
          sessionId,
          planId: activeIntelPlanId,
        });

        await studentRepo.updateSession(sessionId, {
          status: isDone ? "completed" : "active",
          ...(isDone ? { endedAt: new Date() } : {}),
          planId: activeIntelPlanId,
          stepSeq: nextSeq,
          currentStep: serializeForDb(resolved.step) as Record<string, unknown>,
          beatCursor: serializeForDb(decision.state) as Record<string, unknown>,
          moveUses: serializeForDb(decision.state.moveUses) as Record<string, unknown>,
          counters: serializeForDb({
            ...counters,
            intelPlanId: activeIntelPlanId,
            intelPlan: activeIntelPlan,
            intelBasis: activeIntelBasis,
            intelPlanSource: activePlanSource,
            replansUsed: replansUsedNext,
            ...(shadowRun ? { shadowCursor: shadowRun.nextCursor } : {}),
            activeItemStartStepSeq: resolved.activeItemId
              ? nextSeq
              : counters.activeItemStartStepSeq,
            itemAssistanceComponents: nextShownMap,
            pendingRetryItemId: null,
            pendingRetryItemView: null,
          }) as Record<string, unknown>,
        });

        await recordIntelDecisionTrace(studentRepo, {
          id: generateDomainId("decision"),
          sessionId,
          decision,
          planId: activeIntelPlanId,
          stepSeq: nextSeq,
          conceptId: decision.params.conceptId ?? conceptId,
          unitId: resolvedUnitId,
          mode: session.mode,
          createdAt: new Date(Math.max(Date.now(), stepCreatedAt.getTime() + 1)),
        });

        if (isDone && session.worldId) {
          await enqueuePlanAheadForWorld(db, {
            studentId,
            worldId: session.worldId,
            conceptId,
            mode: session.mode,
          });
        }

        return { step: returnedStep, sessionCompleted: isDone };
      }

      const { step } = await createStepFromItem(
        db,
        conceptId,
        nextSeq,
        undefined,
        session.mode as "learn",
        undefined,
        studentId,
      );

      await studentRepo.updateSession(sessionId, {
        stepSeq: nextSeq,
        currentStep: serializeForDb(step) as Record<string, unknown>,
        counters: {
          ...counters,
          activeItemStartStepSeq: nextSeq,
        },
      });

      return { step };
    }),
  );
}
