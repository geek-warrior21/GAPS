import type { StaffMember, StaffTotpResetResponse } from "@gaps/contracts/staff-admin";
import {
  and,
  asc,
  eq,
  getDb,
  inArray,
  isNull,
  resetStaffTotp,
  users,
  type DbClient,
} from "@gaps/db";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";

/**
 * Session 12: /console/staff. A staff admin sees the staff of their own organisation and can reset
 * another staff admin's authenticator (never their own): the target is signed out and re-enrols at
 * the next sign-in. The reset itself is shared with pnpm ops:staff-reset-totp (@gaps/db).
 */

type StaffRow = Pick<
  typeof users.$inferSelect,
  "id" | "displayName" | "email" | "role" | "totpSecretEnc" | "totpEnrolledAt"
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
