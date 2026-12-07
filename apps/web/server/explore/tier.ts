import {
  CATALOG_ONLY_UNDER_AGE,
  mayBeUnderAge,
  todayInKolkata,
  topicTierFor,
  type CalendarDate,
  type TopicTier,
} from "@gaps/contracts";
import { courseTopics, eq, users, type DbClient } from "@gaps/db";
import { getLearnerClassContext, type LearnerClassContext } from "../classes/context";

/**
 * A learner's topic tier (founder decision B1), derived from the stored birth year and month on
 * every request and never stored. A missing or ambiguous birth date counts as under 18.
 */
export async function getLearnerTopicTier(
  studentId: string,
  db: DbClient,
  today: CalendarDate = todayInKolkata(),
): Promise<TopicTier> {
  const [row] = await db
    .select({ birthYear: users.birthYear, birthMonth: users.birthMonth })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  return topicTierFor(
    { birthYear: row?.birthYear ?? null, birthMonth: row?.birthMonth ?? null },
    today,
  );
}

/** A3: true when the learner is, or may be, under CATALOG_ONLY_UNDER_AGE (13). */
export function isCatalogOnlyAge(
  birth: { birthYear: number | null; birthMonth: number | null },
  today: CalendarDate = todayInKolkata(),
): boolean {
  return mayBeUnderAge(birth, CATALOG_ONLY_UNDER_AGE, today);
}

/** False when an under-18 learner would reach an adult-tier generated topic (B1). */
export async function courseAllowedForTier(
  courseId: string,
  tier: TopicTier,
  db: DbClient,
): Promise<boolean> {
  if (tier === "adult") return true;
  const [row] = await db
    .select({ policyTier: courseTopics.policyTier })
    .from(courseTopics)
    .where(eq(courseTopics.courseId, courseId))
    .limit(1);
  return row?.policyTier !== "adult";
}

/**
 * The one rule for "this learner searches the catalog and never generates a typed topic":
 * - E3.4: a class set to catalog_only, whatever the learner's age;
 * - A3 (E3.3) and Session 16 (A1): a learner who is, or may be, under 13 (a missing or ambiguous
 *   birth date counts), with or without a class. In a class whose teacher turned on
 *   "Typed topics for under-13s", that class's learners keep typed topics.
 * Catalog-only learners see reviewed catalog topics and anything their teacher assigns.
 */
export function catalogSearchOnlyFor(
  classCtx: Pick<LearnerClassContext, "kind" | "cohort">,
  birth: { birthYear: number | null; birthMonth: number | null },
  today: CalendarDate = todayInKolkata(),
): boolean {
  if (classCtx.cohort?.catalogOnly) return true;
  if (classCtx.kind !== "none" && classCtx.cohort?.under13TypedTopics) return false;
  return isCatalogOnlyAge(birth, today);
}

/** catalogSearchOnlyFor, read from the database. */
export async function isCatalogSearchOnlyLearner(
  studentId: string,
  db: DbClient,
  today: CalendarDate = todayInKolkata(),
): Promise<boolean> {
  const classCtx = await getLearnerClassContext(studentId, db);
  const [row] = await db
    .select({ birthYear: users.birthYear, birthMonth: users.birthMonth })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  return catalogSearchOnlyFor(
    classCtx,
    { birthYear: row?.birthYear ?? null, birthMonth: row?.birthMonth ?? null },
    today,
  );
}
