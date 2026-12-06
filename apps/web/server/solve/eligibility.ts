import { SERVER_ERRORS } from "../server-errors";
import { CATALOG_ONLY_UNDER_AGE, mayBeUnderAge, todayInKolkata } from "@gaps/contracts";
import {
  and,
  cohorts,
  consentRecords,
  eq,
  featureFlags,
  isNull,
  users,
  type DbClient,
} from "@gaps/db";
import { checkStudentAiPermission, type AiPermission } from "../ai/gateway";
import { isModelOffReason } from "./chat";
import { getLearnerClassContext, type LearnerClassKind } from "../classes/context";

/**
 * E4.1 / E4.2 (founder decision B7; Session 3 answers): who gets Solve With Me. The one place this
 * is decided.
 *
 * | Learner                                         | Solve With Me                                |
 * | ----------------------------------------------- | -------------------------------------------- |
 * | Class learner (provisioned or self-joined),     | the AI chat (`chat`) when every AI gate      |
 * | class Solve on, `ai_free_text` consent on record| allows it, else guided mode                  |
 * | (organiser-recorded or their own)               |                                              |
 * | Class learner, class Solve on, no that consent  | guided mode only (acceptance scenario S8)    |
 * | Class learner, class Solve off                  | no                                           |
 * | No class, under 13 (or may be)                  | guided mode only, no typed text to a model   |
 * | No class, 13+, with `ai_free_text` consent      | the AI chat when every AI gate allows, else  |
 * |                                                 | guided mode                                  |
 * | No class, 13+, without that consent             | no                                           |
 *
 * Under-13s in a class follow the class rules (as decided for E3). `FEATURE_SOLVE_WITH_ME` and the
 * `solve_enabled_global` flag switch it off for everyone. `chat` is only where the chat may
 * start: every model call still goes through the gateway, and any refusal there drops the thread
 * to guided mode.
 */

export type SolveAccess =
  | {
      readonly allowed: true;
      readonly mode: "chat" | "guided";
      readonly classKind: LearnerClassKind;
      /** Guided only because the model is off (disabled, kill switch, budget cap). */
      readonly modelOff?: boolean;
    }
  | {
      readonly allowed: false;
      readonly code: "FEATURE_DISABLED" | "CLASS_SOLVE_DISABLED" | "AI_CONSENT_REQUIRED";
      readonly message: string;
      readonly classKind: LearnerClassKind | null;
    };

function isFlagOn(value: unknown): boolean {
  if (value === false) return false;
  return !(
    typeof value === "object" &&
    value !== null &&
    (value as { enabled?: unknown }).enabled === false
  );
}

/** FEATURE_SOLVE_WITH_ME and the solve_enabled_global flag (both default on). */
export async function isSolveGloballyEnabled(
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const envFlag = env.FEATURE_SOLVE_WITH_ME?.trim().toLowerCase();
  if (envFlag === "false" || envFlag === "0") return false;
  const [globalFlag] = await db
    .select({ value: featureFlags.value })
    .from(featureFlags)
    .where(eq(featureFlags.key, "solve_enabled_global"))
    .limit(1);
  return !globalFlag || isFlagOn(globalFlag.value);
}

const DISABLED = {
  allowed: false,
  code: "FEATURE_DISABLED",
  message: SERVER_ERRORS.solveDisabled,
} as const;
const CLASS_DISABLED = {
  allowed: false,
  code: "CLASS_SOLVE_DISABLED",
  message: SERVER_ERRORS.solveClassDisabled,
} as const;

export async function getSolveWithMeAccess(
  studentId: string,
  db: DbClient,
  env: Record<string, string | undefined> = process.env,
): Promise<SolveAccess> {
  if (!(await isSolveGloballyEnabled(db, env))) return { ...DISABLED, classKind: null };

  const [student] = await db
    .select({ role: users.role, birthYear: users.birthYear, birthMonth: users.birthMonth })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  if (!student || student.role !== "student") return { ...CLASS_DISABLED, classKind: null };

  const classCtx = await getLearnerClassContext(studentId, db);
  if (classCtx.kind !== "none") {
    const [cohort] = classCtx.cohort
      ? await db
          .select({ solveEnabled: cohorts.solveEnabled })
          .from(cohorts)
          .where(eq(cohorts.id, classCtx.cohort.id))
          .limit(1)
      : [];
    if (!cohort?.solveEnabled) return { ...CLASS_DISABLED, classKind: classCtx.kind };
    // Session 3 answer 2: the chat needs an ai_free_text consent on record (any method); without
    // it a class learner keeps guided mode (S8: guided mode, zero model calls).
    if (!(await hasAiFreeTextConsent(db, studentId))) {
      return { allowed: true, mode: "guided", classKind: classCtx.kind };
    }
    const ai = await checkStudentAiPermission(studentId, db, env);
    return withAi(ai, classCtx.kind);
  }

  // No class: under-13s (or may be) get guided mode only; nothing they type reaches a model.
  if (
    mayBeUnderAge(
      { birthYear: student.birthYear, birthMonth: student.birthMonth },
      CATALOG_ONLY_UNDER_AGE,
      todayInKolkata(),
    )
  ) {
    return { allowed: true, mode: "guided", classKind: "none" };
  }
  if (!(await hasAiFreeTextConsent(db, studentId))) {
    return {
      allowed: false,
      code: "AI_CONSENT_REQUIRED",
      message: SERVER_ERRORS.solveNeedsAiConsent,
      classKind: "none",
    };
  }
  const ai = await checkStudentAiPermission(studentId, db, env);
  return withAi(ai, "none");
}

function withAi(ai: AiPermission, classKind: LearnerClassKind): SolveAccess {
  if (ai.allowed) return { allowed: true, mode: "chat", classKind };
  return { allowed: true, mode: "guided", classKind, modelOff: isModelOffReason(ai.reason) };
}

async function hasAiFreeTextConsent(db: DbClient, studentId: string): Promise<boolean> {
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
  return Boolean(consent);
}
