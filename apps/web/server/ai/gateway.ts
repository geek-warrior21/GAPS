import {
  type DbClient,
  cohorts,
  consentRecords,
  courseTopics,
  events,
  featureFlags,
  llmCalls,
  users,
  and,
  eq,
  gte,
  inArray,
  isNull,
  sql,
} from "@gaps/db";
import {
  type ModerationResult,
  type GenerateRequest,
  type GenerateResult,
  type LLMProvider,
  applyRoleSettings,
  callCostMicroInr,
  checkModelPair,
  getLlmProvider,
  isAiRuntimeEnabled,
  isPlannerAiEnabled,
  readAiEnv,
  readAuthorEnv,
  readPlannerEnv,
  resolveGroqModelForPurpose,
  roleForPurpose,
  resolveOpenAiModel,
  resolveOpenAiModelForPurpose,
  priceForPurpose,
  nextRetryStep,
  readRetrySettings,
  withModelNotes,
  worstCaseCostMicroInr,
} from "@gaps/ai";
import {
  AI_PERSONALIZATION_MIN_AGE,
  CATALOG_ONLY_UNDER_AGE,
  isMinorFromBirthMonthYear,
  mayBeUnderAge,
  todayInKolkata,
} from "@gaps/contracts";
import { getLearnerAgePolicy } from "../auth/age-policy";
import { getLearnerClassContext, stricterIntelMode } from "../classes/context";
import { generateDomainId } from "../session/engine";
import { log } from "../log";
import {
  getDailyTopicCap,
  getProviderCreditState,
  recordProviderCreditExhausted,
  reserveModelCall,
  settleModelCall,
} from "./budget";
import { resolveLearnerSchool } from "../classes/school";

/**
 * Permission and accounting for model calls made on behalf of a student
 * (SPEC §21, Non-negotiable 6). A call is allowed only when ALL of these hold:
 * - AI runtime is on (provider configured, its written terms confirmed) and global kill switch is off;
 * - For provisioned class learners: cohort aiEnabled is true and active ai_free_text consent exists;
 * - For learners without a class: feature_flags.individual_ai_enabled is true, active
 *   self_online ai_free_text consent exists, and if the learner is/may be a minor,
 *   LEARNER_AGE_POLICY is "open";
 * - For self-joined class learners (class join amendment): both of the above, the class's
 *   settings AND the learner's own rules;
 * - Student daily call budget is not spent.
 * Which rules apply comes from `getLearnerClassContext` only, never from call sites.
 */

export type AiDenialReason =
  | "runtime_disabled"
  | "kill_switch"
  | "class_not_enabled"
  | "individual_not_enabled"
  | "minor_policy"
  | "under_13"
  | "no_consent"
  | "daily_limit";

export type AiPermission = { allowed: true } | { allowed: false; reason: AiDenialReason };

const MODEL_CALL_EVENT = "ai_model_call";
const PLAN_CALL_EVENT = "ai_plan_call";

export type PlannerAiDenialReason =
  | "runtime_disabled"
  | "kill_switch"
  | "intel_mode_off"
  | "minor_policy"
  | "under_13"
  | "no_consent"
  | "daily_limit";

export type PlannerAiPermission =
  | {
      readonly allowed: true;
      readonly intelMode: "shadow" | "on";
      readonly allowBetaComponents: boolean;
      readonly cohortId: string | null;
    }
  | {
      readonly allowed: false;
      readonly reason: PlannerAiDenialReason;
      readonly intelMode: "off" | "shadow" | "on";
    };

/** Start of today in Asia/Kolkata, as a UTC instant. */
function startOfTodayIst(now: Date): Date {
  const offsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + offsetMs);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - offsetMs);
}

export async function countModelCallsToday(
  studentId: string,
  db: DbClient,
  now: Date = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(events)
    .where(
      and(
        eq(events.studentId, studentId),
        eq(events.type, MODEL_CALL_EVENT),
        gte(events.createdAt, startOfTodayIst(now)),
      ),
    );
  return row?.n ?? 0;
}

export async function countPlanCallsToday(
  studentId: string,
  db: DbClient,
  now: Date = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(events)
    .where(
      and(
        eq(events.studentId, studentId),
        eq(events.type, PLAN_CALL_EVENT),
        gte(events.createdAt, startOfTodayIst(now)),
      ),
    );
  return row?.n ?? 0;
}

export async function isKillSwitchEnabled(db: DbClient): Promise<boolean> {
  const [killSwitch] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "llm_kill_switch"))
    .limit(1);
  return (killSwitch?.value as { enabled?: unknown } | undefined)?.enabled === true;
}

export async function isIntelKillSwitchEnabled(db: DbClient): Promise<boolean> {
  const [killSwitch] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "intel_kill_switch"))
    .limit(1);
  return (killSwitch?.value as { enabled?: unknown } | undefined)?.enabled === true;
}

/** `feature_flags.individual_intel_mode` (`off` when missing or malformed). */
export async function readIndividualIntelMode(db: DbClient): Promise<"off" | "shadow" | "on"> {
  const [flag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "individual_intel_mode"))
    .limit(1);
  const mode = (flag?.value as { mode?: unknown } | null)?.mode;
  return mode === "shadow" || mode === "on" ? mode : "off";
}

export async function isIndividualAiEnabled(db: DbClient): Promise<boolean> {
  const [flag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "individual_ai_enabled"))
    .limit(1);
  return (flag?.value as { enabled?: unknown } | undefined)?.enabled === true;
}

export const EXPLORE_GENERATION_EVENT = "explore_topic_generation";

export async function countStudentExploreGenerationsToday(
  studentId: string,
  db: DbClient,
  now: Date = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(events)
    .where(
      and(
        eq(events.studentId, studentId),
        eq(events.type, EXPLORE_GENERATION_EVENT),
        gte(events.createdAt, startOfTodayIst(now)),
      ),
    );
  return row?.n ?? 0;
}

export async function countGlobalExploreGenerationsToday(
  db: DbClient,
  now: Date = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(courseTopics)
    .where(
      and(
        eq(courseTopics.createdFrom, "student"),
        gte(courseTopics.createdAt, startOfTodayIst(now)),
      ),
    );
  return row?.n ?? 0;
}

export async function recordStudentExploreGeneration(
  db: DbClient,
  studentId: string,
  courseId: string,
  now: Date = new Date(),
): Promise<void> {
  await db.insert(events).values({
    id: generateDomainId("event"),
    studentId,
    sessionId: null,
    type: EXPLORE_GENERATION_EVENT,
    payload: { courseId },
    createdAt: now,
  });
}

export type ExploreBudgetCheck =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason:
        | AiDenialReason
        | "explore_requests_disabled"
        | "student_explore_budget"
        | "global_explore_budget";
    };

/**
 * Whether to show "Ask about a topic" (the typed topic box) to this learner (§A13, I7 rev 2):
 * the same Explore permission as POST /worlds, except that a learner who has only reached today's
 * generation budget still sees the box and gets the friendly budget message on submit.
 */
export async function isTopicRequestEntryAllowed(
  studentId: string,
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const check = await checkExploreRequestPermissionAndBudget(studentId, db, env);
  return (
    check.allowed ||
    check.reason === "student_explore_budget" ||
    check.reason === "global_explore_budget"
  );
}

/**
 * Checks per-student Explore generation eligibility and daily limits (§A13):
 * - Class learners require cohort `explore_requests_enabled = true`.
 * - Per-learner cap `EXPLORE_TOPICS_PER_STUDENT_PER_DAY` (B3, default 3) and the Gaps-wide cap
 *   derived from the monthly budget (B4, `getDailyTopicCap`), under the optional ceiling
 *   `EXPLORE_GENERATIONS_PER_DAY`.
 */
export async function checkExploreRequestPermissionAndBudget(
  studentId: string,
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<ExploreBudgetCheck> {
  const aiPerm = await checkStudentAiPermission(studentId, db, env);
  if (!aiPerm.allowed) {
    return { allowed: false, reason: aiPerm.reason };
  }

  const studentRow = await resolveLearnerSchool(studentId, db);

  if (studentRow.cohortId) {
    const [coh] = await db
      .select({
        exploreEnabled: cohorts.exploreEnabled,
        exploreRequestsEnabled: cohorts.exploreRequestsEnabled,
        catalogOnly: cohorts.catalogOnly,
      })
      .from(cohorts)
      .where(eq(cohorts.id, studentRow.cohortId))
      .limit(1);
    // E3.4: a catalog-only class searches the catalog instead of typing topics.
    if (!coh?.exploreEnabled || !coh?.exploreRequestsEnabled || coh.catalogOnly) {
      return { allowed: false, reason: "explore_requests_disabled" };
    }
  }

  const authorCfg = readAuthorEnv(env);
  const [studentUsed, globalUsed, topicCap] = await Promise.all([
    countStudentExploreGenerationsToday(studentId, db, now),
    countGlobalExploreGenerationsToday(db, now),
    getDailyTopicCap(db, env, now),
  ]);

  if (studentUsed >= authorCfg.exploreTopicsPerStudentPerDay) {
    return { allowed: false, reason: "student_explore_budget" };
  }
  // B4: the budget-derived Gaps-wide cap (null when topics cost nothing), under any env ceiling.
  const globalCap = Math.min(
    topicCap.cap ?? Number.MAX_SAFE_INTEGER,
    authorCfg.exploreGenerationsPerDay,
  );
  if (globalUsed >= globalCap) {
    return { allowed: false, reason: "global_explore_budget" };
  }
  return { allowed: true };
}

export async function checkStaffAiPermission(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  if (!isAiRuntimeEnabled(env)) return false;
  return !(await isKillSwitchEnabled(db));
}

/**
 * Reads the controls fresh from the database on every check, so a revoked
 * consent, a class switched off, individual flag changes, or the kill switch
 * takes effect immediately, including in the middle of a lesson.
 */
/** An active ai_free_text consent recorded for the learner by someone else (school methods). */
async function hasOrganiserAiConsent(db: DbClient, studentId: string): Promise<boolean> {
  const [consent] = await db
    .select({ id: consentRecords.id })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        eq(consentRecords.scope, "ai_free_text"),
        inArray(consentRecords.method, ["school_paper", "school_digital"]),
        sql`${consentRecords.recordedBy} <> ${studentId}`,
        isNull(consentRecords.revokedAt),
      ),
    )
    .limit(1);
  return Boolean(consent);
}

export async function checkStudentAiPermission(
  studentId: string,
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<AiPermission> {
  if (!isAiRuntimeEnabled(env)) return { allowed: false, reason: "runtime_disabled" };

  if (await isKillSwitchEnabled(db)) {
    return { allowed: false, reason: "kill_switch" };
  }

  const [student] = await db
    .select({
      role: users.role,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (!student || student.role !== "student") {
    return { allowed: false, reason: "class_not_enabled" };
  }

  const classCtx = await getLearnerClassContext(studentId, db);
  // Any class: the class's AI switch must be on.
  if (classCtx.cohort && !classCtx.cohort.aiEnabled) {
    return { allowed: false, reason: "class_not_enabled" };
  }

  if (classCtx.kind === "provisioned") {
    const [consent] = await db
      .select({ id: consentRecords.id })
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          eq(consentRecords.scope, "ai_free_text"),
          isNull(consentRecords.revokedAt),
        ),
      )
      .limit(1);
    if (!consent) return { allowed: false, reason: "no_consent" };
  } else if (classCtx.kind === "self_join" && (await hasOrganiserAiConsent(db, studentId))) {
    // Session 4 answer 2: an ai_free_text consent the class organiser recorded for a self-joined
    // learner (with the organiser's reference) counts exactly as a school-recorded consent does;
    // the class's AI switch was checked above. The learner can still revoke it in Profile.
  } else {
    if (!(await isIndividualAiEnabled(db))) {
      return { allowed: false, reason: "individual_not_enabled" };
    }

    const isMinor = isMinorFromBirthMonthYear(
      { birthYear: student.birthYear, birthMonth: student.birthMonth },
      todayInKolkata(),
    );
    const policy = getLearnerAgePolicy(env.LEARNER_AGE_POLICY);
    if (isMinor && policy !== "open") {
      return { allowed: false, reason: "minor_policy" };
    }
    // A3 (E3.3): a learner without a class who is, or may be, under 13 gets no model call at all:
    // catalog search, authored routes and guided solving only. (A self-joined class is a class.)
    if (
      classCtx.kind === "none" &&
      mayBeUnderAge(
        { birthYear: student.birthYear, birthMonth: student.birthMonth },
        CATALOG_ONLY_UNDER_AGE,
        todayInKolkata(),
      )
    ) {
      return { allowed: false, reason: "under_13" };
    }

    const [consent] = await db
      .select({ id: consentRecords.id })
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          eq(consentRecords.scope, "ai_free_text"),
          eq(consentRecords.method, "self_online"),
          isNull(consentRecords.revokedAt),
        ),
      )
      .limit(1);
    if (!consent) return { allowed: false, reason: "no_consent" };
  }

  const used = await countModelCallsToday(studentId, db);
  if (used >= readAiEnv(env).dailyCallsPerStudent) return { allowed: false, reason: "daily_limit" };

  return { allowed: true };
}

/**
 * Full §A15 + §A20.4 permission gate for `plan` / `plan_repair` (including shadow mode).
 * Checks kill switches (`llm_kill_switch` & `intel_kill_switch`), ZDR or DPA no-retention,
 * cohort `intel_mode` or `feature_flags.individual_intel_mode` (`shadow | on`),
 * active `ai_personalization` consent, and `INTEL_PLANS_PER_STUDENT_PER_DAY`.
 */
export async function checkPlannerAiPermission(
  studentId: string,
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<PlannerAiPermission> {
  const [llmKilled, intelKilled, studentRows, classCtx, individualMode] = await Promise.all([
    isKillSwitchEnabled(db),
    isIntelKillSwitchEnabled(db),
    db
      .select({
        role: users.role,
        birthYear: users.birthYear,
        birthMonth: users.birthMonth,
      })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1),
    getLearnerClassContext(studentId, db),
    readIndividualIntelMode(db),
  ]);

  const student = studentRows[0];
  // Provisioned class learners: the class's mode. Learners without a class: the individual flag.
  // Self-joined class learners: both must allow, so the stricter of the two.
  const ownRules = classCtx.kind !== "provisioned";
  const classMode = classCtx.cohort?.intelMode ?? null;
  const rawMode: "off" | "shadow" | "on" =
    classCtx.kind === "provisioned"
      ? (classMode ?? "off")
      : classCtx.kind === "self_join"
        ? stricterIntelMode(classMode ?? "off", individualMode)
        : individualMode;
  const allowBetaComponents =
    classCtx.kind === "provisioned" ? Boolean(classCtx.cohort?.allowBetaComponents) : false;
  const cohortId = classCtx.cohort?.id ?? null;

  if (llmKilled || intelKilled) {
    return { allowed: false, reason: "kill_switch", intelMode: "off" };
  }

  if (!student || student.role !== "student") {
    return { allowed: false, reason: "intel_mode_off", intelMode: "off" };
  }

  if (rawMode === "off") {
    return { allowed: false, reason: "intel_mode_off", intelMode: "off" };
  }

  if (!isPlannerAiEnabled(env)) {
    return { allowed: false, reason: "runtime_disabled", intelMode: rawMode };
  }

  if (ownRules) {
    const isMinor = isMinorFromBirthMonthYear(
      { birthYear: student.birthYear, birthMonth: student.birthMonth },
      todayInKolkata(),
    );
    const policy = getLearnerAgePolicy(env.LEARNER_AGE_POLICY);
    if (isMinor && policy !== "open") {
      return { allowed: false, reason: "minor_policy", intelMode: rawMode };
    }
    // D-I3: under `open`, a learner whose own rules apply (no class, or a self-joined class) who is,
    // or may be, under AI_PERSONALIZATION_MIN_AGE never gets AI lesson planning; rules plans run.
    if (
      policy === "open" &&
      mayBeUnderAge(
        { birthYear: student.birthYear, birthMonth: student.birthMonth },
        AI_PERSONALIZATION_MIN_AGE,
        todayInKolkata(),
      )
    ) {
      return { allowed: false, reason: "under_13", intelMode: rawMode };
    }
  }

  // Learners whose own rules apply must have granted it themselves (`self_online`).
  const [consent] = await db
    .select({ id: consentRecords.id })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        eq(consentRecords.scope, "ai_personalization"),
        ...(ownRules ? [eq(consentRecords.method, "self_online")] : []),
        isNull(consentRecords.revokedAt),
      ),
    )
    .limit(1);
  if (!consent) {
    return { allowed: false, reason: "no_consent", intelMode: rawMode };
  }

  const usedToday = await countPlanCallsToday(studentId, db);
  if (usedToday >= readPlannerEnv(env).plansPerStudentPerDay) {
    return { allowed: false, reason: "daily_limit", intelMode: rawMode };
  }

  return {
    allowed: true,
    intelMode: rawMode,
    allowBetaComponents,
    cohortId,
  };
}

/**
 * Records a gated/blocked planner attempt in `llm_calls` per §A15 (`disabled` or `budget_blocked`).
 */
export async function recordBlockedPlannerCall(
  db: DbClient,
  params: {
    readonly purpose: "plan" | "plan_repair";
    readonly provider: string;
    readonly model: string;
    readonly outcome: "disabled" | "budget_blocked";
  },
): Promise<void> {
  try {
    await db.insert(llmCalls).values({
      id: `llm_${generateDomainId("decision")}`,
      purpose: params.purpose,
      provider: params.provider,
      model: params.model,
      inputTokens: 0,
      outputTokens: 0,
      costMicroInr: "0",
      latencyMs: 0,
      outcome: params.outcome,
    });
  } catch (err) {
    log.warn("ai.gateway.blocked_accounting_failed", {
      error: err instanceof Error ? err.name : "unknown",
    });
  }
}

let sameFamilyReported = false;

/** One error log per process when the writer and checker share a family (E2 = A). */
export function reportSameFamilyPair(family: string): void {
  if (sameFamilyReported) return;
  sameFamilyReported = true;
  log.error("ai.model_pair_same_family", { family });
}

/** Test hook: forget that the same-family error was logged. */
export function resetSameFamilyReportForTests(): void {
  sameFamilyReported = false;
}

/**
 * Session 11: what llm_calls keeps about a call besides tokens and cost: the provider's request id,
 * the HTTP status, its error code, reasoning and cached-input tokens, and the retry decision.
 * Metadata only: never the prompt, the output or reasoning text.
 */
export function callMetadata(
  result: GenerateResult<unknown>,
  providerName: string,
  retryDecision = "none",
): {
  requestId?: string;
  httpStatus?: number;
  errorCode?: string;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  retryDecision: string;
} {
  const remote = providerName !== "mock" && providerName !== "disabled";
  return {
    ...(result.requestId ? { requestId: result.requestId } : {}),
    ...(result.ok
      ? remote
        ? { httpStatus: 200 }
        : {}
      : result.httpStatus !== undefined
        ? { httpStatus: result.httpStatus }
        : {}),
    ...(!result.ok && result.providerErrorCode ? { errorCode: result.providerErrorCode } : {}),
    ...(result.ok && result.usage.reasoningTok !== undefined
      ? { reasoningTokens: result.usage.reasoningTok }
      : {}),
    ...(result.ok && result.usage.cachedInTok !== undefined
      ? { cachedInputTokens: result.usage.cachedInTok }
      : {}),
    retryDecision,
  };
}

export interface ModelCaller {
  readonly providerName: string;
  readonly model: string;
  generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
  /** True when the provider's moderation flags the text. False if it cannot tell. */
  isFlagged(text: string): Promise<boolean>;
  /** Full moderation result including flagged categories. */
  moderate(text: string): Promise<ModerationResult>;
  /** What this caller's calls cost so far, as settled (micro-INR); the planner stores it on the plan. */
  spentMicroInr?(): number;
}

/**
 * Wraps a provider so every call is logged as metadata only (never the prompt
 * or the output) and, for a student, counted against the daily budget.
 */
export function createModelCaller(options: {
  db: DbClient;
  /** Absent for synthetic-learner runs, which have no student to account to. */
  studentId?: string;
  sessionId?: string;
  provider?: LLMProvider;
  env?: Record<string, string | undefined>;
  /** Clock for budget accounting (tests); defaults to the real time. */
  now?: () => Date;
  /** Waits between retries (tests pass a recorder); defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}): ModelCaller {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const env = options.env ?? process.env;
  const defaultProvider = options.provider ?? getLlmProvider(env);
  const defaultModel =
    defaultProvider.name === "openai"
      ? resolveOpenAiModel(env.LLM_MODEL_TUTOR)
      : defaultProvider.name === "groq"
        ? resolveGroqModelForPurpose("tutor", env)
        : (defaultProvider.model ?? defaultProvider.name);

  let spent = 0;
  return {
    providerName: defaultProvider.name,
    model: defaultModel,
    spentMicroInr: () => spent,
    moderate(text: string): Promise<ModerationResult> {
      return defaultProvider.moderate(text);
    },
    async isFlagged(text: string): Promise<boolean> {
      const result = await defaultProvider.moderate(text);
      return result.ok && result.flagged === true;
    },
    async generate<T>(rawReq: GenerateRequest<T>): Promise<GenerateResult<T>> {
      // E2 = A: with the writer and checker from one family, every model call refuses (rules
      // mode, catalog only), with one error log per process and a console warning.
      const pair = checkModelPair(env);
      if (!pair.ok) {
        reportSameFamilyPair(pair.writerFamily);
        return {
          ok: false,
          reason: "disabled",
          message: "Writer and checker models are from the same family",
        };
      }
      const activeProvider = options.provider ?? getLlmProvider(env, undefined, rawReq.purpose);
      // E2.2: the role's settings, then the family's versioned model notes (Part C text unchanged).
      const settled = applyRoleSettings(rawReq, env);
      const noted = withModelNotes(settled.system, activeProvider.family, settled.purpose);
      const req: GenerateRequest<T> = { ...settled, system: noted.system };
      const activeModel =
        activeProvider.name === "openai"
          ? resolveOpenAiModelForPurpose(req.purpose, env)
          : activeProvider.name === "groq"
            ? resolveGroqModelForPurpose(req.purpose, env)
            : (activeProvider.model ?? activeProvider.name);
      // Session 11: after a 402 (prepaid credit used up) calls refuse like at the budget cap.
      const credit = await getProviderCreditState(
        options.db,
        env,
        options.now ? options.now() : new Date(),
      );
      if (credit.pausedUntil) {
        log.warn("ai.gateway.credit_paused", { purpose: req.purpose, until: credit.pausedUntil });
        return { ok: false, reason: "budget_credit", message: "Provider credit is used up" };
      }
      // E2.4 (H5): reserve the call's worst-case cost first; at the monthly cap every call refuses
      // (rules mode, catalog only, Solve With Me guided). Learners see nothing new (H7).
      const reserveMicroInr = worstCaseCostMicroInr(req, env);
      const reservation = await reserveModelCall(options.db, {
        purpose: req.purpose,
        provider: activeProvider.name,
        model: activeModel,
        reserveMicroInr,
        env,
        ...(options.now ? { now: options.now() } : {}),
      });
      if (!reservation.ok) {
        log.warn("ai.gateway.budget_monthly", {
          purpose: req.purpose,
          provider: activeProvider.name,
        });
        return { ok: false, reason: "budget_monthly", message: "Monthly AI budget reached" };
      }
      const started = Date.now();
      // Session 11: retry by the documented error classes (retry.ts), within a bounded wait.
      const retry = readRetrySettings(env);
      let raw = await activeProvider.generate(req);
      let attempt = 1;
      let waitedMs = 0;
      let retryDecision = "none";
      for (;;) {
        const step = nextRetryStep(raw, attempt, waitedMs, retry);
        if (step.action === "stop") {
          retryDecision =
            attempt > 1 ? `${raw.ok ? "retried_ok" : step.decision}:${attempt - 1}` : step.decision;
          break;
        }
        log.info("ai.gateway.retry", {
          purpose: req.purpose,
          httpStatus: raw.ok ? 200 : raw.httpStatus,
          attempt,
          delayMs: step.delayMs,
        });
        await sleep(step.delayMs);
        waitedMs += step.delayMs;
        attempt += 1;
        raw = await activeProvider.generate(req);
      }
      if (!raw.ok && raw.httpStatus === 402) {
        // Like the budget cap: no retry, calls pause, staff alert on /console/intel.
        log.error("ai.gateway.provider_credit_exhausted", {
          purpose: req.purpose,
          model: activeModel,
          ...(raw.requestId ? { requestId: raw.requestId } : {}),
        });
        await recordProviderCreditExhausted(options.db, options.now ? options.now() : new Date());
        raw = { ...raw, reason: "budget_credit" };
      }
      // Session 11: a reply cut off at max_tokens is a failed call whatever the provider parsed;
      // partial output never reaches a caller, and the failure counts toward repair or fallback.
      const result: GenerateResult<T> =
        raw.ok && raw.finishReason === "length"
          ? {
              ok: false,
              reason: "invalid_output",
              finishReason: "length",
              message: "Reply cut off at max_tokens (finish_reason length)",
            }
          : raw;
      if (!result.ok && result.finishReason === "length") {
        log.warn("ai.gateway.truncated", {
          purpose: req.purpose,
          role: roleForPurpose(req.purpose),
          model: activeModel,
          maxTokens: req.maxOutputTokens,
        });
      }
      const outcome = result.ok ? "ok" : result.reason;
      if (!result.ok) {
        log.warn("ai.gateway.call_failed", {
          purpose: req.purpose,
          provider: activeProvider.name,
          model: activeModel,
          reason: result.reason,
          ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
          ...(result.providerErrorCode ? { providerErrorCode: result.providerErrorCode } : {}),
          ...(result.providerErrorType ? { providerErrorType: result.providerErrorType } : {}),
          ...(result.providerErrorParam ? { providerErrorParam: result.providerErrorParam } : {}),
        });
      }
      // A timed-out or cut-off call may have been billed: keep its worst-case reservation.
      const costMicroInr = result.ok
        ? callCostMicroInr(
            result.usage.inTok,
            result.usage.outTok,
            priceForPurpose(req.purpose, env),
            result.usage.cachedInTok ?? 0,
          )
        : result.reason === "timeout" || result.finishReason === "length"
          ? reserveMicroInr // billed though unusable: a timeout may be, a cut-off reply used it all
          : 0;
      spent += costMicroInr;
      try {
        await settleModelCall(options.db, reservation, {
          inputTokens: result.ok ? result.usage.inTok : 0,
          outputTokens: result.ok ? result.usage.outTok : 0,
          costMicroInr,
          latencyMs: Date.now() - started,
          outcome,
          ...(result.finishReason ? { finishReason: result.finishReason } : {}),
          ...callMetadata(result, activeProvider.name, retryDecision),
        });
        if (options.studentId && req.purpose !== "plan_repair") {
          await options.db.insert(events).values({
            id: generateDomainId("event"),
            studentId: options.studentId,
            sessionId: options.sessionId ?? null,
            type: req.purpose === "plan" ? PLAN_CALL_EVENT : MODEL_CALL_EVENT,
            payload: { purpose: req.purpose, outcome },
          });
        }
      } catch (err) {
        log.warn("ai.gateway.accounting_failed", {
          error: err instanceof Error ? err.name : "unknown",
        });
      }
      return result;
    },
  };
}
