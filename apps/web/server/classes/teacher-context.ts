import {
  categories,
  chapters,
  concepts,
  courses,
  eq,
  getDb,
  worlds,
  type DbClient,
} from "@gaps/db";
import { resolveLearnerSchool } from "./school";

/**
 * Whether a teacher stands behind this piece of a learner's work (class join follow-ups F3, F4).
 *
 * A teacher is there only for a class learner (provisioned or self-joined) working on school
 * subjects: a world whose course is in a `school`-group category, or, with no world (Daily
 * Quest), a concept in a school course. That is exactly what the teacher can see (teacher
 * scope), so a promise to "let your teacher know" is kept only where the teacher will see it.
 * Returns the class to route to, or null (no class, or an explore / typed-topic world).
 */
export async function classTeacherCohortFor(
  studentId: string,
  where: { readonly worldId?: string | null; readonly conceptId?: string | null },
  db: DbClient = getDb(),
): Promise<string | null> {
  const { cohortId } = await resolveLearnerSchool(studentId, db);
  if (!cohortId) return null;
  if (where.worldId) {
    const [row] = await db
      .select({ group: categories.group })
      .from(worlds)
      .innerJoin(courses, eq(worlds.courseId, courses.id))
      .innerJoin(categories, eq(courses.categoryId, categories.id))
      .where(eq(worlds.id, where.worldId))
      .limit(1);
    return row?.group === "school" ? cohortId : null;
  }
  if (where.conceptId) {
    const [row] = await db
      .select({ group: categories.group })
      .from(concepts)
      .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
      .innerJoin(courses, eq(chapters.courseId, courses.id))
      .innerJoin(categories, eq(courses.categoryId, categories.id))
      .where(eq(concepts.id, where.conceptId))
      .limit(1);
    return row?.group === "school" ? cohortId : null;
  }
  return null;
}
