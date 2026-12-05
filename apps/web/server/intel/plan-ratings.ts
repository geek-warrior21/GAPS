import type { AdminPlanRatingDto } from "@gaps/contracts";
import {
  PLAN_RUBRIC_VERSION,
  PlanRubricScoresSchema,
  type AdminPlanRatingRequest,
  type AdminPlanSampleRequest,
  type AdminPlanSampleResponse,
} from "@gaps/contracts/plan-ratings";
import {
  and,
  asc,
  auditLog,
  classMemberships,
  cohorts,
  concepts,
  eq,
  getDb,
  inArray,
  lessonPlans,
  not,
  sql,
  users,
  type DbClient,
} from "@gaps/db";
import { z } from "zod";
import { AdminConsoleError } from "@/server/admin/console-service";
import { assertCanAccessCohort } from "@/server/auth/guard";
import type { Principal } from "@/server/auth/session";
import { activeMembershipOf, learnerCohortIdColumn } from "@/server/classes/school";
import { populationWhere } from "@/server/intel/population";
import { makeIntelId } from "@/server/intel/ids";

/**
 * Plan ratings for the go-live check (INTELLIGENCE §A17 line 4). A rating is an audit_log row
 * `staff.plan.review` with metadata { planId, rubricVersion, scores, teacherWouldDo, harmful, note }.
 * The log is append-only, so a staff member who rates a plan again adds a row and the latest one
 * counts: one rating per staff member per plan.
 */
export const PLAN_REVIEW_ACTION = "staff.plan.review";
export const PLAN_SAMPLE_SIZE = 30;

const StoredRatingSchema = z.object({
  planId: z.string(),
  scores: PlanRubricScoresSchema,
  teacherWouldDo: z.boolean(),
  harmful: z.boolean(),
  note: z.string().nullable().optional(),
});

export interface StoredPlanRating {
  readonly actorId: string;
  readonly planId: string;
  readonly teacherWouldDo: boolean;
  readonly harmful: boolean;
  readonly dto: AdminPlanRatingDto;
}

/** The current rating per (staff member, plan), optionally for some plans only. */
export async function currentPlanRatings(
  db: DbClient,
  planIds?: readonly string[],
): Promise<StoredPlanRating[]> {
  if (planIds && planIds.length === 0) return [];
  const rows = await db
    .select({
      actorId: auditLog.actorId,
      targetId: auditLog.targetId,
      metadata: auditLog.metadata,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, PLAN_REVIEW_ACTION),
        planIds ? inArray(auditLog.targetId, [...planIds]) : undefined,
      ),
    )
    .orderBy(asc(auditLog.createdAt), asc(auditLog.id));
  const latest = new Map<string, StoredPlanRating>();
  for (const r of rows) {
    const parsed = StoredRatingSchema.safeParse(r.metadata);
    if (!parsed.success || parsed.data.planId !== r.targetId) continue;
    const m = parsed.data;
    latest.set(`${r.actorId}|${m.planId}`, {
      actorId: r.actorId,
      planId: m.planId,
      teacherWouldDo: m.teacherWouldDo,
      harmful: m.harmful,
      dto: {
        scores: m.scores,
        teacherWouldDo: m.teacherWouldDo,
        harmful: m.harmful,
        note: m.note ?? null,
        ratedAt: r.createdAt.toISOString(),
      },
    });
  }
  return [...latest.values()];
}

/** Staff may rate a plan they may open: a class learner's plan only within their organisation. */
async function assertPlanAccess(principal: Principal, planId: string, db: DbClient): Promise<void> {
  const [row] = await db
    .select({ cohortId: learnerCohortIdColumn, cohortOrgId: cohorts.orgId })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .leftJoin(cohorts, eq(learnerCohortIdColumn, cohorts.id))
    .where(eq(lessonPlans.id, planId))
    .limit(1);
  if (!row) throw new AdminConsoleError("Plan not found", 404, "PLAN_NOT_FOUND");
  if (row.cohortId && principal.orgId && row.cohortOrgId !== principal.orgId) {
    throw new AdminConsoleError("Access denied to this cohort plan", 403, "FORBIDDEN");
  }
}

export async function ratePlan(
  principal: Principal,
  planId: string,
  req: AdminPlanRatingRequest,
  db: DbClient = getDb(),
): Promise<AdminPlanRatingDto> {
  await assertPlanAccess(principal, planId, db);
  const note = req.note && req.note.length > 0 ? req.note : null;
  const [row] = await db
    .insert(auditLog)
    .values({
      id: makeIntelId("aud"),
      actorId: principal.userId,
      action: PLAN_REVIEW_ACTION,
      targetType: "lesson_plan",
      targetId: planId,
      metadata: {
        planId,
        rubricVersion: PLAN_RUBRIC_VERSION,
        scores: req.scores,
        teacherWouldDo: req.teacherWouldDo,
        harmful: req.harmful,
        note,
      },
    })
    .returning({ createdAt: auditLog.createdAt });
  return {
    scores: req.scores,
    teacherWouldDo: req.teacherWouldDo,
    harmful: req.harmful,
    note,
    ratedAt: (row?.createdAt ?? new Date()).toISOString(),
  };
}

/** This staff member's current rating of a plan, and how many staff have rated it. */
export async function planRatingSummary(
  db: DbClient,
  actorId: string,
  planId: string,
): Promise<{ readonly myRating: AdminPlanRatingDto | null; readonly ratingsCount: number }> {
  const ratings = await currentPlanRatings(db, [planId]);
  return {
    myRating: ratings.find((r) => r.actorId === actorId)?.dto ?? null,
    ratingsCount: ratings.length,
  };
}

/** A random set of up to 30 shadow model plans for a cohort or for learners without a class. */
export async function samplePlansForReview(
  principal: Principal,
  req: AdminPlanSampleRequest,
  db: DbClient = getDb(),
): Promise<AdminPlanSampleResponse> {
  if ("cohortId" in req) await assertCanAccessCohort(principal, req.cohortId, db);
  const population =
    "cohortId" in req ? { cohortId: req.cohortId } : { individuals: true as const };
  const rows = await db
    .select({
      id: lessonPlans.id,
      conceptId: lessonPlans.conceptId,
      conceptTitle: concepts.title,
      intent: sql<string | null>`${lessonPlans.plan} ->> 'intent'`,
      createdAt: lessonPlans.createdAt,
    })
    .from(lessonPlans)
    .innerJoin(users, eq(lessonPlans.studentId, users.id))
    .leftJoin(classMemberships, activeMembershipOf(users.id))
    .leftJoin(concepts, eq(lessonPlans.conceptId, concepts.id))
    .where(
      and(
        populationWhere(population),
        eq(lessonPlans.status, "shadow"),
        not(eq(lessonPlans.provider, "rules")),
      ),
    )
    .orderBy(sql`random()`)
    .limit(PLAN_SAMPLE_SIZE);
  const mine = new Set(
    (
      await currentPlanRatings(
        db,
        rows.map((r) => r.id),
      )
    )
      .filter((r) => r.actorId === principal.userId)
      .map((r) => r.planId),
  );
  return {
    plans: rows.map((r) => ({
      id: r.id,
      conceptId: r.conceptId,
      conceptTitle: r.conceptTitle ?? null,
      intent: r.intent,
      createdAt: r.createdAt.toISOString(),
      ratedByMe: mine.has(r.id),
    })),
  };
}
