import { normalizeGradeBand, type CatalogOffer } from "@gaps/contracts";
import type { DbClient } from "@gaps/db";
import { getLearnerTopicTier, isCatalogSearchOnlyLearner } from "../explore/tier";
import { deriveStudentLevel } from "../worlds/course-graph";
import { matchTypedTopic } from "./match";

/**
 * Session 15: "Ready now" offers for a learner's typed topic (GET /api/v1/catalog/match): close
 * catalog topics and other learners' ready topics at the learner's tier. Catalog-only learners
 * (A3) see only catalog topics reviewed for under-13 use. No model call; the text is not stored.
 */
export async function catalogOffersFor(
  db: DbClient,
  studentId: string,
  text: string,
): Promise<CatalogOffer[]> {
  const band = normalizeGradeBand(await deriveStudentLevel(db, studentId));
  const matches = await matchTypedTopic(db, {
    text,
    learnerLevel: typeof band === "number" ? band : null,
    tier: await getLearnerTopicTier(studentId, db),
    reviewedOnly: await isCatalogSearchOnlyLearner(studentId, db),
  });
  return matches.map((m) => ({
    courseId: m.courseId,
    title: m.title,
    icon: m.icon,
    source: m.source,
    exact: m.exact,
  }));
}
