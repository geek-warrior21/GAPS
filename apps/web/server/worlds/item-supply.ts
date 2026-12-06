import { CURRICULUM_TOPICS, LESSON_REGISTRY, TEMPLATES } from "@gaps/content";
import { getBankItems } from "@gaps/content/item-bank";
import {
  and,
  contentPacks,
  desc,
  eq,
  inArray,
  jobs,
  packItems,
  sql,
  type DbClient,
} from "@gaps/db";
import { DEMONSTRATED_MIN_DISTINCT_ITEMS, DEMONSTRATED_MIN_DISTINCT_TEMPLATES } from "@gaps/domain";
import { E1_TRUST_STATUSES, isTrustStatus } from "@gaps/intelligence";
import { enqueueJob } from "../intel/jobs";
import { log } from "../log";
import {
  areDraftsServable,
  isContentServable,
  isPackItemServable,
  isPackServable,
} from "../runtime-policy";
import { isTemplateServable } from "./course-graph";

/**
 * Where a concept's items come from, and whether a learner can ever reach "demonstrated" on it.
 *
 * The sources are the session engine's, in its order (createStepFromItem): curated templates (each
 * seed is a distinct variant, so supply is unlimited); else the curated item bank (drafts, where
 * servable); else the concept's one lesson check; and AI-made pack items, which are used instead of
 * a fixed curated set that cannot reach "demonstrated". "Demonstrated" needs correct answers on
 * DEMONSTRATED_MIN_DISTINCT_ITEMS distinct items across DEMONSTRATED_MIN_DISTINCT_TEMPLATES
 * templates (the belief reducer), and only E1 items count. A concept below that is practice-only:
 * the learner meets the items it has and moves on; it is never stuck as a focus (Session 8).
 */

export type ItemSource = "templates" | "bank" | "lesson" | "pack" | "none";

export interface ConceptItemSupply {
  readonly conceptId: string;
  readonly source: ItemSource;
  /** Distinct items the engine can serve; null when templates make variants without limit. */
  readonly servableItems: number | null;
  /** Distinct servable items whose answers count as E1; null when unlimited. */
  readonly e1Items: number | null;
  /** Distinct templates among the E1 items; null when unlimited. */
  readonly e1Templates: number | null;
  readonly demonstrable: boolean;
  /**
   * Too few servable items even if every one earned trust: more items are needed (an author job).
   * False for a concept whose items are enough but still earning trust (E1 comes with trust).
   */
  readonly needsMoreItems: boolean;
}

/** The servable AI-made items of a concept, newest pack first (§A12 / §A20.2 / §A20.6). */
export async function queryServablePackItems(
  db: DbClient,
  conceptId: string,
  context: "learn" | "review" | "explore" | "quest" | "boss" | "quick_check" | "diagnostic",
) {
  const rows = await db
    .select({
      item: packItems,
      packTier: contentPacks.tier,
      packReviewStatus: contentPacks.reviewStatus,
    })
    .from(packItems)
    .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
    .where(and(eq(packItems.conceptId, conceptId), eq(packItems.status, "active")))
    .orderBy(desc(contentPacks.createdAt));

  return rows
    .filter(
      (r) =>
        isPackServable({ tier: r.packTier, reviewStatus: r.packReviewStatus }) &&
        isPackItemServable({ tier: r.item.tier, status: r.item.status }, context),
    )
    .map((r) => r.item);
}

/** The concept's curated fixed items (item bank, else its lesson check), E1 by construction. */
export function fixedCuratedItems(conceptId: string): {
  readonly source: "bank" | "lesson";
  readonly items: number;
  readonly templates: number;
} | null {
  const bank = getBankItems(conceptId);
  if (bank.length > 0 && areDraftsServable()) {
    return {
      source: "bank",
      items: new Set(bank.map((b) => `${b.templateId}:${b.seed}`)).size,
      templates: new Set(bank.map((b) => b.templateId)).size,
    };
  }
  const topic = CURRICULUM_TOPICS.find((t) => t.conceptId === conceptId);
  const lesson = topic ? LESSON_REGISTRY[topic.defaultLessonId] : undefined;
  if (lesson && isContentServable(lesson.review)) {
    const hasItem = lesson.activities.some(
      (a) =>
        (a.config.type === "independent_check" && a.config.questionType === "choice") ||
        a.config.type === "predict_and_observe",
    );
    if (hasItem) return { source: "lesson", items: 1, templates: 1 };
  }
  return null;
}

function meetsDemonstrated(items: number, templates: number): boolean {
  return (
    items >= DEMONSTRATED_MIN_DISTINCT_ITEMS && templates >= DEMONSTRATED_MIN_DISTINCT_TEMPLATES
  );
}

/** Whether the engine serves this concept's AI-made items rather than its fixed curated ones. */
export function prefersPackItems(conceptId: string, servablePackItemCount: number): boolean {
  if (servablePackItemCount === 0) return false;
  const fixed = fixedCuratedItems(conceptId);
  return !fixed || !meetsDemonstrated(fixed.items, fixed.templates);
}

/** The item supply of each concept (one pack query for all of them). */
export async function conceptItemSupplies(
  db: DbClient,
  conceptIds: readonly string[],
): Promise<Map<string, ConceptItemSupply>> {
  const out = new Map<string, ConceptItemSupply>();
  const needPacks: string[] = [];
  for (const conceptId of new Set(conceptIds)) {
    if (TEMPLATES.some((t) => t.conceptId === conceptId && isTemplateServable(t))) {
      out.set(conceptId, {
        conceptId,
        source: "templates",
        servableItems: null,
        e1Items: null,
        e1Templates: null,
        demonstrable: true,
        needsMoreItems: false,
      });
      continue;
    }
    const fixed = fixedCuratedItems(conceptId);
    if (fixed && meetsDemonstrated(fixed.items, fixed.templates)) {
      out.set(conceptId, {
        conceptId,
        source: fixed.source,
        servableItems: fixed.items,
        e1Items: fixed.items,
        e1Templates: fixed.templates,
        demonstrable: true,
        needsMoreItems: false,
      });
      continue;
    }
    needPacks.push(conceptId);
  }
  if (needPacks.length === 0) return out;

  const packRows = await db
    .select({
      conceptId: packItems.conceptId,
      id: packItems.id,
      tier: packItems.tier,
      status: packItems.status,
      trustStatus: packItems.trustStatus,
      packTier: contentPacks.tier,
      packReviewStatus: contentPacks.reviewStatus,
    })
    .from(packItems)
    .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
    .where(and(inArray(packItems.conceptId, needPacks), eq(packItems.status, "active")));

  for (const conceptId of needPacks) {
    const servable = packRows.filter(
      (r) =>
        r.conceptId === conceptId &&
        isPackServable({ tier: r.packTier, reviewStatus: r.packReviewStatus }) &&
        isPackItemServable({ tier: r.tier, status: r.status }, "learn"),
    );
    const fixed = fixedCuratedItems(conceptId);
    if (servable.length > 0) {
      // Each pack item is its own template (`pack:<id>`), so distinct items = distinct templates.
      const e1 = servable.filter(
        (r) => isTrustStatus(r.trustStatus) && E1_TRUST_STATUSES.has(r.trustStatus),
      ).length;
      out.set(conceptId, {
        conceptId,
        source: "pack",
        servableItems: servable.length,
        e1Items: e1,
        e1Templates: e1,
        demonstrable: meetsDemonstrated(e1, e1),
        needsMoreItems: !meetsDemonstrated(servable.length, servable.length),
      });
    } else if (fixed) {
      out.set(conceptId, {
        conceptId,
        source: fixed.source,
        servableItems: fixed.items,
        e1Items: fixed.items,
        e1Templates: fixed.templates,
        demonstrable: false,
        needsMoreItems: true,
      });
    } else {
      out.set(conceptId, {
        conceptId,
        source: "none",
        servableItems: 0,
        e1Items: 0,
        e1Templates: 0,
        demonstrable: false,
        needsMoreItems: true,
      });
    }
  }
  return out;
}

export async function conceptItemSupply(
  db: DbClient,
  conceptId: string,
): Promise<ConceptItemSupply> {
  return (await conceptItemSupplies(db, [conceptId])).get(conceptId)!;
}

/**
 * Practice-only concepts (among `conceptIds`) whose items this learner has already met: a resolved
 * answer (correct, or a second try) on at least as many distinct items as the concept serves.
 */
export async function metPracticeOnlyConcepts(
  db: DbClient,
  studentId: string,
  conceptIds: readonly string[],
): Promise<Set<string>> {
  const supplies = await conceptItemSupplies(db, conceptIds);
  const practiceOnly = [...supplies.values()].filter((s) => !s.demonstrable);
  if (practiceOnly.length === 0) return new Set();
  const rows = (await db.execute(sql`
    select concept_id, count(distinct item_instance_id)::int as met
    from attempts
    where student_id = ${studentId}
      and concept_id in (${sql.join(
        practiceOnly.map((s) => sql`${s.conceptId}`),
        sql`, `,
      )})
      and (outcome = 'correct' or try_no >= 2)
    group by concept_id`)) as unknown as Array<{ concept_id: string; met: number }>;
  const metBy = new Map(rows.map((r) => [r.concept_id, r.met]));
  const out = new Set<string>();
  for (const s of practiceOnly) {
    if ((metBy.get(s.conceptId) ?? 0) >= Math.max(1, s.servableItems ?? 1)) out.add(s.conceptId);
  }
  return out;
}

/** The concepts a focus or quest picker may choose for this learner: met practice-only ones go. */
export async function withoutMetPracticeOnly<T extends { readonly id: string }>(
  db: DbClient,
  studentId: string,
  concepts: readonly T[],
): Promise<T[]> {
  const met = await metPracticeOnlyConcepts(
    db,
    studentId,
    concepts.map((c) => c.id),
  );
  return met.size === 0 ? [...concepts] : concepts.filter((c) => !met.has(c.id));
}

/** A finished author job for a concept blocks another for this long (budget). */
export const AUTHOR_CONCEPT_COOLDOWN_DAYS = 7;

/**
 * Queues one author job for a concept with too few items: at most one open job per
 * concept (jobs dedupe key), and none within AUTHOR_CONCEPT_COOLDOWN_DAYS of the last one. The job
 * runs under the usual model gate (staff AI permission, budget, tier); new items enter as practice
 * items and earn E1 by the earned-trust rules.
 */
export async function ensureConceptAuthorJob(
  db: DbClient,
  conceptId: string,
  now: Date = new Date(),
): Promise<{ readonly enqueued: boolean }> {
  const dedupeKey = `author_concept:${conceptId}`;
  const since = new Date(now.getTime() - AUTHOR_CONCEPT_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
  const [recent] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.dedupeKey, dedupeKey),
        sql`(${jobs.status} in ('pending', 'running') or ${jobs.createdAt} >= ${since.toISOString()}::timestamptz)`,
      ),
    )
    .limit(1);
  if (recent) return { enqueued: false };
  const res = await enqueueJob(db, { kind: "author_concept", dedupeKey, payload: { conceptId } });
  if (res.enqueued) log.info("intel.author_concept_queued", { conceptId });
  return { enqueued: res.enqueued };
}

/** Queues an author job for a concept whose servable items are too few (not just untrusted). */
export async function queueAuthorJobIfNeeded(
  db: DbClient,
  conceptId: string,
  now: Date = new Date(),
): Promise<void> {
  if ((await conceptItemSupply(db, conceptId)).needsMoreItems) {
    await ensureConceptAuthorJob(db, conceptId, now);
  }
}

export interface UndemonstrableConcept extends ConceptItemSupply {
  readonly title: string;
  readonly courseId: string;
  readonly courseTitle: string;
}

/** Concepts of ready courses that cannot be demonstrated yet (/console, pnpm verify report). */
export async function listUndemonstrableConcepts(db: DbClient): Promise<UndemonstrableConcept[]> {
  const rows = (await db.execute(sql`
    select k.id, k.student_title as title, c.id as course_id, c.student_title as course_title
    from concepts k
    join chapters h on h.id = k.chapter_id
    join courses c on c.id = h.course_id
    where c.status = 'ready'
    order by c.student_title, k.topo_order, k.id`)) as unknown as Array<{
    id: string;
    title: string;
    course_id: string;
    course_title: string;
  }>;
  const supplies = await conceptItemSupplies(
    db,
    rows.map((r) => r.id),
  );
  const out: UndemonstrableConcept[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const s = supplies.get(r.id);
    if (!s || s.demonstrable || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ ...s, title: r.title, courseId: r.course_id, courseTitle: r.course_title });
  }
  return out;
}
