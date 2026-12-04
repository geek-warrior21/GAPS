import type { DisputeReason } from "@gaps/contracts";
import {
  and,
  disputes,
  eq,
  flags,
  itemInstances,
  packItems,
  sql,
  users,
  worlds,
  chapters,
  concepts,
  type DbClient,
} from "@gaps/db";
import { classTeacherCohortFor } from "../classes/teacher-context";
import { disputesTriggerRecheck, isTrustStatus } from "@gaps/intelligence";
import { makeIntelId } from "./ids";
import { enqueueKeyRecheck } from "./trust-eval";
import { changePackItemTrust } from "./trust-store";

export class DisputeError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "DISPUTE_ERROR") {
    super(message);
    this.name = "DisputeError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const DISPUTE_LABELS: Readonly<Record<DisputeReason, string>> = {
  answer_looks_wrong: "Student flagged answer key for review",
  question_unclear: "Student reported unclear wording",
  not_ok_for_me: "Student reported unsuitable content",
};

/**
 * Records a student dispute against a pack-backed ItemInstance (§A5, §A19):
 * - Unique per `(pack_item_id, student_id)`.
 * - When 2 distinct learners have open disputes on an item in service (E1.4; any reason), it is
 *   quarantined and its key re-checked automatically: key right -> back in service and the
 *   disputes marked checked; key wrong -> retired.
 * - Opens a `content_dispute` flag: for the class queue (teacher and staff) when a class learner
 *   disputes school-subject work, otherwise for staff only (class join follow-up F4).
 */
export async function submitItemDispute(
  db: DbClient,
  params: {
    readonly studentId: string;
    readonly itemInstanceId: string;
    readonly reason: DisputeReason;
  },
): Promise<{
  readonly recorded: boolean;
  readonly packItemId: string;
  readonly disputesCount: number;
  readonly quarantined: boolean;
}> {
  return db.transaction(async (tx) => {
    const [student] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, params.studentId), eq(users.role, "student")))
      .limit(1);

    if (!student) {
      throw new DisputeError("Student not found", 404, "STUDENT_NOT_FOUND");
    }

    const [item] = await tx
      .select({
        id: itemInstances.id,
        packItemId: itemInstances.packItemId,
        conceptId: itemInstances.conceptId,
      })
      .from(itemInstances)
      .where(eq(itemInstances.id, params.itemInstanceId))
      .limit(1);

    if (!item || !item.packItemId) {
      throw new DisputeError("Pack item not found for this item instance", 404, "NOT_A_PACK_ITEM");
    }

    // Verify principal has an active or completed world containing this concept (or attempt/session)
    const [studentWorld] = await tx
      .select({ id: worlds.id })
      .from(worlds)
      .innerJoin(chapters, eq(chapters.courseId, worlds.courseId))
      .innerJoin(concepts, eq(concepts.chapterId, chapters.id))
      .where(and(eq(worlds.studentId, params.studentId), eq(concepts.id, item.conceptId)))
      .limit(1);

    if (!studentWorld) {
      throw new DisputeError("Item is not accessible to this learner", 403, "FORBIDDEN");
    }

    // Row lock pack_item so concurrent distinct student disputes accurately trigger quarantine at 2
    await tx.execute(sql`SELECT id FROM pack_items WHERE id = ${item.packItemId} FOR UPDATE`);

    const [packItem] = await tx
      .select({ id: packItems.id, status: packItems.status, trustStatus: packItems.trustStatus })
      .from(packItems)
      .where(eq(packItems.id, item.packItemId))
      .limit(1);

    if (!packItem) {
      throw new DisputeError("Pack item no longer exists", 404, "PACK_ITEM_NOT_FOUND");
    }

    const inserted = await tx
      .insert(disputes)
      .values({
        id: makeIntelId("dsp"),
        packItemId: packItem.id,
        studentId: params.studentId,
        itemInstanceId: item.id,
        reason: params.reason,
      })
      .onConflictDoNothing()
      .returning({ id: disputes.id });

    const [countRow] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(disputes)
      .where(eq(disputes.packItemId, packItem.id));
    const disputesCount = countRow?.n ?? 0;
    await tx
      .update(packItems)
      .set({ disputesN: disputesCount })
      .where(eq(packItems.id, packItem.id));

    const quarantined = await quarantineForRecheckIfDue(tx as unknown as DbClient, {
      packItemId: packItem.id,
      trustStatus: packItem.trustStatus,
    });
    const nextStatus = quarantined ? "quarantined" : packItem.status;

    if (inserted[0]) {
      await tx.insert(flags).values({
        id: makeIntelId("flg"),
        // F4: to the class queue only where the class teacher sees this work (a class learner on
        // school subjects); explore and typed-topic items, and learners without a class, go to
        // Gaps staff only (null cohort).
        cohortId: await classTeacherCohortFor(
          params.studentId,
          { worldId: studentWorld.id, conceptId: item.conceptId },
          tx,
        ),
        studentId: params.studentId,
        kind: "content_dispute",
        sourceType: "pack_item",
        sourceId: packItem.id,
        summary: DISPUTE_LABELS[params.reason],
        status: "open",
      });
    }

    return {
      recorded: Boolean(inserted[0]),
      packItemId: packItem.id,
      disputesCount,
      quarantined: nextStatus === "quarantined",
    };
  });
}

/**
 * E1.4: counts the item's open disputes (distinct learners, and teacher or staff reports) and, when
 * they reach the trigger and the item is still in service, quarantines it and queues the automatic
 * key re-check. Returns whether the item is now quarantined. Runs in the caller's transaction with
 * the item row locked.
 */
export async function quarantineForRecheckIfDue(
  tx: DbClient,
  params: { readonly packItemId: string; readonly trustStatus: string },
): Promise<boolean> {
  if (params.trustStatus === "quarantined") return true;
  if (params.trustStatus === "retired" || !isTrustStatus(params.trustStatus)) return false;
  const [open] = await tx
    .select({
      learners: sql<number>`count(*) FILTER (WHERE ${disputes.reporterRole} = 'learner')::int`,
      teacherReports: sql<number>`count(*) FILTER (WHERE ${disputes.reporterRole} = 'teacher')::int`,
      staffReports: sql<number>`count(*) FILTER (WHERE ${disputes.reporterRole} = 'staff')::int`,
    })
    .from(disputes)
    .where(and(eq(disputes.packItemId, params.packItemId), eq(disputes.status, "open")));
  const learners = open?.learners ?? 0;
  const teacherReports = open?.teacherReports ?? 0;
  const staffReports = open?.staffReports ?? 0;
  const reports = teacherReports + staffReports;
  if (!disputesTriggerRecheck({ distinctLearners: learners, teacherOrStaffReports: reports })) {
    return false;
  }
  const reason = learners >= 2 ? "disputes" : staffReports > 0 ? "staff_report" : "teacher_report";
  await changePackItemTrust(tx, {
    packItemId: params.packItemId,
    to: "quarantined",
    reason,
    stats: {
      openLearnerDisputes: learners,
      openTeacherReports: teacherReports,
      openStaffReports: staffReports,
    },
  });
  await enqueueKeyRecheck(tx, params.packItemId, reason);
  return true;
}
