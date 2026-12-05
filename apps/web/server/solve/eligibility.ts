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
import { checkStudentAiPermission } from "../ai/gateway";
import { getLearnerClassContext, type LearnerClassKind } from "../classes/context";

/**
 * E4.1 (founder decision B7): who gets Solve With Me. The one place this is decided.
 *
 * | Learner                                   | Solve With Me                                  |
 * | ----------------------------------------- | ---------------------------------------------- |
 * | Provisioned class learner                 | per the class's `solve_enabled` (as today)     |
 * | Self-joined class learner                 | no (as today; class join CJ.5)                 |
 * | No class, under 13 (or may be)            | guided mode only, no typed text to a model     |
 * | No class, 13+, with `ai_free_text` consent| yes (`chat` when AI is allowed, else guided)   |
 * | No class, 13+, without that consent       | no                                             |
 *
 * `FEATURE_SOLVE_WITH_ME` and the `solve_enabled_global` flag switch it off for everyone. The AI
 * chat (restate and tutoring turns, SPEC §21) is not built yet: every learner gets guided mode
 * today, and `mode` records who may have the chat when it is.
 */

export type SolveAccess =
  | {
      readonly allowed: true;
      readonly mode: "chat" | "guided";
      readonly classKind: LearnerClassKind;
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
  message: "Solve With Me is currently disabled.",
} as const;
const CLASS_DISABLED = {
  allowed: false,
  code: "CLASS_SOLVE_DISABLED",
  message: "Solve With Me is not enabled for your class.",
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
  if (classCtx.kind === "provisioned") {
    const [cohort] = classCtx.cohort
      ? await db
          .select({ solveEnabled: cohorts.solveEnabled })
          .from(cohorts)
          .where(eq(cohorts.id, classCtx.cohort.id))
          .limit(1)
      : [];
    if (!cohort?.solveEnabled) return { ...CLASS_DISABLED, classKind: "provisioned" };
    const ai = await checkStudentAiPermission(studentId, db, env);
    return { allowed: true, mode: ai.allowed ? "chat" : "guided", classKind: "provisioned" };
  }
  if (classCtx.kind !== "none") return { ...CLASS_DISABLED, classKind: classCtx.kind };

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
  if (!consent) {
    return {
      allowed: false,
      code: "AI_CONSENT_REQUIRED",
      message: "Turn on AI help in Profile to use Solve With Me.",
      classKind: "none",
    };
  }
  const ai = await checkStudentAiPermission(studentId, db, env);
  return { allowed: true, mode: ai.allowed ? "chat" : "guided", classKind: "none" };
}
