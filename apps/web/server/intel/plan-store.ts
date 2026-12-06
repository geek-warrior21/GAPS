import { audienceFor } from "@gaps/contracts";
import { createHash } from "node:crypto";
import { PLANNER_PROMPT_VERSION, readMonthlyBudgetInr } from "@gaps/ai";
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

type SnapshotVisualType =
  | "fraction_bar"
  | "number_line"
  | "area_model"
  | "table"
  | "bar_chart"
  | "timeline"
  | "flow"
  | "media";
import {
  aiBudgetMonths,
  and,
  attempts,
  cohortPriors,
  conceptBeliefs,
  contentPacks,
  desc,
  eq,
  featureFlags,
  gte,
  inArray,
  itemInstances,
  learnerPrefs,
  lessonPlans,
  not,
  packExplanations,
  packItems,
  packMisconceptions,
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
import { getLearnerClassContext, stricterIntelMode } from "../classes/context";
import { isPackItemServable, isPackServable } from "../runtime-policy";
import type { LoadedCourseGraph } from "../worlds/course-graph";
import { deriveStudentLevel, isTemplateServable } from "../worlds/course-graph";
import { ensureContentApprovals } from "../content-review/approvals";
import { withLearnerLock } from "../session/learner-lock";
import { makeIntelId } from "./ids";
import { log } from "../log";
import { enqueueJob } from "./jobs";

export const INTEL_POLICY_VERSION = "intel-1.0a";
export const RULES_POLICY_VERSION = "rules-1.0";
export const PLAN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** How far in the future a plan's created_at may be (clock skew between processes) and still be used. */
export const PLAN_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type IntelModeSetting = "off" | "shadow" | "on";

export interface StudentIntelContext {
  readonly intelMode: IntelModeSetting;
  readonly allowBetaComponents: boolean;
  readonly cohortId: string | null;
  /** Rules mode forced: intel_kill_switch, llm_kill_switch or the monthly AI budget reached. */
  readonly killed: boolean;
}

/**
 * True when this IST month's AI spend has reached the cap in force (the staff-raised cap flag, else
 * AI_MONTHLY_BUDGET_INR). Reads the month's counter row (ai_budget_months, kept in step with
 * llm_calls by the gateway): one primary-key read, cheap enough for the answer path.
 */
async function monthlyBudgetReached(
  db: DbClient,
  capFlagValue: unknown,
  now: Date = new Date(),
): Promise<boolean> {
  const monthKey = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
  const [row] = await db
    .select({ spent: aiBudgetMonths.spentMicroInr })
    .from(aiBudgetMonths)
    .where(eq(aiBudgetMonths.month, monthKey))
    .limit(1);
  const raised = (capFlagValue as { inr?: unknown } | null | undefined)?.inr;
  const envCap = readMonthlyBudgetInr(process.env);
  const capInr =
    typeof raised === "number" && Number.isFinite(raised) && raised > envCap ? raised : envCap;
  return Number(row?.spent ?? "0") >= Math.round(capInr * 1_000_000);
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
 * - intel_kill_switch, llm_kill_switch or a spent monthly AI budget force `"off"` (rules mode).
 * - Provisioned class learners inherit `cohorts.intel_mode` & `allow_beta_components`.
 * - Learners without a class read `feature_flags.individual_intel_mode`.
 * - Self-joined class learners (class join amendment) get the stricter of the two, and no beta
 *   components: the class's settings and the learner's own rules must both allow.
 */
export async function resolveStudentIntelContext(
  db: DbClient,
  studentId: string,
): Promise<StudentIntelContext> {
  const [flagRows, classCtx] = await Promise.all([
    db
      .select({ key: featureFlags.key, value: featureFlags.value })
      .from(featureFlags)
      .where(
        inArray(featureFlags.key, [
          "intel_kill_switch",
          "llm_kill_switch",
          "individual_intel_mode",
          "ai_monthly_budget_inr",
        ]),
      ),
    getLearnerClassContext(studentId, db),
  ]);

  const flagOn = (key: string) =>
    Boolean((flagRows.find((f) => f.key === key)?.value as { enabled?: boolean } | null)?.enabled);
  const indivFlag = flagRows.find((f) => f.key === "individual_intel_mode");
  // I9: each of the three forces rules mode on the next step for every active session (§A16:
  // "the V0.1 llm_kill_switch does the same"; a spent budget leaves no plan budget, §A15).
  const killed =
    flagOn("intel_kill_switch") ||
    flagOn("llm_kill_switch") ||
    (await monthlyBudgetReached(
      db,
      flagRows.find((f) => f.key === "ai_monthly_budget_inr")?.value,
    ));
  const individualMode = parseIntelMode((indivFlag?.value as { mode?: unknown } | null)?.mode);

  if (classCtx.kind === "provisioned" && classCtx.cohort) {
    return {
      intelMode: killed ? "off" : classCtx.cohort.intelMode,
      allowBetaComponents: classCtx.cohort.allowBetaComponents,
      cohortId: classCtx.cohort.id,
      killed,
    };
  }

  if (classCtx.kind === "self_join" && classCtx.cohort) {
    return {
      intelMode: killed ? "off" : stricterIntelMode(classCtx.cohort.intelMode, individualMode),
      allowBetaComponents: false,
      cohortId: classCtx.cohort.id,
      killed,
    };
  }

  return {
    intelMode: killed ? "off" : individualMode,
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
  await ensureContentApprovals(); // Session 12: servable templates below include review approvals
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
        birthYear: users.birthYear,
        birthMonth: users.birthMonth,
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

  const rawPackRows = await db
    .select({
      packId: packItems.packId,
      kind: packItems.kind,
      difficulty: packItems.difficulty,
      visual: packItems.visual,
      tier: packItems.tier,
      status: packItems.status,
      packTier: contentPacks.tier,
      packReviewStatus: contentPacks.reviewStatus,
      packCreatedAt: contentPacks.createdAt,
    })
    .from(packItems)
    .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
    .where(and(eq(packItems.conceptId, params.conceptId), eq(packItems.status, "active")))
    .orderBy(desc(contentPacks.createdAt));

  const servablePackRows = rawPackRows.filter(
    (r) =>
      isPackServable({ tier: r.packTier, reviewStatus: r.packReviewStatus }) &&
      isPackItemServable({ tier: r.tier, status: r.status }, params.mode),
  );

  const primaryPackId = servablePackRows[0]?.packId;
  const [packExpRows, packMcRows] = primaryPackId
    ? await Promise.all([
        db
          .select({ route: packExplanations.route, visual: packExplanations.visual })
          .from(packExplanations)
          .where(eq(packExplanations.packId, primaryPackId)),
        db
          .select({ code: packMisconceptions.code, title: packMisconceptions.title })
          .from(packMisconceptions)
          .where(eq(packMisconceptions.packId, primaryPackId)),
      ])
    : [[], []];

  const VALID_SNAPSHOT_VISUALS = new Set<SnapshotVisualType>([
    "fraction_bar",
    "number_line",
    "area_model",
    "table",
    "bar_chart",
    "timeline",
    "flow",
    "media",
  ]);
  const collectVisualKind = (vis: unknown, target: Set<SnapshotVisualType>) => {
    if (!vis || typeof vis !== "object") return;
    const kind = (vis as { kind?: unknown }).kind;
    if (typeof kind === "string" && VALID_SNAPSHOT_VISUALS.has(kind as SnapshotVisualType)) {
      target.add(kind as SnapshotVisualType);
    }
  };

  let packSummary:
    | {
        readonly countsByDifficulty: {
          readonly "1": number;
          readonly "2": number;
          readonly "3": number;
        };
        readonly countsByKind: Readonly<Record<string, number>>;
        readonly visualTypes: readonly SnapshotVisualType[];
      }
    | undefined;
  if (servablePackRows.length > 0) {
    let d1 = 0;
    let d2 = 0;
    let d3 = 0;
    const countsByKind: Record<string, number> = {};
    const visualTypes = new Set<SnapshotVisualType>();
    for (const row of servablePackRows) {
      if (row.difficulty === 1) d1 += 1;
      else if (row.difficulty === 2) d2 += 1;
      else d3 += 1;
      countsByKind[row.kind] = (countsByKind[row.kind] ?? 0) + 1;
      collectVisualKind(row.visual, visualTypes);
    }
    for (const expRow of packExpRows) {
      collectVisualKind(expRow.visual, visualTypes);
    }
    packSummary = {
      countsByDifficulty: { "1": d1, "2": d2, "3": d3 },
      countsByKind,
      visualTypes: [...visualTypes],
    };
  }

  const hasPackPictureExp = packExpRows.some((e) => e.route === "picture" || Boolean(e.visual));
  const explanationRoutes: readonly ("picture" | "everyday" | "steps")[] =
    hasAuthoredExp || hasPackPictureExp ? ["picture", "everyday", "steps"] : ["everyday", "steps"];

  const curatedMcs = MISCONCEPTIONS.filter((m) => m.conceptIds.includes(params.conceptId)).map(
    (m) => ({
      id: m.id,
      title: m.title,
    }),
  );
  const seenMcIds = new Set<string>(curatedMcs.map((m) => m.id));
  const misconceptionRecords = [
    ...curatedMcs,
    ...packMcRows
      .filter((m) => !seenMcIds.has(m.code))
      .map((m) => ({ id: m.code, title: m.title })),
  ];

  const verifiability =
    params.courseKind === "generated" || !(templatesSummary && templatesSummary.length > 0)
      ? "keyed"
      : "exact";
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
      // E3.5: only the band reaches the planner, never the birth year or month.
      audience: audienceFor({
        birthYear: stateRow[0]?.birthYear ?? null,
        birthMonth: stateRow[0]?.birthMonth ?? null,
      }),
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
        ...(packSummary ? { packSummary } : {}),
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
export function buildPlanBasis(
  studentId: string,
  snapshot: LearnerSnapshot,
  worldId: string,
  contentVersion: number,
  options?: { readonly policyVersion?: string; readonly promptVersion?: string },
): { readonly basis: PlanBasis; readonly basisHash: string } {
  const policyVersion = options?.policyVersion ?? RULES_POLICY_VERSION;
  const promptVersion = options?.promptVersion ?? RULES_POLICY_VERSION;
  const basis: PlanBasis = {
    studentId,
    worldId,
    conceptId: snapshot.focus.conceptId,
    mode: snapshot.session.mode,
    contentVersion,
    policyVersion,
    promptVersion,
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
    kind: policyVersion,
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

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== new Set(b).size) return false;
  return b.every((x) => setA.has(x));
}

/**
 * Checks whether a stored `lesson_plans` row still has a valid basis per §A10:
 * - created within 7 days, validation.ok === true
 * - same student, world, concept, mode, contentVersion, policyVersion, promptVersion
 * - focus belief status & active misconceptions unchanged
 * - prerequisite statuses unchanged
 * - due reviews unchanged or only smaller (subset)
 * - interests, reading level, and accessibility settings unchanged
 */
export function isStoredPlanBasisValid(
  row: {
    readonly createdAt: Date;
    readonly basis: unknown;
    readonly validation: unknown;
  },
  snapshot: LearnerSnapshot,
  expected: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: ConceptId;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly isModelPlan: boolean;
    readonly now?: Date;
  },
): boolean {
  const nowMs = (expected.now ?? new Date()).getTime();
  const ageMs = nowMs - row.createdAt.getTime();
  // Clock skew (I9): a plan stamped more than PLAN_CLOCK_SKEW_MS in the future came from a clock
  // that is ahead; its age cannot be trusted, so it is not used (rules now, a fresh plan next).
  if (ageMs > PLAN_MAX_AGE_MS || ageMs < -PLAN_CLOCK_SKEW_MS) {
    return false;
  }

  const validation = row.validation as { ok?: boolean } | null;
  if (validation?.ok !== true) {
    return false;
  }

  const b = row.basis as Partial<PlanBasis> | null;
  if (!b) return false;

  if (
    b.studentId !== expected.studentId ||
    b.worldId !== expected.worldId ||
    b.conceptId !== expected.conceptId ||
    b.mode !== expected.mode ||
    b.contentVersion !== expected.contentVersion
  ) {
    return false;
  }

  if (expected.isModelPlan) {
    if (b.policyVersion !== INTEL_POLICY_VERSION || b.promptVersion !== PLANNER_PROMPT_VERSION) {
      return false;
    }
  } else {
    if (b.policyVersion !== RULES_POLICY_VERSION || b.promptVersion !== RULES_POLICY_VERSION) {
      return false;
    }
  }

  const currentFocusStatus = snapshot.focus.belief?.status ?? "not_assessed";
  if (b.focusStatus !== currentFocusStatus) {
    return false;
  }

  const currentMcs = snapshot.focus.activeMisconceptions.map((m) => m.id);
  if (!sameStringSet(b.activeMisconceptions ?? [], currentMcs)) {
    return false;
  }

  const storedPrereqs = b.prerequisiteStatuses ?? [];
  if (storedPrereqs.length !== snapshot.prerequisites.length) {
    return false;
  }
  const storedPrereqMap = new Map(storedPrereqs.map((p) => [p.conceptId, p.status]));
  for (const p of snapshot.prerequisites) {
    if (storedPrereqMap.get(p.conceptId) !== p.status) {
      return false;
    }
  }

  // Due-review set must be unchanged or only smaller (current due reviews ⊆ stored due reviews).
  const storedDueSet = new Set(b.dueReviewConceptIds ?? []);
  for (const d of snapshot.dueReviews) {
    if (!storedDueSet.has(d.conceptId)) {
      return false;
    }
  }

  const interestsA = b.interests ?? [];
  if (
    interestsA.length !== snapshot.interests.length ||
    !interestsA.every((val, idx) => val === snapshot.interests[idx])
  ) {
    return false;
  }

  if (b.readingLevel !== snapshot.readingLevel) {
    return false;
  }

  if (
    b.accessibility?.reducedMotion !== snapshot.accessibility.reducedMotion ||
    b.accessibility?.screenReader !== snapshot.accessibility.screenReader
  ) {
    return false;
  }

  return true;
}

/**
 * Finds a ready model plan matching the current session snapshot & basis, supersedes prior active
 * plans for `(student, world, mode)`, and promotes it to `active` (§A10, only called at session
 * start or beat boundary when `intelMode === "on"`).
 */
export async function findAndActivateReadyModelPlan(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: ConceptId;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly snapshot: LearnerSnapshot;
    readonly allowBetaComponents?: boolean;
    readonly excludePlanId?: string;
    readonly now?: Date;
  },
): Promise<CompiledOrLoadedPlan | null> {
  const now = params.now ?? new Date();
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
        eq(lessonPlans.status, "ready"),
        not(eq(lessonPlans.provider, "rules")),
        gte(lessonPlans.createdAt, minCreatedAt),
      ),
    )
    .orderBy(desc(lessonPlans.createdAt))
    .limit(5);

  for (const row of candidates) {
    if (params.excludePlanId && row.id === params.excludePlanId) continue;
    if (
      !isStoredPlanBasisValid(row, params.snapshot, {
        studentId: params.studentId,
        worldId: params.worldId,
        conceptId: params.conceptId,
        mode: params.mode,
        contentVersion: params.contentVersion,
        isModelPlan: true,
        now,
      })
    ) {
      continue;
    }

    const runtimeCheck = validatePlan(row.plan, {
      snapshot: params.snapshot,
      expectedWorldId: params.worldId,
      expectedStudentId: params.studentId,
      expectedContentVersion: params.contentVersion,
      expectedMode: params.mode,
      cohortAllowBeta: Boolean(params.allowBetaComponents),
    });
    if (!runtimeCheck.ok) {
      continue;
    }

    // Supersede any existing active plan for this (student, world, mode) and activate this plan,
    // atomically (I9): in a transaction, or a savepoint when called inside the attempt's
    // transaction, so a failure rolls back both writes and the step is served on rules instead
    // of failing the attempt. Only a plan still `ready` is activated, so two plan jobs for one
    // session never leave two active plans.
    let activated = false;
    try {
      activated = await db.transaction(async (tx) => {
        const [stillReady] = await tx
          .select({ id: lessonPlans.id })
          .from(lessonPlans)
          .where(and(eq(lessonPlans.id, row.id), eq(lessonPlans.status, "ready")))
          .for("update");
        if (!stillReady) return false;
        await tx
          .update(lessonPlans)
          .set({ status: "superseded" })
          .where(
            and(
              eq(lessonPlans.studentId, params.studentId),
              eq(lessonPlans.worldId, params.worldId),
              eq(lessonPlans.mode, params.mode),
              eq(lessonPlans.status, "active"),
            ),
          );
        await tx
          .update(lessonPlans)
          .set({ status: "active", activatedAt: now })
          .where(eq(lessonPlans.id, row.id));
        return true;
      });
    } catch (err) {
      log.warn("intel.plan_activation_failed", {
        errorName: err instanceof Error ? err.name : "unknown",
      });
      return null;
    }
    if (!activated) continue;

    const basis = row.basis as PlanBasis;
    const validationMeta = row.validation as { basisHash?: string } | null;
    return {
      planId: row.id,
      plan: row.plan as LessonPlan,
      source: "plan",
      basis,
      basisHash: validationMeta?.basisHash ?? "",
    };
  }

  return null;
}

/**
 * Returns an active validated LessonPlan from `lesson_plans`.
 * In `on` mode: promotes a valid `"ready"` model plan (or reuses valid `"active"` model plan);
 * on miss, enqueues `plan_refresh` and serves the rules-compiled plan immediately.
 * In `shadow` mode: never promotes or serves shadow plans; checks for valid `"shadow"` plan and
 * enqueues `plan_refresh` if missing/stale while always serving `"rules"`.
 */
export async function getOrCompileSessionPlan(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: ConceptId;
    readonly mode: PlannerMode;
    readonly contentVersion: number;
    readonly snapshot: LearnerSnapshot;
    readonly beliefIndependentN: number;
    readonly allowBetaComponents?: boolean;
    readonly intelMode?: IntelModeSetting;
    readonly sessionId?: string;
    readonly enqueueRefreshOnMiss?: boolean;
    readonly now?: Date;
  },
): Promise<CompiledOrLoadedPlan> {
  const now = params.now ?? new Date();
  const minCreatedAt = new Date(now.getTime() - PLAN_MAX_AGE_MS);
  const intelMode = params.intelMode ?? "off";
  const allowEnqueue = params.enqueueRefreshOnMiss !== false;

  if (intelMode === "on") {
    const promoted = await findAndActivateReadyModelPlan(db, {
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: params.conceptId,
      mode: params.mode,
      contentVersion: params.contentVersion,
      snapshot: params.snapshot,
      allowBetaComponents: params.allowBetaComponents,
      now,
    });
    if (promoted) {
      return promoted;
    }

    const activeModelRows = await db
      .select()
      .from(lessonPlans)
      .where(
        and(
          eq(lessonPlans.studentId, params.studentId),
          eq(lessonPlans.worldId, params.worldId),
          eq(lessonPlans.conceptId, params.conceptId),
          eq(lessonPlans.mode, params.mode),
          eq(lessonPlans.status, "active"),
          not(eq(lessonPlans.provider, "rules")),
          gte(lessonPlans.createdAt, minCreatedAt),
        ),
      )
      .orderBy(desc(lessonPlans.createdAt))
      .limit(3);

    for (const row of activeModelRows) {
      if (
        isStoredPlanBasisValid(row, params.snapshot, {
          studentId: params.studentId,
          worldId: params.worldId,
          conceptId: params.conceptId,
          mode: params.mode,
          contentVersion: params.contentVersion,
          isModelPlan: true,
          now,
        }) &&
        validatePlan(row.plan, {
          snapshot: params.snapshot,
          expectedWorldId: params.worldId,
          expectedStudentId: params.studentId,
          expectedContentVersion: params.contentVersion,
          expectedMode: params.mode,
          cohortAllowBeta: Boolean(params.allowBetaComponents),
        }).ok
      ) {
        const validationMeta = row.validation as { basisHash?: string } | null;
        return {
          planId: row.id,
          plan: row.plan as LessonPlan,
          source: "plan",
          basis: row.basis as PlanBasis,
          basisHash: validationMeta?.basisHash ?? "",
        };
      }
    }

    if (allowEnqueue) {
      await enqueuePlanRefreshForSession(db, {
        studentId: params.studentId,
        worldId: params.worldId,
        conceptId: params.conceptId,
        mode: params.mode,
        trigger: "session_start",
        sessionId: params.sessionId,
      });
    }
  } else if (intelMode === "shadow" && allowEnqueue) {
    const shadowRows = await db
      .select({
        createdAt: lessonPlans.createdAt,
        basis: lessonPlans.basis,
        validation: lessonPlans.validation,
      })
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
      .limit(3);

    const hasValidShadow = shadowRows.some((r) =>
      isStoredPlanBasisValid(r, params.snapshot, {
        studentId: params.studentId,
        worldId: params.worldId,
        conceptId: params.conceptId,
        mode: params.mode,
        contentVersion: params.contentVersion,
        isModelPlan: true,
        now,
      }),
    );
    if (!hasValidShadow) {
      await enqueuePlanRefreshForSession(db, {
        studentId: params.studentId,
        worldId: params.worldId,
        conceptId: params.conceptId,
        mode: params.mode,
        trigger: "session_start",
        sessionId: params.sessionId,
      });
    }
  }

  // Fallback / rules compilation
  const { basis, basisHash } = buildPlanBasis(
    params.studentId,
    params.snapshot,
    params.worldId,
    params.contentVersion,
  );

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
        eq(lessonPlans.provider, "rules"),
      ),
    )
    .orderBy(desc(lessonPlans.createdAt))
    .limit(1);

  const row = existing[0];
  if (row) {
    const storedValidation = row.validation as { basisHash?: string } | null;
    if (
      storedValidation?.basisHash === basisHash &&
      isStoredPlanBasisValid(row, params.snapshot, {
        studentId: params.studentId,
        worldId: params.worldId,
        conceptId: params.conceptId,
        mode: params.mode,
        contentVersion: params.contentVersion,
        isModelPlan: false,
        now,
      })
    ) {
      return {
        planId: row.id,
        plan: row.plan as LessonPlan,
        source: "rules",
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
  // F6: learner lock first (a savepoint re-taking it when the caller already holds it).
  await withLearnerLock(db, params.studentId, async (tx) => {
    await tx.insert(lessonPlans).values({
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
      activatedAt: now,
    });
  });

  return {
    planId,
    plan: compiled,
    source: "rules",
    basis,
    basisHash,
  };
}

/** Enqueues an idempotent `plan_refresh` job when a stored plan is absent/invalid or a replan triggers. */
export async function enqueuePlanRefreshForSession(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly worldId: string;
    readonly conceptId: string;
    readonly mode: string;
    readonly trigger: string;
    readonly sessionId?: string;
    readonly replansLeft?: number;
    readonly dedupeSuffix?: string;
  },
): Promise<boolean> {
  if (params.mode !== "learn" && params.mode !== "review" && params.mode !== "explore") {
    return false;
  }
  const suffix = params.dedupeSuffix ? `:${params.dedupeSuffix}` : "";
  const res = await enqueueJob(db, {
    kind: "plan_refresh",
    dedupeKey: `plan_refresh:${params.studentId}:${params.worldId}:${params.conceptId}:${params.mode}${suffix}`,
    payload: {
      studentId: params.studentId,
      worldId: params.worldId,
      conceptId: params.conceptId,
      mode: params.mode,
      trigger: params.trigger,
      ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      ...(params.replansLeft !== undefined ? { replansLeft: params.replansLeft } : {}),
    },
  });
  return res.enqueued;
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
