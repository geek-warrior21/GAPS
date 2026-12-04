import {
  type AssistanceLevel,
  type CheckedAttempt,
  type ConceptId,
  replayBeliefs,
  toPublicBelief,
  parseEvidenceGrade,
} from "@gaps/domain";
import { type PracticeAttempt, replayPracticeStatus } from "@gaps/intelligence";
import { asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { DbClient } from "./client";
import {
  attempts,
  conceptBeliefs,
  concepts as conceptsTable,
  itemInstances,
  practiceStatus,
  templates,
} from "./schema";

export interface BackfillE2Summary {
  readonly attemptsMarkedE2: number;
  readonly beliefsChanged: number;
  readonly learnersAffected: number;
}

function normalizeAssistance(raw: number): AssistanceLevel {
  if (raw <= 0) return 0;
  if (raw === 1) return 1;
  if (raw === 2) return 2;
  return 3;
}

/**
 * Re-grades unverified E1 attempts on generated or pack content (generated concepts, `dyn_%`
 * templates, or pack items not promoted to T1) to `evidence_grade='E2'`, `content_tier='T3'`,
 * replays `concept_beliefs` over explicit `E1` attempts only (invariant I13 / §A20.6 / D-I1),
 * rebuilds `practice_status` over `E2` attempts, and logs
 * `{ attemptsMarkedE2, beliefsChanged, learnersAffected }`. Idempotent: a second run changes nothing.
 */
export async function backfillGeneratedEvidenceAndReplay(
  db: DbClient,
  logger: (entry: Record<string, unknown>) => void = (entry) => {
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  },
): Promise<BackfillE2Summary> {
  const generatedConcepts = await db
    .select({ id: conceptsTable.id })
    .from(conceptsTable)
    .where(eq(conceptsTable.source, "generated"));
  const generatedConceptIds = new Set(generatedConcepts.map((c) => c.id));

  // D-I1 audit: an attempt graded E1 on generated or pack content that has not earned trust is
  // unverified evidence. Re-grade exactly those rows to E2/T3. Items that earned trust (I21:
  // computed, graduated or promoted; tier T1 is promoted) keep their E1 grade, as do attempts on a
  // practice item that the learner's class approved (E1.4; any class the learner was ever in, so
  // leaving a class never quietly regrades past work). E3 rows are never touched.
  const regraded = (await db.execute(sql`
    UPDATE attempts AS a
    SET evidence_grade = 'E2', content_tier = 'T3'
    FROM item_instances AS ii
    LEFT JOIN pack_items AS pi ON pi.id = ii.pack_item_id
    WHERE ii.id = a.item_instance_id
      AND a.evidence_grade = 'E1'
      AND COALESCE(pi.tier, '') <> 'T1'
      AND COALESCE(pi.trust_status, '') NOT IN ('computed', 'graduated', 'promoted')
      AND NOT (
        pi.trust_status = 'practice'
        AND EXISTS (
          SELECT 1 FROM class_item_approvals AS cia
          WHERE cia.pack_item_id = pi.id
            AND (
              cia.cohort_id IN (
                SELECT m.cohort_id FROM class_memberships AS m WHERE m.student_id = a.student_id
              )
              OR cia.cohort_id = (SELECT u.cohort_id FROM users AS u WHERE u.id = a.student_id)
            )
        )
      )
      AND (
        ii.source = 'pack'
        OR ii.pack_item_id IS NOT NULL
        OR ii.template_id LIKE 'dyn_%'
        OR EXISTS (
          SELECT 1 FROM concepts AS c WHERE c.id = a.concept_id AND c.source = 'generated'
        )
      )
    RETURNING a.id, a.student_id
  `)) as unknown as Array<{ id: string; student_id: string }>;
  const attemptsMarkedE2 = regraded.length;

  // Reconcile concept_beliefs and practice_status for any student who has E2/E3 attempts
  // (plus any stored beliefs pointing to generated concepts from before migration).
  const candidateRows = await db
    .select({ studentId: attempts.studentId })
    .from(attempts)
    .where(ne(attempts.evidenceGrade, "E1"));

  const generatedBeliefRows =
    generatedConceptIds.size > 0
      ? await db
          .select({ studentId: conceptBeliefs.studentId })
          .from(conceptBeliefs)
          .where(inArray(conceptBeliefs.conceptId, [...generatedConceptIds]))
      : [];

  const candidateStudents = new Set<string>([
    ...candidateRows.map((r) => r.studentId),
    ...generatedBeliefRows.map((r) => r.studentId),
  ]);

  if (candidateStudents.size === 0) {
    const summary: BackfillE2Summary = {
      attemptsMarkedE2,
      beliefsChanged: 0,
      learnersAffected: 0,
    };
    logger({ event: "intel.i4_e2_backfill", ...summary });
    return summary;
  }

  const dbTemplates = await db
    .select({ conceptId: templates.conceptId, id: templates.id })
    .from(templates);
  const templateCountByConcept = new Map<string, number>();
  for (const t of dbTemplates) {
    templateCountByConcept.set(t.conceptId, (templateCountByConcept.get(t.conceptId) ?? 0) + 1);
  }

  let beliefsChanged = 0;
  const learnersAffected = new Set<string>();

  for (const studentId of candidateStudents) {
    const storedAttempts = await db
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
      .where(eq(attempts.studentId, studentId))
      .orderBy(asc(attempts.createdAt), asc(attempts.id));

    const checked: CheckedAttempt[] = storedAttempts.map((row) => ({
      attemptId: row.attemptId,
      studentId: row.studentId,
      sessionId: row.sessionId,
      clientAttemptId: row.clientAttemptId,
      itemInstanceId: row.itemInstanceId,
      templateId: row.templateId,
      conceptId: row.conceptId as ConceptId,
      mode: row.mode as CheckedAttempt["mode"],
      outcome: row.outcome as CheckedAttempt["outcome"],
      misconceptionId: (row.misconceptionId as CheckedAttempt["misconceptionId"]) ?? undefined,
      assistance: normalizeAssistance(row.assistance),
      tryNo: (row.tryNo === 2 ? 2 : 1) as 1 | 2,
      isReview: row.isReview,
      evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
      contentTier: (row.contentTier as CheckedAttempt["contentTier"]) ?? "T1",
      verifierVersion: "verify-1.0",
      at: row.at.toISOString(),
    }));

    const existingBeliefs = await db
      .select()
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, studentId));

    const conceptsToCheck = new Set<string>([
      ...existingBeliefs.map((b) => b.conceptId),
      ...checked.filter((a) => a.evidenceGrade === "E1").map((a) => a.conceptId),
    ]);
    const existingByConcept = new Map(existingBeliefs.map((b) => [b.conceptId, b]));

    for (const conceptId of conceptsToCheck) {
      const templatesForConcept = templateCountByConcept.get(conceptId) ?? 3;
      const replayed = replayBeliefs(conceptId as ConceptId, checked, { templatesForConcept });
      const pub = toPublicBelief(replayed);
      const prev = existingByConcept.get(conceptId);

      const indAttempts = replayed.history.filter((a) => a.assistance === 0);
      const independentN = indAttempts.length;
      const independentCorrectN = indAttempts.filter((a) => a.outcome === "correct").length;
      const lastAttemptAt = replayed.history.at(-1)?.at ?? null;
      const estimateStr = pub.estimate !== null ? pub.estimate.toFixed(4) : null;

      const prevDemo = prev?.demonstratedAt?.toISOString() ?? null;
      const prevRet = prev?.retainedAt?.toISOString() ?? null;
      const prevFirstSupport = prev?.firstNeedsSupportAt?.toISOString() ?? null;
      const nextDemo = pub.demonstratedAt ?? null;
      const nextRet = pub.retainedAt ?? null;
      const nextFirstSupport = pub.firstNeedsSupportAt ?? null;

      const changed = prev
        ? prev.status !== pub.status ||
          prev.independentN !== independentN ||
          prev.independentCorrectN !== independentCorrectN ||
          prev.reliability !== pub.reliability ||
          prevDemo !== nextDemo ||
          prevRet !== nextRet ||
          prevFirstSupport !== nextFirstSupport
        : pub.status !== "not_assessed" || independentN > 0;

      if (changed) {
        beliefsChanged += 1;
        learnersAffected.add(studentId);
        await db
          .insert(conceptBeliefs)
          .values({
            studentId,
            conceptId,
            status: pub.status,
            estimate: estimateStr,
            reliability: pub.reliability,
            independentN,
            independentCorrectN,
            demonstratedAt: pub.demonstratedAt ? new Date(pub.demonstratedAt) : null,
            retainedAt: pub.retainedAt ? new Date(pub.retainedAt) : null,
            firstNeedsSupportAt: pub.firstNeedsSupportAt ? new Date(pub.firstNeedsSupportAt) : null,
            lastEvidenceAt: lastAttemptAt ? new Date(lastAttemptAt) : null,
            activeMisconceptionIds: [...pub.activeMisconceptionIds],
            policyVersion: pub.policyVersion,
            version: pub.version,
          })
          .onConflictDoUpdate({
            target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
            set: {
              status: pub.status,
              estimate: estimateStr,
              reliability: pub.reliability,
              independentN,
              independentCorrectN,
              demonstratedAt: pub.demonstratedAt ? new Date(pub.demonstratedAt) : null,
              retainedAt: pub.retainedAt ? new Date(pub.retainedAt) : null,
              firstNeedsSupportAt: pub.firstNeedsSupportAt
                ? new Date(pub.firstNeedsSupportAt)
                : null,
              lastEvidenceAt: lastAttemptAt ? new Date(lastAttemptAt) : null,
              activeMisconceptionIds: [...pub.activeMisconceptionIds],
              policyVersion: pub.policyVersion,
              version: pub.version,
            },
          });
      }
    }

    // Rebuild practice_status over E2 attempts
    const e2Attempts: PracticeAttempt[] = checked
      .filter((a) => a.evidenceGrade === "E2")
      .map((a) => ({
        attemptId: a.attemptId,
        conceptId: a.conceptId,
        itemInstanceId: a.itemInstanceId,
        outcome: a.outcome,
        assistance: a.assistance,
        evidenceGrade: "E2",
        at: a.at,
      }));
    const e2Concepts = new Set(e2Attempts.map((a) => a.conceptId));
    for (const conceptId of e2Concepts) {
      const nextPractice = replayPracticeStatus(conceptId, e2Attempts, {
        distinctItemsInPack: 3,
      });
      if (nextPractice.status !== "unexplored" || nextPractice.version > 0) {
        await db
          .insert(practiceStatus)
          .values({
            studentId,
            conceptId,
            status: nextPractice.status,
            version: nextPractice.version,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [practiceStatus.studentId, practiceStatus.conceptId],
            set: {
              status: nextPractice.status,
              version: nextPractice.version,
              updatedAt: new Date(),
            },
          });
      }
    }
  }

  const summary: BackfillE2Summary = {
    attemptsMarkedE2,
    beliefsChanged,
    learnersAffected: learnersAffected.size,
  };
  logger({ event: "intel.i4_e2_backfill", ...summary });
  return summary;
}
