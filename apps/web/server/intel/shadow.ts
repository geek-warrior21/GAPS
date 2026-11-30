import type { LearnerSnapshot, LessonPlan, PlanBasis, PlannerMode } from "@gaps/contracts/intel";
import { and, decisionTraces, desc, eq, gte, lessonPlans, not, type DbClient } from "@gaps/db";
import type { ConceptId, TeachingAction } from "@gaps/domain";
import {
  createInitialRuntimeState,
  nextStep as evaluateIntelNextStep,
  mapActionToMoveFamily,
  type IntelRuntimeEvent,
  type IntelRuntimeState,
  type NextStepOutput,
} from "@gaps/intelligence";
import { makeUlid, createRng } from "@gaps/domain";
import { INTEL_POLICY_VERSION, isStoredPlanBasisValid, PLAN_MAX_AGE_MS } from "./plan-store";

export interface ShadowCursor {
  readonly planId: string;
  readonly state: IntelRuntimeState;
}

export interface RunShadowDryRunParams {
  readonly studentId: string;
  readonly sessionId: string;
  readonly worldId: string;
  readonly conceptId: ConceptId;
  readonly mode: PlannerMode;
  readonly contentVersion: number;
  readonly unitId: string;
  readonly stepSeq: number;
  readonly triggerEventId?: string | null;
  readonly snapshot: LearnerSnapshot;
  readonly runtimeEvent: IntelRuntimeEvent;
  readonly shadowCursor?: ShadowCursor | null;
  readonly allowBetaComponents?: boolean;
  readonly aiRephraseAllowed?: boolean;
  readonly createdAt?: Date;
}

export interface RunShadowDryRunResult {
  readonly traced: boolean;
  readonly planId?: string;
  readonly decision?: NextStepOutput;
  readonly nextCursor: ShadowCursor | null;
}

function makeDecisionId(): string {
  const rng = createRng(Math.floor(Math.random() * 2147483647));
  return `dec_${makeUlid(Date.now(), rng)}`;
}

/**
 * Executes a dry run of the stored `"shadow"` model plan against a real session event and records
 * what it would have chosen into `decision_traces` with `source = 'shadow'` (§A16 / §B7).
 * Never mutates the live student step, belief, or runtime state.
 */
export async function runShadowDryRunStep(
  db: DbClient,
  params: RunShadowDryRunParams,
): Promise<RunShadowDryRunResult> {
  const now = params.createdAt ?? new Date();
  const minCreatedAt = new Date(now.getTime() - PLAN_MAX_AGE_MS);

  const candidates = await db
    .select()
    .from(lessonPlans)
    .where(
      and(
        eq(lessonPlans.studentId, params.studentId),
        eq(lessonPlans.worldId, params.worldId),
        eq(lessonPlans.conceptId, params.conceptId),
        eq(lessonPlans.mode, params.mode),
        eq(lessonPlans.status, "shadow"),
        not(eq(lessonPlans.provider, "rules")),
        gte(lessonPlans.createdAt, minCreatedAt),
      ),
    )
    .orderBy(desc(lessonPlans.createdAt))
    .limit(5);

  const shadowRow = candidates.find((row) =>
    isStoredPlanBasisValid(row, params.snapshot, {
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: params.conceptId,
      mode: params.mode,
      contentVersion: params.contentVersion,
      isModelPlan: true,
      now,
    }),
  );

  if (!shadowRow) {
    return { traced: false, nextCursor: params.shadowCursor ?? null };
  }

  const startedAt = Date.now();
  const initialOrContinuedState =
    params.shadowCursor && params.shadowCursor.planId === shadowRow.id
      ? params.shadowCursor.state
      : createInitialRuntimeState(params.snapshot);

  const decision = evaluateIntelNextStep(
    shadowRow.plan as LessonPlan,
    initialOrContinuedState,
    params.runtimeEvent,
    {
      snapshot: params.snapshot,
      basis: shadowRow.basis as PlanBasis,
      cohortAllowBeta: Boolean(params.allowBetaComponents),
      contentVersion: params.contentVersion,
      aiRephraseAllowed: Boolean(params.aiRephraseAllowed),
    },
  );

  const moveFamily = mapActionToMoveFamily(decision.action, decision.params);
  await db.insert(decisionTraces).values({
    id: makeDecisionId(),
    studentId: params.studentId,
    sessionId: params.sessionId,
    triggerEventId: params.triggerEventId ?? null,
    situation: decision.situation,
    source: "shadow",
    planId: shadowRow.id,
    beatId: decision.beatId ?? null,
    moveId: decision.moveId ?? null,
    createdAt: now,
    context: {
      stepSeq: params.stepSeq,
      conceptId: decision.params.conceptId ?? params.conceptId,
      unitId: params.unitId,
      mode: params.mode,
      worldId: params.worldId,
      action: decision.action,
      route: decision.params.route ?? null,
      moveFamily,
      eventType: params.runtimeEvent.type,
    },
    result: {
      action: decision.action as TeachingAction,
      reasonCode: decision.reasonCode,
      then: decision.then ?? null,
      beatId: decision.beatId ?? null,
      moveId: decision.moveId ?? null,
      moveFamily,
      stepSeq: params.stepSeq,
      screenComponents: decision.screen.components.map((c) => c.c),
    },
    policyVersion: INTEL_POLICY_VERSION,
    provider: shadowRow.provider,
    fallbackUsed: decision.fallbackUsed,
    latencyMs: Date.now() - startedAt,
  });

  return {
    traced: true,
    planId: shadowRow.id,
    decision,
    nextCursor: {
      planId: shadowRow.id,
      state: decision.state,
    },
  };
}
