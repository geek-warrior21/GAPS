import {
  PLANNER_PROMPT_VERSION,
  readAiEnv,
  readIsoquantEnv,
  readPlannerEnv,
  resolveGroqModelForPurpose,
  resolveOpenAiModelForPurpose,
  runPlannerPipeline,
  type LLMProvider,
} from "@gaps/ai";
import { withoutMetPracticeOnly } from "../worlds/item-supply";
import { TEMPLATES } from "@gaps/content";
import { todayInKolkata } from "@gaps/contracts";
import { LearnerSnapshotSchema, type PlannerMode } from "@gaps/contracts/intel";
import {
  and,
  createStudentRepo,
  desc,
  eq,
  getStudentWorld,
  inArray,
  lessonPlans,
  users,
  worlds,
  type DbClient,
} from "@gaps/db";
import { createRng, focusConcept, type ConceptId } from "@gaps/domain";
import {
  checkPlannerAiPermission,
  createModelCaller,
  recordBlockedPlannerCall,
  type PlannerAiDenialReason,
} from "../ai/gateway";
import { log } from "../log";
import {
  dbBeliefsToDomainMap,
  deriveStudentLevel,
  isTemplateServable,
  loadCourseGraph,
  toDomainConcepts,
} from "../worlds/course-graph";
import { withLearnerLock } from "../session/learner-lock";
import { makeIntelId } from "./ids";
import { enqueueJob, type JobRow } from "./jobs";
import { buildPlanBasis, buildSessionSnapshot, INTEL_POLICY_VERSION } from "./plan-store";

function formatTemplateAnswerForLeakCheck(rawAnswer: unknown): string | null {
  if (rawAnswer === null || rawAnswer === undefined) return null;
  if (typeof rawAnswer === "number" || typeof rawAnswer === "bigint") {
    return String(rawAnswer);
  }
  if (typeof rawAnswer === "string") {
    return rawAnswer.trim() || null;
  }
  if (typeof rawAnswer === "object") {
    const obj = rawAnswer as Record<string, unknown>;
    if ("n" in obj && "d" in obj) {
      return `${obj.n}/${obj.d}`;
    }
    if ("value" in obj && obj.value !== undefined) {
      return String(obj.value);
    }
    if ("correct" in obj && obj.correct !== undefined) {
      return String(obj.correct);
    }
  }
  return null;
}

/** Collects candidate item answer strings for a concept so validator V12 catches leaked answers. */
export function collectConceptForbiddenAnswerKeys(
  conceptId: string,
  extra?: readonly string[],
): string[] {
  const keys = new Set<string>();
  const matching = TEMPLATES.filter((t) => t.conceptId === conceptId && isTemplateServable(t));
  for (const tmpl of matching) {
    for (let seed = 1; seed <= 8; seed++) {
      try {
        const params = tmpl.generate(createRng(seed));
        if (params === null) continue;
        const formatted = formatTemplateAnswerForLeakCheck(tmpl.answer(params));
        if (formatted && formatted.length >= 1) {
          keys.add(formatted);
        }
      } catch {
        // Ignore seed generation edge cases during leak-list collection
      }
    }
  }
  if (extra) {
    for (const k of extra) {
      if (k.trim()) keys.add(k.trim());
    }
  }
  return Array.from(keys).slice(0, 64);
}

export interface PlanForStudentWorldParams {
  readonly studentId: string;
  readonly worldId: string;
  readonly conceptId?: ConceptId;
  readonly mode?: PlannerMode;
  readonly entry?: "continue" | "start" | "review" | "explore" | "replan";
  readonly budgetSeconds?: number;
  readonly replansLeft?: number;
  readonly trigger: "plan_ahead" | "plan_refresh";
  readonly provider?: LLMProvider;
  readonly env?: Record<string, string | undefined>;
  readonly extraForbiddenAnswerKeys?: readonly string[];
  readonly now?: Date;
}

export interface PlanForStudentWorldResult {
  readonly status: "stored" | "gated" | "skipped";
  readonly planId?: string;
  readonly planStatus?: "ready" | "shadow" | "rejected";
  readonly source?: "model" | "repaired" | "rules_fallback";
  readonly fallbackUsed?: boolean;
  readonly repairCount?: 0 | 1;
  readonly gateReason?:
    PlannerAiDenialReason | "world_not_found" | "unsupported_mode" | "empty_course";
}

function resolveEffectivePlannerProviderModel(
  env: Record<string, string | undefined>,
  explicitProvider?: LLMProvider,
): { readonly providerName: string; readonly modelName: string } {
  if (explicitProvider) {
    const modelName =
      explicitProvider.name === "openai"
        ? resolveOpenAiModelForPurpose("plan", env)
        : explicitProvider.name === "groq"
          ? resolveGroqModelForPurpose("plan", env)
          : (explicitProvider.model ?? explicitProvider.name);
    return { providerName: explicitProvider.name, modelName };
  }
  const aiEnv = readAiEnv(env);
  if (aiEnv.provider === "openai") {
    return { providerName: "openai", modelName: resolveOpenAiModelForPurpose("plan", env) };
  }
  if (aiEnv.provider === "groq") {
    return { providerName: "groq", modelName: resolveGroqModelForPurpose("plan", env) };
  }
  const iso = aiEnv.provider === "isoquant" ? readIsoquantEnv(env) : null;
  if (iso) return { providerName: "isoquant", modelName: iso.writer.model };
  return { providerName: aiEnv.provider, modelName: aiEnv.provider };
}

/**
 * Runs the I5 planner pipeline for `(student, world)` (`plan_ahead` or `plan_refresh`), enforcing
 * all §A15 gates, validating/repairing (max 1) via C1/C2, and writing to `lesson_plans` & `llm_calls`.
 */
export async function planForStudentWorld(
  db: DbClient,
  params: PlanForStudentWorldParams,
): Promise<PlanForStudentWorldResult> {
  const env = params.env ?? process.env;
  const now = params.now ?? new Date();
  const mode: PlannerMode = params.mode ?? "learn";

  if (mode !== "learn" && mode !== "review" && mode !== "explore") {
    return { status: "skipped", gateReason: "unsupported_mode" };
  }

  const worldRow = await getStudentWorld(db, params.studentId, params.worldId);
  if (!worldRow || worldRow.world.status === "archived") {
    return { status: "skipped", gateReason: "world_not_found" };
  }

  const perm = await checkPlannerAiPermission(params.studentId, db, env);
  if (!perm.allowed) {
    const { providerName, modelName } = resolveEffectivePlannerProviderModel(env, params.provider);
    await recordBlockedPlannerCall(db, {
      purpose: "plan",
      provider: providerName,
      model: modelName,
      outcome: perm.reason === "daily_limit" ? "budget_blocked" : "disabled",
    });
    log.info("intel.planner.gated", {
      trigger: params.trigger,
      reason: perm.reason,
      intelMode: perm.intelMode,
    });
    return { status: "gated", gateReason: perm.reason };
  }

  const studentRepo = createStudentRepo(params.studentId, db);
  const [graph, beliefRows, studentLevel] = await Promise.all([
    loadCourseGraph(worldRow.course.id, db),
    studentRepo.getConceptBeliefs(),
    deriveStudentLevel(db, params.studentId),
  ]);

  if (graph.ownConcepts.length === 0) {
    return { status: "skipped", gateReason: "empty_course" };
  }

  const beliefsMap = dbBeliefsToDomainMap(beliefRows);
  let targetConceptId: ConceptId;
  if (params.conceptId && graph.conceptIds.has(params.conceptId)) {
    targetConceptId = params.conceptId;
  } else {
    const next = focusConcept(
      { level: studentLevel, startConceptId: worldRow.world.startConceptId },
      beliefsMap,
      await withoutMetPracticeOnly(db, params.studentId, toDomainConcepts(graph)),
    );
    targetConceptId = next === "COURSE_COMPLETE" ? graph.ownConcepts[0]!.id : next;
  }

  const budgetSeconds = params.budgetSeconds ?? 900;
  const entry =
    params.entry ??
    (params.trigger === "plan_refresh"
      ? "replan"
      : mode === "explore"
        ? "explore"
        : mode === "review"
          ? "review"
          : "continue");

  const snapshotRaw = await buildSessionSnapshot(db, {
    studentId: params.studentId,
    worldId: params.worldId,
    conceptId: targetConceptId,
    mode,
    entry,
    budgetSeconds,
    replansLeft: params.replansLeft ?? 2,
    graph,
    beliefsMap,
    courseKind: worldRow.course.kind,
    aiRephraseAllowed: false,
    now,
  });

  const snapshot = LearnerSnapshotSchema.parse(snapshotRaw);
  const { basis, basisHash } = buildPlanBasis(
    params.studentId,
    snapshot,
    params.worldId,
    worldRow.course.contentVersion,
    { policyVersion: INTEL_POLICY_VERSION, promptVersion: PLANNER_PROMPT_VERSION },
  );

  const caller = createModelCaller({
    db,
    studentId: params.studentId,
    provider: params.provider,
    env,
  });
  const plannerEnv = readPlannerEnv(env);
  const { modelName } = resolveEffectivePlannerProviderModel(env, params.provider);
  const forbiddenAnswerKeys = collectConceptForbiddenAnswerKeys(
    targetConceptId,
    params.extraForbiddenAnswerKeys,
  );

  const startedAt = Date.now();
  const result = await runPlannerPipeline({
    snapshot,
    validationContext: {
      expectedWorldId: params.worldId,
      expectedStudentId: params.studentId,
      expectedContentVersion: worldRow.course.contentVersion,
      expectedMode: mode,
      cohortAllowBeta: perm.allowBetaComponents,
      forbiddenAnswerKeys,
    },
    callModel: (req) => caller.generate(req),
    planTimeoutMs: plannerEnv.planTimeoutMs,
    planRepairTimeoutMs: plannerEnv.planRepairTimeoutMs,
  });
  const latencyMs = Date.now() - startedAt;

  const planStatus: "ready" | "shadow" | "rejected" = result.fallbackUsed
    ? "rejected"
    : perm.intelMode === "shadow"
      ? "shadow"
      : "ready";

  const planId = makeIntelId("pln");
  // F6: plan writes take the learner lock first, like every learner writer, so a plan job never
  // deadlocks with erasure (see @gaps/db eraseLearner).
  await withLearnerLock(db, params.studentId, async (tx) => {
    if (planStatus === "ready") {
      await tx
        .update(lessonPlans)
        .set({ status: "superseded" })
        .where(
          and(
            eq(lessonPlans.studentId, params.studentId),
            eq(lessonPlans.worldId, params.worldId),
            eq(lessonPlans.mode, mode),
            eq(lessonPlans.status, "ready"),
          ),
        );
    }

    await tx.insert(lessonPlans).values({
      id: planId,
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: targetConceptId,
      mode,
      basis,
      snapshot,
      plan: result.plan,
      status: planStatus,
      provider: caller.providerName,
      model: modelName,
      promptVersion: result.promptVersion,
      validation: {
        ...result.validation,
        basisHash,
        source: result.source,
        fallbackUsed: result.fallbackUsed,
        fallbackReason: result.fallbackReason,
        ...(result.initialValidation ? { initialErrors: result.initialValidation.errors } : {}),
      },
      repairCount: result.repairCount,
      latencyMs,
      costMicroInr: String(Math.round(caller.spentMicroInr?.() ?? 0)),
      createdAt: now,
    });
  });

  return {
    status: "stored",
    planId,
    planStatus,
    source: result.source,
    fallbackUsed: result.fallbackUsed,
    repairCount: result.repairCount,
  };
}

/** Handles `plan_ahead` and `plan_refresh` background queue jobs. */
export async function handlePlannerJob(db: DbClient, job: JobRow): Promise<void> {
  const payload = (job.payload ?? {}) as {
    studentId?: unknown;
    worldId?: unknown;
    conceptId?: unknown;
    mode?: unknown;
    replansLeft?: unknown;
  };
  if (typeof payload.studentId !== "string" || typeof payload.worldId !== "string") {
    log.warn("intel.planner.job_invalid_payload", { jobId: job.id, kind: job.kind });
    return;
  }
  const mode: PlannerMode =
    payload.mode === "review" || payload.mode === "explore" ? payload.mode : "learn";
  const trigger = job.kind === "plan_refresh" ? "plan_refresh" : "plan_ahead";
  await planForStudentWorld(db, {
    studentId: payload.studentId,
    worldId: payload.worldId,
    // For plan_ahead, let planForStudentWorld compute L1's latest next focus from current beliefs (§A10).
    ...(trigger === "plan_refresh" && typeof payload.conceptId === "string"
      ? { conceptId: payload.conceptId as ConceptId }
      : {}),
    mode,
    replansLeft: typeof payload.replansLeft === "number" ? payload.replansLeft : 2,
    trigger,
  });
}

/**
 * §A20.1 daily `plan_ahead` scheduler helper: enqueues once per IST day for each active learner's
 * most recently opened active world.
 */
export async function enqueueDailyPlanAheadForRecentWorlds(
  db: DbClient,
  now: Date = new Date(),
  options?: { readonly studentIds?: readonly string[] },
): Promise<number> {
  const dayKey = todayInKolkata(now);
  if (options?.studentIds && options.studentIds.length === 0) {
    return 0;
  }
  const whereClause =
    options?.studentIds && options.studentIds.length > 0
      ? and(eq(users.role, "student"), inArray(users.id, [...options.studentIds]))
      : eq(users.role, "student");

  const students = await db.select({ id: users.id }).from(users).where(whereClause);

  let enqueued = 0;
  for (const s of students) {
    const [recentWorld] = await db
      .select({
        id: worlds.id,
        focusConceptId: worlds.focusConceptId,
      })
      .from(worlds)
      .where(and(eq(worlds.studentId, s.id), eq(worlds.status, "active")))
      .orderBy(desc(worlds.lastOpenedAt), desc(worlds.createdAt))
      .limit(1);

    if (!recentWorld) continue;

    const jobRes = await enqueueJob(db, {
      kind: "plan_ahead",
      dedupeKey: `plan_ahead:daily:${s.id}:${recentWorld.id}:${dayKey}`,
      payload: {
        studentId: s.id,
        worldId: recentWorld.id,
        ...(recentWorld.focusConceptId ? { conceptId: recentWorld.focusConceptId } : {}),
        mode: "learn",
      },
    });
    if (jobRes.enqueued) {
      enqueued += 1;
    }
  }
  return enqueued;
}
