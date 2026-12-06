import type { CuratedContentKind } from "@gaps/contracts/content-review";
import { contentReviews, eq, getDb, type DbClient } from "@gaps/db";
import { log } from "../log";

/**
 * Session 12: approvals of curated content, read from content_reviews into memory so the
 * (synchronous) servability checks can consult them. The serving entry points (item selection,
 * item supply, the planner snapshot, the health count) await ensureContentApprovals first; a
 * decision in the review queue reloads at once. Other processes see a decision within
 * APPROVALS_TTL_MS.
 *
 * Only approvals are held: a draft, a needs-changes decision or a stale hash all mean "not
 * approved", which is also what an empty or not-yet-loaded cache answers (fails closed).
 */

export const APPROVALS_TTL_MS = 30_000;

let approved: ReadonlySet<string> = new Set();
let loadedAtMs: number | null = null;
let inflight: Promise<void> | null = null;

export function approvalKey(kind: CuratedContentKind, id: string, hash: string): string {
  return `${kind}:${id}:${hash}`;
}

export async function loadContentApprovals(db: DbClient = getDb(), nowMs = Date.now()) {
  const rows = await db
    .select({
      kind: contentReviews.kind,
      contentId: contentReviews.contentId,
      contentHash: contentReviews.contentHash,
    })
    .from(contentReviews)
    .where(eq(contentReviews.status, "approved"));
  approved = new Set(
    rows.map((r) => approvalKey(r.kind as CuratedContentKind, r.contentId, r.contentHash)),
  );
  loadedAtMs = nowMs;
}

/**
 * Loads approvals when never loaded or older than the TTL. Callers inside a transaction pass it, so
 * no second pool connection is taken while locks are held. A failed load keeps the last set and is
 * not retried before the TTL (fails closed: unapproved content stays unserved).
 */
export async function ensureContentApprovals(db?: DbClient, nowMs = Date.now()): Promise<void> {
  if (loadedAtMs !== null && nowMs - loadedAtMs < APPROVALS_TTL_MS) return;
  inflight ??= loadContentApprovals(db ?? getDb(), nowMs)
    .catch((err: unknown) => {
      loadedAtMs = nowMs;
      log.warn("content_review.approvals_load_failed", {
        error: err instanceof Error ? err.name : "unknown",
      });
    })
    .finally(() => {
      inflight = null;
    });
  await inflight;
}

export function isApprovedInDb(kind: CuratedContentKind, id: string, hash: string): boolean {
  return approved.has(approvalKey(kind, id, hash));
}

/** Tests: forget what was loaded, so the next ensure reads the database. */
export function resetContentApprovalsCache(): void {
  approved = new Set();
  loadedAtMs = null;
}
