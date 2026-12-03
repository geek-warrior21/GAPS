import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { DbClient } from "../client";
import { classMemberships, users } from "../schema";

/**
 * Class memberships are the source of truth for which class a learner is in; `users.cohort_id` is
 * a cache of the active membership. These two primitives are the only code that writes either,
 * and each writes both in the caller's transaction. The application reaches them only through
 * `apps/web/server/classes/membership.ts`; the demo seed calls them directly.
 */

export type MembershipSource = "provisioned" | "self_join" | "staff_added";
export type MembershipEndReason = "left" | "removed" | "class_deleted";

export type ClassMembershipRow = typeof classMemberships.$inferSelect;

export async function getActiveMembership(
  db: DbClient,
  studentId: string,
): Promise<ClassMembershipRow | null> {
  const [row] = await db
    .select()
    .from(classMemberships)
    .where(and(eq(classMemberships.studentId, studentId), isNull(classMemberships.endedAt)))
    .limit(1);
  return row ?? null;
}

export async function getLatestEndedMembership(
  db: DbClient,
  studentId: string,
): Promise<ClassMembershipRow | null> {
  const [row] = await db
    .select()
    .from(classMemberships)
    .where(
      and(eq(classMemberships.studentId, studentId), sql`${classMemberships.endedAt} IS NOT NULL`),
    )
    .orderBy(desc(classMemberships.endedAt))
    .limit(1);
  return row ?? null;
}

/** Inserts the active membership and sets the `users.cohort_id` cache. Call inside a transaction. */
export async function startMembership(
  tx: DbClient,
  params: {
    readonly id: string;
    readonly studentId: string;
    readonly cohortId: string;
    readonly source: MembershipSource;
    readonly joinedAt: Date;
  },
): Promise<ClassMembershipRow> {
  const [row] = await tx
    .insert(classMemberships)
    .values({
      id: params.id,
      studentId: params.studentId,
      cohortId: params.cohortId,
      source: params.source,
      joinedAt: params.joinedAt,
    })
    .returning();
  if (!row) throw new Error("Failed to start class membership");
  await tx.update(users).set({ cohortId: params.cohortId }).where(eq(users.id, params.studentId));
  return row;
}

/** Ends the active membership and clears the `users.cohort_id` cache. Call inside a transaction. */
export async function endMembership(
  tx: DbClient,
  params: {
    readonly membershipId: string;
    readonly studentId: string;
    readonly endedBy: string;
    readonly reason: MembershipEndReason;
    readonly endedAt: Date;
  },
): Promise<ClassMembershipRow> {
  const [row] = await tx
    .update(classMemberships)
    .set({ endedAt: params.endedAt, endedBy: params.endedBy, endReason: params.reason })
    .where(and(eq(classMemberships.id, params.membershipId), isNull(classMemberships.endedAt)))
    .returning();
  if (!row) throw new Error("Class membership is not active");
  await tx.update(users).set({ cohortId: null }).where(eq(users.id, params.studentId));
  return row;
}

/**
 * Students whose `users.cohort_id` differs from their active membership's class. Empty when the
 * cache is in step. `studentIds` limits the check (tests share one database).
 */
export async function findMembershipCacheMismatches(
  db: DbClient,
  studentIds?: readonly string[],
): Promise<{ studentId: string; cached: string | null; active: string | null }[]> {
  const filter =
    studentIds && studentIds.length > 0
      ? sql`AND u.id IN (${sql.join(
          studentIds.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql``;
  const rows = (await db.execute(sql`
    SELECT u.id AS student_id, u.cohort_id AS cached, m.cohort_id AS active
    FROM users u
    LEFT JOIN class_memberships m ON m.student_id = u.id AND m.ended_at IS NULL
    WHERE u.role = 'student' ${filter}
      AND u.cohort_id IS DISTINCT FROM m.cohort_id
  `)) as unknown as Array<{ student_id: string; cached: string | null; active: string | null }>;
  return rows.map((r) => ({ studentId: r.student_id, cached: r.cached, active: r.active }));
}
