import type {
  StaffMember,
  StaffStatusRequest,
  StaffStatusResponse,
  StaffTotpResetResponse,
} from "@gaps/contracts/staff-admin";
import {
  and,
  asc,
  auditLog,
  authSessions,
  eq,
  getDb,
  inArray,
  isNull,
  resetStaffTotp,
  users,
  type DbClient,
} from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";

/**
 * Session 12: /console/staff. A staff admin sees the staff of their own organisation and can reset
 * another staff admin's authenticator (never their own): the target is signed out and re-enrols at
 * the next sign-in. The reset itself is shared with pnpm ops:staff-reset-totp (@gaps/db).
 *
 * Session 13: a staff admin can also disable and re-enable another staff account (teacher or staff
 * admin), never their own and never the last active staff admin of the organisation. Disabling
 * revokes every session at once and blocks sign-in; the account and its history stay.
 */

export const STAFF_DISABLED = "disabled";
export const STAFF_STATUS_ACTION = "staff.account_status";

type StaffRow = Pick<
  typeof users.$inferSelect,
  "id" | "displayName" | "email" | "role" | "totpSecretEnc" | "totpEnrolledAt" | "status"
>;

function toMember(row: StaffRow, principal: Principal): StaffMember {
  const authenticator: StaffMember["authenticator"] =
    row.role !== "staff_admin" ? "none" : row.totpEnrolledAt ? "enrolled" : "pending";
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    role: row.role as StaffMember["role"],
    authenticator,
    isSelf: row.id === principal.userId,
    active: row.status !== STAFF_DISABLED,
  };
}

const sameOrg = (principal: Principal) =>
  principal.orgId ? eq(users.orgId, principal.orgId) : isNull(users.orgId);

const staffColumns = {
  id: users.id,
  displayName: users.displayName,
  email: users.email,
  role: users.role,
  totpSecretEnc: users.totpSecretEnc,
  totpEnrolledAt: users.totpEnrolledAt,
  status: users.status,
};

export async function listStaff(
  principal: Principal,
  db: DbClient = getDb(),
): Promise<StaffMember[]> {
  const rows = await db
    .select(staffColumns)
    .from(users)
    .where(
      and(
        inArray(users.role, ["teacher", "staff_admin"]),
        isNull(users.deletedAt),
        sameOrg(principal),
      ),
    )
    .orderBy(asc(users.displayName));
  return rows.map((r) => toMember(r, principal));
}

export async function resetStaffMemberTotp(
  principal: Principal,
  targetId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<StaffTotpResetResponse> {
  if (targetId === principal.userId) {
    throw new AuthError(
      "You cannot reset your own authenticator. Ask another staff admin.",
      403,
      "CANNOT_RESET_SELF",
    );
  }
  const [target] = await db
    .select(staffColumns)
    .from(users)
    .where(and(eq(users.id, targetId), isNull(users.deletedAt), sameOrg(principal)))
    .limit(1);
  if (!target || (target.role !== "teacher" && target.role !== "staff_admin")) {
    throw new AuthError("Staff member not found", 404, "NOT_FOUND");
  }
  if (target.role !== "staff_admin") {
    throw new AuthError("Only staff admins use an authenticator", 409, "NO_AUTHENTICATOR");
  }
  const [result] = await resetStaffTotp(
    db,
    { userIds: [target.id], actorId: principal.userId, via: "console" },
    now,
  );
  return {
    member: toMember({ ...target, totpSecretEnc: null, totpEnrolledAt: null }, principal),
    sessionsRevoked: result?.sessionsRevoked ?? 0,
  };
}

export async function setStaffMemberStatus(
  principal: Principal,
  targetId: string,
  req: StaffStatusRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<StaffStatusResponse> {
  if (targetId === principal.userId) {
    throw new AuthError(
      "You cannot disable or re-enable your own account. Ask another staff admin.",
      403,
      "CANNOT_CHANGE_SELF",
    );
  }
  return db.transaction(async (tx) => {
    // Lock the organisation's staff admins, so two admins disabling each other at once cannot
    // leave none active.
    const admins = await tx
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(and(eq(users.role, "staff_admin"), isNull(users.deletedAt), sameOrg(principal)))
      .for("update");
    const [target] = await tx
      .select(staffColumns)
      .from(users)
      .where(and(eq(users.id, targetId), isNull(users.deletedAt), sameOrg(principal)))
      .limit(1);
    if (!target || (target.role !== "teacher" && target.role !== "staff_admin")) {
      throw new AuthError("Staff member not found", 404, "NOT_FOUND");
    }
    const disable = req.status === "disabled";
    if (disable && target.role === "staff_admin") {
      const othersActive = admins.filter((a) => a.id !== target.id && a.status !== STAFF_DISABLED);
      if (othersActive.length === 0) {
        throw new AuthError(
          "This is the last active staff admin. Enable or create another first.",
          409,
          "LAST_ACTIVE_ADMIN",
        );
      }
    }
    const wasDisabled = target.status === STAFF_DISABLED;
    let sessionsRevoked = 0;
    if (disable !== wasDisabled) {
      await tx
        .update(users)
        .set(
          disable
            ? { status: STAFF_DISABLED }
            : { status: "active", failedLogins: 0, lockedUntil: null },
        )
        .where(eq(users.id, target.id));
      if (disable) {
        const revoked = await tx
          .update(authSessions)
          .set({ revokedAt: now })
          .where(and(eq(authSessions.userId, target.id), isNull(authSessions.revokedAt)))
          .returning({ id: authSessions.id });
        sessionsRevoked = revoked.length;
      }
      await tx.insert(auditLog).values({
        id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
        actorId: principal.userId,
        action: STAFF_STATUS_ACTION,
        targetType: "user",
        targetId: target.id,
        metadata: { status: req.status, sessionsRevoked },
        createdAt: now,
      });
    }
    return {
      member: toMember({ ...target, status: disable ? STAFF_DISABLED : "active" }, principal),
      sessionsRevoked,
    };
  });
}
