import type {
  AdminInvite,
  AdminInviteCreateRequest,
  AdminInviteCreateResponse,
  AdminInviteListResponse,
} from "@gaps/contracts";
import { auditLog, desc, eq, getDb, signupInvites, type DbClient } from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";
import {
  formatInviteCode,
  generateInviteCode,
  hashInviteCode,
  readSignupMode,
} from "../auth/signup-pass";

/** Session 10: staff-made sign-up invites (/console/invites). Every change is audit-logged. */

const DAY = 24 * 60 * 60 * 1000;
type InviteRow = typeof signupInvites.$inferSelect;

function toView(row: InviteRow, now: Date): AdminInvite {
  const status: AdminInvite["status"] = row.revokedAt
    ? "revoked"
    : row.usedCount >= row.maxUses
      ? "used_up"
      : row.expiresAt.getTime() <= now.getTime()
        ? "expired"
        : "active";
  return {
    id: row.id,
    label: row.label,
    codeHint: row.codeHint,
    maxUses: row.maxUses,
    usedCount: row.usedCount,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    status,
  };
}

export async function listInvites(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminInviteListResponse> {
  const rows = await db
    .select()
    .from(signupInvites)
    .orderBy(desc(signupInvites.createdAt))
    .limit(200);
  return { signupMode: readSignupMode(), invites: rows.map((r) => toView(r, now)) };
}

export async function createInvite(
  principal: Principal,
  input: AdminInviteCreateRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminInviteCreateResponse> {
  const code = generateInviteCode();
  const id = `inv_${makeUlid(now.getTime(), cryptoRng)}`;
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(signupInvites)
      .values({
        id,
        codeHash: hashInviteCode(code),
        codeHint: code.slice(-4),
        label: input.label,
        maxUses: input.maxUses,
        expiresAt: new Date(now.getTime() + input.expiresInDays * DAY),
        createdBy: principal.userId,
        createdAt: now,
      })
      .returning();
    await tx.insert(auditLog).values({
      id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
      actorId: principal.userId,
      action: "signup_invite_created",
      targetType: "signup_invite",
      targetId: id,
      metadata: { maxUses: input.maxUses, expiresInDays: input.expiresInDays },
      createdAt: now,
    });
    return created!;
  });
  return { invite: toView(row, now), code: formatInviteCode(code) };
}

export async function revokeInvite(
  principal: Principal,
  inviteId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminInvite> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(signupInvites)
      .where(eq(signupInvites.id, inviteId))
      .for("update")
      .limit(1);
    if (!row) throw new AuthError("Invite not found", 404, "NOT_FOUND");
    if (row.revokedAt) return toView(row, now);
    const [revoked] = await tx
      .update(signupInvites)
      .set({ revokedAt: now })
      .where(eq(signupInvites.id, inviteId))
      .returning();
    await tx.insert(auditLog).values({
      id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
      actorId: principal.userId,
      action: "signup_invite_revoked",
      targetType: "signup_invite",
      targetId: inviteId,
      metadata: { usedCount: row.usedCount },
      createdAt: now,
    });
    return toView(revoked!, now);
  });
}
