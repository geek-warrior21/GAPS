import type { AdminCatalogCoverageResponse, AdminCatalogTopicReview } from "@gaps/contracts";
import type { ContentReviewDecisionRequest } from "@gaps/contracts/content-review";
import {
  and,
  asc,
  auditLog,
  catalogTopics,
  chapters,
  concepts,
  contentPacks,
  contentReviews,
  eq,
  getDb,
  gte,
  inArray,
  lt,
  not,
  packExplanations,
  packItems,
  packMisconceptions,
  sql,
  typedTopicOutcomes,
  users,
  type DbClient,
} from "@gaps/db";
import { E1_TRUST_STATUSES } from "@gaps/intelligence";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";
import { CONTENT_REVIEW_ACTION } from "../content-review/service";
import { readCatalogBudgetInr } from "./budget";
import { catalogDisplayTitle } from "./names";

/**
 * Session 15: /console/catalog (coverage) and the under-13 review of a built catalog topic
 * (/console/review/catalog/<slug>). A review is stored in content_reviews (kind catalog_topic)
 * against the topic's content hash: new content (a new hash) needs a new review.
 */

const MICRO = 1_000_000;
export const TYPED_SHARE_DAYS = 30;
const COUNTING = new Set<string>(E1_TRUST_STATUSES);

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Active questions per concept of the given catalog courses, and how many count for mastery. */
async function questionCounts(db: DbClient, courseIds: readonly string[]) {
  if (courseIds.length === 0) return [];
  return db
    .select({
      courseId: chapters.courseId,
      conceptId: concepts.id,
      title: concepts.studentTitle,
      topoOrder: concepts.topoOrder,
      questions: sql<number>`count(${packItems.id})::int`,
      counting: sql<number>`count(${packItems.id}) filter (where ${inArray(packItems.trustStatus, [
        ...COUNTING,
      ])})::int`,
    })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .leftJoin(packItems, and(eq(packItems.conceptId, concepts.id), eq(packItems.status, "active")))
    .where(inArray(chapters.courseId, [...courseIds]))
    .groupBy(chapters.courseId, concepts.id, concepts.studentTitle, concepts.topoOrder)
    .orderBy(asc(concepts.topoOrder));
}

export async function catalogCoverage(
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<AdminCatalogCoverageResponse> {
  const rows = await db
    .select()
    .from(catalogTopics)
    .where(and(eq(catalogTopics.inPlan, true), not(eq(catalogTopics.planStatus, "retired"))))
    .orderBy(asc(catalogTopics.priority), asc(catalogTopics.level), asc(catalogTopics.slug));
  const reviewed = new Set(
    rowsOf<{ slug: string }>(
      await db.execute(sql`
        SELECT ct.slug FROM catalog_topics ct
        JOIN content_reviews r ON r.kind = 'catalog_topic' AND r.content_id = ct.slug
          AND r.content_hash = ct.content_hash AND r.status = 'approved'
      `),
    ).map((r) => r.slug),
  );
  const counts = await questionCounts(
    db,
    rows.flatMap((r) => (r.buildStatus === "built" && r.courseId ? [r.courseId] : [])),
  );
  const [spent] = await db
    .select({ micro: sql<string>`coalesce(sum(${catalogTopics.buildCostMicroInr}), 0)::text` })
    .from(catalogTopics);

  const since = new Date(now.getTime() - TYPED_SHARE_DAYS * 24 * 60 * 60 * 1000);
  const outcomes = await db
    .select({ outcome: typedTopicOutcomes.outcome, n: sql<number>`count(*)::int` })
    .from(typedTopicOutcomes)
    .where(and(gte(typedTopicOutcomes.createdAt, since), lt(typedTopicOutcomes.createdAt, now)))
    .groupBy(typedTopicOutcomes.outcome);
  const typedCount = (o: string) => outcomes.find((r) => r.outcome === o)?.n ?? 0;
  const served = typedCount("catalog") + typedCount("existing") + typedCount("generated");

  const topics = rows.map((r) => {
    const own = r.buildStatus === "built" ? counts.filter((c) => c.courseId === r.courseId) : [];
    const questions = own.reduce((a, c) => a + c.questions, 0);
    const counting = own.reduce((a, c) => a + c.counting, 0);
    return {
      slug: r.slug,
      title: catalogDisplayTitle(r),
      level: r.level,
      subject: r.subjectId,
      priority: r.priority,
      planStatus: r.planStatus,
      source: r.source === "curated" ? ("curated" as const) : ("plan" as const),
      buildStatus: r.buildStatus as "planned" | "building" | "built" | "failed",
      buildError: r.buildError,
      costInr: Number((r.buildCostMicroInr / MICRO).toFixed(4)),
      courseId: r.courseId,
      concepts: own.map((c) => ({
        conceptId: c.conceptId,
        title: c.title,
        questions: c.questions,
        counting: c.counting,
      })),
      countingShare: questions > 0 ? Number((counting / questions).toFixed(4)) : null,
      reviewedForUnder13: r.buildStatus === "built" && reviewed.has(r.slug),
    };
  });
  const byStatus = (s: string) => rows.filter((r) => r.buildStatus === s).length;
  return {
    counts: {
      planned: rows.length,
      building: byStatus("building"),
      built: byStatus("built"),
      failed: byStatus("failed"),
      reviewedForUnder13: topics.filter((t) => t.reviewedForUnder13).length,
    },
    spentInr: Number((Number(spent?.micro ?? "0") / MICRO).toFixed(2)),
    budgetInr: readCatalogBudgetInr(env),
    typed: {
      days: TYPED_SHARE_DAYS,
      catalog: typedCount("catalog"),
      existing: typedCount("existing"),
      generated: typedCount("generated"),
      gated: typedCount("gated"),
      catalogShare: served > 0 ? Number((typedCount("catalog") / served).toFixed(4)) : null,
    },
    topics,
  };
}

/** Rich text as staff read it: text segments as written, anything else as compact JSON. */
function plain(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(plain).join("");
  if (value && typeof value === "object") {
    const seg = value as { t?: unknown; v?: unknown; segments?: unknown };
    if (seg.segments !== undefined) return plain(seg.segments);
    if (seg.t === "text" && typeof seg.v === "string") return seg.v;
    return JSON.stringify(value);
  }
  return value === null || value === undefined ? "" : String(value);
}

async function builtTopic(db: DbClient, slug: string) {
  const [row] = await db.select().from(catalogTopics).where(eq(catalogTopics.slug, slug)).limit(1);
  if (!row || row.buildStatus !== "built" || !row.courseId || !row.contentHash) {
    throw new AuthError("Catalog topic not found", 404, "NOT_FOUND");
  }
  return row as typeof row & { courseId: string; contentHash: string };
}

export async function catalogTopicReview(
  slug: string,
  db: DbClient = getDb(),
): Promise<AdminCatalogTopicReview> {
  const row = await builtTopic(db, slug);
  const decisions = await db
    .select({
      contentHash: contentReviews.contentHash,
      status: contentReviews.status,
      note: contentReviews.note,
      reviewedBy: contentReviews.reviewedBy,
      reviewedAt: contentReviews.reviewedAt,
      reviewerName: users.displayName,
    })
    .from(contentReviews)
    .leftJoin(users, eq(users.id, contentReviews.reviewedBy))
    .where(and(eq(contentReviews.kind, "catalog_topic"), eq(contentReviews.contentId, slug)));
  const current = decisions.find((d) => d.contentHash === row.contentHash) ?? null;
  const state = current
    ? current.status === "approved"
      ? "reviewed"
      : "needs_changes"
    : decisions.some((d) => d.status === "approved")
      ? "changed"
      : "draft";

  const conceptRows = await db
    .select({
      id: concepts.id,
      title: concepts.studentTitle,
      objective: concepts.objective,
    })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .where(eq(chapters.courseId, row.courseId))
    .orderBy(asc(concepts.topoOrder));
  const conceptIds = conceptRows.map((c) => c.id);
  const packs =
    conceptIds.length > 0
      ? await db
          .select({ id: contentPacks.id })
          .from(contentPacks)
          .where(
            and(
              eq(contentPacks.courseId, row.courseId),
              not(eq(contentPacks.reviewStatus, "retired")),
            ),
          )
      : [];
  const packIds = packs.map((p) => p.id);
  const [items, explanations, misconceptions] =
    packIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(packItems)
            .where(and(inArray(packItems.packId, packIds), eq(packItems.status, "active")))
            .orderBy(asc(packItems.difficulty), asc(packItems.id)),
          db.select().from(packExplanations).where(inArray(packExplanations.packId, packIds)),
          db.select().from(packMisconceptions).where(inArray(packMisconceptions.packId, packIds)),
        ])
      : [[], [], []];

  return {
    slug,
    title: catalogDisplayTitle(row),
    level: row.level,
    subject: row.subjectId,
    syllabusRef: row.syllabusRef,
    contentHash: row.contentHash,
    state,
    decision: current
      ? {
          reviewerName: current.reviewerName ?? current.reviewedBy,
          at: current.reviewedAt.toISOString(),
          note: current.note,
        }
      : null,
    concepts: conceptRows.map((c) => ({
      conceptId: c.id,
      title: c.title,
      objective: c.objective ?? "",
      explanations: explanations.filter((e) => e.conceptId === c.id).map((e) => plain(e.body)),
      misconceptions: misconceptions
        .filter((m) => m.conceptId === c.id)
        .map((m) => `${m.title}: ${m.studentFeedback}`),
      questions: items
        .filter((i) => i.conceptId === c.id)
        .map((i) => ({
          id: i.id,
          difficulty: i.difficulty,
          prompt: plain(i.prompt),
          answer: JSON.stringify(i.key),
          hints: Array.isArray(i.hints) ? (i.hints as unknown[]).map(plain) : [],
          workedExample: (() => {
            const w = i.workedExample as { steps?: unknown[]; result?: unknown } | null;
            return w ? [...(w.steps ?? []).map(plain), plain(w.result)] : [];
          })(),
          trustStatus: i.trustStatus,
        })),
    })),
  };
}

/**
 * Approve (or ask for changes on) a catalog topic for under-13 use, on the exact content the
 * reviewer read: 409 CONTENT_CHANGED when the topic's hash is no longer the one sent. Audit-logged.
 */
export async function decideCatalogTopicReview(
  principal: Principal,
  slug: string,
  req: ContentReviewDecisionRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AdminCatalogTopicReview> {
  const row = await builtTopic(db, slug);
  if (req.contentHash !== row.contentHash) {
    throw new AuthError(
      "This topic changed after the page loaded. Reload it and review again.",
      409,
      "CONTENT_CHANGED",
    );
  }
  const status = req.decision === "approve" ? "approved" : "needs_changes";
  const note = req.decision === "needs_changes" ? req.note : null;
  await db.transaction(async (tx) => {
    await tx
      .insert(contentReviews)
      .values({
        kind: "catalog_topic",
        contentId: slug,
        contentHash: row.contentHash,
        status,
        note,
        reviewedBy: principal.userId,
        reviewedAt: now,
      })
      .onConflictDoUpdate({
        target: [contentReviews.kind, contentReviews.contentId, contentReviews.contentHash],
        set: { status, note, reviewedBy: principal.userId, reviewedAt: now },
      });
    await tx.insert(auditLog).values({
      id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
      actorId: principal.userId,
      action: CONTENT_REVIEW_ACTION,
      targetType: "catalog_topic",
      targetId: slug,
      metadata: { contentHash: row.contentHash, decision: status, use: "under_13" },
      createdAt: now,
    });
  });
  return catalogTopicReview(slug, db);
}
