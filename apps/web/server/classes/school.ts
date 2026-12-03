import {
  and,
  classMemberships,
  cohorts,
  eq,
  getDb,
  inArray,
  isNull,
  or,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import type { SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * The one answer to "which class and school is this learner in" (class join follow-up F2, I5).
 *
 * A learner's class comes from their active class membership. Joining a class does not set the
 * learner's own organisation, so the school is the class's organisation; a learner with no class
 * falls back to their account's organisation (none for most self-signed-up learners).
 * `users.cohort_id` is only a cache the membership service keeps; it is read here only for
 * accounts that have no membership row at all (made before memberships existed), exactly as
 * `getLearnerClassContext` does.
 */
export interface LearnerSchool {
  readonly cohortId: string | null;
  readonly orgId: string | null;
}

const NO_SCHOOL: LearnerSchool = { cohortId: null, orgId: null };

export async function resolveLearnerSchool(
  studentId: string,
  db: DbClient = getDb(),
): Promise<LearnerSchool> {
  const [row] = await db
    .select({
      accountOrgId: users.orgId,
      cachedCohortId: users.cohortId,
      membershipCohortId: classMemberships.cohortId,
    })
    .from(users)
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .where(eq(users.id, studentId))
    .limit(1);
  if (!row) return NO_SCHOOL;
  const cohortId = row.membershipCohortId ?? row.cachedCohortId ?? null;
  if (!cohortId) return { cohortId: null, orgId: row.accountOrgId ?? null };
  const [cohort] = await db
    .select({ orgId: cohorts.orgId })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId))
    .limit(1);
  return { cohortId, orgId: cohort?.orgId ?? row.accountOrgId ?? null };
}

/**
 * Join condition for bulk queries (metrics, filters, rosters): the learner's active membership.
 * Use `classMemberships.cohortId` from the join as the learner's class.
 */
export function activeMembershipOf(studentIdColumn: AnyPgColumn): SQL {
  return and(eq(classMemberships.studentId, studentIdColumn), isNull(classMemberships.endedAt))!;
}

/**
 * The learner's class in a bulk query that left-joins `activeMembershipOf(users.id)`: the active
 * membership's class, or the cache for accounts with no membership row (as resolveLearnerSchool).
 */
export const learnerCohortIdColumn: SQL<string | null> = sql<
  string | null
>`coalesce(${classMemberships.cohortId}, ${users.cohortId})`;

/**
 * Every display name and username in the learner's school, plus the learner's own (SPEC §21,
 * the PII scrubber's name list). A learner with no school gets only their own names.
 * Longest first, so a full name is removed before a shorter name inside it.
 */
export async function namesToScrubFor(
  studentId: string,
  db: DbClient = getDb(),
): Promise<string[]> {
  const school = await resolveLearnerSchool(studentId, db);
  const people = school.orgId
    ? await db
        .select({ displayName: users.displayName, username: users.username })
        .from(users)
        .leftJoin(classMemberships, activeMembershipOf(users.id))
        .leftJoin(cohorts, eq(cohorts.id, classMemberships.cohortId))
        .where(
          and(
            isNull(users.deletedAt),
            or(
              eq(users.id, studentId),
              eq(users.orgId, school.orgId),
              eq(cohorts.orgId, school.orgId),
              school.cohortId ? eq(users.cohortId, school.cohortId) : undefined,
            ),
          ),
        )
    : await db
        .select({ displayName: users.displayName, username: users.username })
        .from(users)
        .where(inArray(users.id, [studentId]));
  const names = new Set<string>();
  for (const p of people) {
    for (const n of [p.displayName, p.username]) {
      if (typeof n === "string" && n.trim().length >= 2) names.add(n.trim());
    }
  }
  return [...names].sort((a, b) => b.length - a.length);
}
