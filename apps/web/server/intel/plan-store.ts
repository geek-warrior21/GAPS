import { createHash } from "node:crypto";
import { EXPLANATIONS, MISCONCEPTIONS, TEMPLATES } from "@gaps/content";
import type {
  AttemptOutcome,
  BeliefStatus,
  InterestId,
  LearnerSnapshot,
  LessonPlan,
  MoveFamily,
  PlanBasis,
  PlannerMode,
  PracticeStatus,
  ReadingLevel,
  SnapshotGradeBand,
} from "@gaps/contracts/intel";
import {
  and,
  attempts,
  cohortPriors,
  cohorts,
  conceptBeliefs,
  desc,
  eq,
  featureFlags,
  itemInstances,
  learnerPrefs,
  lessonPlans,
  pedagogyStats,
  practiceStatus,
  reviewSchedule,
  SELF_REPORT_MOVE_FAMILY,
  studentState,
  users,
  type DbClient,
} from "@gaps/db";
import { createRng, type Belief, type ConceptId } from "@gaps/domain";
import {
  buildSnapshot,
  compileRulesPlan,
  normalizeSnapshotReliability,
  validatePlan,
} from "@gaps/intelligence";
import type { LoadedCourseGraph } from "../worlds/course-graph";
import { deriveStudentLevel, isTemplateServable } from "../worlds/course-graph";
import { makeIntelId } from "./ids";
import { enqueueJob } from "./jobs";

export type IntelModeSetting = "off" | "shadow" | "on";

export interface StudentIntelContext {
  readonly intelMode: IntelModeSetting;
  readonly allowBetaComponents: boolean;
  readonly cohortId: string | null;
  readonly killed: boolean;
}

function parseIntelMode(raw: unknown): IntelModeSetting {
  if (raw === "shadow" || raw === "on" || raw === "off") return raw;
  return "off";
}

function formatParsedScalarForSnapshot(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number" || typeof raw === "bigint" || typeof raw === "boolean") {
    return String(raw);
  }
  if (typeof raw === "string") {
    return raw.trim().slice(0, 32) || null;
  }
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("n" in obj && "d" in obj) {
      return `${obj.n}/${obj.d}`;
    }
    if ("value" in obj) {
      return String(obj.value);
    }
  }
  return null;
}

/**
 * Resolves effective intelligence mode for a learner per §A15 / §A16 / §A20.4:
 * - Kill switch forces `"off"`.
 * - Class learners inherit `cohorts.intel_mode` & `allow_beta_components`.
 * - Learners without a class read `feature_flags.individual_intel_mode`.
 */
export async function resolveStudentIntelContext(
  db: DbClient,
  studentId: string,
): Promise<StudentIntelContext> {
  const [killFlag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "intel_kill_switch"))
    .limit(1);

  const killed = Boolean((killFlag?.value as { enabled?: boolean } | null)?.enabled);

  const [userRow] = await db
    .select({ cohortId: users.cohortId })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (userRow?.cohortId) {
    const [cohortRow] = await db
      .select({
        intelMode: cohorts.intelMode,
        allowBetaComponents: cohorts.allowBetaComponents,
      })
      .from(cohorts)
      .where(eq(cohorts.id, userRow.cohortId))
      .limit(1);

    if (cohortRow) {
      return {
        intelMode: killed ? "off" : parseIntelMode(cohortRow.intelMode),
        allowBetaComponents: Boolean(cohortRow.allowBetaComponents),
        cohortId: userRow.cohortId,
        killed,
      };
    }
  }

  const [indivFlag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "individual_intel_mode"))
    .limit(1);

  const modeRaw = (indivFlag?.value as { mode?: unknown } | null)?.mode;
  return {
    intelMode: killed ? "off" : parseIntelMode(modeRaw),
    allowBetaComponents: false,
    cohortId: null,
    killed,
  };
}

function normalizeGradeBandForSnapshot(level: string): SnapshotGradeBand {
  if (level === "college" || level === "other") return level;
  const parsed = Number.parseInt(level, 10);
  if (Number.isInteger(parsed) && parsed >= 6 && parsed <= 12) {
    return parsed as SnapshotGradeBand;
  }
  return 6;
}

const INVERSE_SELF_REPORT_KEY: Partial<
  Record<MoveFamily, "picture" | "everyday" | "steps" | "example" | "hint">
> = Object.fromEntries(
  Object.entries(SELF_REPORT_MOVE_FAMILY).map(([choice, family]) => [
    family,
    choice as "picture" | "everyday" | "steps" | "example" | "hint",
  ]),
);

export interface BuildSessionSnapshotParams {
  readonly studentId: string;
  readonly worldId: string;
  readonly conceptId: ConceptId;
  readonly mode: PlannerMode;
  readonly entry: "continue" | "start" | "review" | "explore" | "replan";
  readonly budgetSeconds: number;
  readonly replansLeft?: number;
  readonly graph: LoadedCourseGraph;
  readonly beliefsMap: Partial<Record<ConceptId, Belief>>;
  readonly courseKind?: string;
  readonly aiRephraseAllowed?: boolean;
  readonly now?: Date;
}

/** Builds a strict allowlist `LearnerSnapshot` (§A7) from persisted DB state without PII. */
export async function buildSessionSnapshot(
  db: DbClient,
  params: BuildSessionSnapshotParams,
): Promise<LearnerSnapshot> {
  const now = params.now ?? new Date();
  const focusNode = params.graph.allConcepts.find((c) => c.id === params.conceptId);
  if (!focusNode) {
    throw new Error(
      `Concept ${params.conceptId} missing from course graph ${params.graph.courseId}`,
    );
  }

  const [
    levelStr,
    stateRow,
    prefsRow,
    pracRow,
    focusBeliefRow,
    recentAttRows,
    dueRows,
    pedRows,
    priorRows,
  ] = await Promise.all([
    deriveStudentLevel(db, params.studentId),
    db
      .select({
        settings: users.settings,
        stateVersion: studentState.stateVersion,
      })
      .from(users)
      .leftJoin(studentState, eq(studentState.studentId, users.id))
      .where(eq(users.id, params.studentId))
      .limit(1),
    db.select().from(learnerPrefs).where(eq(learnerPrefs.studentId, params.studentId)).limit(1),
    db
      .select()
      .from(practiceStatus)
      .where(
        and(
          eq(practiceStatus.studentId, params.studentId),
          eq(practiceStatus.conceptId, params.conceptId),
        ),
      )
      .limit(1),
    db
      .select({ independentN: conceptBeliefs.independentN })
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, params.studentId),
          eq(conceptBeliefs.conceptId, params.conceptId),
        ),
      )
      .limit(1),
    db
      .select({
        outcome: attempts.outcome,
        assistance: attempts.assistanceLevel,
        misconceptionId: attempts.misconceptionId,
        templateId: itemInstances.templateId,
        latencyMs: attempts.latencyMs,
        parsed: attempts.parsed,
        createdAt: attempts.createdAt,
      })
      .from(attempts)
      .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
      .where(
        and(eq(attempts.studentId, params.studentId), eq(attempts.conceptId, params.conceptId)),
      )
      .orderBy(desc(attempts.createdAt))
      .limit(8),
    db
      .select()
      .from(reviewSchedule)
      .where(and(eq(reviewSchedule.studentId, params.studentId), eq(reviewSchedule.status, "due"))),
    db
      .select()
      .from(pedagogyStats)
      .where(
        and(
          eq(pedagogyStats.studentId, params.studentId),
          eq(pedagogyStats.unitId, focusNode.unitId),
        ),
      ),
    db.select().from(cohortPriors).where(eq(cohortPriors.conceptId, params.conceptId)),
  ]);

  const userSettings = (stateRow[0]?.settings as Record<string, unknown> | null) ?? {};
  const userAcc =
    (userSettings.accessibility as Record<string, unknown> | undefined) ?? userSettings;
  const reducedMotion = Boolean(userAcc.reducedMotion);
  const screenReader = Boolean(userAcc.screenReader);

  const prefs = prefsRow[0];
  const readingLevel: ReadingLevel =
    prefs?.readingLevel === "simpler" || prefs?.readingLevel === "simple" ? "simpler" : "standard";
  const interests = (prefs?.interests ?? []) as InterestId[];

  const focusBelief = params.beliefsMap[params.conceptId];
  const dueReviewsFiltered = dueRows
    .filter((d) => d.dueAt <= now && params.graph.conceptIds.has(d.conceptId))
    .slice(0, 6)
    .map((d) => ({
      conceptId: d.conceptId,
      kind: (d.kind === "warmup" || d.kind === "retention" || d.kind === "retry"
        ? d.kind
        : "retention") as "warmup" | "retention" | "retry",
    }));

  const activeMcCounts = new Map<string, number>();
  for (const att of recentAttRows.slice(0, 4)) {
    if (att.outcome === "incorrect" && att.misconceptionId) {
      activeMcCounts.set(att.misconceptionId, (activeMcCounts.get(att.misconceptionId) ?? 0) + 1);
    }
  }
  const activeMisconceptions = (focusBelief?.activeMisconceptionIds ?? []).map((id) => {
    const mcDef = MISCONCEPTIONS.find((m) => m.id === id);
    return {
      id,
      title: mcDef?.title ?? id,
      inLast4: activeMcCounts.get(id) ?? 0,
    };
  });

  const selfReport: {
    picture?: number;
    everyday?: number;
    steps?: number;
    example?: number;
    hint?: number;
  } = {};
  for (const row of pedRows) {
    const choiceKey = INVERSE_SELF_REPORT_KEY[row.moveFamily as MoveFamily];
    if (choiceKey && row.selfReportN > 0) {
      selfReport[choiceKey] = (selfReport[choiceKey] ?? 0) + row.selfReportN;
    }
  }

  const conceptTemplates = TEMPLATES.filter(
    (t) => t.conceptId === params.conceptId && isTemplateServable(t),
  );
  const templatesSummary =
    conceptTemplates.length > 0
      ? conceptTemplates.map((t) => {
          let inputKind:
            "number" | "fraction" | "mixed" | "decimal" | "comparison" | "choice" | "order" =
            "fraction";
          try {
            const sampleRng = createRng(1);
            const p = t.generate(sampleRng);
            if (p !== null) {
              inputKind = t.input(p).kind;
            }
          } catch {
            // Keep default inputKind
          }
          return {
            id: t.id,
            difficulty: [t.difficulty] as readonly (1 | 2 | 3)[],
            input: inputKind,
            tier: "T1" as const,
            visual: null,
          };
        })
      : undefined;

  const hasAuthoredExp = Boolean(EXPLANATIONS[params.conceptId]);
  const explanationRoutes: readonly ("picture" | "everyday" | "steps")[] = hasAuthoredExp
    ? ["picture", "everyday", "steps"]
    : ["everyday", "steps"];

  const misconceptionRecords = MISCONCEPTIONS.filter((m) =>
    m.conceptIds.includes(params.conceptId),
  ).map((m) => ({
    id: m.id,
    title: m.title,
  }));

  const verifiability = params.courseKind === "generated" ? "keyed" : "exact";
  const practiceRaw = pracRow[0]?.status;
  const practice: PracticeStatus | null =
    practiceRaw === "explored" ||
    practiceRaw === "practising" ||
    practiceRaw === "confident" ||
    practiceRaw === "unexplored"
      ? practiceRaw
      : null;

  const latencies = recentAttRows
    .map((a) => a.latencyMs)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const medianLatency = latencies.length > 0 ? latencies[Math.floor(latencies.length / 2)]! : null;

  return buildSnapshot(
    {
      gradeBand: normalizeGradeBandForSnapshot(levelStr),
      locale: "en-IN",
      readingLevel,
      interests,
      reducedMotion,
      screenReader,
      session: {
        mode: params.mode,
        entry: params.entry,
        budgetSeconds: params.budgetSeconds,
        replansLeft: params.replansLeft ?? 2,
      },
      focus: {
        conceptId: params.conceptId,
        studentTitle: focusNode.studentTitle,
        verifiability,
        belief: focusBelief
          ? {
              status: focusBelief.status as BeliefStatus,
              estimate: focusBelief.estimate,
              reliability: normalizeSnapshotReliability(focusBelief.reliability),
              independentN: focusBeliefRow[0]?.independentN ?? 0,
            }
          : {
              status: "not_assessed",
              estimate: null,
              reliability: "missing",
              independentN: 0,
            },
        practice,
        activeMisconceptions,
        recentAttempts: [...recentAttRows].reverse().map((a) => ({
          at: a.createdAt,
          outcome: a.outcome as AttemptOutcome,
          assistance: Math.min(3, Math.max(0, a.assistance)) as 0 | 1 | 2 | 3,
          misconceptionId: a.misconceptionId,
          templateId: a.templateId.slice(0, 40),
          latencyMs: a.latencyMs,
          parsedValue: formatParsedScalarForSnapshot(a.parsed),
        })),
      },
      prerequisites: focusNode.prereqIds.map((pid) => {
        const pb = params.beliefsMap[pid];
        return {
          conceptId: pid,
          status: (pb?.status ?? "not_assessed") as BeliefStatus,
          reliability: normalizeSnapshotReliability(pb?.reliability),
        };
      }),
      dueReviews: dueReviewsFiltered,
      pedagogyEvidence: pedRows
        .filter((r) => r.tried > 0)
        .map((r) => ({
          move: r.moveFamily as MoveFamily,
          tried: r.tried,
          followedByIndependentCorrect: r.success,
        })),
      selfReport,
      cohortPrior: priorRows
        .filter((cp) => cp.n >= 20)
        .map((cp) => ({
          move: cp.moveFamily as MoveFamily,
          successRate: cp.successRate,
          n: cp.n,
        })),
      pace: {
        typicalSessionMinutes: Math.max(1, Math.round(params.budgetSeconds / 60)),
        hintRequestRate: "low",
        medianAttemptLatencyMs: medianLatency,
      },
      content: {
        ...(templatesSummary ? { templates: templatesSummary } : {}),
        explanationRoutes,
        misconceptionRecords,
        aiRephraseAllowed: Boolean(params.aiRephraseAllowed),
      },
    },
    {
      now,
      rng: createRng((Date.now() ^ (stateRow[0]?.stateVersion ?? 1)) >>> 0),
    },
  );
}

export interface CompiledOrLoadedPlan {
  readonly planId: string;
  readonly plan: LessonPlan;
  readonly source: "rules" | "plan";
  readonly basis: PlanBasis;
  readonly basisHash: string;
}

/**
 * Computes canonical `PlanBasis` (§A9 / §A20.1) and deterministic cache digest for
 * `(student, world, concept, mode, contentVersion, beliefStatus, dueIds, budgetBucket)`.
 */
function buildRulesBasis(
  studentId: string,
  snapshot: LearnerSnapshot,
  worldId: string,
  contentVersion: number,
): { readonly basis: PlanBasis; readonly basisHash: string } {
  const basis: PlanBasis = {
    studentId,
    worldId,
    conceptId: snapshot.focus.conceptId,
    mode: snapshot.session.mode,
    contentVersion,
    policyVersion: "rules-1.0",
    promptVersion: "rules-1.0",
    focusStatus: snapshot.focus.belief?.status ?? "not_assessed",
    activeMisconceptions: snapshot.focus.activeMisconceptions.map((m) => m.id),
    prerequisiteStatuses: snapshot.prerequisites.map((p) => ({
      conceptId: p.conceptId,
      status: p.status,
    })),
    dueReviewConceptIds: snapshot.dueReviews.map((d) => d.conceptId),
    interests: [...snapshot.interests],
    readingLevel: snapshot.readingLevel,
    accessibility: { ...snapshot.accessibility },
  };

  const hashCore = {
    kind: "rules-1.0",
    ...basis,
    compactBudget:
      snapshot.session.budgetSeconds < 180 ? "s" : snapshot.session.budgetSeconds < 360 ? "m" : "l",
  };
  const basisHash = createHash("sha256")
    .update(JSON.stringify(hashCore))
    .digest("hex")
    .slice(0, 16);

  return { basis, basisHash };
}

/**
 * Returns an active validated LessonPlan from `lesson_plans` (rules-compiled in Phase I4;
 * planner-generated active plans added in I5), compiling and persisting the rules plan on miss.
 */
export async function getOrCompileSessionPlan(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: string;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly snapshot: LearnerSnapshot;
    readonly beliefIndependentN: number;
    readonly allowBetaComponents?: boolean;
  },
): Promise<CompiledOrLoadedPlan> {
  const { basis, basisHash } = buildRulesBasis(
    params.studentId,
    params.snapshot,
    params.worldId,
    params.contentVersion,
  );

  // Check if we already stored an active rules plan for this exact (student, world, concept, mode, basisHash)
  const existing = await db
    .select()
    .from(lessonPlans)
    .where(
      and(
        eq(lessonPlans.studentId, params.studentId),
        eq(lessonPlans.worldId, params.worldId),
        eq(lessonPlans.conceptId, params.conceptId),
        eq(lessonPlans.mode, params.mode),
        eq(lessonPlans.status, "active"),
      ),
    )
    .orderBy(desc(lessonPlans.createdAt))
    .limit(1);

  const row = existing[0];
  if (row) {
    const storedValidation = row.validation as { basisHash?: string } | null;
    const storedBasis = row.basis as Partial<PlanBasis> | null;
    if (
      storedValidation?.basisHash === basisHash &&
      storedBasis?.contentVersion === basis.contentVersion &&
      storedBasis?.worldId === params.worldId
    ) {
      return {
        planId: row.id,
        plan: row.plan as LessonPlan,
        source: row.provider === "rules" ? "rules" : "plan",
        basis,
        basisHash,
      };
    }
  }

  const compiled = compileRulesPlan(params.snapshot);
  const validation = {
    ...validatePlan(compiled, {
      snapshot: params.snapshot,
      expectedWorldId: params.worldId,
      expectedStudentId: params.studentId,
      expectedContentVersion: params.contentVersion,
      expectedMode: params.mode,
      cohortAllowBeta: Boolean(params.allowBetaComponents),
    }),
    basisHash,
  };

  const planId = makeIntelId("pln");
  await db.insert(lessonPlans).values({
    id: planId,
    studentId: params.studentId,
    worldId: params.worldId,
    conceptId: params.conceptId,
    mode: params.mode,
    basis,
    snapshot: params.snapshot,
    plan: compiled,
    status: "active",
    provider: "rules",
    model: "rules-1.0",
    promptVersion: "rules-1.0",
    validation,
    repairCount: 0,
    latencyMs: 0,
    costMicroInr: "0",
    activatedAt: new Date(),
  });

  return {
    planId,
    plan: compiled,
    source: "rules",
    basis,
    basisHash,
  };
}

/**
 * Enqueues an idempotent `plan_ahead` job at end of a `learn`/`review`/`explore` session (§A20.1).
 */
export async function enqueuePlanAheadForWorld(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: string;
    readonly mode: string;
  },
): Promise<void> {
  if (params.mode !== "learn" && params.mode !== "review" && params.mode !== "explore") {
    return;
  }
  await enqueueJob(db, {
    kind: "plan_ahead",
    dedupeKey: `plan_ahead:${params.studentId}:${params.worldId}:${params.mode}`,
    payload: {
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: params.conceptId,
      mode: params.mode,
    },
  });
}
