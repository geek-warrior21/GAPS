import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  catalogTopics,
  chapters,
  conceptEdges,
  concepts,
  courses,
  inArray,
  or,
  worlds,
  type DbClient,
} from "@gaps/db";

/** Session 15 tests: a throwaway content/catalog directory holding `planCsv`. */
export function makeCatalogDir(planCsv: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gaps-catalog-"));
  fs.writeFileSync(path.join(dir, "plan.csv"), planCsv);
  return dir;
}

export const CATALOG_PLAN_HEADER = "level,subject,topic_title,aliases,syllabus_ref,priority,status";

/**
 * Deletes only the given catalog topics and their courses (units, concepts, edges; packs, items
 * and trust events go with the concepts).
 */
export async function deleteCatalogRows(
  db: DbClient,
  slugs: readonly string[],
  courseIds: readonly string[],
): Promise<void> {
  if (courseIds.length > 0) {
    await db.delete(worlds).where(inArray(worlds.courseId, [...courseIds]));
    const ch = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(inArray(chapters.courseId, [...courseIds]));
    const chIds = ch.map((c) => c.id);
    if (chIds.length > 0) {
      const cs = await db
        .select({ id: concepts.id })
        .from(concepts)
        .where(inArray(concepts.chapterId, chIds));
      const cIds = cs.map((c) => c.id);
      if (cIds.length > 0) {
        await db
          .delete(conceptEdges)
          .where(or(inArray(conceptEdges.conceptId, cIds), inArray(conceptEdges.prereqId, cIds)));
        await db.delete(concepts).where(inArray(concepts.id, cIds));
      }
      await db.delete(chapters).where(inArray(chapters.id, chIds));
    }
  }
  if (slugs.length > 0)
    await db.delete(catalogTopics).where(inArray(catalogTopics.slug, [...slugs]));
  if (courseIds.length > 0) await db.delete(courses).where(inArray(courses.id, [...courseIds]));
}
