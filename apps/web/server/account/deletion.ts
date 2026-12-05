import {
  and,
  auditLog,
  authSessions,
  deletionRequests,
  eq,
  eraseLearner,
  getActiveMembership,
  getDb,
  isNull,
  lte,
  userIdentities,
  users,
  type DbClient,
} from "@gaps/db";
import type { AccountDeletionStatusDto } from "@gaps/contracts";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import { getLearnerClassContext } from "../classes/context";
import { leaveClass } from "../classes/membership";
import { enqueueJob } from "../intel/jobs";
import { log } from "../log";
import { withLearnerLock } from "../session/learner-lock";

/**
 * G3 (E4.3): self-serve account deletion with a 72-hour cool-down.
 *
 * - Self-signed-up learners (email or Google), including self-joined class learners, can ask for
 *   deletion from Profile. School-provisioned accounts (class code + PIN) are deleted only by staff.
 * - The account becomes `deletion_pending` at once: every session is revoked and it leaves any class.
 * - Signing in during the cool-down offers a restore (back to active; class membership is not
 *   restored).
 * - When the cool-down ends the `account_erasure` job erases the learner with `eraseLearner` (the
 *   learner lock first, then the cascade) and writes an audit entry with ids only.
 */
export const ACCOUNT_DELETION_COOL_DOWN_HOURS = 72;
const COOL_DOWN_MS = ACCOUNT_DELETION_COOL_DOWN_HOURS * 60 * 60 * 1000;

/** The exact word a learner with a password types to confirm. */
export const DELETE_CONFIRMATION_WORD = "DELETE";

export const ERASURE_ACTOR = "system:account_erasure";

export type SelfDeletionMethod = AccountDeletionStatusDto["confirmMethod"] & string;

export interface SelfDeletionEligibility {
  readonly allowed: boolean;
  /** How the learner confirms: typing DELETE (password accounts) or signing in with Google again. */
  readonly method: SelfDeletionMethod | null;
}

export type SelfDeletionConfirmation =
  { readonly kind: "typed"; readonly text: string } | { readonly kind: "google_reauth" };

function newId(prefix: "aud" | "del", now: Date): string {
  return `${prefix}_${makeUlid(now.getTime(), cryptoRng)}`;
}

function auditId(now: Date): string {
  return newId("aud", now);
}

/** Who may delete their own account, and how they confirm. */
export async function getSelfDeletionEligibility(
  studentId: string,
  db: DbClient = getDb(),
): Promise<SelfDeletionEligibility> {
  const [user] = await db
    .select({
      role: users.role,
      email: users.email,
      passwordHash: users.passwordHash,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  if (!user || user.role !== "student" || user.deletedAt || !user.email) {
    return { allowed: false, method: null };
  }
  if ((await getLearnerClassContext(studentId, db)).kind === "provisioned") {
    return { allowed: false, method: null };
  }
  if (user.passwordHash) return { allowed: true, method: "type_delete" };
  const [google] = await db
    .select({ id: userIdentities.id })
    .from(userIdentities)
    .where(and(eq(userIdentities.userId, studentId), eq(userIdentities.provider, "google")))
    .limit(1);
  return google ? { allowed: true, method: "google_reauth" } : { allowed: false, method: null };
}

/** What /me shows about deletion: the restore date while pending, and how to ask for deletion. */
export async function getAccountDeletionStatus(
  studentId: string,
  db: DbClient = getDb(),
): Promise<AccountDeletionStatusDto> {
  const [user] = await db
    .select({ status: users.status, deletionScheduledFor: users.deletionScheduledFor })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  const eligibility = await getSelfDeletionEligibility(studentId, db);
  return {
    scheduledFor:
      user?.status === "deletion_pending" && user.deletionScheduledFor
        ? user.deletionScheduledFor.toISOString()
        : null,
    canSelfDelete: eligibility.allowed,
    confirmMethod: eligibility.method,
  };
}

export interface SelfDeletionResult {
  readonly deletionScheduledFor: Date;
}

/** Puts the learner's own account into the 72-hour cool-down. */
export async function requestSelfDeletion(
  studentId: string,
  confirmation: SelfDeletionConfirmation,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<SelfDeletionResult> {
  const eligibility = await getSelfDeletionEligibility(studentId, db);
  if (!eligibility.allowed) {
    throw new AuthError(
      "Your school set up this account, so ask your teacher to delete it.",
      403,
      "SELF_DELETE_NOT_ALLOWED",
    );
  }
  const confirmed =
    confirmation.kind === "typed"
      ? eligibility.method === "type_delete" &&
        confirmation.text.trim() === DELETE_CONFIRMATION_WORD
      : eligibility.method === "google_reauth";
  if (!confirmed) {
    throw new AuthError(
      eligibility.method === "google_reauth"
        ? "Sign in with Google again to confirm."
        : `Type ${DELETE_CONFIRMATION_WORD} to confirm.`,
      400,
      "CONFIRMATION_REQUIRED",
    );
  }

  const scheduledFor = new Date(now.getTime() + COOL_DOWN_MS);
  const result = await withLearnerLock(db, studentId, async (tx) => {
    const [user] = await tx
      .select({ status: users.status, deletionScheduledFor: users.deletionScheduledFor })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1);
    if (user?.status === "deletion_pending" && user.deletionScheduledFor) {
      return { deletionScheduledFor: user.deletionScheduledFor, requestId: null };
    }
    // A self-joined learner leaves their class (a savepoint under the same learner lock).
    if (await getActiveMembership(tx, studentId)) {
      await leaveClass(studentId, tx, now);
    }
    await tx
      .update(users)
      .set({ status: "deletion_pending", deletionScheduledFor: scheduledFor })
      .where(eq(users.id, studentId));
    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(and(eq(authSessions.userId, studentId), isNull(authSessions.revokedAt)));
    const requestId = newId("del", now);
    await tx.insert(deletionRequests).values({
      id: requestId,
      studentId,
      requestedBy: studentId,
      status: "pending",
      createdAt: now,
    });
    await tx.insert(auditLog).values({
      id: auditId(now),
      actorId: studentId,
      action: "account_deletion_requested",
      targetType: "student",
      targetId: studentId,
      metadata: { deletionRequestId: requestId, scheduledFor: scheduledFor.toISOString() },
      createdAt: now,
    });
    return { deletionScheduledFor: scheduledFor, requestId };
  });

  if (result.requestId) {
    await enqueueJob(db, {
      kind: "account_erasure",
      payload: { deletionRequestId: result.requestId },
      dedupeKey: `account_erasure:${result.requestId}`,
      runAfter: result.deletionScheduledFor,
    });
    log.info("account.deletion_requested", { deletionRequestId: result.requestId });
  }
  return { deletionScheduledFor: result.deletionScheduledFor };
}

/** Restores an account during the cool-down. Class membership is not restored. */
export async function restoreAccount(
  studentId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  await withLearnerLock(db, studentId, async (tx) => {
    const [user] = await tx
      .select({ status: users.status, deletionScheduledFor: users.deletionScheduledFor })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1);
    if (!user || user.status !== "deletion_pending" || !user.deletionScheduledFor) {
      throw new AuthError("This account is not waiting to be deleted.", 409, "NOT_PENDING");
    }
    if (user.deletionScheduledFor <= now) {
      throw new AuthError("This account can no longer be restored.", 410, "DELETION_DUE");
    }
    await tx
      .update(users)
      .set({ status: "active", deletionScheduledFor: null })
      .where(eq(users.id, studentId));
    const cancelled = await tx
      .update(deletionRequests)
      .set({ status: "cancelled", completedAt: now })
      .where(and(eq(deletionRequests.studentId, studentId), eq(deletionRequests.status, "pending")))
      .returning({ id: deletionRequests.id });
    await tx.insert(auditLog).values({
      id: auditId(now),
      actorId: studentId,
      action: "account_deletion_cancelled",
      targetType: "student",
      targetId: studentId,
      metadata: { deletionRequestIds: cancelled.map((r) => r.id) },
      createdAt: now,
    });
  });
  log.info("account.deletion_cancelled", {});
}

/**
 * The erasure sweep behind the `account_erasure` job: every learner whose cool-down has ended is
 * erased (cascade, learner lock first) and audited with ids only. Safe to run twice.
 */
export async function eraseDueAccounts(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<number> {
  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, "student"),
        eq(users.status, "deletion_pending"),
        lte(users.deletionScheduledFor, now),
      ),
    );
  let erased = 0;
  for (const { id } of due) {
    // Re-checked under the learner lock: a restore that committed since the list was read wins.
    if (!(await eraseLearner(db, id, { onlyIfDeletionDueBy: now }))) continue;
    erased += 1;
    const completed = await db
      .update(deletionRequests)
      .set({ status: "completed", completedAt: now })
      .where(and(eq(deletionRequests.studentId, id), eq(deletionRequests.status, "pending")))
      .returning({ id: deletionRequests.id });
    await db.insert(auditLog).values({
      id: auditId(now),
      actorId: ERASURE_ACTOR,
      action: "student_deleted",
      targetType: "student",
      targetId: id,
      metadata: { deletionRequestIds: completed.map((r) => r.id), selfServe: true },
      createdAt: now,
    });
  }
  if (erased > 0) log.info("account.erased", { count: erased });
  return erased;
}
