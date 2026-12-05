import type { AttemptOutcome } from "@gaps/contracts/intel";
import {
  and,
  asc,
  attempts,
  buildPedagogyRowsFromItems,
  concepts,
  eq,
  loadStudentPedagogyTraceItems,
  pedagogyStats,
  practiceStatus,
  sql,
  type DbClient,
  loadLiveSessionIds,
  withoutLivePendingTries,
} from "@gaps/db";
import { replayPracticeStatus, type PracticeAttempt } from "@gaps/intelligence";

function clampAssistance(raw: number): 0 | 1 | 2 | 3 {
  if (raw <= 0) return 0;
  if (raw === 1) return 1;
  if (raw === 2) return 2;
  return 3;
}

/**
 * Reconciles `(studentId, unitId)` 30-day rolling `pedagogy_stats` directly from the
 * shared replay projector inside the transaction so stored projections and full replay match.
 */
async function reconcileUnitPedagogyTx(
  tx: DbClient,
  params: {
    readonly studentId: string;
    readonly unitId: string;
    readonly now: Date;
  },
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('pedagogy'), hashtext(${params.studentId}))`,
  );

  const windowStart = new Date(params.now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const items = await loadStudentPedagogyTraceItems(params.studentId, tx, windowStart);
  const unitRows = buildPedagogyRowsFromItems(items, params.now, 30).filter(
    (r) => r.unitId === params.unitId,
  );
  const targetFamilies = new Set(unitRows.map((r) => r.moveFamily));

  const existingRows = await tx
    .select({ moveFamily: pedagogyStats.moveFamily })
    .from(pedagogyStats)
    .where(
      and(eq(pedagogyStats.studentId, params.studentId), eq(pedagogyStats.unitId, params.unitId)),
    );

  for (const row of existingRows) {
    if (!targetFamilies.has(row.moveFamily as (typeof unitRows)[number]["moveFamily"])) {
      await tx
        .delete(pedagogyStats)
        .where(
          and(
            eq(pedagogyStats.studentId, params.studentId),
            eq(pedagogyStats.unitId, params.unitId),
            eq(pedagogyStats.moveFamily, row.moveFamily),
          ),
        );
    }
  }

  for (const row of unitRows) {
    await tx
      .insert(pedagogyStats)
      .values({
        studentId: params.studentId,
        unitId: row.unitId,
        moveFamily: row.moveFamily,
        tried: row.tried,
        success: row.success,
        selfReportN: row.selfReportN,
        updatedAt: params.now,
      })
      .onConflictDoUpdate({
        target: [pedagogyStats.studentId, pedagogyStats.unitId, pedagogyStats.moveFamily],
        set: {
          tried: row.tried,
          success: row.success,
          selfReportN: row.selfReportN,
          updatedAt: params.now,
        },
      });
  }
}

/**
 * Synchronizes `pedagogy_stats` inside the attempt transaction after traces & attempts are stored.
 * Boss and Quick Check sessions are ignored per §A14.
 */
export async function syncSessionPedagogyOnAttemptTx(
  tx: DbClient,
  params: {
    readonly studentId: string;
    readonly sessionId: string;
    readonly conceptId: string;
    readonly mode: string;
    readonly newAttemptId: string;
    readonly now?: Date;
  },
): Promise<void> {
  if (params.mode === "boss" || params.mode === "quick_check") {
    return;
  }

  const now = params.now ?? new Date();
  const [conceptRow] = await tx
    .select({ unitId: concepts.chapterId })
    .from(concepts)
    .where(eq(concepts.id, params.conceptId))
    .limit(1);
  if (!conceptRow) return;

  await reconcileUnitPedagogyTx(tx, {
    studentId: params.studentId,
    unitId: conceptRow.unitId,
    now,
  });
}

/** Reconciles `pedagogy_stats.self_report_n` transactionally after `reflect_submitted` is stored. */
export async function syncReflectPedagogyTx(
  tx: DbClient,
  params: {
    readonly studentId: string;
    readonly conceptId: string;
    readonly choice: "picture" | "everyday" | "steps" | "example" | "hint";
    readonly now?: Date;
  },
): Promise<void> {
  const now = params.now ?? new Date();
  const [conceptRow] = await tx
    .select({ unitId: concepts.chapterId })
    .from(concepts)
    .where(eq(concepts.id, params.conceptId))
    .limit(1);
  if (!conceptRow) return;

  await reconcileUnitPedagogyTx(tx, {
    studentId: params.studentId,
    unitId: conceptRow.unitId,
    now,
  });
}

/**
 * Rebuilds/updates `practice_status` inside the same transaction whenever an `E2` attempt is stored.
 */
export async function syncPracticeStatusOnAttemptTx(
  tx: DbClient,
  params: {
    readonly studentId: string;
    readonly conceptId: string;
    readonly now?: Date;
  },
): Promise<void> {
  const now = params.now ?? new Date();
  const e2Rows = await tx
    .select({
      attemptId: attempts.id,
      conceptId: attempts.conceptId,
      itemInstanceId: attempts.itemInstanceId,
      sessionId: attempts.sessionId,
      tryNo: attempts.tryNo,
      mode: attempts.mode,
      outcome: attempts.outcome,
      assistance: attempts.assistanceLevel,
      evidenceGrade: attempts.evidenceGrade,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .where(
      and(
        eq(attempts.studentId, params.studentId),
        eq(attempts.conceptId, params.conceptId),
        eq(attempts.evidenceGrade, "E2"),
      ),
    )
    .orderBy(asc(attempts.createdAt), asc(attempts.id));

  // The one pending-try rule (@gaps/db withoutLivePendingTries), as for beliefs.
  const settledRows = withoutLivePendingTries(
    e2Rows,
    await loadLiveSessionIds(tx, params.studentId),
  );
  const e2Attempts: PracticeAttempt[] = settledRows.map((row) => ({
    attemptId: row.attemptId,
    conceptId: row.conceptId,
    itemInstanceId: row.itemInstanceId,
    outcome: row.outcome as AttemptOutcome,
    assistance: clampAssistance(row.assistance),
    evidenceGrade: "E2",
    at: row.createdAt.toISOString(),
  }));

  const state = replayPracticeStatus(params.conceptId, e2Attempts, {
    distinctItemsInPack: 3,
  });

  await tx
    .insert(practiceStatus)
    .values({
      studentId: params.studentId,
      conceptId: params.conceptId,
      status: state.status,
      version: state.version,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [practiceStatus.studentId, practiceStatus.conceptId],
      set: {
        status: state.status,
        version: state.version,
        updatedAt: now,
      },
    });
}
