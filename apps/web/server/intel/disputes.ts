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
import { makeIntelId } from "./ids";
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
 * - Auto-quarantines the pack item when 2 distinct students dispute it.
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
      .select({ id: packItems.id, status: packItems.status })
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
    const shouldQuarantine = disputesCount >= 2;
    const nextStatus = shouldQuarantine ? "quarantined" : packItem.status;

    await tx
      .update(packItems)
      .set({ disputesN: disputesCount })
      .where(eq(packItems.id, packItem.id));
    if (shouldQuarantine && packItem.status !== "retired") {
      await changePackItemTrust(tx as unknown as DbClient, {
        packItemId: packItem.id,
        to: "quarantined",
        reason: "disputes",
        stats: { distinctLearnerDisputes: disputesCount },
      });
    }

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
