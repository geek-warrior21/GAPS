import {
  AI_PERSONALIZATION_MIN_AGE,
  formatAiNoticeV2ConsentRef,
  formatAiNoticeV2NoPlanningConsentRef,
  mayBeUnderAge,
  isMinorFromBirthMonthYear,
  todayInKolkata,
  type LearnerLevel,
  type SignupAgePolicy,
} from "@gaps/contracts";
import { isAiRuntimeEnabled, readAiEnv } from "@gaps/ai";
import {
  and,
  cohorts,
  consentRecords,
  createStudentRepo,
  eq,
  featureFlags,
  getDb,
  getStudentWorld,
  inArray,
  isNull,
  users,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import {
  checkStudentAiPermission,
  isIndividualAiEnabled,
  isKillSwitchEnabled,
  type AiDenialReason,
} from "../ai/gateway";
import { isCatalogOnlyAge } from "../explore/tier";
import { getLearnerAgePolicy } from "./age-policy";
import { cryptoRng } from "./learner";
import { AuthError } from "./service";
import { getLearnerClassContext } from "../classes/context";
import { resolveLearnerSchool } from "../classes/school";

export interface StudentAiAndOnboardingStatus {
  readonly learnerLevel: LearnerLevel | null;
  readonly onboardedAt: string | null;
  readonly cohortGrade: number | null;
  readonly isMinor: boolean;
  readonly ai: {
    readonly allowed: boolean;
    readonly denialReason: AiDenialReason | null;
    readonly canOptIn: boolean;
    /** E3 follow-up: true for learners without a class who are, or may be, under 13. */
    readonly aiOptInHidden: boolean;
    readonly catalogSearchOnly: boolean;
    readonly consentMethod: "school_paper" | "school_digital" | "self_online" | null;
    readonly dailyCallsLimit: number;
    readonly agePolicy: SignupAgePolicy;
    readonly solveEnabled: boolean;
    readonly personalizationAllowed: boolean;
    /** D-I3: false for learners who are, or may be, under AI_PERSONALIZATION_MIN_AGE. */
    readonly personalizationEligible: boolean;
    readonly noticeVersionAccepted: "v1" | "v2" | null;
    readonly aiNoticeUpgradePending: boolean;
  };
}

function isSolveFlagEnabled(value: unknown): boolean {
  if (value === false) return false;
  if (
    typeof value === "object" &&
    value !== null &&
    (value as { enabled?: unknown }).enabled === false
  ) {
    return false;
  }
  return true;
}

/**
 * D-I3: may this learner (without a class) be offered ai_personalization? Under `open`, not when
 * they are, or may be, under AI_PERSONALIZATION_MIN_AGE; under any other policy, adults only.
 */
export function isPersonalizationEligibleAge(
  birth: { birthYear: number | null; birthMonth: number | null },
  policy: "open" | "adult_only",
  today = todayInKolkata(),
): boolean {
  if (policy === "open") return !mayBeUnderAge(birth, AI_PERSONALIZATION_MIN_AGE, today);
  return !isMinorFromBirthMonthYear(birth, today);
}

export async function getStudentOnboardingAndAiStatus(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<StudentAiAndOnboardingStatus> {
  const repo = createStudentRepo(studentId, db);
  const state = await repo.getStudentState();
  const [user] = await db
    .select({
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
      settings: users.settings,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  const { cohortId } = await resolveLearnerSchool(studentId, db);
  const cohort = cohortId
    ? (
        await db
          .select({ grade: cohorts.grade, solveEnabled: cohorts.solveEnabled })
          .from(cohorts)
          .where(eq(cohorts.id, cohortId))
          .limit(1)
      )[0]
    : undefined;
  // Class join amendment: provisioned class accounts have school-managed consent; learners
  // without a class and self-joined learners manage their own AI consent (their own rules apply).
  const classCtx = await getLearnerClassContext(studentId, db);
  const schoolManaged = classCtx.kind === "provisioned";

  const activeAiRows = await db
    .select({
      scope: consentRecords.scope,
      method: consentRecords.method,
      evidenceRef: consentRecords.evidenceRef,
    })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        inArray(consentRecords.scope, ["ai_free_text", "ai_personalization"]),
        isNull(consentRecords.revokedAt),
      ),
    );
  const aiConsent = activeAiRows.find((r) => r.scope === "ai_free_text");
  const aiPersonalizationConsent = activeAiRows.find((r) => r.scope === "ai_personalization");

  const [solveGlobal] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "solve_enabled_global"))
    .limit(1);

  const envSolveRaw = env.FEATURE_SOLVE_WITH_ME?.trim().toLowerCase();
  const solveGlobalOn =
    envSolveRaw !== "false" &&
    envSolveRaw !== "0" &&
    (!solveGlobal || isSolveFlagEnabled(solveGlobal.value));

  const runtimeEnabled = isAiRuntimeEnabled(env);
  const killSwitchOn = await isKillSwitchEnabled(db);
  const individualEnabled = await isIndividualAiEnabled(db);
  const agePolicy = getLearnerAgePolicy(env.LEARNER_AGE_POLICY);
  const isMinor = schoolManaged
    ? true
    : isMinorFromBirthMonthYear(
        { birthYear: user?.birthYear ?? null, birthMonth: user?.birthMonth ?? null },
        todayInKolkata(),
      );

  const permission = await checkStudentAiPermission(studentId, db, env);
  // A3 (E3.3): own-rules learners who are, or may be, under 13 never get a model call (the gateway
  // refuses `under_13`); their topic box searches the catalog.
  // E3.4: a class set to catalog_only searches the catalog too.
  const underAgeWithoutClass =
    classCtx.kind === "none" &&
    isCatalogOnlyAge({
      birthYear: user?.birthYear ?? null,
      birthMonth: user?.birthMonth ?? null,
    });
  const catalogSearchOnly = Boolean(classCtx.cohort?.catalogOnly) || underAgeWithoutClass;
  // E3 follow-up (founder): learners without a class who are, or may be, under 13 never see the
  // AI-help opt-in, in /welcome or in Profile.
  const aiOptInHidden = underAgeWithoutClass;
  const canOptIn =
    !schoolManaged &&
    !aiOptInHidden &&
    runtimeEnabled &&
    !killSwitchOn &&
    individualEnabled &&
    (!isMinor || agePolicy === "open");

  // D-I3: learners who are, or may be, under AI_PERSONALIZATION_MIN_AGE never get
  // ai_personalization; under any other policy the existing minor rule applies.
  const personalizationEligible =
    !schoolManaged &&
    canOptIn &&
    isPersonalizationEligibleAge(
      { birthYear: user?.birthYear ?? null, birthMonth: user?.birthMonth ?? null },
      agePolicy,
    );

  const noticeVersionAccepted: "v1" | "v2" | null = aiConsent
    ? aiConsent.evidenceRef.startsWith("ai-notice-v2") && Boolean(aiPersonalizationConsent)
      ? "v2"
      : "v1"
    : null;
  const userSettings =
    user?.settings && typeof user.settings === "object" && !Array.isArray(user.settings)
      ? (user.settings as Record<string, unknown>)
      : {};
  const dismissedV2 = userSettings.aiNoticeV2Dismissed === true;
  const aiNoticeUpgradePending =
    !schoolManaged &&
    canOptIn &&
    personalizationEligible &&
    aiConsent?.method === "self_online" &&
    noticeVersionAccepted === "v1" &&
    !dismissedV2;

  return {
    learnerLevel: (state?.learnerLevel as LearnerLevel | null) ?? null,
    onboardedAt: state?.onboardedAt ? state.onboardedAt.toISOString() : null,
    cohortGrade: cohort?.grade ?? null,
    isMinor,
    ai: {
      allowed: permission.allowed,
      denialReason: permission.allowed ? null : permission.reason,
      canOptIn,
      catalogSearchOnly,
      aiOptInHidden,
      consentMethod:
        (aiConsent?.method as "school_paper" | "school_digital" | "self_online" | undefined) ??
        null,
      dailyCallsLimit: readAiEnv(env).dailyCallsPerStudent,
      agePolicy,
      solveEnabled: Boolean(schoolManaged && cohort?.solveEnabled && solveGlobalOn),
      personalizationAllowed:
        personalizationEligible && permission.allowed && Boolean(aiPersonalizationConsent),
      personalizationEligible,
      noticeVersionAccepted,
      aiNoticeUpgradePending,
    },
  };
}

export async function setSelfLearnerAiConsent(
  studentId: string,
  enabled: boolean,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<StudentAiAndOnboardingStatus> {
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
    throw new AuthError("Student account not found.", 404, "NOT_FOUND");
  }
  if ((await getLearnerClassContext(studentId, db)).kind === "provisioned") {
    throw new AuthError(
      "AI help for class accounts is managed by your school.",
      403,
      "CLASS_MANAGED_CONSENT",
    );
  }

  if (enabled) {
    const policy = getLearnerAgePolicy(env.LEARNER_AGE_POLICY);
    const isMinor = isMinorFromBirthMonthYear(
      { birthYear: student.birthYear, birthMonth: student.birthMonth },
      todayInKolkata(now),
    );
    if (isMinor && policy !== "open") {
      throw new AuthError(
        "Learners under 18 need a parent or guardian for AI features under this policy.",
        403,
        "PARENT_CONSENT_REQUIRED",
      );
    }
    if (
      !isAiRuntimeEnabled(env) ||
      (await isKillSwitchEnabled(db)) ||
      !(await isIndividualAiEnabled(db))
    ) {
      throw new AuthError("AI help isn't available right now.", 403, "AI_NOT_AVAILABLE");
    }

    const [existingUser] = await db
      .select({ settings: users.settings })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1);
    const prevSettings =
      existingUser?.settings &&
      typeof existingUser.settings === "object" &&
      !Array.isArray(existingUser.settings)
        ? (existingUser.settings as Record<string, unknown>)
        : {};
    // D-I3: an under-13 (or possibly under-13) learner's "Yes" records only ai_free_text.
    const eligible = isPersonalizationEligibleAge(
      { birthYear: student.birthYear, birthMonth: student.birthMonth },
      policy,
      todayInKolkata(now),
    );
    const v2EvidenceRef = eligible
      ? formatAiNoticeV2ConsentRef(policy)
      : formatAiNoticeV2NoPlanningConsentRef(policy);
    const scopes = eligible
      ? (["ai_free_text", "ai_personalization"] as const)
      : (["ai_free_text"] as const);

    await db.transaction(async (tx) => {
      if (!eligible) {
        // The Profile toggle never grants planning to them; drop any stale grant.
        await tx
          .update(consentRecords)
          .set({ revokedAt: now, revokedBy: studentId })
          .where(
            and(
              eq(consentRecords.studentId, studentId),
              eq(consentRecords.scope, "ai_personalization"),
              isNull(consentRecords.revokedAt),
            ),
          );
      }
      for (const scope of scopes) {
        const [existing] = await tx
          .select({
            id: consentRecords.id,
            method: consentRecords.method,
            evidenceRef: consentRecords.evidenceRef,
          })
          .from(consentRecords)
          .where(
            and(
              eq(consentRecords.studentId, studentId),
              eq(consentRecords.scope, scope),
              isNull(consentRecords.revokedAt),
            ),
          )
          .limit(1);

        if (
          existing &&
          existing.method === "self_online" &&
          existing.evidenceRef === v2EvidenceRef
        ) {
          continue;
        }

        if (existing) {
          await tx
            .update(consentRecords)
            .set({ revokedAt: now, revokedBy: studentId })
            .where(eq(consentRecords.id, existing.id));
        }

        await tx.insert(consentRecords).values({
          id: `con_${makeUlid(now.getTime(), cryptoRng)}`,
          studentId,
          scope,
          method: "self_online",
          evidenceRef: v2EvidenceRef,
          recordedBy: studentId,
          grantedAt: now,
        });
      }

      if (prevSettings.aiNoticeV2Dismissed) {
        const nextSettings = { ...prevSettings };
        delete nextSettings.aiNoticeV2Dismissed;
        await tx.update(users).set({ settings: nextSettings }).where(eq(users.id, studentId));
      }
    });
  } else {
    await db
      .update(consentRecords)
      .set({ revokedAt: now, revokedBy: studentId })
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          inArray(consentRecords.scope, ["ai_free_text", "ai_personalization"]),
          isNull(consentRecords.revokedAt),
        ),
      );
  }

  return getStudentOnboardingAndAiStatus(studentId, db, env);
}

/**
 * Dismisses the one-time ai-notice-v2 upgrade banner on Home for a learner who accepted v1
 * without granting `ai_personalization`.
 */
export async function dismissSelfLearnerAiNoticeV2(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<StudentAiAndOnboardingStatus> {
  const [student] = await db
    .select({ role: users.role, settings: users.settings })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (!student || student.role !== "student") {
    throw new AuthError("Student account not found.", 404, "NOT_FOUND");
  }
  if ((await getLearnerClassContext(studentId, db)).kind !== "provisioned") {
    const prevSettings =
      student.settings && typeof student.settings === "object" && !Array.isArray(student.settings)
        ? (student.settings as Record<string, unknown>)
        : {};
    await db
      .update(users)
      .set({ settings: { ...prevSettings, aiNoticeV2Dismissed: true } })
      .where(eq(users.id, studentId));
  }

  return getStudentOnboardingAndAiStatus(studentId, db, env);
}

export const WELCOME_COURSE_WAIT_MS = 10_000;

export async function resolveWelcomeWorldRedirect(
  studentId: string,
  worldId: string,
  waitForCourse: (courseId: string) => Promise<void>,
  db: DbClient = getDb(),
  waitMs: number = WELCOME_COURSE_WAIT_MS,
): Promise<{ readonly worldId: string; readonly redirectTo: string } | null> {
  const world = await getStudentWorld(db, studentId, worldId);
  if (!world) {
    return null;
  }
  const repo = createStudentRepo(studentId, db);
  await repo.ensureStudentState();
  await repo.updateStudentState({ onboardedAt: new Date() });
  let latestWorld = world;
  if (latestWorld.course.status === "preparing" && waitMs > 0) {
    // Bounded wait (I7 rev 2 Part 0.10): never an error and never a hang. A failed or slow
    // generation falls through to the world page, which shows the "preparing" state.
    await Promise.race([
      waitForCourse(latestWorld.course.id).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
    ]);
    latestWorld = (await getStudentWorld(db, studentId, worldId)) ?? world;
  }
  const redirectTo =
    latestWorld.course.status === "ready"
      ? `/session?worldId=${encodeURIComponent(latestWorld.world.id)}&mode=learn`
      : `/worlds/${encodeURIComponent(latestWorld.world.id)}`;
  return {
    worldId: latestWorld.world.id,
    redirectTo,
  };
}
