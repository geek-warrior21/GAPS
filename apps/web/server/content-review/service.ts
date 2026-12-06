import type {
  ContentReviewDecisionRequest,
  ContentReviewDetail,
  ContentReviewEntry,
  ContentReviewQueue,
  ContentReviewSample,
  CuratedContentKind,
} from "@gaps/contracts/content-review";
import { CONCEPTS_BY_ID, TEMPLATES } from "@gaps/content";
import { getBankItem } from "@gaps/content/item-bank";
import { auditLog, contentReviews, eq, getDb, inArray, users, type DbClient } from "@gaps/db";
import { correctAnswerText, makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import type { Principal } from "../auth/session";
import { buildRulesItemScreenStep } from "../intel/runtime-helper";
import {
  bankItemSpec,
  curatedItemView,
  lessonItemSpec,
  serializeForDb,
  templateItemSpec,
  type CuratedItemSpec,
} from "../session/curated-items";
import {
  deserializeMisconceptions,
  generateDomainId,
  verifyStoredItemAnswer,
} from "../session/engine";
import { loadContentApprovals } from "./approvals";
import {
  ALL_CURATED_CONCEPTS,
  courseOfConcept,
  curatedEntries,
  servedLessons,
  type CuratedEntry,
} from "./catalog";

/**
 * Session 12: the review queue for curated content (/console/review). Staff see every curated
 * lesson, template and item-bank item as a learner sees it, with the key and the verifier's result,
 * and approve it or ask for changes. A decision is stored against the content hash it was made on;
 * the server refuses one made on content that has changed since the page loaded.
 */

export const TEMPLATE_SAMPLE_SEEDS = [1, 2, 3, 4, 5] as const;
export const CONTENT_REVIEW_ACTION = "staff.content.review";

type ReviewRow = typeof contentReviews.$inferSelect & { reviewerName: string | null };

async function loadRows(db: DbClient, ids?: readonly string[]): Promise<ReviewRow[]> {
  const base = db
    .select({
      kind: contentReviews.kind,
      contentId: contentReviews.contentId,
      contentHash: contentReviews.contentHash,
      status: contentReviews.status,
      note: contentReviews.note,
      reviewedBy: contentReviews.reviewedBy,
      reviewedAt: contentReviews.reviewedAt,
      createdAt: contentReviews.createdAt,
      reviewerName: users.displayName,
    })
    .from(contentReviews)
    .leftJoin(users, eq(users.id, contentReviews.reviewedBy));
  return ids ? base.where(inArray(contentReviews.contentId, [...ids])) : base;
}

/** The state of an entry from its file review and the decisions stored for it. */
export function entryView(entry: CuratedEntry, rows: readonly ReviewRow[]): ContentReviewEntry {
  const hash = entry.hash();
  const own = rows.filter((r) => r.kind === entry.kind && r.contentId === entry.id);
  const current = own.find((r) => r.contentHash === hash) ?? null;
  const decision = current
    ? {
        reviewerName: current.reviewerName ?? current.reviewedBy,
        at: current.reviewedAt.toISOString(),
        note: current.note,
      }
    : null;
  let state: ContentReviewEntry["state"];
  if (entry.fileState === "retired") state = "retired";
  else if (entry.fileState === "reviewed") state = "reviewed";
  else if (current?.status === "approved") state = "reviewed";
  else if (current?.status === "needs_changes") state = "needs_changes";
  else if (own.some((r) => r.status === "approved")) state = "changed";
  else state = "draft";
  return { kind: entry.kind, id: entry.id, title: entry.title, contentHash: hash, state, decision };
}

const countOf = (entries: readonly ContentReviewEntry[]) => ({
  reviewed: entries.filter((e) => e.state === "reviewed").length,
  draft: entries.filter((e) => e.state !== "reviewed" && e.state !== "retired").length,
});

export async function listReviewQueue(db: DbClient = getDb()): Promise<ContentReviewQueue> {
  const rows = await loadRows(db);
  const views = curatedEntries().map((e) => ({ conceptId: e.conceptId, view: entryView(e, rows) }));
  const courses: ContentReviewQueue["courses"] = [];
  for (const concept of ALL_CURATED_CONCEPTS) {
    const entries = views.filter((v) => v.conceptId === concept.id).map((v) => v.view);
    if (entries.length === 0) continue;
    const course = courseOfConcept(concept.id) ?? { courseId: "other", title: "Other" };
    let group = courses.find((c) => c.courseId === course.courseId);
    if (!group) {
      group = { ...course, counts: { reviewed: 0, draft: 0 }, concepts: [] };
      courses.push(group);
    }
    group.concepts.push({
      conceptId: concept.id,
      title: concept.title,
      counts: countOf(entries),
      entries,
    });
  }
  for (const course of courses) {
    course.counts = countOf(course.concepts.flatMap((c) => c.entries));
  }
  return { counts: countOf(views.map((v) => v.view)), courses };
}

function findEntry(kind: CuratedContentKind, id: string): CuratedEntry {
  const entry = curatedEntries().find((e) => e.kind === kind && e.id === id);
  if (!entry) throw new AuthError("Content not found", 404, "NOT_FOUND");
  return entry;
}

/** One learner-view sample: the screen a learner gets, the key, and the verifier on the key. */
function sample(label: string, spec: CuratedItemSpec, conceptId: string): ContentReviewSample {
  const step = buildRulesItemScreenStep({
    stepSeq: 1,
    context: "learn",
    item: curatedItemView(spec, generateDomainId("itemInstance"), conceptId),
  });
  if (step.kind !== "screen") throw new Error("Expected an item screen");
  const answer = correctAnswerText(spec.answer);
  const verdict = verifyStoredItemAnswer(
    serializeForDb(spec.answer),
    answer,
    deserializeMisconceptions(spec.misconceptionAnswers),
  );
  return {
    label,
    screen: step.screen,
    correctAnswer: answer,
    verifierOutcome: verdict.outcome,
    verifierVersion: verdict.verifierVersion,
  };
}

function samplesFor(entry: CuratedEntry): ContentReviewSample[] {
  if (entry.kind === "template") {
    const template = TEMPLATES.find((t) => t.id === entry.id)!;
    return TEMPLATE_SAMPLE_SEEDS.map((seed) =>
      sample(`seed ${seed}`, templateItemSpec(template, seed), entry.conceptId),
    );
  }
  if (entry.kind === "bank_item") {
    return [sample(entry.id, bankItemSpec(getBankItem(entry.id)!), entry.conceptId)];
  }
  const served = servedLessons().find((l) => l.lesson.lessonId === entry.id)!;
  const spec = lessonItemSpec(served.lesson, served.conceptId)!;
  return [sample(spec.templateId, spec, entry.conceptId)];
}

export async function getReviewDetail(
  kind: CuratedContentKind,
  id: string,
  db: DbClient = getDb(),
): Promise<ContentReviewDetail> {
  const entry = findEntry(kind, id);
  const rows = await loadRows(db, [id]);
  return {
    entry: entryView(entry, rows),
    conceptId: entry.conceptId,
    conceptTitle: CONCEPTS_BY_ID[entry.conceptId]?.title ?? entry.conceptId,
    samples: samplesFor(entry),
  };
}

/**
 * Approve, or ask for changes, on the exact content the reviewer saw. 409 CONTENT_CHANGED when the
 * content's hash is no longer the one sent. Audit-logged; the approvals cache reloads at once.
 */
export async function decideReview(
  principal: Principal,
  kind: CuratedContentKind,
  id: string,
  req: ContentReviewDecisionRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<ContentReviewDetail> {
  const entry = findEntry(kind, id);
  if (entry.fileState === "retired") {
    throw new AuthError("Retired content cannot be reviewed", 409, "CONTENT_RETIRED");
  }
  const hash = entry.hash();
  if (req.contentHash !== hash) {
    throw new AuthError(
      "This content changed after the page loaded. Reload it and review again.",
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
        kind,
        contentId: id,
        contentHash: hash,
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
      targetType: `curated_${kind}`,
      targetId: id,
      metadata: { contentHash: hash, decision: status },
      createdAt: now,
    });
  });
  await loadContentApprovals(db);
  return getReviewDetail(kind, id, db);
}
