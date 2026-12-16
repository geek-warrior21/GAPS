import type {
  ItemV2,
  KnowledgeType,
  RequestHelpRequest,
  RequestHelpResponse,
  StartSessionResponse,
  StepDto,
  SubmitAttemptRequest,
  SubmitAttemptResponse,
} from "@gaps/contracts";
import type { EvidenceGrade } from "@gaps/contracts/intel";
import {
  and,
  attempts,
  createStudentRepo,
  decisionTraces,
  eq,
  itemInstances,
  learningSessions,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import { makeId, type ConceptId, type MisconceptionId } from "@gaps/domain";
import {
  chooseLeadRouteR4,
  compileMethodV1Arc,
  evaluateR1FastLane,
  evaluateR3FadeSpeed,
  evaluateR5Misconception,
  METHOD_V1_ID,
  planR6Review,
  readMethodSettings,
  resolveShowMeReveal,
  selectTwinItem,
  type LeadRoute,
  type MethodArcStep,
  type MethodPhase,
  type MethodRuleId,
  type MethodSettings,
  type RouteUseRecord,
} from "@gaps/intelligence";
import { cryptoRng } from "../auth/learner";
import {
  syncPracticeStatusOnAttemptTx,
  syncSessionPedagogyOnAttemptTx,
} from "../intel/pedagogy-sync";
import { gradeMethodV2FixtureItem, stripMethodV2ItemForClient } from "./fixture-world";
import { loadV2ConceptFromDb, type LoadedV2Concept } from "./sync-v2";

/**
 * Live DB session engine for Show–Guide–Solo (method-1.0).
 *
 * Persisted cross-session state:
 * - `pedagogy_stats` (studentId, unitId=chapterId, moveFamily = EXPLAIN_PICTURE|EXPLAIN_STEPS|EXPLAIN_EVERYDAY):
 *   counts R4 route uses (`tried`) and qualifying unassisted successes (`success`).
 * - `users.settings.methodV1`:
 *   - `routeHistoryByType`: chronological R4 RouteUseRecord[] per knowledgeType (trimmed to ROUTE_WINDOW)
 *   - `spareCountByConcept`: R3 spare models served per conceptId
 *   - `resumePhaseByConcept`: phase to resume at if the learner leaves mid-concept (cleared on ADVANCE)
 *
 * Every step writes a `decision_traces` row with `policyVersion = "method-1.0"` and
 * `result: { phase, ruleFired, kind, route, itemId }`, shown in Console `/console/plans/[id]`.
 */

export interface PersistedMethodV1LearnerState {
  readonly routeHistoryByType: Partial<Record<KnowledgeType, RouteUseRecord[]>>;
  readonly spareCountByConcept: Record<string, number>;
  readonly resumePhaseByConcept: Record<string, MethodPhase>;
}

export interface LiveMethodV1SessionState {
  readonly methodId: typeof METHOD_V1_ID;
  readonly courseId: string;
  readonly chapterId: string;
  readonly conceptId: string;
  readonly conceptKey: string;
  readonly knowledgeType: KnowledgeType;
  readonly leadRoute: LeadRoute;
  readonly steps: readonly MethodArcStep[];
  readonly stepIndex: number;
  readonly activeItemInstanceId: string | null;
  readonly activeItemRefId: string | null;
  readonly seenItemIds: readonly string[];
  readonly guideUnassistedStreak: number;
  readonly guideRung2PlusCount: number;
  readonly extraModelsUsed: number;
  readonly sessionMisconceptions: Record<string, number>;
  readonly currentItemHintRung: number;
  readonly currentItemAssistance: 0 | 1 | 2 | 3;
  readonly showRouteLoggedAtAttempt: number | null;
  readonly checkedAttemptsSinceShow: number;
  readonly showRouteOutcomeRecorded: boolean;
  readonly pendingTwinItemId: string | null;
}

type SessionRow = typeof learningSessions.$inferSelect;

export function isMethodV1LiveSession(session: { readonly counters?: unknown }): boolean {
  const counters = session.counters as Record<string, unknown> | null | undefined;
  const state = counters?.methodV1 as { methodId?: unknown } | undefined;
  return state?.methodId === METHOD_V1_ID;
}

function getMethodState(session: { readonly counters?: unknown }): LiveMethodV1SessionState {
  const counters = (session.counters as Record<string, unknown>) ?? {};
  return counters.methodV1 as LiveMethodV1SessionState;
}

function moveFamilyForRoute(
  route: LeadRoute,
): "EXPLAIN_PICTURE" | "EXPLAIN_STEPS" | "EXPLAIN_EVERYDAY" {
  if (route === "picture") return "EXPLAIN_PICTURE";
  if (route === "steps") return "EXPLAIN_STEPS";
  return "EXPLAIN_EVERYDAY";
}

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

async function loadPersistedMethodState(
  db: DbClient,
  studentId: string,
): Promise<PersistedMethodV1LearnerState> {
  const [row] = await db
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  const settings =
    row?.settings && typeof row.settings === "object" && !Array.isArray(row.settings)
      ? (row.settings as Record<string, unknown>)
      : {};
  const m =
    settings.methodV1 && typeof settings.methodV1 === "object"
      ? (settings.methodV1 as Partial<PersistedMethodV1LearnerState>)
      : {};
  return {
    routeHistoryByType: m.routeHistoryByType ?? {},
    spareCountByConcept: m.spareCountByConcept ?? {},
    resumePhaseByConcept: m.resumePhaseByConcept ?? {},
  };
}

async function savePersistedMethodState(
  db: DbClient,
  studentId: string,
  nextMethodState: PersistedMethodV1LearnerState,
): Promise<void> {
  const [row] = await db
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  const prev =
    row?.settings && typeof row.settings === "object" && !Array.isArray(row.settings)
      ? (row.settings as Record<string, unknown>)
      : {};
  await db
    .update(users)
    .set({ settings: { ...prev, methodV1: nextMethodState } })
    .where(eq(users.id, studentId));
}

async function writeMethodDecisionTrace(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly sessionId: string;
    readonly conceptId: string;
    readonly unitId: string;
    readonly stepSeq: number;
    readonly mode: string;
    readonly stepId: string;
    readonly phase: MethodPhase;
    readonly kind: string;
    readonly ruleFired: MethodRuleId | null;
    readonly route?: LeadRoute;
    readonly action?: string;
    readonly moveFamily?: string;
    readonly itemId?: string | null;
    readonly evidenceGrade?: EvidenceGrade;
    readonly createdAt: Date;
  },
): Promise<void> {
  await db.insert(decisionTraces).values({
    id: makeId("decision", Date.now(), cryptoRng),
    studentId: params.studentId,
    sessionId: params.sessionId,
    situation: `method_v1_${params.phase.toLowerCase()}`,
    source: "rules_default",
    beatId: params.stepId,
    moveId: params.ruleFired ?? params.kind,
    context: {
      conceptId: params.conceptId,
      unitId: params.unitId,
      stepSeq: params.stepSeq,
      mode: params.mode,
      phase: params.phase,
      kind: params.kind,
      ...(params.route ? { route: params.route } : {}),
      ...(params.moveFamily ? { moveFamily: params.moveFamily } : {}),
    },
    result: {
      conceptId: params.conceptId,
      phase: params.phase,
      ruleFired: params.ruleFired,
      kind: params.kind,
      ...(params.action ? { action: params.action } : {}),
      ...(params.moveFamily ? { moveFamily: params.moveFamily } : {}),
      ...(params.route ? { route: params.route } : {}),
      ...(params.itemId ? { itemId: params.itemId } : {}),
      ...(params.evidenceGrade ? { evidenceGrade: params.evidenceGrade } : {}),
    },
    policyVersion: METHOD_V1_ID,
    provider: "rules",
    fallbackUsed: false,
    latencyMs: 0,
    createdAt: params.createdAt,
  });
}

async function createLiveItemInstance(
  db: DbClient,
  loaded: LoadedV2Concept,
  item: ItemV2,
): Promise<string> {
  const instanceId = makeId("itemInstance", Date.now(), cryptoRng);
  const templateId = `v2:${item.id}`;
  const packItemId = loaded.packItemIdByRef.get(item.id) ?? null;
  const safeClientPrompt = stripMethodV2ItemForClient(item);
  const inserted = await db
    .insert(itemInstances)
    .values({
      id: instanceId,
      templateId,
      templateVersion: 2,
      seed: 1,
      conceptId: loaded.conceptId,
      source: "pack",
      packItemId,
      prompt: safeClientPrompt,
      answer: { kind: item.kind, itemRefId: item.id },
      misconceptionAnswers: {},
      hints: item.hints,
      workedExample: { model: loaded.concept.model },
    })
    .onConflictDoNothing({
      target: [itemInstances.templateId, itemInstances.templateVersion, itemInstances.seed],
    })
    .returning({ id: itemInstances.id });
  if (inserted[0]) return inserted[0].id;
  const existing = await db
    .select({ id: itemInstances.id })
    .from(itemInstances)
    .where(
      and(
        eq(itemInstances.templateId, templateId),
        eq(itemInstances.templateVersion, 2),
        eq(itemInstances.seed, 1),
      ),
    )
    .limit(1);
  if (!existing[0]) {
    throw new Error(`Failed to create or load item instance for ${templateId}`);
  }
  return existing[0].id;
}

function buildStepDtoForMethodStep(params: {
  readonly stepSeq: number;
  readonly step: MethodArcStep;
  readonly loaded: LoadedV2Concept;
  readonly item: ItemV2 | null;
  readonly itemInstanceId: string | null;
  readonly leadRoute: LeadRoute;
}): StepDto {
  const { stepSeq, step, loaded, item, itemInstanceId, leadRoute } = params;
  const baseScreen = {
    schema: "gaps.screen/1" as const,
    stepSeq,
    beatId: step.id,
    phase: step.phase,
    components: [] as Array<{ c: string; props?: Record<string, unknown>; content?: unknown }>,
  };

  if (step.kind === "hook") {
    baseScreen.components.push({
      c: "text.frame",
      props: { kind: "hook", text: loaded.concept.hook.line },
      content: { title: loaded.concept.studentTitle, text: loaded.concept.hook.line },
    });
  } else if (step.kind === "lead_explanation") {
    const exp =
      loaded.concept.explanations.find((e) => e.route === (step.route ?? leadRoute)) ??
      loaded.concept.explanations[0]!;
    baseScreen.components.push({
      c: "explain.card",
      props: { length: "full", withVisual: Boolean(exp.visual) },
      content: {
        title: loaded.concept.studentTitle,
        body: [{ t: "text", v: exp.body }],
        route: exp.route,
      },
    });
  } else if (
    step.kind === "worked_model_a" ||
    step.kind === "faded_model_b" ||
    step.kind === "faded_model_c" ||
    step.kind === "spare_model"
  ) {
    // Strip any server-only blankAnswer / correct flags from model content before sending to client (I9).
    const safeModel = stripMethodV2ItemForClient(loaded.concept.model as unknown as ItemV2);
    baseScreen.components.push({
      c: "worked_example.stepper",
      props: {
        mode: step.componentMode ?? "show",
        allowPeek: Boolean(step.allowPeek),
      },
      content: {
        title: loaded.concept.studentTitle,
        modelSlot: step.modelSlot ?? "A",
        model: safeModel,
      },
    });
  } else if (step.kind === "advance_summary") {
    baseScreen.components.push({
      c: "summary.card",
      props: { line: "Good work completing this concept." },
      content: { conceptTitle: loaded.concept.studentTitle },
    });
  } else if (step.kind === "hardest_reflection") {
    baseScreen.components.push({
      c: "reflect.helped_most",
      props: {},
      content: { prompt: "What was hardest?" },
    });
  } else if (item && itemInstanceId) {
    const safeItem = stripMethodV2ItemForClient(item);
    baseScreen.components.push({
      c: step.componentId,
      props: {
        ...(step.componentMode ? { mode: step.componentMode } : {}),
        ...(step.allowPeek ? { allowPeek: true } : {}),
      },
      content: {
        itemInstanceId,
        conceptId: loaded.conceptId,
        item: safeItem,
      },
    });
  } else {
    baseScreen.components.push({
      c: step.componentId,
      props: {},
      content: { title: loaded.concept.studentTitle },
    });
  }

  return {
    type: "screen",
    stepSeq,
    screen: baseScreen,
    ...(item && itemInstanceId
      ? {
          item: {
            id: itemInstanceId,
            conceptId: loaded.conceptId,
            difficulty: item.difficulty,
            prompt: [{ t: "text", v: item.prompt }],
            inputKind: item.kind,
            hintsAvailable: item.hints.length,
          },
        }
      : {}),
  } as unknown as StepDto;
}

export async function startMethodV1LiveSession(params: {
  readonly db: DbClient;
  readonly studentId: string;
  readonly worldId: string;
  readonly focusConceptId: ConceptId;
  readonly mode: "learn" | "explore";
  readonly budgetS: number;
  readonly loadedV2: LoadedV2Concept;
  readonly settings?: MethodSettings;
  readonly startedFromPwa?: boolean;
}): Promise<StartSessionResponse> {
  const { db, studentId, worldId, focusConceptId, mode, budgetS, loadedV2 } = params;
  const settings = params.settings ?? readMethodSettings();
  const persisted = await loadPersistedMethodState(db, studentId);
  const learnerHistory = persisted.routeHistoryByType[loadedV2.concept.knowledgeType] ?? [];

  const r4 = chooseLeadRouteR4({
    knowledgeType: loadedV2.concept.knowledgeType,
    learnerHistory,
    settings,
  });

  const arc = compileMethodV1Arc(loadedV2.concept, {
    leadRoute: r4.route,
    scoredEvidenceGrade: "E2",
    settings,
  });

  // Resume at the start of the phase the learner was in if they left mid-concept.
  const resumePhase = persisted.resumePhaseByConcept[focusConceptId];
  let startIdx = 0;
  if (resumePhase) {
    const foundIdx = arc.steps.findIndex((s) => s.phase === resumePhase);
    if (foundIdx >= 0) startIdx = foundIdx;
  }

  const firstStep = arc.steps[startIdx]!;
  const itemsById = new Map(loadedV2.concept.items.map((it) => [it.id, it]));
  const firstItem = firstStep.itemId ? (itemsById.get(firstStep.itemId) ?? null) : null;
  const firstItemInstanceId = firstItem
    ? await createLiveItemInstance(db, loadedV2, firstItem)
    : null;

  const sessionId = makeId("session", Date.now(), cryptoRng);
  const initialStepDto = buildStepDtoForMethodStep({
    stepSeq: 1,
    step: firstStep,
    loaded: loadedV2,
    item: firstItem,
    itemInstanceId: firstItemInstanceId,
    leadRoute: r4.route,
  });

  const methodState: LiveMethodV1SessionState = {
    methodId: METHOD_V1_ID,
    courseId: loadedV2.courseId,
    chapterId: loadedV2.chapterId,
    conceptId: focusConceptId,
    conceptKey: loadedV2.concept.key,
    knowledgeType: loadedV2.concept.knowledgeType,
    leadRoute: r4.route,
    steps: arc.steps,
    stepIndex: startIdx,
    activeItemInstanceId: firstItemInstanceId,
    activeItemRefId: firstItem?.id ?? null,
    seenItemIds: firstItem ? [firstItem.id] : [],
    guideUnassistedStreak: 0,
    guideRung2PlusCount: 0,
    extraModelsUsed: persisted.spareCountByConcept[focusConceptId] ?? 0,
    sessionMisconceptions: {},
    currentItemHintRung: 0,
    currentItemAssistance: 0,
    showRouteLoggedAtAttempt: null,
    checkedAttemptsSinceShow: 0,
    showRouteOutcomeRecorded: false,
    pendingTwinItemId: null,
  };

  await db.insert(learningSessions).values({
    id: sessionId,
    studentId,
    worldId,
    mode,
    focusConceptId,
    status: "active",
    budgetS,
    stepSeq: 1,
    currentStep: initialStepDto,
    counters: { methodV1: methodState, startedFromPwa: Boolean(params.startedFromPwa) },
    plan: { methodId: METHOD_V1_ID, leadRoute: r4.route },
  });

  await writeMethodDecisionTrace(db, {
    studentId,
    sessionId,
    conceptId: focusConceptId,
    unitId: loadedV2.chapterId,
    stepSeq: 1,
    mode,
    stepId: firstStep.id,
    phase: firstStep.phase,
    kind: firstStep.kind,
    ruleFired: r4.ruleFired,
    route: r4.route,
    ...(firstStep.kind === "lead_explanation"
      ? {
          action: "EXPLAIN",
          moveFamily: moveFamilyForRoute(firstStep.route ?? r4.route),
        }
      : {}),
    itemId: firstItem?.id ?? null,
    evidenceGrade: firstStep.evidenceGrade,
    createdAt: new Date(),
  });

  await savePersistedMethodState(db, studentId, {
    ...persisted,
    resumePhaseByConcept: {
      ...persisted.resumePhaseByConcept,
      [focusConceptId]: firstStep.phase,
    },
  });

  return {
    session: {
      id: sessionId,
      mode,
      worldId,
      focusConceptId,
      status: "active",
      budgetS,
      stepSeq: 1,
      startedAt: new Date().toISOString(),
    },
    initialStep: initialStepDto,
  } as unknown as StartSessionResponse;
}

export async function advanceMethodV1LiveStep(
  db: DbClient,
  studentId: string,
  session: SessionRow,
): Promise<{ step: StepDto; sessionCompleted?: boolean }> {
  const state = getMethodState(session);
  const loaded = await loadV2ConceptFromDb(db, state.conceptId);
  if (!loaded) {
    throw new Error(`v2 concept ${state.conceptId} missing for active method-1.0 session`);
  }
  const itemsById = new Map(loaded.concept.items.map((it) => [it.id, it]));
  const persisted = await loadPersistedMethodState(db, studentId);

  let nextIdx = state.stepIndex + 1;
  let nextItem: ItemV2 | null = null;
  let pendingTwinItemId = state.pendingTwinItemId;
  let stepForTurn: MethodArcStep | undefined;

  if (pendingTwinItemId) {
    const twin = itemsById.get(pendingTwinItemId) ?? null;
    pendingTwinItemId = null;
    if (twin && !state.seenItemIds.includes(twin.id)) {
      nextIdx = state.stepIndex; // stay on current index while serving twin
      const base = state.steps[state.stepIndex]!;
      stepForTurn = {
        ...base,
        id: `${base.id}_twin_${session.stepSeq + 1}`,
        itemId: twin.id,
        itemRole: twin.role,
        variantGroup: twin.variantGroup ?? null,
      };
      nextItem = twin;
    }
  }

  if (!stepForTurn) {
    if (nextIdx >= state.steps.length) {
      // Complete session and clear resumePhaseByConcept
      const remainingResume = { ...persisted.resumePhaseByConcept };
      delete remainingResume[state.conceptId];
      await savePersistedMethodState(db, studentId, {
        ...persisted,
        resumePhaseByConcept: remainingResume,
      });
      const now = new Date();
      await db
        .update(learningSessions)
        .set({ status: "completed", endedAt: now })
        .where(eq(learningSessions.id, session.id));
      await syncPracticeStatusOnAttemptTx(db, {
        studentId,
        conceptId: state.conceptId,
        now,
      });
      return {
        step: session.currentStep as StepDto,
        sessionCompleted: true,
      };
    }
    stepForTurn = state.steps[nextIdx]!;
    nextItem = stepForTurn.itemId ? (itemsById.get(stepForTurn.itemId) ?? null) : null;
  }

  const nextSeq = session.stepSeq + 1;
  const itemInstanceId = nextItem ? await createLiveItemInstance(db, loaded, nextItem) : null;
  const nextStepDto = buildStepDtoForMethodStep({
    stepSeq: nextSeq,
    step: stepForTurn,
    loaded,
    item: nextItem,
    itemInstanceId,
    leadRoute: state.leadRoute,
  });

  let ruleFired: MethodRuleId | null = null;
  let showRouteLoggedAtAttempt = state.showRouteLoggedAtAttempt;
  let checkedAttemptsSinceShow = state.checkedAttemptsSinceShow;
  let showRouteOutcomeRecorded = state.showRouteOutcomeRecorded;
  let explainRoute: LeadRoute | undefined;

  if (stepForTurn.kind === "lead_explanation") {
    explainRoute = stepForTurn.route ?? state.leadRoute;
    showRouteLoggedAtAttempt = nextSeq;
    checkedAttemptsSinceShow = 0;
    showRouteOutcomeRecorded = false;
  }

  if (stepForTurn.phase === "ADVANCE") {
    const r6 = planR6Review(state.conceptKey, []);
    ruleFired = r6.ruleFired;
  }

  const nextState: LiveMethodV1SessionState = {
    ...state,
    stepIndex: nextIdx,
    activeItemInstanceId: itemInstanceId,
    activeItemRefId: nextItem?.id ?? null,
    seenItemIds: nextItem ? [...state.seenItemIds, nextItem.id] : state.seenItemIds,
    currentItemHintRung: 0,
    currentItemAssistance: 0,
    showRouteLoggedAtAttempt,
    checkedAttemptsSinceShow,
    showRouteOutcomeRecorded,
    pendingTwinItemId,
  };

  await db
    .update(learningSessions)
    .set({
      stepSeq: nextSeq,
      currentStep: nextStepDto,
      counters: { methodV1: nextState },
    })
    .where(eq(learningSessions.id, session.id));

  const stepTraceAt = await nextMonotonicSessionTimestamp(db, session.id);
  await writeMethodDecisionTrace(db, {
    studentId,
    sessionId: session.id,
    conceptId: state.conceptId,
    unitId: state.chapterId,
    stepSeq: nextSeq,
    mode: session.mode,
    stepId: stepForTurn.id,
    phase: stepForTurn.phase,
    kind: stepForTurn.kind,
    ruleFired,
    route: explainRoute ?? stepForTurn.route,
    ...(explainRoute ? { action: "EXPLAIN", moveFamily: moveFamilyForRoute(explainRoute) } : {}),
    itemId: nextItem?.id ?? null,
    evidenceGrade: stepForTurn.evidenceGrade,
    createdAt: stepTraceAt,
  });

  const nextResume = { ...persisted.resumePhaseByConcept };
  if (stepForTurn.phase === "ADVANCE") {
    delete nextResume[state.conceptId];
  } else {
    nextResume[state.conceptId] = stepForTurn.phase;
  }
  await savePersistedMethodState(db, studentId, {
    ...persisted,
    resumePhaseByConcept: nextResume,
  });

  return { step: nextStepDto, sessionCompleted: false };
}

export async function processMethodV1LiveAttempt(
  db: DbClient,
  studentId: string,
  session: SessionRow,
  payload: SubmitAttemptRequest,
): Promise<SubmitAttemptResponse> {
  const state = getMethodState(session);
  const settings = readMethodSettings();
  const loaded = await loadV2ConceptFromDb(db, state.conceptId);
  if (!loaded) {
    throw new Error(`v2 concept ${state.conceptId} missing for active method-1.0 session`);
  }
  const currentStep = state.steps[state.stepIndex]!;
  const itemsById = new Map(loaded.concept.items.map((it) => [it.id, it]));
  const item = state.activeItemRefId ? (itemsById.get(state.activeItemRefId) ?? null) : null;
  if (!item || !state.activeItemInstanceId) {
    throw new Error("No active v2 item in current method-1.0 step");
  }

  let parsedRaw: unknown = payload.rawAnswer;
  if (
    typeof payload.rawAnswer === "string" &&
    (payload.rawAnswer.trim().startsWith("{") || payload.rawAnswer.trim().startsWith("["))
  ) {
    try {
      parsedRaw = JSON.parse(payload.rawAnswer);
    } catch {
      parsedRaw = payload.rawAnswer;
    }
  }

  const graded = gradeMethodV2FixtureItem(item, parsedRaw, loaded.concept.misconceptions);
  const assistance = Math.max(state.currentItemAssistance, payload.assistanceLevel ?? 0) as
    0 | 1 | 2 | 3;
  const attemptOutcome =
    graded.outcome === "correct"
      ? "correct"
      : graded.outcome === "unscored"
        ? "correct"
        : "incorrect";

  const persisted = await loadPersistedMethodState(db, studentId);
  let nextStepIdx = state.stepIndex + 1;
  let ruleFired: MethodRuleId | null = null;
  let pendingTwinItemId: string | null = null;
  let guideUnassistedStreak = state.guideUnassistedStreak;
  let extraModelsUsed = state.extraModelsUsed;
  const sessionMisconceptions = { ...state.sessionMisconceptions };
  let checkedAttemptsSinceShow = state.checkedAttemptsSinceShow;
  let showRouteOutcomeRecorded = state.showRouteOutcomeRecorded;
  let routeHistoryByType = { ...persisted.routeHistoryByType };
  let spareCountByConcept = { ...persisted.spareCountByConcept };

  // R4: record route outcome on the first qualifying unassisted scored attempt within 5 items after SHOW
  if (
    state.showRouteLoggedAtAttempt !== null &&
    !showRouteOutcomeRecorded &&
    graded.evidenceGrade !== "E3"
  ) {
    checkedAttemptsSinceShow += 1;
    if (checkedAttemptsSinceShow <= 5 && assistance === 0) {
      showRouteOutcomeRecorded = true;
      const succeeded = graded.outcome === "correct";
      const prevHist = routeHistoryByType[state.knowledgeType] ?? [];
      routeHistoryByType = {
        ...routeHistoryByType,
        [state.knowledgeType]: [...prevHist, { route: state.leadRoute, succeeded }].slice(
          -settings.routeWindow,
        ),
      };
    }
  }

  // R1 Fast lane
  if (currentStep.kind === "probe") {
    const r1 = evaluateR1FastLane({
      phase: "PREVIEW",
      role: "probe",
      outcome: graded.outcome,
      assistanceLevel: assistance,
      settings,
    });
    if (r1.jumpToPhase === "SOLO" && r1.ruleFired) {
      const soloIdx = state.steps.findIndex((s) => s.phase === "SOLO");
      if (soloIdx >= 0) {
        nextStepIdx = soloIdx;
        ruleFired = r1.ruleFired;
      }
    }
  }

  // R3 Fade speed in GUIDE
  if (currentStep.phase === "GUIDE") {
    if (graded.outcome === "correct" && assistance === 0) {
      guideUnassistedStreak += 1;
    } else {
      guideUnassistedStreak = 0;
    }
    const r3 = evaluateR3FadeSpeed({
      phase: "GUIDE",
      guideUnassistedStreak,
      guideRung2PlusCount: state.guideRung2PlusCount,
      extraModelsUsed,
      settings,
    });
    if (r3.action === "early_exit_to_solo" && r3.ruleFired) {
      const soloIdx = state.steps.findIndex((s) => s.phase === "SOLO");
      if (soloIdx >= 0) {
        nextStepIdx = soloIdx;
        ruleFired = r3.ruleFired;
      }
    } else if (r3.action === "serve_spare_model" && r3.ruleFired) {
      extraModelsUsed += 1;
      spareCountByConcept = {
        ...spareCountByConcept,
        [state.conceptId]: extraModelsUsed,
      };
      ruleFired = r3.ruleFired;
    }
  }

  // R5 Misconception -> refutation + contrast, then fresh twin
  if (graded.outcome === "not_yet" && graded.misconceptionId) {
    const r5 = evaluateR5Misconception(graded.misconceptionId, sessionMisconceptions);
    sessionMisconceptions[graded.misconceptionId] =
      (sessionMisconceptions[graded.misconceptionId] ?? 0) + 1;
    if (r5.ruleFired) {
      ruleFired = r5.ruleFired;
      const twin = selectTwinItem(loaded.concept.items, item, new Set(state.seenItemIds));
      if (twin) {
        pendingTwinItemId = twin.id;
        nextStepIdx = state.stepIndex; // twin will be served next
      }
    }
  }

  const attemptId = makeId("attempt", Date.now(), cryptoRng);
  const studentRepo = createStudentRepo(studentId, db);
  const sparksTotal = await studentRepo.getSparksTotal();

  // Build next step immediately (either twin or next step in arc)
  const updatedStateBeforeAdvance: LiveMethodV1SessionState = {
    ...state,
    stepIndex: nextStepIdx - 1,
    guideUnassistedStreak,
    extraModelsUsed,
    sessionMisconceptions,
    checkedAttemptsSinceShow,
    showRouteOutcomeRecorded,
    pendingTwinItemId,
  };

  await savePersistedMethodState(db, studentId, {
    ...persisted,
    routeHistoryByType,
    spareCountByConcept,
  });

  const attemptAt = await nextMonotonicSessionTimestamp(db, session.id);

  await db
    .update(learningSessions)
    .set({ counters: { methodV1: updatedStateBeforeAdvance } })
    .where(eq(learningSessions.id, session.id));

  await writeMethodDecisionTrace(db, {
    studentId,
    sessionId: session.id,
    conceptId: state.conceptId,
    unitId: state.chapterId,
    stepSeq: session.stepSeq,
    mode: session.mode,
    stepId: currentStep.id,
    phase: currentStep.phase,
    kind: currentStep.kind,
    ruleFired,
    route: state.leadRoute,
    itemId: item.id,
    evidenceGrade: graded.evidenceGrade,
    createdAt: attemptAt,
  });

  await db.insert(attempts).values({
    id: attemptId,
    sessionId: session.id,
    studentId,
    worldId: session.worldId,
    clientAttemptId: payload.clientAttemptId,
    stepSeq: session.stepSeq,
    itemInstanceId: state.activeItemInstanceId,
    conceptId: state.conceptId,
    rawAnswer: String(payload.rawAnswer ?? "").slice(0, 64),
    parsed: {
      ...graded.parsedMetadata,
      phase: currentStep.phase,
      ruleFired,
    },
    outcome: attemptOutcome,
    misconceptionId: graded.misconceptionId,
    assistanceLevel: assistance,
    assistanceSource: assistance > 0 ? ["hint"] : [],
    evidenceGrade: graded.evidenceGrade,
    contentTier: "T3",
    tryNo: payload.tryNo ?? 1,
    isReview: currentStep.kind === "review_item",
    mode: session.mode,
    verifierVersion: graded.verifierVersion,
    response: {},
    createdAt: attemptAt,
  });

  const refreshedSession = {
    ...session,
    counters: { methodV1: updatedStateBeforeAdvance },
  };
  const advanced = await advanceMethodV1LiveStep(db, studentId, refreshedSession);

  const responsePayload: SubmitAttemptResponse = {
    attemptId,
    outcome: attemptOutcome as SubmitAttemptResponse["outcome"],
    misconceptionId: (graded.misconceptionId as MisconceptionId | null) ?? null,
    feedback:
      graded.postSubmitFeedback?.refutation?.actually ??
      (graded.outcome === "correct"
        ? "Nice work!"
        : graded.outcome === "unscored"
          ? "Saved."
          : "Not yet. Try the next one."),
    tryAgain: false,
    teachingAction: ruleFired === "R5_REFUTE_TWIN" ? "EXPLAIN" : "INDEPENDENT_PRACTICE",
    nextStep: advanced.sessionCompleted ? null : advanced.step,
    sparksAwarded: 0,
    sparksTotal,
    ...(graded.postSubmitFeedback
      ? {
          refutation: graded.postSubmitFeedback.refutation,
          contrast: graded.postSubmitFeedback.contrast,
        }
      : {}),
  } as unknown as SubmitAttemptResponse;

  await db.update(attempts).set({ response: responsePayload }).where(eq(attempts.id, attemptId));

  await syncSessionPedagogyOnAttemptTx(db, {
    studentId,
    sessionId: session.id,
    conceptId: state.conceptId,
    mode: session.mode,
    newAttemptId: attemptId,
    now: attemptAt,
  });
  if (graded.evidenceGrade === "E2") {
    await syncPracticeStatusOnAttemptTx(db, {
      studentId,
      conceptId: state.conceptId,
      now: attemptAt,
    });
  }

  return responsePayload;
}

export async function requestMethodV1LiveHelp(
  db: DbClient,
  studentId: string,
  session: SessionRow,
  req: RequestHelpRequest,
): Promise<RequestHelpResponse> {
  const state = getMethodState(session);
  const loaded = await loadV2ConceptFromDb(db, state.conceptId);
  if (!loaded) {
    throw new Error(`v2 concept ${state.conceptId} missing for active method-1.0 session`);
  }
  const itemsById = new Map(loaded.concept.items.map((it) => [it.id, it]));
  const item = state.activeItemRefId ? (itemsById.get(state.activeItemRefId) ?? null) : null;
  const currentStep = state.steps[state.stepIndex]!;

  let nextRung = state.currentItemHintRung;
  let nextAssistance = state.currentItemAssistance;
  let guideRung2PlusCount = state.guideRung2PlusCount;
  let pendingTwinItemId = state.pendingTwinItemId;
  let helpContent: Record<string, unknown> = {};

  if (req.kind === "hint" && item) {
    nextRung = state.currentItemHintRung + 1;
    if (nextRung <= item.hints.length) {
      nextAssistance = Math.max(nextAssistance, Math.min(3, nextRung)) as 0 | 1 | 2 | 3;
      if (currentStep.phase === "GUIDE" && nextRung === 2) {
        guideRung2PlusCount += 1;
      }
      helpContent = {
        kind: "hint",
        rung: nextRung,
        text: item.hints[nextRung - 1],
      };
    } else {
      // Past rung 3 -> "Show me" reveals model answer, counts as helped (3), and queues a fresh twin
      const showMe = resolveShowMeReveal(loaded.concept.items, item, new Set(state.seenItemIds));
      nextAssistance = showMe.assistanceLevel;
      if (showMe.nextTwin) pendingTwinItemId = showMe.nextTwin.id;
      helpContent = {
        kind: "show_me",
        rung: nextRung,
        modelAnswer: "key" in item ? item.key : "answerKey" in item ? item.answerKey : null,
      };
    }
  } else if (req.kind === "worked_example") {
    // Peek at model or worked example counts as help through the existing assistance path
    nextAssistance = Math.max(nextAssistance, 2) as 0 | 1 | 2 | 3;
    helpContent = {
      kind: "worked_example",
      model: stripMethodV2ItemForClient(loaded.concept.model as unknown as ItemV2),
    };
  } else {
    // Explanation route help (logs route to pedagogy_stats)
    const route: LeadRoute =
      req.route === "picture" || req.route === "everyday" || req.route === "steps"
        ? req.route
        : state.leadRoute;
    const exp =
      loaded.concept.explanations.find((e) => e.route === route) ?? loaded.concept.explanations[0]!;
    nextAssistance = Math.max(nextAssistance, 1) as 0 | 1 | 2 | 3;
    helpContent = {
      kind: "explanation",
      route: exp.route,
      body: exp.body,
    };
  }

  const nextState: LiveMethodV1SessionState = {
    ...state,
    currentItemHintRung: nextRung,
    currentItemAssistance: nextAssistance,
    guideRung2PlusCount,
    pendingTwinItemId,
  };

  await db
    .update(learningSessions)
    .set({ counters: { methodV1: nextState } })
    .where(eq(learningSessions.id, session.id));

  const helpRoute: LeadRoute =
    req.route === "picture" || req.route === "everyday" || req.route === "steps"
      ? req.route
      : state.leadRoute;
  const helpAt = await nextMonotonicSessionTimestamp(db, session.id);

  await writeMethodDecisionTrace(db, {
    studentId,
    sessionId: session.id,
    conceptId: state.conceptId,
    unitId: state.chapterId,
    stepSeq: session.stepSeq,
    mode: session.mode,
    stepId: currentStep.id,
    phase: currentStep.phase,
    kind: `help_${req.kind}`,
    ruleFired: null,
    route: helpRoute,
    ...(req.kind === "explanation"
      ? { action: "EXPLAIN", moveFamily: moveFamilyForRoute(helpRoute) }
      : {}),
    itemId: item?.id ?? null,
    evidenceGrade: "E3",
    createdAt: helpAt,
  });

  return {
    kind: req.kind,
    assistanceLevel: nextAssistance,
    content: helpContent,
  } as unknown as RequestHelpResponse;
}
