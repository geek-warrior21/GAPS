import { z } from "zod";
import { IntelModeSchema } from "./intel";

export const AdminPlanSummaryDtoSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  worldId: z.string().nullable(),
  cohortId: z.string().nullable(),
  cohortName: z.string().nullable(),
  conceptId: z.string(),
  conceptTitle: z.string().nullable(),
  mode: z.string(),
  status: z.string(),
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  fallbackUsed: z.boolean(),
  repairCount: z.number().int(),
  latencyMs: z.number().int(),
  costMicroInr: z.number(),
  intent: z.string().nullable(),
  validationOk: z.boolean(),
  validationErrorsCount: z.number().int(),
  createdAt: z.string(),
  activatedAt: z.string().nullable(),
});
export type AdminPlanSummaryDto = z.infer<typeof AdminPlanSummaryDtoSchema>;

export const AdminPlansListResponseSchema = z.object({
  plans: z.array(AdminPlanSummaryDtoSchema),
  cohorts: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      grade: z.number().int(),
      intelMode: IntelModeSchema,
    }),
  ),
});
export type AdminPlansListResponse = z.infer<typeof AdminPlansListResponseSchema>;

export const AdminRenderedBeatPreviewSchema = z.object({
  beatId: z.string(),
  purpose: z.string(),
  action: z.string(),
  conceptId: z.string(),
  screen: z.unknown(),
});

/** A staff member's current §A17 rating of a plan (full rubric contracts: ./plan-ratings). */
export const AdminPlanRatingDtoSchema = z.object({
  scores: z.record(z.string(), z.number().int().min(1).max(4)),
  teacherWouldDo: z.boolean(),
  harmful: z.boolean(),
  note: z.string().nullable(),
  ratedAt: z.string(),
});
export type AdminPlanRatingDto = z.infer<typeof AdminPlanRatingDtoSchema>;

export const AdminPlanDetailResponseSchema = z.object({
  planRow: AdminPlanSummaryDtoSchema,
  myRating: AdminPlanRatingDtoSchema.nullable(),
  ratingsCount: z.number().int(),
  basis: z.unknown(),
  snapshot: z.unknown(),
  plan: z.unknown(),
  validation: z.unknown(),
  renderedScreens: z.array(AdminRenderedBeatPreviewSchema),
  sessions: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      stepSeq: z.number().int(),
      startedAt: z.string(),
      endedAt: z.string().nullable(),
    }),
  ),
  traces: z.array(
    z.object({
      id: z.string(),
      sessionId: z.string(),
      situation: z.string().nullable(),
      source: z.string(),
      beatId: z.string().nullable(),
      moveId: z.string().nullable(),
      phase: z.string().nullable().optional(),
      ruleFired: z.string().nullable().optional(),
      fallbackUsed: z.boolean(),
      latencyMs: z.number().int(),
      result: z.unknown(),
      createdAt: z.string(),
    }),
  ),
});
export type AdminPlanDetailResponse = z.infer<typeof AdminPlanDetailResponseSchema>;

export const AdminPackSummaryDtoSchema = z.object({
  id: z.string(),
  courseId: z.string().nullable(),
  courseTitle: z.string().nullable(),
  conceptId: z.string(),
  conceptTitle: z.string().nullable(),
  version: z.number().int(),
  gradeBand: z.string(),
  locale: z.string(),
  tier: z.string(),
  reviewStatus: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  criticPass: z.boolean(),
  /** Open staff flags on the pack's items (E1 follow-ups: promoted items meeting a pull condition). */
  staffFlagsCount: z.number().int().optional(),
  itemsCount: z.number().int(),
  activeCount: z.number().int(),
  quarantinedCount: z.number().int(),
  retiredCount: z.number().int(),
  disputesCount: z.number().int(),
  createdAt: z.string(),
});
export type AdminPackSummaryDto = z.infer<typeof AdminPackSummaryDtoSchema>;

export const AdminPacksListResponseSchema = z.object({
  packs: z.array(AdminPackSummaryDtoSchema),
  regradeSummary: z.object({
    pending: z.number().int(),
    running: z.number().int(),
    done: z.number().int(),
    failed: z.number().int(),
  }),
});
export type AdminPacksListResponse = z.infer<typeof AdminPacksListResponseSchema>;

export const AdminPackDetailResponseSchema = z.object({
  pack: AdminPackSummaryDtoSchema,
  critic: z.unknown(),
  items: z.array(
    z.object({
      id: z.string(),
      itemRefId: z.string(),
      kind: z.string(),
      difficulty: z.number().int(),
      prompt: z.unknown(),
      hints: z.unknown(),
      workedExample: z.unknown(),
      visual: z.unknown(),
      visualRole: z.string(),
      solver: z.unknown(),
      critic: z.unknown(),
      tier: z.string(),
      status: z.string(),
      disputesN: z.number().int(),
      reviewedAt: z.string().nullable(),
      // Earned trust (E1.4, INTELLIGENCE §A20.14).
      trustStatus: z.string(),
      trustRuleVersion: z.string(),
      trustChangedAt: z.string().nullable(),
      trustStats: z.unknown(),
      classApprovals: z.number().int(),
      staffFlags: z.array(z.object({ id: z.string(), summary: z.string(), createdAt: z.string() })),
      trustHistory: z.array(
        z.object({
          from: z.string().nullable(),
          to: z.string(),
          reason: z.string(),
          ruleVersion: z.string(),
          stats: z.unknown(),
          actorId: z.string().nullable(),
          at: z.string(),
        }),
      ),
    }),
  ),
  explanations: z.array(
    z.object({
      id: z.string(),
      route: z.string(),
      body: z.unknown(),
      visual: z.unknown(),
    }),
  ),
  misconceptions: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      title: z.string(),
      studentFeedback: z.string(),
      teacherNote: z.string(),
    }),
  ),
  disputeBreakdown: z.array(
    z.object({
      reason: z.string(),
      count: z.number().int(),
    }),
  ),
  regradeJobs: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      attempts: z.number().int(),
      lastError: z.string().nullable(),
      createdAt: z.string(),
      completedAt: z.string().nullable(),
    }),
  ),
});
export type AdminPackDetailResponse = z.infer<typeof AdminPackDetailResponseSchema>;

export const UpdateCohortIntelSettingsRequestSchema = z
  .object({
    intelMode: IntelModeSchema,
    exploreEnabled: z.boolean(),
    exploreRequestsEnabled: z.boolean(),
    allowBetaComponents: z.boolean(),
    aiEnabled: z.boolean().optional(),
    /** E3.4: the class searches the catalog instead of typing topics. Omitted = unchanged. */
    catalogOnly: z.boolean().optional(),
  })
  .strict();
export type UpdateCohortIntelSettingsRequest = z.infer<
  typeof UpdateCohortIntelSettingsRequestSchema
>;

export const CohortIntelSettingsDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  grade: z.number().int(),
  aiEnabled: z.boolean(),
  intelMode: IntelModeSchema,
  exploreEnabled: z.boolean(),
  exploreRequestsEnabled: z.boolean(),
  allowBetaComponents: z.boolean(),
  catalogOnly: z.boolean().default(false),
});
export type CohortIntelSettingsDto = z.infer<typeof CohortIntelSettingsDtoSchema>;

export const AdminIntelMetricsResponseSchema = z.object({
  plans: z.object({
    total: z.number().int(),
    firstPassValidCount: z.number().int(),
    afterRepairValidCount: z.number().int(),
    firstPassValidityRate: z.number().nullable(),
    afterRepairValidityRate: z.number().nullable(),
    fallbackCount: z.number().int(),
    fallbackRate: z.number().nullable(),
    latencyP50Ms: z.number().nullable(),
    latencyP95Ms: z.number().nullable(),
    replansPerSession: z.number().nullable(),
    /** Plan-written lines replaced on screen because they stated the item's answer (F1). */
    leaksBlocked: z.number().int(),
    stepsBySource: z.record(z.string(), z.number().int()),
    moveUsage: z.array(z.object({ moveId: z.string(), count: z.number().int() })),
    explorationRate: z.number().nullable(),
    costPerVerifiedSessionInr: z.number().nullable(),
    costByPurposeInr: z.record(z.string(), z.number()),
  }),
  explore: z.object({
    topicChecksByOutcome: z.record(z.string(), z.number().int()),
    generationAcceptanceRate: z.number().nullable(),
    solverDisagreementRate: z.number().nullable(),
    criticFailureCodes: z.record(z.string(), z.number().int()),
    disputesPer100Served: z.number().nullable(),
    promotedPacksCount: z.number().int(),
    promotedItemsCount: z.number().int(),
    regradePendingCount: z.number().int(),
  }),
  vcgAndFrustrationByMode: z.array(
    z.object({
      intelMode: z.string(),
      sessionsCount: z.number().int(),
      verifiedCorrectGain: z.number().int(),
      frustrationExits: z.number().int(),
    }),
  ),
  cohorts: z.array(CohortIntelSettingsDtoSchema),
  individualIntelMode: IntelModeSchema,
  /** E2.4: month-to-date AI spend against the monthly cap (H5), and the B4 daily topic cap. */
  budget: z
    .object({
      monthToDateInr: z.number(),
      capInr: z.number(),
      percentUsed: z.number(),
      warning: z.enum(["none", "50", "80", "cap"]),
      daysLeft: z.number().int(),
      dailyTopicCap: z.object({
        cap: z.number().int().nullable(),
        avgTopicCostInr: z.number(),
        costSource: z.enum(["estimate", "measured"]),
        remainingInr: z.number(),
        computedAt: z.string(),
      }),
      /** Session 11: the provider's last 402 (credit used up) and the pause it caused. */
      providerCredit: z
        .object({ exhaustedAt: z.string().nullable(), pausedUntil: z.string().nullable() })
        .optional(),
    })
    .optional(),
  /** Session 10: graduation thresholds (environment settings) and the rule version, read-only. */
  trust: z
    .object({
      ruleVersion: z.string().nullable(),
      invalid: z.string().nullable(),
      graduation: z.array(
        z.object({
          key: z.enum(["minAnswers", "minDistinctLearners", "minDiscrimination", "minP", "maxP"]),
          setting: z.string(),
          value: z.number().nullable(),
          defaultValue: z.number(),
        }),
      ),
    })
    .optional(),
  /** Session 10: database size against the host limit, step speed, and the last tick. */
  ops: z
    .object({
      db: z.object({
        sizeMb: z.number(),
        limitMb: z.number().nullable(),
        percent: z.number().nullable(),
        level: z.enum(["ok", "amber", "red", "unknown"]),
      }),
      stepSpeed: z.object({
        budgetP95Ms: z.number(),
        windowDays: z.number(),
        kinds: z.array(
          z.object({
            kind: z.enum(["attempt", "advance"]),
            count: z.number(),
            p50Ms: z.number().nullable(),
            p95Ms: z.number().nullable(),
            overBudget: z.boolean(),
          }),
        ),
      }),
      lastTickAt: z.string().nullable(),
    })
    .optional(),
  /** E3.2: topic gate outcomes per IST day by tier (last 7 days), flagged above 3× the 7-day average. */
  gateMonitoring: z
    .object({
      days: z.array(
        z.object({
          day: z.string(),
          tier: z.enum(["under_18", "adult"]),
          outcome: z.enum(["allowed", "restricted", "blocked", "not_a_topic", "safety_concern"]),
          count: z.number().int(),
          sevenDayAverage: z.number(),
          flagged: z.boolean(),
        }),
      ),
      flaggedCount: z.number().int(),
    })
    .optional(),
  /** E2.2: the configured model pair and whether it breaks the different-families rule. */
  models: z
    .object({
      provider: z.string(),
      writer: z.object({ model: z.string(), family: z.string() }).nullable(),
      checker: z.object({ model: z.string(), family: z.string() }).nullable(),
      sameFamily: z.boolean(),
      roleSettingsVersion: z.string(),
      /** E2.3 (H6): written terms; learner data reaches a model only when `confirmed`. */
      providerTerms: z
        .object({
          provider: z.string().nullable(),
          noRetention: z.boolean(),
          noTraining: z.boolean(),
          confirmedOn: z.string().nullable(),
          region: z.string().nullable(),
          /** Session 11: the privacy policy the founders read, and when they checked it. */
          privacyPolicyUrl: z.string().nullable(),
          policyCheckedOn: z.string().nullable(),
          confirmed: z.boolean(),
        })
        .optional(),
      /** E2 follow-ups: replies cut off by the output cap this IST month, per purpose. */
      cutOffs: z
        .array(
          z.object({
            purpose: z.string(),
            role: z.enum(["writer", "checker"]),
            count: z.number().int(),
            cap: z.number().int().nullable(),
          }),
        )
        .optional(),
    })
    .optional(),
});
export type AdminIntelMetricsResponse = z.infer<typeof AdminIntelMetricsResponseSchema>;

export const AdminIntelGateCheckSchema = z.object({
  id: z.string(),
  label: z.string(),
  pass: z.boolean(),
  actual: z.string(),
  target: z.string(),
});

export const AdminIntelGateResponseSchema = z.object({
  cohortId: z.string(),
  cohortName: z.string(),
  overallPass: z.boolean(),
  checks: z.array(AdminIntelGateCheckSchema),
});
export type AdminIntelGateResponse = z.infer<typeof AdminIntelGateResponseSchema>;

/** E2.4 (H5): staff raise the monthly AI budget cap (audit-logged; lowering is not offered). */
export const RaiseAiBudgetRequestSchema = z
  .object({ capInr: z.number().positive().max(10_000_000) })
  .strict();
export type RaiseAiBudgetRequest = z.infer<typeof RaiseAiBudgetRequestSchema>;

/** Staff setting for learners without a class (INTELLIGENCE §A20.4): `individual_intel_mode`. */
export const UpdateIndividualIntelModeRequestSchema = z.object({ mode: IntelModeSchema }).strict();
export type UpdateIndividualIntelModeRequest = z.infer<
  typeof UpdateIndividualIntelModeRequestSchema
>;

/** E3.2 (B2): staff-written alternatives for restricted topics, managed on /console/intel. */
export const RestrictedAlternativesResponseSchema = z.object({
  entries: z.array(
    z.object({
      restrictedKey: z.string(),
      label: z.string(),
      course: z.object({ id: z.string(), title: z.string(), status: z.string() }).nullable(),
    }),
  ),
});
export type RestrictedAlternativesResponse = z.infer<typeof RestrictedAlternativesResponseSchema>;

export const SetRestrictedAlternativeRequestSchema = z.object({
  restrictedKey: z.string().trim().min(1).max(40),
  /** null removes the mapping. */
  courseId: z.string().trim().min(1).max(120).nullable(),
});
export type SetRestrictedAlternativeRequest = z.infer<typeof SetRestrictedAlternativeRequestSchema>;

/**
 * Session 15: /console/catalog, the premade topic catalog's coverage. Counts and metadata only;
 * the typed-topic share comes from typed_topic_outcomes (no learner, no text).
 */
export const AdminCatalogTopicRowSchema = z.object({
  slug: z.string(),
  title: z.string(),
  level: z.string(),
  subject: z.string(),
  priority: z.number().int(),
  planStatus: z.string(),
  /** Session 16 (A2): plan (built from the title) or curated (a staff-made catalog course). */
  source: z.enum(["plan", "curated"]),
  buildStatus: z.enum(["planned", "building", "built", "failed"]),
  buildError: z.string().nullable(),
  costInr: z.number(),
  courseId: z.string().nullable(),
  /** Active questions per concept. */
  concepts: z.array(
    z.object({
      conceptId: z.string(),
      title: z.string(),
      questions: z.number().int(),
      /** Questions that count for mastery now (computed, graduated or promoted). */
      counting: z.number().int(),
    }),
  ),
  /** Share of the topic's active questions that count for mastery (null with none). */
  countingShare: z.number().nullable(),
  /** Staff approved this content (its current hash) for under-13 use. */
  reviewedForUnder13: z.boolean(),
});
export type AdminCatalogTopicRow = z.infer<typeof AdminCatalogTopicRowSchema>;

export const AdminCatalogCoverageResponseSchema = z.object({
  counts: z.object({
    planned: z.number().int(),
    building: z.number().int(),
    built: z.number().int(),
    failed: z.number().int(),
    reviewedForUnder13: z.number().int(),
  }),
  spentInr: z.number(),
  budgetInr: z.number(),
  typed: z.object({
    days: z.number().int(),
    catalog: z.number().int(),
    existing: z.number().int(),
    generated: z.number().int(),
    gated: z.number().int(),
    /** catalog ÷ (catalog + existing + generated); null with none. */
    catalogShare: z.number().nullable(),
  }),
  topics: z.array(AdminCatalogTopicRowSchema),
});
export type AdminCatalogCoverageResponse = z.infer<typeof AdminCatalogCoverageResponseSchema>;

/** Session 15: a built catalog topic as staff read it before approving it for under-13 use. */
export const AdminCatalogTopicReviewSchema = z.object({
  slug: z.string(),
  title: z.string(),
  level: z.string(),
  subject: z.string(),
  syllabusRef: z.string(),
  contentHash: z.string(),
  /** reviewed | needs_changes | changed (approved before, content since changed) | draft. */
  state: z.enum(["reviewed", "needs_changes", "changed", "draft"]),
  decision: z
    .object({ reviewerName: z.string(), at: z.string(), note: z.string().nullable() })
    .nullable(),
  concepts: z.array(
    z.object({
      conceptId: z.string(),
      title: z.string(),
      objective: z.string(),
      explanations: z.array(z.string()),
      misconceptions: z.array(z.string()),
      questions: z.array(
        z.object({
          id: z.string(),
          difficulty: z.number().int(),
          prompt: z.string(),
          answer: z.string(),
          hints: z.array(z.string()),
          workedExample: z.array(z.string()),
          trustStatus: z.string(),
        }),
      ),
    }),
  ),
});
export type AdminCatalogTopicReview = z.infer<typeof AdminCatalogTopicReviewSchema>;
