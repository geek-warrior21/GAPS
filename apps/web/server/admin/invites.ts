import type {
  AdminInvite,
  AdminInviteBatchCreateRequest,
  AdminInviteBatchCreateResponse,
  AdminInviteBatchRevokeResponse,
  AdminInviteBatchSummary,
  AdminInviteCreateRequest,
  AdminInviteCreateResponse,
  AdminInviteListResponse,
} from "@gaps/contracts";
import { and, auditLog, desc, eq, getDb, isNull, signupInvites, type DbClient } from "@gaps/db";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";
import {
  formatInviteCode,
  generateInviteCode,
  generatePilotInviteCode,
  hashInviteCode,
  readInviteExpiryDays,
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
    .limit(500);
  const views = rows.map((r) => toView(r, now));
  const byLabel = new Map<string, AdminInviteBatchSummary>();
  for (const inv of views) {
    const existing = byLabel.get(inv.label);
    const redeemed = inv.status === "used_up" ? 1 : 0;
    const expired = inv.status === "expired" ? 1 : 0;
    const revoked = inv.status === "revoked" ? 1 : 0;
    const active = inv.status === "active" ? 1 : 0;
    if (!existing) {
      byLabel.set(inv.label, {
        label: inv.label,
        created: 1,
        redeemed,
        expired,
        revoked,
        active,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt,
      });
    } else {
      byLabel.set(inv.label, {
        ...existing,
        created: existing.created + 1,
        redeemed: existing.redeemed + redeemed,
        expired: existing.expired + expired,
        revoked: existing.revoked + revoked,
        active: existing.active + active,
        expiresAt: inv.expiresAt > existing.expiresAt ? inv.expiresAt : existing.expiresAt,
        createdAt: inv.createdAt > existing.createdAt ? inv.createdAt : existing.createdAt,
      });
    }
  }
  return {
    signupMode: readSignupMode(),
    defaultExpiryDays: readInviteExpiryDays(),
    invites: views,
    batches: [...byLabel.values()],
  };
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

/**
 * Pilot invite batches: creates N single-use invites (130-bit random tokens, maxUses = 1)
 * under one batch label. Full links are returned once for CSV download; only hashes are stored
 * and full codes are never logged.
 */
export async function createInviteBatch(
  principal: Principal,
  input: AdminInviteBatchCreateRequest,
  baseUrl: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminInviteBatchCreateResponse> {
  const expiresInDays = input.expiresInDays ?? readInviteExpiryDays();
  const expiresAt = new Date(now.getTime() + expiresInDays * DAY);
  const cleanBase = baseUrl.replace(/\/+$/, "");

  const prepared = Array.from({ length: input.count }, () => {
    const code = generatePilotInviteCode();
    const id = `inv_${makeUlid(now.getTime(), cryptoRng)}`;
    return {
      id,
      code,
      codeHash: hashInviteCode(code),
      codeHint: code.slice(-4),
      url: `${cleanBase}/signup?invite=${encodeURIComponent(code)}`,
    };
  });

  await db.transaction(async (tx) => {
    await tx.insert(signupInvites).values(
      prepared.map((p) => ({
        id: p.id,
        codeHash: p.codeHash,
        codeHint: p.codeHint,
        label: input.label,
        maxUses: 1,
        expiresAt,
        createdBy: principal.userId,
        createdAt: now,
      })),
    );
    await tx.insert(auditLog).values({
      id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
      actorId: principal.userId,
      action: "signup_invite_batch_created",
      targetType: "signup_invite_batch",
      targetId: input.label,
      metadata: { count: input.count, expiresInDays },
      createdAt: now,
    });
  });

  return {
    label: input.label,
    expiresAt: expiresAt.toISOString(),
    count: prepared.length,
    links: prepared.map((p) => ({ id: p.id, code: p.code, url: p.url })),
  };
}

/** Revokes every active (unrevoked) invite belonging to a batch label. */
export async function revokeInviteBatch(
  principal: Principal,
  label: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminInviteBatchRevokeResponse> {
  const revokedCount = await db.transaction(async (tx) => {
    const updated = await tx
      .update(signupInvites)
      .set({ revokedAt: now })
      .where(and(eq(signupInvites.label, label), isNull(signupInvites.revokedAt)))
      .returning({ id: signupInvites.id });
    if (updated.length > 0) {
      await tx.insert(auditLog).values({
        id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
        actorId: principal.userId,
        action: "signup_invite_batch_revoked",
        targetType: "signup_invite_batch",
        targetId: label,
        metadata: { revokedCount: updated.length },
        createdAt: now,
      });
    }
    return updated.length;
  });
  return { label, revokedCount };
}
