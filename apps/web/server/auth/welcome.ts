import {
  formatAiConsentRef,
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
  isNull,
  learningSessions,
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
import { isLessonAvailable } from "../lesson/service";
import { areDraftsServable, isOpenTopicStudentEntryEnabled } from "../runtime-policy";
import { getLearnerAgePolicy } from "./age-policy";
import { cryptoRng } from "./learner";
import { AuthError } from "./service";

export interface StudentAiAndOnboardingStatus {
  readonly learnerLevel: LearnerLevel | null;
  readonly onboardedAt: string | null;
  readonly cohortGrade: number | null;
  readonly isMinor: boolean;
  readonly ai: {
    readonly allowed: boolean;
    readonly denialReason: AiDenialReason | null;
    readonly canOptIn: boolean;
    readonly consentMethod: "school_paper" | "school_digital" | "self_online" | null;
    readonly dailyCallsLimit: number;
    readonly agePolicy: SignupAgePolicy;
    readonly openTopicAvailable: boolean;
    readonly openTopicEntryEnabled: boolean;
    readonly solveEnabled: boolean;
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

export async function getStudentOnboardingAndAiStatus(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<StudentAiAndOnboardingStatus> {
  const repo = createStudentRepo(studentId, db);
  const state = await repo.getStudentState();
  const [user] = await db
    .select({
      cohortId: users.cohortId,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  const cohort = user?.cohortId
    ? (
        await db
          .select({ grade: cohorts.grade, solveEnabled: cohorts.solveEnabled })
          .from(cohorts)
          .where(eq(cohorts.id, user.cohortId))
          .limit(1)
      )[0]
    : undefined;

  const [aiConsent] = await db
    .select({ method: consentRecords.method })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        eq(consentRecords.scope, "ai_free_text"),
        isNull(consentRecords.revokedAt),
      ),
    )
    .limit(1);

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
  const isMinor = user?.cohortId
    ? true
    : isMinorFromBirthMonthYear(
        { birthYear: user?.birthYear ?? null, birthMonth: user?.birthMonth ?? null },
        todayInKolkata(),
      );

  const permission = await checkStudentAiPermission(studentId, db, env);
  const openTopicEntry = isOpenTopicStudentEntryEnabled(env) && areDraftsServable(env);
  const canOptIn =
    !user?.cohortId &&
    runtimeEnabled &&
    !killSwitchOn &&
    individualEnabled &&
    (!isMinor || agePolicy === "open");

  return {
    learnerLevel: (state?.learnerLevel as LearnerLevel | null) ?? null,
    onboardedAt: state?.onboardedAt ? state.onboardedAt.toISOString() : null,
    cohortGrade: cohort?.grade ?? null,
    isMinor,
    ai: {
      allowed: permission.allowed,
      denialReason: permission.allowed ? null : permission.reason,
      canOptIn,
      consentMethod:
        (aiConsent?.method as "school_paper" | "school_digital" | "self_online" | undefined) ??
        null,
      dailyCallsLimit: readAiEnv(env).dailyCallsPerStudent,
      agePolicy,
      openTopicAvailable: openTopicEntry && permission.allowed,
      openTopicEntryEnabled: openTopicEntry,
      solveEnabled: Boolean(user?.cohortId && cohort?.solveEnabled && solveGlobalOn),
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
      cohortId: users.cohortId,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (!student || student.role !== "student") {
    throw new AuthError("Student account not found.", 404, "NOT_FOUND");
  }
  if (student.cohortId !== null) {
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

    await db.transaction(async (tx) => {
      const [existing] = await tx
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
      if (existing) return;

      // Supersede any stale non-self_online active row so the unique active-scope index holds.
      await tx
        .update(consentRecords)
        .set({ revokedAt: now, revokedBy: studentId })
        .where(
          and(
            eq(consentRecords.studentId, studentId),
            eq(consentRecords.scope, "ai_free_text"),
            isNull(consentRecords.revokedAt),
          ),
        );

      await tx.insert(consentRecords).values({
        id: `con_${makeUlid(now.getTime(), cryptoRng)}`,
        studentId,
        scope: "ai_free_text",
        method: "self_online",
        evidenceRef: formatAiConsentRef(policy),
        recordedBy: studentId,
        grantedAt: now,
      });
    });
  } else {
    await db
      .update(consentRecords)
      .set({ revokedAt: now, revokedBy: studentId })
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          eq(consentRecords.scope, "ai_free_text"),
          isNull(consentRecords.revokedAt),
        ),
      );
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
    await Promise.race([
      waitForCourse(latestWorld.course.id),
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

export async function markStudentOnboardedForLesson(
  studentId: string,
  lessonId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<boolean> {
  if (lessonId.startsWith("open-")) {
    const sessionId = lessonId.slice("open-".length);
    const [session] = await db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.studentId, studentId)))
      .limit(1);
    if (!session) return false;
  } else if (!isLessonAvailable(lessonId)) {
    return false;
  }

  const repo = createStudentRepo(studentId, db);
  await repo.ensureStudentState();
  await repo.updateStudentState({ onboardedAt: now });
  return true;
}
