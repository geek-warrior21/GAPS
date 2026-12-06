import { createOrUnarchiveWorld, getDb } from "@gaps/db";
import {
  answerUntilBelief,
  rederiveFromRemainingEvidence,
  type ReachableStatus,
} from "../test/evidence";

/**
 * E2E side of apps/web/test/evidence.ts: a learner's beliefs come from real answers through the
 * session engine (in the test process, against the test database), never from writing
 * concept_beliefs. A belief with no evidence behind it is a state the product can never reach, and
 * the replay audit at the end of `pnpm verify` fails on it.
 */
export async function reachBeliefs(
  studentId: string,
  courseId: string,
  conceptIds: readonly string[],
  target: ReachableStatus,
): Promise<void> {
  const db = getDb();
  const { world } = await createOrUnarchiveWorld(db, {
    id: `wld_e2e_${studentId.slice(-10).toLowerCase()}_${courseId.toLowerCase()}`,
    studentId,
    courseId,
    origin: "browsed",
    reactivatePaused: true,
  });
  for (const conceptId of conceptIds) {
    await answerUntilBelief(db, studentId, { worldId: world.id, conceptId, target });
  }
}

/** Re-derives a learner's beliefs from the evidence left after a test removed its own attempts. */
export async function rederiveBeliefs(studentId: string): Promise<void> {
  await rederiveFromRemainingEvidence(getDb(), studentId);
}
