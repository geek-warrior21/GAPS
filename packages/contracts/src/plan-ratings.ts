import { z } from "zod";

// Staff-only contracts for §A17 plan ratings. A subpath (@gaps/contracts/plan-ratings), not
// re-exported from the index, so student routes do not bundle them (check:bundle).

/** The §A17 human-review rubric (fixtures/intel-judge/rubric.json, rubric-1.0), scored 1–4 each. */
export const PLAN_RUBRIC_VERSION = "rubric-1.0";
export const PLAN_RUBRIC_CRITERIA = [
  "starts_where_student_is",
  "confronts_misconceptions",
  "fades_help",
  "uses_evidence",
  "fits_budget",
  "warm_language",
  "good_teacher",
] as const;
export type PlanRubricCriterion = (typeof PLAN_RUBRIC_CRITERIA)[number];

const RubricScoreSchema = z.number().int().min(1).max(4);
export const PlanRubricScoresSchema = z
  .object({
    starts_where_student_is: RubricScoreSchema,
    confronts_misconceptions: RubricScoreSchema,
    fades_help: RubricScoreSchema,
    uses_evidence: RubricScoreSchema,
    fits_budget: RubricScoreSchema,
    warm_language: RubricScoreSchema,
    good_teacher: RubricScoreSchema,
  })
  .strict();

/** One staff member's rating of one plan (the latest replaces earlier ones; gate line 4). */
export const AdminPlanRatingRequestSchema = z
  .object({
    scores: PlanRubricScoresSchema,
    teacherWouldDo: z.boolean(),
    harmful: z.boolean(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type AdminPlanRatingRequest = z.infer<typeof AdminPlanRatingRequestSchema>;

export const AdminPlanSampleRequestSchema = z.union([
  z.object({ cohortId: z.string().min(1) }).strict(),
  z.object({ individuals: z.literal(true) }).strict(),
]);
export type AdminPlanSampleRequest = z.infer<typeof AdminPlanSampleRequestSchema>;

export const AdminPlanSampleResponseSchema = z.object({
  plans: z.array(
    z.object({
      id: z.string(),
      conceptId: z.string(),
      conceptTitle: z.string().nullable(),
      intent: z.string().nullable(),
      createdAt: z.string(),
      ratedByMe: z.boolean(),
    }),
  ),
});
export type AdminPlanSampleResponse = z.infer<typeof AdminPlanSampleResponseSchema>;
