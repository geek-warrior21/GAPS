import {
  and,
  asc,
  attempts,
  eq,
  inArray,
  itemInstances,
  sparksLedger,
  sql,
  templates,
  type DbClient,
} from "@gaps/db";
import {
  parseEvidenceGrade,
  wasEverDemonstrated,
  type CheckedAttempt,
  type ConceptId,
} from "@gaps/domain";

/**
 * Concepts that show "Let's refresh this" (SPEC §9, task E1.5): the concept fell. It is now
 * needs_support or developing, and the learner once held it at demonstrated or retained, either
 * in a replay of the current evidence (a demotion) or by a demonstration milestone in the Sparks
 * ledger, which is never removed (a fall after a retired item's attempts left E1).
 */
export async function refreshConceptIds(
  db: DbClient,
  studentId: string,
  beliefs: readonly { readonly conceptId: string; readonly status: string }[],
): Promise<ReadonlySet<string>> {
  const candidates = beliefs
    .filter((b) => b.status === "needs_support" || b.status === "developing")
    .map((b) => b.conceptId);
  if (candidates.length === 0) return new Set();

  const [rows, templateRows, milestoneRows] = await Promise.all([
    db
      .select({
        attemptId: attempts.id,
        studentId: attempts.studentId,
        sessionId: attempts.sessionId,
        clientAttemptId: attempts.clientAttemptId,
        itemInstanceId: attempts.itemInstanceId,
        templateId: itemInstances.templateId,
        conceptId: attempts.conceptId,
        mode: attempts.mode,
        outcome: attempts.outcome,
        misconceptionId: attempts.misconceptionId,
        assistance: attempts.assistanceLevel,
        evidenceGrade: attempts.evidenceGrade,
        contentTier: attempts.contentTier,
        tryNo: attempts.tryNo,
        isReview: attempts.isReview,
        at: attempts.createdAt,
      })
      .from(attempts)
      .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
      .where(and(eq(attempts.studentId, studentId), inArray(attempts.conceptId, candidates)))
      .orderBy(asc(attempts.createdAt), asc(attempts.id)),
    db
      .select({ conceptId: templates.conceptId, n: sql<number>`count(*)::int` })
      .from(templates)
      .where(inArray(templates.conceptId, candidates))
      .groupBy(templates.conceptId),
    db
      .selectDistinct({ conceptId: attempts.conceptId })
      .from(sparksLedger)
      .innerJoin(attempts, eq(attempts.id, sparksLedger.sourceId))
      .where(
        and(
          eq(sparksLedger.studentId, studentId),
          inArray(sparksLedger.kind, ["demonstrated", "retained"]),
          inArray(attempts.conceptId, candidates),
        ),
      ),
  ]);
  const milestones = new Set(milestoneRows.map((r) => r.conceptId));

  const templateCount = new Map(templateRows.map((t) => [t.conceptId, t.n]));
  const checked: CheckedAttempt[] = rows.map((row) => ({
    attemptId: row.attemptId,
    studentId: row.studentId,
    sessionId: row.sessionId,
    clientAttemptId: row.clientAttemptId,
    itemInstanceId: row.itemInstanceId,
    templateId: row.templateId,
    conceptId: row.conceptId as ConceptId,
    mode: row.mode as CheckedAttempt["mode"],
    outcome: row.outcome as CheckedAttempt["outcome"],
    misconceptionId: row.misconceptionId
      ? (row.misconceptionId as CheckedAttempt["misconceptionId"])
      : undefined,
    assistance: (row.assistance >= 0 && row.assistance <= 3 ? row.assistance : 0) as 0 | 1 | 2 | 3,
    tryNo: (row.tryNo === 2 ? 2 : 1) as 1 | 2,
    isReview: row.isReview,
    evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
    contentTier: (row.contentTier as CheckedAttempt["contentTier"]) ?? "T1",
    verifierVersion: "verify-1.0",
    at: row.at.toISOString(),
  }));

  const out = new Set<string>();
  for (const conceptId of candidates) {
    if (milestones.has(conceptId)) {
      out.add(conceptId);
      continue;
    }
    // Same template-count context the replays use (3 when a concept has no templates).
    const templatesForConcept = templateCount.get(conceptId) ?? 3;
    if (wasEverDemonstrated(conceptId as ConceptId, checked, { templatesForConcept })) {
      out.add(conceptId);
    }
  }
  return out;
}
