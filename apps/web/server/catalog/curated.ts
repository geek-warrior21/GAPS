import { createHash } from "node:crypto";
import {
  and,
  asc,
  catalogTopics,
  chapters,
  concepts,
  contentPacks,
  courses,
  courseTopics,
  desc,
  eq,
  packExplanations,
  packItems,
  packMisconceptions,
  sql,
  type DbClient,
} from "@gaps/db";
import { patternSampleOutputs } from "@gaps/ai";
import { PackPatternSchema } from "@gaps/contracts";
import { stableStringify } from "../content-review/catalog";

/**
 * Session 16 (A2): plan rows with source=curated name a catalog course staff already made in the
 * Pilot Console (POST /api/v1/admin/catalog/courses). The row finds that course by its title and
 * level. Such a course has no topic file, so its content hash (the one an under-13 review approves)
 * is computed from the database: each concept's newest stored pack (its kit fields, misconceptions,
 * explanations and items with their keys; a number pattern with its rule and sample outputs). Re-authoring a pack changes the hash, so the review
 * starts again.
 */

/** The staff-made catalog course for a curated plan row: same title slug and level, ready. */
export async function findCuratedCatalogCourse(
  db: DbClient,
  params: { readonly titleSlug: string; readonly level: string; readonly locale?: string },
): Promise<string | null> {
  const [row] = await db
    .select({ id: courses.id })
    .from(courseTopics)
    .innerJoin(courses, eq(courses.id, courseTopics.courseId))
    .where(
      and(
        eq(courseTopics.slug, params.titleSlug),
        eq(courseTopics.gradeBand, params.level),
        eq(courseTopics.locale, params.locale ?? "en-IN"),
        eq(courseTopics.createdFrom, "catalog"),
        eq(courses.status, "ready"),
        // Plan-built catalog courses (CAT-<slug>) are not staff-made.
        sql`${courses.id} NOT LIKE 'CAT-%'`,
      ),
    )
    .orderBy(desc(courseTopics.createdAt))
    .limit(1);
  return row?.id ?? null;
}

/** The content hash of a course's stored content: each concept's newest stored (T3) pack. */
export async function courseContentHash(db: DbClient, courseId: string): Promise<string> {
  const conceptRows = await db
    .select({ id: concepts.id, title: concepts.title, objective: concepts.objective })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .where(eq(chapters.courseId, courseId))
    .orderBy(asc(concepts.topoOrder), asc(concepts.id));
  const content: unknown[] = [];
  for (const c of conceptRows) {
    const [pack] = await db
      .select({ id: contentPacks.id, kit: contentPacks.kit })
      .from(contentPacks)
      .where(and(eq(contentPacks.conceptId, c.id), eq(contentPacks.tier, "T3")))
      .orderBy(desc(contentPacks.version))
      .limit(1);
    if (!pack) {
      content.push({ concept: c, pack: null });
      continue;
    }
    const [misconceptions, explanations, items] = await Promise.all([
      db
        .select({
          code: packMisconceptions.code,
          title: packMisconceptions.title,
          studentFeedback: packMisconceptions.studentFeedback,
          teacherNote: packMisconceptions.teacherNote,
          refutation: packMisconceptions.refutation,
          diagnosticItemRef: packMisconceptions.diagnosticItemRef,
        })
        .from(packMisconceptions)
        .where(eq(packMisconceptions.packId, pack.id))
        .orderBy(asc(packMisconceptions.code)),
      db
        .select({
          route: packExplanations.route,
          body: packExplanations.body,
          visual: packExplanations.visual,
        })
        .from(packExplanations)
        .where(eq(packExplanations.packId, pack.id))
        .orderBy(asc(packExplanations.route)),
      db
        .select({
          itemRefId: packItems.itemRefId,
          kind: packItems.kind,
          difficulty: packItems.difficulty,
          prompt: packItems.prompt,
          key: packItems.key,
          distractorMap: packItems.distractorMap,
          hints: packItems.hints,
          workedExample: packItems.workedExample,
          visual: packItems.visual,
          role: packItems.role,
          skill: packItems.skill,
          targets: packItems.targets,
          pattern: packItems.pattern,
        })
        .from(packItems)
        .where(eq(packItems.packId, pack.id))
        .orderBy(asc(packItems.itemRefId)),
    ]);
    // A pattern's hash covers its rule and its sample outputs (content standard §6).
    const withSamples = items.map((item) => {
      const parsed = item.pattern ? PackPatternSchema.safeParse(item.pattern) : null;
      return parsed?.success ? { ...item, samples: patternSampleOutputs(parsed.data) } : item;
    });
    content.push({ concept: c, kit: pack.kit, misconceptions, explanations, items: withSamples });
  }
  return createHash("sha256")
    .update(stableStringify({ courseId, concepts: content }))
    .digest("hex");
}

/**
 * Re-reads a curated catalog topic's hash after its course's content changed (a pack was stored),
 * so an under-13 approval of the old content no longer counts. Does nothing for other courses.
 */
export async function refreshCuratedCatalogHash(db: DbClient, courseId: string): Promise<void> {
  const rows = await db
    .select({ slug: catalogTopics.slug })
    .from(catalogTopics)
    .where(and(eq(catalogTopics.courseId, courseId), eq(catalogTopics.source, "curated")));
  if (rows.length === 0) return;
  const hash = await courseContentHash(db, courseId);
  await db
    .update(catalogTopics)
    .set({ contentHash: hash, updatedAt: new Date() })
    .where(and(eq(catalogTopics.courseId, courseId), eq(catalogTopics.source, "curated")));
}
