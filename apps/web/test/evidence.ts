import type { StepDto } from "@gaps/contracts";
import { createStudentRepo, getItemInstance, sql, type DbClient } from "@gaps/db";
import { format, type AnswerSpec, type ConceptId } from "@gaps/domain";
import { syncPracticeStatusOnAttemptTx } from "@/server/intel/pedagogy-sync";
import { replayStudentConceptsTx } from "@/server/intel/promotion";
import { extractItemViewFromStep } from "@/server/intel/runtime-helper";
import { lockLearner } from "@/server/session/learner-lock";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  processSessionAttempt,
  startLearningSession,
} from "@/server/session/engine";

/**
 * Test helper: builds a learner's beliefs from real answers through the normal write path (the
 * session engine), never by writing concept_beliefs. A belief with no evidence behind it is a state
 * the product can never reach, and the replay audit (pnpm verify) fails on it.
 */

export type ReachableStatus = "developing" | "demonstrated";

const RANK: Record<string, number> = {
  not_assessed: 0,
  needs_support: 0,
  developing: 1,
  demonstrated: 2,
  retained: 3,
};

/** The key, typed the way a learner would type it. */
export function correctAnswerText(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "rational":
      return format(spec.value, spec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return spec.value.toString();
    case "decimal": {
      const { n, d } = spec.value;
      if (n % d === 0n) return (n / d).toString();
      return String(Number(n) / Number(d));
    }
    case "comparison":
    case "choice":
      return spec.value;
    case "order":
      return spec.value.map((r) => format(r, "improper")).join(", ");
  }
}

let answerSeq = 0;
function nextClientAttemptId(): string {
  answerSeq += 1;
  const tail = (Date.now() * 1000 + answerSeq).toString(16).padStart(12, "0").slice(-12);
  return `7e57e7e7-0000-4000-8000-${tail}`;
}

/**
 * Answers items in learn sessions focused on `conceptId` (correctly, unaided, first try) until the
 * stored belief of `conceptId` reaches `target`. Starts a new session when one completes. Returns
 * the stored belief. Throws if the target is not reached within `maxItems` answers.
 */
export async function answerUntilBelief(
  db: DbClient,
  studentId: string,
  options: {
    readonly worldId: string;
    readonly conceptId: string;
    readonly target: ReachableStatus;
    readonly maxItems?: number;
  },
) {
  const repo = createStudentRepo(studentId, db);
  const maxItems = options.maxItems ?? 24;
  const reached = async () => {
    const b = await repo.getConceptBelief(options.conceptId);
    return b && (RANK[b.status] ?? 0) >= RANK[options.target]! ? b : null;
  };

  let answered = 0;
  while (answered < maxItems) {
    const started = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId: options.worldId,
        focusConceptId: options.conceptId as ConceptId,
        budgetS: 900,
      },
      db,
    );
    let step: StepDto | null = started.initialStep;
    let guard = 0;
    while (step && answered < maxItems && guard < 40) {
      guard += 1;
      const view = extractItemViewFromStep(step);
      if (!view) {
        step = (await advanceLearningSessionStep(studentId, started.session.id, db)).step;
        continue;
      }
      const instance = await getItemInstance(db, view.id);
      const res = await processSessionAttempt(
        studentId,
        started.session.id,
        {
          clientAttemptId: nextClientAttemptId(),
          itemInstanceId: view.id,
          rawAnswer: correctAnswerText(deserializeAnswerSpec(instance!.answer)),
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 4000,
        },
        db,
      );
      answered += 1;
      const belief = await reached();
      if (belief) return belief;
      if (res.sessionCompleted || !res.nextStep) break;
      step = res.nextStep;
    }
  }
  throw new Error(
    `answerUntilBelief: ${options.conceptId} did not reach ${options.target} in ${maxItems} answers`,
  );
}

/**
 * For fixtures whose items the engine cannot serve (made-up concepts): after the test has stored
 * the learner's attempts, derive the learner's beliefs and practice status from them with the same
 * projections the engine runs on every answer (belief replay, E2 practice sync). Never write
 * concept_beliefs or practice_status by hand.
 */
export async function projectStoredEvidence(
  db: DbClient,
  studentId: string,
  conceptIds: readonly string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockLearner(tx as unknown as DbClient, studentId);
    await replayStudentConceptsTx(
      tx,
      conceptIds.map((conceptId) => ({ studentId, conceptId })),
    );
    for (const conceptId of conceptIds) {
      await syncPracticeStatusOnAttemptTx(tx as unknown as DbClient, { studentId, conceptId });
    }
  });
}

/**
 * After a test deletes some of a learner's attempts (to put a seed learner back), re-derive every
 * belief and practice status the learner has from the evidence that remains.
 */
export async function rederiveFromRemainingEvidence(
  db: DbClient,
  studentId: string,
): Promise<void> {
  const rows = (await db.execute(sql`
    select concept_id from concept_beliefs where student_id = ${studentId}
    union select concept_id from attempts where student_id = ${studentId}
    union select concept_id from practice_status where student_id = ${studentId}`)) as unknown as Array<{
    concept_id: string;
  }>;
  await projectStoredEvidence(
    db,
    studentId,
    rows.map((r) => r.concept_id),
  );
}
