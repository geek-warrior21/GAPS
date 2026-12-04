import { z } from "zod";
import { BeliefStatusSchema, ConceptIdSchema, ReliabilitySchema, WorldIdSchema } from "./domain";
import { IntelModeSchema, PracticeStatusSchema } from "./intel";

export const TeacherCohortSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  grade: z.number().int(),
  aiEnabled: z.boolean(),
  intelMode: IntelModeSchema,
  exploreEnabled: z.boolean(),
  studentCount: z.number().int().nonnegative(),
  openFlagsCount: z.number().int().nonnegative(),
});
export type TeacherCohortSummary = z.infer<typeof TeacherCohortSummarySchema>;

export const TeacherCohortsResponseSchema = z.object({
  cohorts: z.array(TeacherCohortSummarySchema),
});
export type TeacherCohortsResponse = z.infer<typeof TeacherCohortsResponseSchema>;

export const TeacherOverviewConceptSchema = z.object({
  id: ConceptIdSchema,
  title: z.string(),
  studentTitle: z.string(),
  unitId: z.string(),
  unitTitle: z.string(),
  source: z.enum(["curated", "generated"]),
});

export const TeacherOverviewCellSchema = z.object({
  conceptId: ConceptIdSchema,
  status: BeliefStatusSchema,
  reliability: ReliabilitySchema,
  independentN: z.number().int(),
  activeMisconceptionsN: z.number().int(),
  practiceStatus: PracticeStatusSchema,
});

export const TeacherOverviewStudentSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  username: z.string(),
  status: z.string(),
  sparksTotal: z.number().int(),
  demonstratedCount: z.number().int(),
  needsSupportCount: z.number().int(),
  openFlagsCount: z.number().int(),
  lastActiveAt: z.string().nullable(),
  cells: z.record(z.string(), TeacherOverviewCellSchema),
  /** Class join: when this learner's current membership started. */
  joinedAt: z.string().nullable(),
  /** Joined in the last 7 days (the "New" chip). */
  isNew: z.boolean(),
  /** Signed up themselves and joined with the class's invite code. */
  selfJoined: z.boolean(),
  /** Whether this viewer may remove the learner (teachers: self-joined only; staff: anyone). */
  canRemove: z.boolean(),
});

export const TeacherCohortOverviewResponseSchema = z.object({
  cohort: TeacherCohortSummarySchema,
  concepts: z.array(TeacherOverviewConceptSchema),
  students: z.array(TeacherOverviewStudentSchema),
});
export type TeacherCohortOverviewResponse = z.infer<typeof TeacherCohortOverviewResponseSchema>;

export const TeacherSessionTimelineItemSchema = z.object({
  id: z.string(),
  mode: z.string(),
  worldId: WorldIdSchema.nullable(),
  worldTitle: z.string().nullable(),
  focusConceptId: ConceptIdSchema.nullable(),
  focusConceptTitle: z.string().nullable(),
  status: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  attemptsCount: z.number().int().nonnegative(),
  correctCount: z.number().int().nonnegative(),
  /**
   * E1.5: where this session's E1 evidence on AI-made items got its trust. A class approval is
   * `class_approved_by_you` when the viewing teacher approved it, else `class_approved`.
   */
  trustSources: z
    .array(z.enum(["computed", "graduated", "promoted", "class_approved", "class_approved_by_you"]))
    .optional(),
  plan: z.object({
    planId: z.string().nullable(),
    source: z.string(),
    intent: z.string().nullable(),
    movesUsed: z.array(z.string()),
  }),
});
export type TeacherSessionTimelineItem = z.infer<typeof TeacherSessionTimelineItemSchema>;

export const TeacherStudentDetailResponseSchema = z.object({
  cohort: z.object({
    id: z.string(),
    name: z.string(),
    grade: z.number().int(),
  }),
  student: z.object({
    id: z.string(),
    displayName: z.string(),
    username: z.string(),
    status: z.string(),
    sparksTotal: z.number().int(),
  }),
  beliefs: z.array(
    z.object({
      conceptId: ConceptIdSchema,
      title: z.string(),
      status: BeliefStatusSchema,
      reliability: ReliabilitySchema,
      independentN: z.number().int(),
      independentCorrectN: z.number().int(),
      activeMisconceptionIds: z.array(z.string()),
    }),
  ),
  practiceStatuses: z.array(
    z.object({
      conceptId: ConceptIdSchema,
      title: z.string(),
      status: PracticeStatusSchema,
    }),
  ),
  sessions: z.array(TeacherSessionTimelineItemSchema),
  openFlags: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      summary: z.string(),
      sourceType: z.string(),
      sourceId: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type TeacherStudentDetailResponse = z.infer<typeof TeacherStudentDetailResponseSchema>;

export const TeacherFlagDtoSchema = z.object({
  id: z.string(),
  cohortId: z.string().nullable(),
  cohortName: z.string().nullable(),
  studentId: z.string().nullable(),
  studentDisplayName: z.string().nullable(),
  kind: z.string(),
  sourceType: z.string(),
  sourceId: z.string(),
  summary: z.string(),
  status: z.enum(["open", "resolved"]),
  resolutionNote: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
  packItemContext: z
    .object({
      packId: z.string(),
      packItemId: z.string(),
      packItemStatus: z.string(),
      disputesN: z.number().int(),
      promptPreview: z.string(),
      // E1.4: earned trust, and whether this class approved it / this viewer may approve it.
      trustStatus: z.string().optional(),
      classApproved: z.boolean().optional(),
      canApproveForClass: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});
export type TeacherFlagDto = z.infer<typeof TeacherFlagDtoSchema>;

export const TeacherFlagsResponseSchema = z.object({
  flags: z.array(TeacherFlagDtoSchema),
});
export type TeacherFlagsResponse = z.infer<typeof TeacherFlagsResponseSchema>;

export const ResolveFlagRequestSchema = z
  .object({
    resolutionNote: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type ResolveFlagRequest = z.infer<typeof ResolveFlagRequestSchema>;
