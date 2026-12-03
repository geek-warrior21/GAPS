import { flags, type DbClient } from "@gaps/db";
import { classTeacherCohortFor } from "../classes/teacher-context";
import { SCREEN_COPY, TEACHER_COPY } from "../copy";
import { makeIntelId } from "../intel/ids";

/**
 * Escalation (R8 REQUEST_REVIEW, which the referee's `escalate` situation also yields) keeps its
 * promise (class join follow-up F3):
 *
 * - A class learner on school subjects (see classTeacherCohortFor) gets a `needs_teacher` flag for
 *   their class, at most one open per learner and concept (unique index
 *   flags_open_needs_teacher_idx), and the copy that says the teacher will hear about it.
 * - Everyone else gets no flag and copy that never mentions a teacher.
 *
 * Runs inside the attempt transaction, under the learner lock.
 */
export async function escalateLearner(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly sessionId: string;
    readonly worldId: string | null;
    readonly conceptId: string | null;
    readonly now: Date;
  },
): Promise<{ readonly message: string; readonly cohortId: string | null }> {
  const cohortId = await classTeacherCohortFor(
    params.studentId,
    { worldId: params.worldId, conceptId: params.conceptId },
    db,
  );
  if (!cohortId) return { message: SCREEN_COPY.escalateNoTeacher, cohortId: null };
  await db
    .insert(flags)
    .values({
      id: makeIntelId("flg"),
      cohortId,
      studentId: params.studentId,
      kind: "needs_teacher",
      sourceType: params.conceptId ? "concept" : "learning_session",
      sourceId: params.conceptId ?? params.sessionId,
      summary: TEACHER_COPY.needsTeacherSummary,
      status: "open",
      createdAt: params.now,
    })
    .onConflictDoNothing();
  return { message: SCREEN_COPY.escalateWithTeacher, cohortId };
}

/** Copy for an escalation screen that does not ask a teacher (R7 prerequisite route). */
export const ESCALATE_WITHOUT_TEACHER = SCREEN_COPY.escalateNoTeacher;
