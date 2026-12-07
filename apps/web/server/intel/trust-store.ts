import { TRUST_RULE_VERSION, isTrustStatus, type TrustStatus } from "@gaps/intelligence";
import { eq, packItems, packItemTrustEvents, sql, type DbClient } from "@gaps/db";
import { makeIntelId } from "./ids";

/**
 * The one writer of `pack_items.trust_status` (invariant I21, INTELLIGENCE §A20.14).
 *
 * Every change goes through `changePackItemTrust`, which locks the item row, writes the new status
 * with its rule version, time and statistics, keeps the serving `status` in step, and appends a
 * `pack_item_trust_events` row. A guard test fails if any other module writes `trustStatus`.
 */

export type TrustChangeReason =
  | "authored"
  | "computed_lane"
  | "graduated"
  | "staff_promoted"
  | "staff_quarantined"
  | "staff_retired"
  | "suspected_wrong_key"
  | "non_discriminating"
  | "disputes"
  | "teacher_report"
  | "staff_report"
  | "recheck_key_wrong"
  | "recheck_key_right"
  /** Session 15: a catalog file with new content (a new hash) replaced this item. */
  | "catalog_replaced";

/** The serving status that matches a trust status: only quarantined and retired stop serving. */
export function servingStatusFor(trust: TrustStatus): "active" | "quarantined" | "retired" {
  if (trust === "quarantined") return "quarantined";
  if (trust === "retired") return "retired";
  return "active";
}

export interface TrustChange {
  readonly packItemId: string;
  readonly from: TrustStatus;
  readonly to: TrustStatus;
  readonly changed: boolean;
}

/**
 * Moves one item to `to`. Runs inside the caller's transaction. A change to the status the item
 * already has writes nothing and returns `changed: false`.
 */
export async function changePackItemTrust(
  tx: DbClient,
  params: {
    readonly packItemId: string;
    readonly to: TrustStatus;
    readonly reason: TrustChangeReason;
    readonly stats?: Readonly<Record<string, unknown>>;
    readonly actorId?: string | null;
    readonly ruleVersion?: string;
    readonly now?: Date;
  },
): Promise<TrustChange> {
  const now = params.now ?? new Date();
  const ruleVersion = params.ruleVersion ?? TRUST_RULE_VERSION;
  const stats = params.stats ?? {};
  await tx.execute(sql`SELECT id FROM pack_items WHERE id = ${params.packItemId} FOR UPDATE`);
  const [row] = await tx
    .select({ trustStatus: packItems.trustStatus })
    .from(packItems)
    .where(eq(packItems.id, params.packItemId))
    .limit(1);
  if (!row) throw new Error(`Pack item ${params.packItemId} not found`);
  const from: TrustStatus = isTrustStatus(row.trustStatus) ? row.trustStatus : "practice";
  if (from === params.to) {
    return { packItemId: params.packItemId, from, to: params.to, changed: false };
  }

  await tx
    .update(packItems)
    .set({
      trustStatus: params.to,
      trustRuleVersion: ruleVersion,
      trustChangedAt: now,
      trustStats: stats as Record<string, unknown>,
      status: servingStatusFor(params.to),
      ...(params.to === "promoted" ? { tier: "T1" } : {}),
    })
    .where(eq(packItems.id, params.packItemId));

  await tx.insert(packItemTrustEvents).values({
    id: makeIntelId("pte"),
    packItemId: params.packItemId,
    fromStatus: from,
    toStatus: params.to,
    reason: params.reason,
    ruleVersion,
    stats: stats as Record<string, unknown>,
    actorId: params.actorId ?? null,
    createdAt: now,
  });

  return { packItemId: params.packItemId, from, to: params.to, changed: true };
}

/**
 * Sets the status newly authored items are born with (`practice`, or `computed` from the computed
 * lane) and logs it as their first history row. Items are inserted with the `practice` default.
 */
export async function recordAuthoredTrust(
  tx: DbClient,
  items: readonly {
    readonly packItemId: string;
    readonly status: "practice" | "computed";
    readonly reason: TrustChangeReason;
    readonly stats?: Readonly<Record<string, unknown>>;
  }[],
  now: Date = new Date(),
): Promise<void> {
  if (items.length === 0) return;
  for (const i of items) {
    if (i.status === "practice") continue;
    await tx
      .update(packItems)
      .set({
        trustStatus: i.status,
        trustRuleVersion: TRUST_RULE_VERSION,
        trustChangedAt: now,
        trustStats: (i.stats ?? {}) as Record<string, unknown>,
      })
      .where(eq(packItems.id, i.packItemId));
  }
  await tx.insert(packItemTrustEvents).values(
    items.map((i) => ({
      id: makeIntelId("pte"),
      packItemId: i.packItemId,
      fromStatus: null,
      toStatus: i.status,
      reason: i.reason,
      ruleVersion: TRUST_RULE_VERSION,
      stats: (i.stats ?? {}) as Record<string, unknown>,
      actorId: null,
      createdAt: now,
    })),
  );
}

/**
 * Records an item's latest statistics without changing its status (an evaluation that changed
 * nothing). Not a trust change, so no history row.
 */
export async function recordTrustStats(
  db: DbClient,
  packItemId: string,
  stats: Readonly<Record<string, unknown>>,
): Promise<void> {
  await db
    .update(packItems)
    .set({ trustStats: stats as Record<string, unknown> })
    .where(eq(packItems.id, packItemId));
}
