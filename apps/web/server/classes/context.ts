import type { ClassMembershipSource } from "@gaps/contracts";
import {
  classMemberships,
  cohorts,
  eq,
  getDb,
  isNull,
  and,
  organizations,
  users,
  type DbClient,
} from "@gaps/db";

/**
 * The one read of "what kind of class learner is this" (class join amendment).
 *
 * - `none`: no class. The learner's own rules apply (individual flags, own consent, D-I3).
 * - `provisioned`: a class account made by staff (class code + username + PIN). The class's
 *   settings and the school's consent apply, as before class join existed.
 * - `self_join`: a learner who signed up with email or Google and joined with an invite code.
 *   Both sets of rules apply: the learner's own AND the class's.
 *
 * A student whose `users.cohort_id` is set without an active membership row (an account made
 * before memberships, outside the backfill, e.g. a test fixture) counts as `provisioned`, which
 * is what it was before. (A third source, `staff_added`, was never written and was removed in
 * migration 0011.)
 */
export type LearnerClassKind = "none" | "provisioned" | "self_join";

export interface LearnerClassCohort {
  readonly id: string;
  readonly name: string;
  readonly grade: number;
  readonly schoolName: string;
  readonly aiEnabled: boolean;
  readonly solveEnabled: boolean;
  readonly intelMode: "off" | "shadow" | "on";
  readonly exploreEnabled: boolean;
  readonly exploreRequestsEnabled: boolean;
  readonly catalogOnly: boolean;
  /** Session 16 (A1): under-13s in this class may type topics that generate (default off). */
  readonly under13TypedTopics: boolean;
  readonly allowBetaComponents: boolean;
}

export interface LearnerClassContext {
  readonly kind: LearnerClassKind;
  readonly membershipId: string | null;
  readonly source: ClassMembershipSource | null;
  readonly cohort: LearnerClassCohort | null;
}

const NO_CLASS: LearnerClassContext = {
  kind: "none",
  membershipId: null,
  source: null,
  cohort: null,
};

function parseIntelMode(raw: string | null | undefined): "off" | "shadow" | "on" {
  return raw === "shadow" || raw === "on" ? raw : "off";
}

export async function getLearnerClassContext(
  studentId: string,
  db: DbClient = getDb(),
): Promise<LearnerClassContext> {
  const [row] = await db
    .select({
      role: users.role,
      cachedCohortId: users.cohortId,
      membershipId: classMemberships.id,
      membershipCohortId: classMemberships.cohortId,
      source: classMemberships.source,
    })
    .from(users)
    .leftJoin(
      classMemberships,
      and(eq(classMemberships.studentId, users.id), isNull(classMemberships.endedAt)),
    )
    .where(eq(users.id, studentId))
    .limit(1);

  if (!row || row.role !== "student") return NO_CLASS;
  const cohortId = row.membershipCohortId ?? row.cachedCohortId;
  if (!cohortId) return NO_CLASS;

  const [cohort] = await db
    .select({
      id: cohorts.id,
      name: cohorts.name,
      grade: cohorts.grade,
      schoolName: organizations.name,
      aiEnabled: cohorts.aiEnabled,
      solveEnabled: cohorts.solveEnabled,
      intelMode: cohorts.intelMode,
      exploreEnabled: cohorts.exploreEnabled,
      exploreRequestsEnabled: cohorts.exploreRequestsEnabled,
      allowBetaComponents: cohorts.allowBetaComponents,
      catalogOnly: cohorts.catalogOnly,
      under13TypedTopics: cohorts.under13TypedTopics,
    })
    .from(cohorts)
    .innerJoin(organizations, eq(organizations.id, cohorts.orgId))
    .where(eq(cohorts.id, cohortId))
    .limit(1);
  if (!cohort) return NO_CLASS;

  const source = (row.source as ClassMembershipSource | null) ?? null;
  const kind: LearnerClassKind =
    source === null || source === "provisioned" ? "provisioned" : "self_join";
  return {
    kind,
    membershipId: row.membershipId ?? null,
    source: source ?? "provisioned",
    cohort: { ...cohort, intelMode: parseIntelMode(cohort.intelMode) },
  };
}

const MODE_RANK = { off: 0, shadow: 1, on: 2 } as const;

/** The stricter of two intelligence modes: off < shadow < on. Both must allow a mode. */
export function stricterIntelMode(
  a: "off" | "shadow" | "on",
  b: "off" | "shadow" | "on",
): "off" | "shadow" | "on" {
  return MODE_RANK[a] <= MODE_RANK[b] ? a : b;
}

/** True when the learner's own AI rules apply (no class, or a self-joined class). */
export function learnerOwnRulesApply(ctx: LearnerClassContext): boolean {
  return ctx.kind !== "provisioned";
}

/** True when the class's settings apply (any class). */
export function classRulesApply(ctx: LearnerClassContext): boolean {
  return ctx.kind !== "none";
}
