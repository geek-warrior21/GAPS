import type { PackReviewAction } from "@gaps/contracts";
import {
  and,
  asc,
  attempts,
  auditLog,
  conceptBeliefs,
  concepts as conceptsTable,
  contentPacks,
  createStudentRepo,
  eq,
  inArray,
  itemInstances,
  packItems,
  sql,
  templates,
  type DbClient,
  reviewSchedule,
  loadLiveSessionIds,
  withoutLivePendingTries,
} from "@gaps/db";
import {
  buildComebackCard,
  type CheckedAttempt,
  type ConceptId,
  type MisconceptionId,
  replayTransitions,
  toPublicBelief,
  parseEvidenceGrade,
} from "@gaps/domain";
import { renderComebackMessage } from "../comeback";
import { makeIntelId } from "./ids";
import { enqueueJob, type JobRow } from "./jobs";
import { syncPracticeStatusOnAttemptTx } from "./pedagogy-sync";
import { changePackItemTrust } from "./trust-store";
import { bumpLearnerStateVersion } from "../session/learner-lock";
import { awardSpecSparks } from "../session/sparks";

/** A transaction handle from `db.transaction`. */
export type TxClient = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

export class PackReviewError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "PACK_REVIEW_ERROR") {
    super(message);
    this.name = "PackReviewError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ReviewPackResult {
  readonly packId: string;
  readonly action: PackReviewAction;
  readonly affectedItemIds: readonly string[];
  readonly tier: string;
  readonly reviewStatus: string;
  readonly regradeJobId: string | null;
}

/**
 * Staff Educator review for content packs / pack items (§A5, §A19):
 * - promote: marks selected items (or entire pack) T1 + reviewedBy/reviewedAt and enqueues `regrade`.
 * - quarantine: stops serving immediately while preserving historical E2 attempts as-is.
 * - retire: permanently retires pack or specified items.
 */
export async function reviewContentPack(
  db: DbClient,
  params: {
    readonly packId: string;
    readonly action: PackReviewAction;
    readonly itemIds?: readonly string[];
    readonly note?: string;
    readonly reviewerId: string;
    readonly now?: Date;
  },
): Promise<ReviewPackResult> {
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;
    const [pack] = await tx
      .select()
      .from(contentPacks)
      .where(eq(contentPacks.id, params.packId))
      .limit(1);

    if (!pack) {
      throw new PackReviewError("Content pack not found", 404, "PACK_NOT_FOUND");
    }

    const packAllItems = await tx
      .select({ id: packItems.id, status: packItems.status, tier: packItems.tier })
      .from(packItems)
      .where(eq(packItems.packId, params.packId));

    const packItemIdSet = new Set(packAllItems.map((i) => i.id));
    if (params.itemIds) {
      for (const id of params.itemIds) {
        if (!packItemIdSet.has(id)) {
          throw new PackReviewError(
            `Pack item ${id} does not belong to pack ${params.packId}`,
            400,
            "ITEM_NOT_IN_PACK",
          );
        }
      }
    }

    const targetItemIds = params.itemIds
      ? [...params.itemIds]
      : packAllItems.filter((i) => i.status !== "retired").map((i) => i.id);

    let nextPackTier = pack.tier;
    let nextReviewStatus = pack.reviewStatus;
    let regradeJobId: string | null = null;

    const stampReviewer = async () => {
      if (targetItemIds.length > 0) {
        await tx
          .update(packItems)
          .set({ reviewedBy: params.reviewerId, reviewedAt: now })
          .where(inArray(packItems.id, targetItemIds));
      }
    };
    // Every trust change goes through the trust store (I21): it logs the change and keeps the
    // serving status (and, for promotion, the T1 tier) in step.
    const moveTrust = async (
      to: "promoted" | "quarantined" | "retired",
      reason: "staff_promoted" | "staff_quarantined" | "staff_retired",
    ) => {
      for (const packItemId of targetItemIds) {
        await changePackItemTrust(txDb, {
          packItemId,
          to,
          reason,
          actorId: params.reviewerId,
          stats: params.note ? { note: params.note } : {},
          now,
        });
      }
    };

    if (params.action === "promote") {
      await moveTrust("promoted", "staff_promoted");
      await stampReviewer();

      const promotedWholePack = !params.itemIds || targetItemIds.length === packAllItems.length;
      if (promotedWholePack) {
        nextPackTier = "T1";
        nextReviewStatus = "approved";
      } else {
        nextReviewStatus = "approved";
      }

      await tx
        .update(contentPacks)
        .set({
          tier: nextPackTier,
          reviewStatus: nextReviewStatus,
          reviewedBy: params.reviewerId,
          reviewedAt: now,
          ...(params.note ? { reviewNote: params.note } : {}),
        })
        .where(eq(contentPacks.id, params.packId));

      const job = await enqueueJob(txDb, {
        kind: "regrade",
        dedupeKey: `regrade:${params.packId}:${targetItemIds.slice().sort().join(",")}`,
        payload: {
          packId: params.packId,
          itemIds: targetItemIds,
          reviewerId: params.reviewerId,
        },
        runAfter: now,
      });
      regradeJobId = job.id;
    } else if (params.action === "quarantine") {
      await moveTrust("quarantined", "staff_quarantined");
      await stampReviewer();
      if (!params.itemIds) {
        nextReviewStatus = "quarantined";
        await tx
          .update(contentPacks)
          .set({
            reviewStatus: "quarantined",
            reviewedBy: params.reviewerId,
            reviewedAt: now,
            ...(params.note ? { reviewNote: params.note } : {}),
          })
          .where(eq(contentPacks.id, params.packId));
      }
    } else {
      // retire
      await moveTrust("retired", "staff_retired");
      await stampReviewer();
      if (!params.itemIds) {
        nextReviewStatus = "retired";
        await tx
          .update(contentPacks)
          .set({
            reviewStatus: "retired",
            reviewedBy: params.reviewerId,
            reviewedAt: now,
            ...(params.note ? { reviewNote: params.note } : {}),
          })
          .where(eq(contentPacks.id, params.packId));
      }
    }

    await tx.insert(auditLog).values({
      id: makeIntelId("aud"),
      actorId: params.reviewerId,
      action: `staff.pack.${params.action}`,
      targetType: "content_pack",
      targetId: params.packId,
      metadata: {
        itemIds: targetItemIds,
        note: params.note ?? null,
        regradeJobId,
      },
      createdAt: now,
    });

    return {
      packId: params.packId,
      action: params.action,
      affectedItemIds: targetItemIds,
      tier: nextPackTier,
      reviewStatus: nextReviewStatus,
      regradeJobId,
    };
  });
}

/**
 * Re-grades E2 attempts on promoted (T1) pack items to E1, replays concept_beliefs
 * and practice_status deterministically, and awards milestone Sparks / Comeback Cards
 * strictly through their idempotent keys (§A5: never deducts or re-awards per-attempt Sparks).
 */
export async function runRegradeForPack(
  db: DbClient,
  payload: {
    readonly packId: string;
    readonly itemIds?: readonly string[];
  },
): Promise<{
  readonly attemptsRegraded: number;
  readonly pairsReplayed: number;
  readonly sparksGranted: number;
  readonly comebackCardsCreated: number;
}> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;

    const promotedItems = await tx
      .select({ id: packItems.id, conceptId: packItems.conceptId })
      .from(packItems)
      .where(
        and(
          eq(packItems.packId, payload.packId),
          eq(packItems.tier, "T1"),
          ...(payload.itemIds && payload.itemIds.length > 0
            ? [inArray(packItems.id, [...payload.itemIds])]
            : []),
        ),
      );

    if (promotedItems.length === 0) {
      return { attemptsRegraded: 0, pairsReplayed: 0, sparksGranted: 0, comebackCardsCreated: 0 };
    }

    const promotedPackItemIds = promotedItems.map((i) => i.id);
    const instances = await tx
      .select({ id: itemInstances.id })
      .from(itemInstances)
      .where(inArray(itemInstances.packItemId, promotedPackItemIds));

    if (instances.length === 0) {
      return { attemptsRegraded: 0, pairsReplayed: 0, sparksGranted: 0, comebackCardsCreated: 0 };
    }

    const instanceIds = instances.map((i) => i.id);

    // Per-learner serialisation (SPEC §19.8): lock every affected learner, in a stable order,
    // before re-grading, so a live attempt in another session never replays stale grades.
    const affectedStudentRows = await tx
      .selectDistinct({ studentId: attempts.studentId })
      .from(attempts)
      .where(and(inArray(attempts.itemInstanceId, instanceIds), eq(attempts.evidenceGrade, "E2")));
    const affectedStudentIds = affectedStudentRows.map((r) => r.studentId).sort();
    for (const sid of affectedStudentIds) {
      await bumpLearnerStateVersion(tx, sid);
    }

    const promotedAttempts = await tx
      .update(attempts)
      .set({
        evidenceGrade: "E1",
        contentTier: "T1",
      })
      .where(and(inArray(attempts.itemInstanceId, instanceIds), eq(attempts.evidenceGrade, "E2")))
      .returning({
        id: attempts.id,
        studentId: attempts.studentId,
        conceptId: attempts.conceptId,
      });

    if (promotedAttempts.length === 0) {
      return { attemptsRegraded: 0, pairsReplayed: 0, sparksGranted: 0, comebackCardsCreated: 0 };
    }

    const affectedPairs = new Map<string, { studentId: string; conceptId: string }>();
    for (const a of promotedAttempts) {
      affectedPairs.set(`${a.studentId}::${a.conceptId}`, {
        studentId: a.studentId,
        conceptId: a.conceptId,
      });
    }

    const { sparksGranted, comebackCardsCreated } = await replayStudentConceptsTx(
      tx,
      affectedPairs.values(),
    );

    return {
      attemptsRegraded: promotedAttempts.length,
      pairsReplayed: affectedPairs.size,
      sparksGranted,
      comebackCardsCreated,
    };
  });
}

/** Job worker entrypoint for `kind: "regrade"`. */
export async function handleRegradeJob(db: DbClient, job: JobRow): Promise<void> {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  const packId = typeof payload.packId === "string" ? payload.packId : null;
  if (!packId) {
    throw new Error(`Invalid regrade job payload for job ${job.id}`);
  }
  const itemIds = Array.isArray(payload.itemIds)
    ? payload.itemIds.filter((x): x is string => typeof x === "string")
    : undefined;

  await runRegradeForPack(db, { packId, itemIds });
}

/**
 * Replays E1 beliefs and the E2 practice projection for each (learner, concept) after a regrade,
 * awarding milestone Sparks and Comeback Cards only through their idempotent keys. Never deducts
 * Sparks or removes cards (§A5, §A20.14). Runs inside the caller's transaction, after the caller
 * has locked the affected learners.
 */
export async function replayStudentConceptsTx(
  tx: TxClient,
  pairs: Iterable<{ readonly studentId: string; readonly conceptId: string }>,
): Promise<{ readonly sparksGranted: number; readonly comebackCardsCreated: number }> {
  const txDb = tx as unknown as DbClient;
  let sparksGranted = 0;
  let comebackCardsCreated = 0;

  for (const { studentId, conceptId } of pairs) {
    const studentRepo = createStudentRepo(studentId, txDb);
    const [allRows, conceptMetaRows, templateRows, existingBeliefRows] = await Promise.all([
      tx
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
        .where(and(eq(attempts.studentId, studentId), eq(attempts.conceptId, conceptId)))
        .orderBy(asc(attempts.createdAt), asc(attempts.id)),
      tx
        .select({ studentTitle: conceptsTable.studentTitle })
        .from(conceptsTable)
        .where(eq(conceptsTable.id, conceptId))
        .limit(1),
      tx.select({ id: templates.id }).from(templates).where(eq(templates.conceptId, conceptId)),
      tx
        .select()
        .from(conceptBeliefs)
        .where(
          and(eq(conceptBeliefs.studentId, studentId), eq(conceptBeliefs.conceptId, conceptId)),
        )
        .limit(1),
    ]);

    const checkedAttempts: CheckedAttempt[] = allRows.map((row) => ({
      attemptId: row.attemptId,
      studentId: row.studentId,
      sessionId: row.sessionId,
      clientAttemptId: row.clientAttemptId,
      itemInstanceId: row.itemInstanceId,
      templateId: row.templateId,
      conceptId: row.conceptId as ConceptId,
      mode: row.mode as CheckedAttempt["mode"],
      outcome: row.outcome as CheckedAttempt["outcome"],
      misconceptionId: row.misconceptionId ? (row.misconceptionId as MisconceptionId) : undefined,
      assistance: (row.assistance >= 0 && row.assistance <= 3 ? row.assistance : 0) as
        0 | 1 | 2 | 3,
      tryNo: (row.tryNo === 2 ? 2 : 1) as 1 | 2,
      isReview: row.isReview,
      evidenceGrade: parseEvidenceGrade(row.evidenceGrade),
      contentTier: (row.contentTier as "T1" | "T2" | "T3") ?? "T1",
      verifierVersion: "verify-1.0",
      at: row.at.toISOString(),
    }));

    // The one pending-try rule (@gaps/db withoutLivePendingTries), as the live write applies it.
    const beliefAttempts = withoutLivePendingTries(
      checkedAttempts,
      await loadLiveSessionIds(txDb, studentId),
    );
    const tplCount = templateRows.length > 0 ? templateRows.length : 3;
    const transitionHistory = replayTransitions(conceptId as ConceptId, beliefAttempts, {
      templatesForConcept: tplCount,
    });
    const newState = transitionHistory.state;
    const publicBelief = toPublicBelief(newState);
    const eligibleInd = newState.history.filter((a) => a.assistance === 0);

    await tx
      .insert(conceptBeliefs)
      .values({
        studentId,
        conceptId,
        status: publicBelief.status,
        estimate: newState.estimate ? String(newState.estimate) : null,
        reliability: publicBelief.reliability,
        demonstratedAt: newState.demonstratedAt ? new Date(newState.demonstratedAt) : null,
        retainedAt: newState.retainedAt ? new Date(newState.retainedAt) : null,
        firstNeedsSupportAt: newState.firstNeedsSupportAt
          ? new Date(newState.firstNeedsSupportAt)
          : null,
        lastEvidenceAt: newState.lastEvidenceAt ? new Date(newState.lastEvidenceAt) : new Date(),
        activeMisconceptionIds: [...publicBelief.activeMisconceptionIds],
        independentN: eligibleInd.length,
        independentCorrectN: eligibleInd.filter((a) => a.outcome === "correct").length,
        policyVersion: "rules-1.0",
        version: (existingBeliefRows[0]?.version ?? 0) + 1,
      })
      .onConflictDoUpdate({
        target: [conceptBeliefs.studentId, conceptBeliefs.conceptId],
        set: {
          status: publicBelief.status,
          estimate: newState.estimate ? String(newState.estimate) : null,
          reliability: publicBelief.reliability,
          demonstratedAt: newState.demonstratedAt ? new Date(newState.demonstratedAt) : null,
          retainedAt: newState.retainedAt ? new Date(newState.retainedAt) : null,
          firstNeedsSupportAt: newState.firstNeedsSupportAt
            ? new Date(newState.firstNeedsSupportAt)
            : null,
          lastEvidenceAt: newState.lastEvidenceAt ? new Date(newState.lastEvidenceAt) : new Date(),
          activeMisconceptionIds: [...publicBelief.activeMisconceptionIds],
          independentN: eligibleInd.length,
          independentCorrectN: eligibleInd.filter((a) => a.outcome === "correct").length,
          policyVersion: "rules-1.0",
          version: sql`${conceptBeliefs.version} + 1`,
        },
      });

    // Recompute remaining E2 practice_status using the shared replay projector (matches verifyStudentReplay)
    await syncPracticeStatusOnAttemptTx(txDb, { studentId, conceptId });

    // SPEC §9: when the concept falls from demonstrated or retained (a retirement took away its
    // evidence), cancel its pending reviews, as a demotion does.
    const heldBefore = existingBeliefRows[0]?.status;
    const held = (st: string | undefined) => st === "demonstrated" || st === "retained";
    if (held(heldBefore) && !held(publicBelief.status)) {
      await tx
        .update(reviewSchedule)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(reviewSchedule.studentId, studentId),
            eq(reviewSchedule.conceptId, conceptId),
            eq(reviewSchedule.status, "due"),
          ),
        );
    }

    const studentTitle = conceptMetaRows[0]?.studentTitle ?? conceptId;

    if (transitionHistory.currentDemonstration) {
      // SPEC §19.7 (same helper as the live engine): +30 under (attemptId, "demonstrated").
      sparksGranted += await awardSpecSparks(
        txDb,
        studentId,
        "demonstrated",
        transitionHistory.currentDemonstration.attemptId,
        new Date(),
      );

      const comebackData = buildComebackCard({
        conceptId,
        studentTitle,
        status: newState.status,
        firstNeedsSupportAt: newState.firstNeedsSupportAt,
        achievedAt:
          newState.demonstratedAt ??
          newState.lastEvidenceAt ??
          transitionHistory.currentDemonstration.demonstratedAt,
        demonstratedAt: newState.demonstratedAt,
        history: checkedAttempts,
      });
      if (comebackData) {
        const existingCount = (await studentRepo.getComebackCards()).some(
          (c) => c.transitionEventId === transitionHistory.currentDemonstration!.attemptId,
        );
        await studentRepo.createComebackCard({
          id: `cmk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          conceptId,
          transitionEventId: transitionHistory.currentDemonstration.attemptId,
          pastAttemptIds: [...comebackData.pastAttemptIds],
          presentAttemptIds: [...comebackData.presentAttemptIds],
          message: {
            headline: "Your hard work paid off!",
            story: renderComebackMessage(comebackData),
            pastPrompt: `Initial practice on ${comebackData.pastDate}`,
            presentPrompt: "Demonstrated today!",
          },
        });
        if (!existingCount) comebackCardsCreated += 1;
      }
    }

    if (transitionHistory.retentionTransition) {
      const retentionAttemptId = transitionHistory.retentionTransition.retentionAttemptId;
      sparksGranted += await awardSpecSparks(
        txDb,
        studentId,
        "retained",
        retentionAttemptId,
        new Date(),
      );
      // SPEC §19.7: a Comeback Card also when a concept becomes retained (24-hour rule applies).
      const retainedCard = buildComebackCard({
        conceptId,
        studentTitle,
        status: "retained",
        firstNeedsSupportAt: newState.firstNeedsSupportAt,
        achievedAt: newState.retainedAt ?? newState.lastEvidenceAt ?? new Date().toISOString(),
        demonstratedAt: newState.demonstratedAt,
        history: checkedAttempts,
      });
      if (retainedCard) {
        const alreadyCreated = (await studentRepo.getComebackCards()).some(
          (c) => c.transitionEventId === retentionAttemptId,
        );
        if (!alreadyCreated) {
          await studentRepo.createComebackCard({
            id: `cmk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            conceptId,
            transitionEventId: retentionAttemptId,
            pastAttemptIds: [...retainedCard.pastAttemptIds],
            presentAttemptIds: [...retainedCard.presentAttemptIds],
            message: {
              headline: "Your hard work paid off!",
              story: renderComebackMessage(retainedCard),
              pastPrompt: `Initial practice on ${retainedCard.pastDate}`,
              presentPrompt: "Remembered today!",
            },
          });
          comebackCardsCreated += 1;
        }
      }
    }
  }
  return { sparksGranted, comebackCardsCreated };
}
