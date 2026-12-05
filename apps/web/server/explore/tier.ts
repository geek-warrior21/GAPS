import {
  CATALOG_ONLY_UNDER_AGE,
  mayBeUnderAge,
  todayInKolkata,
  topicTierFor,
  type CalendarDate,
  type TopicTier,
} from "@gaps/contracts";
import { courseTopics, eq, users, type DbClient } from "@gaps/db";
import { getLearnerClassContext } from "../classes/context";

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
 * A3 (E3.3): a learner without a class (a self-joined class counts as a class) who is, or may be,
 * under 13. The typed topic box becomes an in-Gaps catalog search and no model is ever called.
 */
export async function isCatalogSearchOnlyLearner(
  studentId: string,
  db: DbClient,
  today: CalendarDate = todayInKolkata(),
): Promise<boolean> {
  const classCtx = await getLearnerClassContext(studentId, db);
  // E3.4: a class set to catalog_only searches the catalog, whatever the learner's age.
  if (classCtx.cohort?.catalogOnly) return true;
  if (classCtx.kind !== "none") return false;
  const [row] = await db
    .select({ birthYear: users.birthYear, birthMonth: users.birthMonth })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  return isCatalogOnlyAge(
    { birthYear: row?.birthYear ?? null, birthMonth: row?.birthMonth ?? null },
    today,
  );
}
