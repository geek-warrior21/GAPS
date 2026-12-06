import { randomInt } from "node:crypto";
import { and, eq, inArray, isNull, or, isNotNull } from "drizzle-orm";
import { makeUlid, type Rng } from "@gaps/domain";
import type { DbClient } from "./client";
import { auditLog, authSessions, users } from "./schema";

/**
 * Session 12: staff authenticator recovery. Clears a staff admin's TOTP enrolment (secret, last
 * step, enrolled-at) and signs them out everywhere, so the next sign-in with the right password
 * shows a new key to add (auth/service.ts loginStaff). One implementation for the Pilot Console
 * (another staff admin) and `pnpm ops:staff-reset-totp` (from the Mac when no admin can sign in,
 * or --all after losing TOTP_SECRET_KEY). Audit-logged; never returns or logs a secret.
 */

export const STAFF_TOTP_RESET_ACTION = "staff.totp_reset";
/** The audit actor for resets made from the Mac with the ops script. */
export const OPS_SCRIPT_ACTOR = "ops:staff-reset-totp";

const rng: Rng = {
  next: () => randomInt(0, 2 ** 48) / 2 ** 48,
  int: (min, max) => randomInt(min, max + 1),
  pick: <T>(items: readonly T[]): T => items[randomInt(0, items.length)] as T,
  shuffle: <T>(items: readonly T[]): T[] => [...items],
};

export interface StaffTotpResetResult {
  readonly userId: string;
  readonly email: string | null;
  readonly sessionsRevoked: number;
}

export async function resetStaffTotp(
  db: DbClient,
  params: {
    readonly userIds: readonly string[];
    readonly actorId: string;
    readonly via: "console" | "ops_script";
  },
  now: Date = new Date(),
): Promise<StaffTotpResetResult[]> {
  if (params.userIds.length === 0) return [];
  return db.transaction(async (tx) => {
    const reset = await tx
      .update(users)
      .set({ totpSecretEnc: null, totpLastStep: null, totpEnrolledAt: null })
      .where(and(inArray(users.id, [...params.userIds]), eq(users.role, "staff_admin")))
      .returning({ id: users.id, email: users.email });
    const out: StaffTotpResetResult[] = [];
    for (const user of reset) {
      const revoked = await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(and(eq(authSessions.userId, user.id), isNull(authSessions.revokedAt)))
        .returning({ id: authSessions.id });
      await tx.insert(auditLog).values({
        id: `aud_${makeUlid(now.getTime(), rng)}`,
        actorId: params.actorId,
        action: STAFF_TOTP_RESET_ACTION,
        targetType: "user",
        targetId: user.id,
        metadata: { via: params.via, sessionsRevoked: revoked.length },
        createdAt: now,
      });
      out.push({ userId: user.id, email: user.email, sessionsRevoked: revoked.length });
    }
    return out;
  });
}

/** Every staff admin who has, or is part-way through, an authenticator enrolment. */
export async function staffAdminsWithTotp(
  db: DbClient,
): Promise<Array<{ id: string; email: string | null }>> {
  return db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(
      and(
        eq(users.role, "staff_admin"),
        isNull(users.deletedAt),
        or(isNotNull(users.totpSecretEnc), isNotNull(users.totpEnrolledAt)),
      ),
    );
}
