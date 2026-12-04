import type { DisputeReason } from "@gaps/contracts";
import {
  and,
  auditLog,
  classItemApprovals,
  classMemberships,
  createTeacherRepo,
  disputes,
  eq,
  flags,
  getDb,
  packItems,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import { evidenceGradeForPackItem, isTrustStatus } from "@gaps/intelligence";
import type { Principal } from "../auth/session";
import { activeMembershipOf, learnerCohortIdColumn, resolveLearnerSchool } from "../classes/school";
import { filterTeacherVisibleFlags, loadTeacherScope } from "../classes/teacher-scope";
import { quarantineForRecheckIfDue } from "./disputes";
import { makeIntelId } from "./ids";
import { regradeItemAttempts } from "./trust-eval";

/**
 * Class approval and reports (E1.4, INTELLIGENCE §A20.14).
 *
 * - "Approve for my class": a teacher approves an AI-made item from their class review queue. Their
 *   class's learners' attempts on it are graded E1 while the item is in practice (I21), and their
 *   past attempts are regraded with a belief replay. The item's global trust never changes.
 * - "Report": a teacher (from the queue) or a staff member reports an item; one report quarantines
 *   it and queues the automatic key re-check.
 */

export class ClassApprovalError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "CLASS_APPROVAL_ERROR") {
    super(message);
    this.name = "ClassApprovalError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** Whether the learner's current class approved this item. */
export async function isClassApproved(
  db: DbClient,
  studentId: string,
  packItemId: string,
): Promise<boolean> {
  const { cohortId } = await resolveLearnerSchool(studentId, db);
  if (!cohortId) return false;
  const [row] = await db
    .select({ cohortId: classItemApprovals.cohortId })
    .from(classItemApprovals)
    .where(
      and(eq(classItemApprovals.cohortId, cohortId), eq(classItemApprovals.packItemId, packItemId)),
    )
    .limit(1);
  return Boolean(row);
}

/** The grade a learner's attempt on an AI-made item gets now (I21, with class approval). */
export async function evidenceGradeForStudentItem(
  db: DbClient,
  studentId: string | null | undefined,
  packItemId: string,
  trustStatus: string,
): Promise<"E1" | "E2"> {
  const status = isTrustStatus(trustStatus) ? trustStatus : "practice";
  // Class approval matters only while the item is in practice; skip the lookups otherwise.
  const classApproved =
    status === "practice" && studentId ? await isClassApproved(db, studentId, packItemId) : false;
  return evidenceGradeForPackItem({ trustStatus: status, classApproved });
}

/** The learners currently in a class (active membership, or the cached class with none). */
export async function classLearnerIds(db: DbClient, cohortId: string): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(and(eq(users.role, "student"), sql`${learnerCohortIdColumn} = ${cohortId}`));
  return rows.map((r) => r.id);
}

/** The class review queue entry behind an action: a teacher's own, visible, item dispute flag. */
async function loadQueueEntry(principal: Principal, flagId: string, db: DbClient) {
  if (principal.role !== "teacher") {
    throw new ClassApprovalError("Only a class teacher can do this", 403, "FORBIDDEN");
  }
  const [flag] = await db.select().from(flags).where(eq(flags.id, flagId)).limit(1);
  if (!flag) throw new ClassApprovalError("Flag not found", 404, "FLAG_NOT_FOUND");
  if (!flag.cohortId) throw new ClassApprovalError("Access denied to this flag", 403, "FORBIDDEN");
  const repo = createTeacherRepo(principal.userId, db);
  if (!(await repo.isAssignedToCohort(flag.cohortId))) {
    throw new ClassApprovalError("Access denied to this flag", 403, "FORBIDDEN");
  }
  const scope = await loadTeacherScope(flag.studentId ? [flag.studentId] : [], db);
  if ((await filterTeacherVisibleFlags([flag], scope, db)).length === 0) {
    // Review flags from explore worlds belong to staff; never confirm they exist.
    throw new ClassApprovalError("Flag not found", 404, "FLAG_NOT_FOUND");
  }
  if (flag.kind !== "content_dispute" || flag.sourceType !== "pack_item") {
    throw new ClassApprovalError("This entry is not an AI-made item", 409, "NOT_AN_ITEM_DISPUTE");
  }
  return { flag, cohortId: flag.cohortId, packItemId: flag.sourceId };
}

/**
 * "Approve for my class" on a queue entry. Records the approval, regrades the class's learners'
 * past attempts on the item to E1 (while it is in practice) with a belief replay, and resolves the
 * entry. Idempotent: approving again regrades nothing new.
 */
export async function approveItemForClass(
  principal: Principal,
  flagId: string,
  db: DbClient = getDb(),
): Promise<{
  readonly cohortId: string;
  readonly packItemId: string;
  readonly attemptsRegraded: number;
}> {
  const { flag, cohortId, packItemId } = await loadQueueEntry(principal, flagId, db);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(classItemApprovals)
      .values({ cohortId, packItemId, approvedBy: principal.userId, approvedAt: now })
      .onConflictDoNothing();
    await tx
      .update(flags)
      .set({
        status: "resolved",
        resolvedBy: principal.userId,
        resolvedAt: now,
        resolutionNote: "Approved for this class",
      })
      .where(and(eq(flags.id, flag.id), eq(flags.status, "open")));
    await tx.insert(auditLog).values({
      id: makeIntelId("aud"),
      actorId: principal.userId,
      action: "teacher.item.approve_for_class",
      targetType: "pack_item",
      targetId: packItemId,
      metadata: { cohortId, flagId: flag.id },
      createdAt: now,
    });
  });

  const [item] = await db
    .select({ trustStatus: packItems.trustStatus })
    .from(packItems)
    .where(eq(packItems.id, packItemId))
    .limit(1);
  if (item?.trustStatus !== "practice") {
    // Already E1 for everyone (computed, graduated, promoted), or not serving: nothing to regrade.
    return { cohortId, packItemId, attemptsRegraded: 0 };
  }
  const regrade = await regradeItemAttempts(db, {
    packItemIds: [packItemId],
    to: "E1",
    studentIds: await classLearnerIds(db, cohortId),
  });
  return { cohortId, packItemId, attemptsRegraded: regrade.attemptsRegraded };
}

async function recordReport(
  db: DbClient,
  params: {
    readonly packItemId: string;
    readonly reporterId: string;
    readonly role: "teacher" | "staff";
    readonly reason: DisputeReason;
  },
): Promise<{ readonly recorded: boolean; readonly quarantined: boolean }> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;
    await tx.execute(sql`SELECT id FROM pack_items WHERE id = ${params.packItemId} FOR UPDATE`);
    const [item] = await tx
      .select({ id: packItems.id, trustStatus: packItems.trustStatus })
      .from(packItems)
      .where(eq(packItems.id, params.packItemId))
      .limit(1);
    if (!item) throw new ClassApprovalError("Pack item not found", 404, "PACK_ITEM_NOT_FOUND");
    const inserted = await tx
      .insert(disputes)
      .values({
        id: makeIntelId("dsp"),
        packItemId: item.id,
        studentId: params.reporterId,
        itemInstanceId: null,
        reason: params.reason,
        reporterRole: params.role,
      })
      .onConflictDoNothing()
      .returning({ id: disputes.id });
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(disputes)
      .where(eq(disputes.packItemId, item.id));
    await tx
      .update(packItems)
      .set({ disputesN: count?.n ?? 0 })
      .where(eq(packItems.id, item.id));
    const quarantined = await quarantineForRecheckIfDue(txDb, {
      packItemId: item.id,
      trustStatus: item.trustStatus,
    });
    await tx.insert(auditLog).values({
      id: makeIntelId("aud"),
      actorId: params.reporterId,
      action: `${params.role}.item.report`,
      targetType: "pack_item",
      targetId: item.id,
      metadata: { reason: params.reason, recorded: Boolean(inserted[0]) },
      createdAt: new Date(),
    });
    return { recorded: Boolean(inserted[0]), quarantined };
  });
}

/** A teacher reports the item behind a queue entry. */
export async function reportItemFromQueue(
  principal: Principal,
  flagId: string,
  reason: DisputeReason,
  db: DbClient = getDb(),
): Promise<{
  readonly packItemId: string;
  readonly recorded: boolean;
  readonly quarantined: boolean;
}> {
  const { packItemId } = await loadQueueEntry(principal, flagId, db);
  const res = await recordReport(db, {
    packItemId,
    reporterId: principal.userId,
    role: "teacher",
    reason,
  });
  return { packItemId, ...res };
}

/** A staff member reports an item from the Pilot Console. */
export async function reportItemAsStaff(
  principal: Principal,
  packItemId: string,
  reason: DisputeReason,
  db: DbClient = getDb(),
): Promise<{
  readonly packItemId: string;
  readonly recorded: boolean;
  readonly quarantined: boolean;
}> {
  if (principal.role !== "staff_admin") {
    throw new ClassApprovalError("Forbidden", 403, "FORBIDDEN");
  }
  const res = await recordReport(db, {
    packItemId,
    reporterId: principal.userId,
    role: "staff",
    reason,
  });
  return { packItemId, ...res };
}
