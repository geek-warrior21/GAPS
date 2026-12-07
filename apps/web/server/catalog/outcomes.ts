import { makeUlid } from "@gaps/domain";
import { courseTopics, courses, eq, sql, typedTopicOutcomes, type DbClient } from "@gaps/db";
import { cryptoRng } from "../auth/learner";
import { reviewedForUnder13 } from "./match";

export type TypedTopicOutcome = "catalog" | "existing" | "generated" | "gated";

/** Session 15: one row per typed topic served; the outcome and time only (no learner, no text). */
export async function recordTypedTopicOutcome(
  db: DbClient,
  outcome: TypedTopicOutcome,
  now: Date = new Date(),
): Promise<void> {
  await db
    .insert(typedTopicOutcomes)
    .values({ id: `tto_${makeUlid(now.getTime(), cryptoRng)}`, outcome, createdAt: now });
}

/** catalog when the course is a premade (or staff-made) catalog topic, else existing. */
export async function servedOutcomeForCourse(
  db: DbClient,
  courseId: string,
): Promise<"catalog" | "existing"> {
  const [row] = await db
    .select({ createdFrom: courseTopics.createdFrom })
    .from(courseTopics)
    .where(eq(courseTopics.courseId, courseId))
    .limit(1);
  return row?.createdFrom === "student" ? "existing" : "catalog";
}

/**
 * A3 (Session 15): what a catalog-only learner (under 13 without a class, or a catalog-only
 * class) may open: curated courses, and catalog topics staff reviewed for under-13 use for their
 * current content. Never a generated topic otherwise.
 */
export async function courseOpenableCatalogOnly(db: DbClient, courseId: string): Promise<boolean> {
  const [course] = await db
    .select({ kind: courses.kind })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!course) return false;
  if (course.kind === "curated") return true;
  const result = await db.execute(sql`
    SELECT 1 FROM catalog_topics ct
    WHERE ct.course_id = ${courseId} AND ${reviewedForUnder13("ct")}
    LIMIT 1
  `);
  const rows = Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? []);
  return rows.length > 0;
}
