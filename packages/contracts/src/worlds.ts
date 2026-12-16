import { MessageRefSchema } from "./message-ref";
import { z } from "zod";
import { BeliefStatusSchema, ConceptIdSchema, ReliabilitySchema, WorldIdSchema } from "./domain";
import { PracticeStatusSchema } from "./intel";
import { ComebackCardDtoSchema, QuestDtoSchema } from "./session";

export const WorldStatusSchema = z.enum(["active", "paused", "archived"]);
export type WorldStatus = z.infer<typeof WorldStatusSchema>;

export const WorldOriginSchema = z.enum([
  "suggested",
  "typed",
  "browsed",
  "first_run",
  "migrated",
  "seeded",
  "class_assigned",
]);
export type WorldOrigin = z.infer<typeof WorldOriginSchema>;

export const CourseKindSchema = z.enum(["curated", "generated"]);
export const CourseStatusSchema = z.enum(["ready", "preparing", "unavailable"]);
export const CategoryGroupSchema = z.enum(["school", "explore"]);

export const CategoryDtoSchema = z.object({
  id: z.string(),
  group: CategoryGroupSchema,
  title: z.string(),
  icon: z.string(),
  colour: z.string(),
  ord: z.number(),
});
export type CategoryDto = z.infer<typeof CategoryDtoSchema>;

export const CategoriesResponseSchema = z.object({
  categories: z.array(CategoryDtoSchema),
});
export type CategoriesResponse = z.infer<typeof CategoriesResponseSchema>;

export const CourseSummaryDtoSchema = z.object({
  id: z.string(),
  kind: CourseKindSchema,
  categoryId: z.string(),
  categoryTitle: z.string().optional(),
  categoryColour: z.string().optional(),
  subjectId: z.string().nullable(),
  title: z.string(),
  studentTitle: z.string(),
  description: z.string(),
  icon: z.string(),
  gradeMin: z.number().nullable(),
  gradeMax: z.number().nullable(),
  status: CourseStatusSchema,
  conceptCount: z.number().optional(),
});
export type CourseSummaryDto = z.infer<typeof CourseSummaryDtoSchema>;

export const CoursesResponseSchema = z.object({
  courses: z.array(CourseSummaryDtoSchema),
});
export type CoursesResponse = z.infer<typeof CoursesResponseSchema>;

export const CatalogSuggestionItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("course"),
    id: z.string(),
    courseId: z.string(),
    title: z.string(),
    description: z.string(),
    categoryId: z.string(),
    categoryTitle: z.string(),
    colour: z.string(),
    icon: z.string(),
    gradeMin: z.number().nullable(),
    gradeMax: z.number().nullable(),
  }),
  z.object({
    kind: z.literal("explore_topic"),
    id: z.string(),
    title: z.string(),
    topicText: z.string(),
    description: z.string(),
    categoryId: z.string(),
    categoryTitle: z.string(),
    colour: z.string(),
    icon: z.string(),
  }),
]);
export type CatalogSuggestionItem = z.infer<typeof CatalogSuggestionItemSchema>;

export const CatalogSuggestionsResponseSchema = z.object({
  level: z.string(),
  aiAllowed: z.boolean(),
  /** A3 (E3.3): under 13 on own rules; the topic box searches the catalog instead. */
  catalogSearchOnly: z.boolean().default(false),
  suggestions: z.array(CatalogSuggestionItemSchema),
});
export type CatalogSuggestionsResponse = z.infer<typeof CatalogSuggestionsResponseSchema>;

export const WorldProgressSchema = z.object({
  done: z.number(),
  inProgress: z.number().optional(),
  notStarted: z.number().optional(),
  total: z.number(),
});

export const WorldNextStepSchema = z.object({
  conceptId: ConceptIdSchema,
  studentTitle: z.string(),
  status: BeliefStatusSchema.optional(),
});

export const WorldSummaryDtoSchema = z.object({
  id: WorldIdSchema,
  courseId: z.string(),
  title: z.string(),
  icon: z.string(),
  colour: z.string(),
  category: z.object({
    id: z.string(),
    title: z.string(),
    group: CategoryGroupSchema,
    colour: z.string(),
    icon: z.string(),
  }),
  status: WorldStatusSchema,
  origin: WorldOriginSchema,
  pinned: z.boolean(),
  courseStatus: CourseStatusSchema,
  kind: CourseKindSchema,
  progress: WorldProgressSchema,
  next: WorldNextStepSchema.nullable(),
  reviewsDue: z.number(),
  quickCheckDoneAt: z.string().nullable(),
  lastOpenedAt: z.string().nullable(),
  lastStudiedAt: z.string().nullable().optional(),
  /** E5 (I6): the learner's class has this world assigned ("From your teacher"; can't be put away). */
  assigned: z.boolean().optional(),
});
export type WorldSummaryDto = z.infer<typeof WorldSummaryDtoSchema>;

export const WorldsResponseSchema = z.object({
  worlds: z.array(WorldSummaryDtoSchema),
});
export type WorldsResponse = z.infer<typeof WorldsResponseSchema>;

/** Origins a learner may claim; class_assigned is set only by a teacher's assignment (E5). */
const LearnerWorldOriginSchema = WorldOriginSchema.exclude(["class_assigned"]);

export const CreateWorldRequestSchema = z.union([
  z.object({
    courseId: z.string().trim().min(1),
    origin: LearnerWorldOriginSchema.default("browsed"),
  }),
  z.object({
    topicText: z.string().trim().min(2).max(160),
    origin: LearnerWorldOriginSchema.default("typed"),
    /**
     * Session 15: the learner saw "Ready now" and asked for something else: skip catalog matching
     * (the topic gate and generation run as before).
     */
    skipCatalog: z.boolean().optional(),
  }),
]);
export type CreateWorldRequest = z.infer<typeof CreateWorldRequestSchema>;

/**
 * E3.2 (B1, B2): a recommendation shown after a guardrail line. `course`: a ready catalog course
 * (a staff-written alternative or a catalog search hit), opened by id. `topic`: a safe nearby title
 * from the gate, screened for the learner's tier; tapping it sends it through the gate again.
 */
export const GuardrailRecommendationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("course"),
    courseId: z.string(),
    title: z.string(),
    icon: z.string(),
    source: z.enum(["staff", "catalog"]),
  }),
  z.object({
    kind: z.literal("topic"),
    title: z.string().max(80),
    source: z.literal("suggestion"),
  }),
]);
export type GuardrailRecommendation = z.infer<typeof GuardrailRecommendationSchema>;

/** Session 15: a ready topic offered for a typed topic ("Ready now"); opened by course id. */
export const CatalogOfferSchema = z.object({
  courseId: z.string(),
  title: z.string(),
  icon: z.string(),
  /** catalog: a premade catalog topic; learner: a topic another learner's request created. */
  source: z.enum(["catalog", "learner"]),
  /** The typed text names this catalog topic exactly. */
  exact: z.boolean(),
});
export type CatalogOffer = z.infer<typeof CatalogOfferSchema>;

/**
 * Session 15: GET /api/v1/catalog/match?q=: ready topics close to a typed topic, offered before
 * anything is generated. The learner opens one (POST /api/v1/worlds with its courseId) or asks for
 * something else (POST with the text and skipCatalog). No model call.
 */
export const CatalogMatchResponseSchema = z.object({
  matches: z.array(CatalogOfferSchema).max(3),
});
export type CatalogMatchResponse = z.infer<typeof CatalogMatchResponseSchema>;

export const CreateWorldResponseSchema = z.discriminatedUnion("gated", [
  z.object({
    gated: z.literal(false),
    created: z.boolean(),
    world: WorldSummaryDtoSchema,
  }),
  z.object({
    gated: z.literal(true),
    checkId: z.string(),
    outcome: z.enum(["restricted", "blocked", "not_a_topic", "safety_concern"]),
    message: z.string(),
    /** The same line as an en.json key; the screen renders it (Session 9). */
    messageRef: MessageRefSchema,
    offerSolveWithMe: z.boolean(),
    /** E3.2: up to 3; always empty for safety_concern. */
    recommendations: z.array(GuardrailRecommendationSchema).max(3).default([]),
  }),
]);

export type CreateWorldResponse = z.infer<typeof CreateWorldResponseSchema>;

export const PatchWorldRequestSchema = z.object({
  status: WorldStatusSchema.optional(),
  pinned: z.boolean().optional(),
});
export type PatchWorldRequest = z.infer<typeof PatchWorldRequestSchema>;

export const WorldConceptItemDtoSchema = z.object({
  id: ConceptIdSchema,
  unitId: z.string(),
  title: z.string(),
  studentTitle: z.string(),
  description: z.string(),
  topoOrder: z.number(),
  status: BeliefStatusSchema,
  reliability: ReliabilitySchema,
  practiceStatus: PracticeStatusSchema.optional(),
  conceptSource: z.enum(["curated", "generated"]).optional(),
  /** SPEC §9: was demonstrated or retained and is now needs_support ("Let's refresh this"). */
  refresh: z.boolean().optional(),
  isBridge: z.boolean().optional(),
});
export type WorldConceptItemDto = z.infer<typeof WorldConceptItemDtoSchema>;

export const WorldUnitDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  ord: z.number(),
  concepts: z.array(WorldConceptItemDtoSchema),
});
export type WorldUnitDto = z.infer<typeof WorldUnitDtoSchema>;

export const UnitBossInfoDtoSchema = z.object({
  unitId: z.string(),
  unitTitle: z.string(),
  worldId: WorldIdSchema,
  name: z.string(),
  title: z.string(),
  unlocked: z.boolean(),
  unlockRule: z.string(),
  status: z.enum(["locked", "ready", "defeated", "retreated"]),
  totalConcepts: z.number(),
  developingOrMasteredCount: z.number(),
  lastResult: z
    .object({
      correctN: z.number(),
      totalN: z.number(),
      status: z.enum(["defeated", "retreated"]),
      at: z.string(),
    })
    .nullable()
    .optional(),
});
export type UnitBossInfoDto = z.infer<typeof UnitBossInfoDtoSchema>;

export const WorldDetailResponseSchema = z.object({
  world: WorldSummaryDtoSchema,
  description: z.string(),
  units: z.array(WorldUnitDtoSchema),
  bosses: z.array(UnitBossInfoDtoSchema),
  continueStep: WorldNextStepSchema.nullable(),
  isCourseComplete: z.boolean(),
});
export type WorldDetailResponse = z.infer<typeof WorldDetailResponseSchema>;

export const WorldMapNodeDtoSchema = z.object({
  id: ConceptIdSchema,
  unitId: z.string(),
  title: z.string(),
  studentTitle: z.string(),
  description: z.string(),
  topoOrder: z.number(),
  status: BeliefStatusSchema,
  reliability: ReliabilitySchema,
  practiceStatus: PracticeStatusSchema.optional(),
  conceptSource: z.enum(["curated", "generated"]).optional(),
  /** SPEC §9: was demonstrated or retained and is now needs_support ("Let's refresh this"). */
  refresh: z.boolean().optional(),
  independentN: z.number(),
  independentCorrectN: z.number(),
  prereqIds: z.array(ConceptIdSchema),
  isBridge: z.boolean(),
  bridgeCourseId: z.string().nullable().optional(),
  bridgeWorldId: WorldIdSchema.nullable().optional(),
  bridgeWorldTitle: z.string().nullable().optional(),
});
export type WorldMapNodeDto = z.infer<typeof WorldMapNodeDtoSchema>;

export const WorldMapResponseSchema = z.object({
  worldId: WorldIdSchema,
  courseId: z.string(),
  title: z.string(),
  colour: z.string(),
  icon: z.string(),
  units: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      ord: z.number(),
    }),
  ),
  nodes: z.array(WorldMapNodeDtoSchema),
  edges: z.array(
    z.object({
      prereqId: ConceptIdSchema,
      conceptId: ConceptIdSchema,
    }),
  ),
});
export type WorldMapResponse = z.infer<typeof WorldMapResponseSchema>;

export const MyMapWorldDtoSchema = z.object({
  id: WorldIdSchema,
  courseId: z.string(),
  title: z.string(),
  icon: z.string(),
  colour: z.string(),
  status: WorldStatusSchema,
  courseStatus: CourseStatusSchema,
  kind: CourseKindSchema.optional(),
  counts: z.object({
    retained: z.number(),
    demonstrated: z.number(),
    developing: z.number(),
    needsSupport: z.number(),
    notAssessed: z.number(),
    total: z.number(),
  }),
  practiceCounts: z
    .object({
      unexplored: z.number(),
      explored: z.number(),
      practising: z.number(),
      confident: z.number(),
      total: z.number(),
    })
    .optional(),
  /** Concepts showing "Let's refresh this" (SPEC §9). */
  refreshCount: z.number().optional(),
  lastOpenedAt: z.string().nullable(),
});
export type MyMapWorldDto = z.infer<typeof MyMapWorldDtoSchema>;

export const BridgeLinkDtoSchema = z.object({
  fromWorldId: WorldIdSchema,
  toWorldId: WorldIdSchema,
  conceptId: ConceptIdSchema,
  targetConceptId: ConceptIdSchema,
});
export type BridgeLinkDto = z.infer<typeof BridgeLinkDtoSchema>;

export const MyMapResponseSchema = z.object({
  worlds: z.array(MyMapWorldDtoSchema),
  bridgeLinks: z.array(BridgeLinkDtoSchema),
});
export type MyMapResponse = z.infer<typeof MyMapResponseSchema>;

export const WorldBossesResponseSchema = z.object({
  worldId: WorldIdSchema,
  bosses: z.array(UnitBossInfoDtoSchema),
});
export type WorldBossesResponse = z.infer<typeof WorldBossesResponseSchema>;

export const StartUnitBossRequestSchema = z.object({
  worldId: WorldIdSchema,
});
export type StartUnitBossRequest = z.infer<typeof StartUnitBossRequestSchema>;

export const WeekRhythmDaySchema = z.object({
  date: z.string(),
  label: z.string(),
  active: z.boolean(),
});

export const MethodPhaseResumeSchema = z.enum([
  "preview",
  "show",
  "guide",
  "solo",
  "reflect",
  "advance",
]);

export const DashboardRecentWinSchema = z.object({
  conceptId: ConceptIdSchema,
  studentTitle: z.string(),
  worldId: WorldIdSchema.nullable(),
  worldTitle: z.string().nullable(),
  masteredAt: z.string(),
});

export const DashboardSummarySchema = z.object({
  reviewsDueToday: z.number(),
  streakAndTime: z.object({
    daysLearnedThisWeek: z.number(),
    bestRunDays: z.number(),
    minutesThisWeek: z.number(),
    lessonsFinished: z.number(),
  }),
  achievements: z.object({
    sparksTotal: z.number(),
    comebackCardsCount: z.number(),
    recentWins: z.array(DashboardRecentWinSchema),
    mistakesFixedCount: z.number(),
  }),
});

export const WorldsHomeResponseSchema = z.object({
  student: z.object({
    id: z.string(),
    displayName: z.string(),
    cohortName: z.string().nullable().optional(),
    /** E3.5: the voice band for this learner's own screens (child | teen | adult). */
    audience: z.enum(["child", "teen", "adult"]).optional(),
    sparksTotal: z.number(),
    onboardedAt: z.string().nullable().optional(),
    learnerLevel: z.string().nullable().optional(),
  }),
  continue: z
    .object({
      worldId: WorldIdSchema,
      worldTitle: z.string(),
      worldIcon: z.string(),
      worldColour: z.string(),
      next: WorldNextStepSchema.nullable(),
      resumePhase: MethodPhaseResumeSchema.nullable().optional(),
      activeSession: z
        .object({
          id: z.string(),
          mode: z.string(),
          focusConceptId: ConceptIdSchema.nullable().optional(),
          stepSeq: z.number(),
        })
        .nullable()
        .optional(),
    })
    .nullable(),
  quest: QuestDtoSchema.nullable(),
  worlds: z.array(WorldSummaryDtoSchema),
  suggestions: z.array(CatalogSuggestionItemSchema).optional(),
  aiAllowed: z.boolean(),
  /** A3 (E3.3): under 13 on own rules; the topic box searches the catalog instead. */
  catalogSearchOnly: z.boolean().default(false),
  aiNoticeUpgradePending: z.boolean().optional(),
  comebackCards: z.array(ComebackCardDtoSchema),
  sparks: z.object({
    total: z.number(),
    recentAwarded: z.number(),
  }),
  weekRhythm: z.array(WeekRhythmDaySchema),
  dashboard: DashboardSummarySchema.optional(),
});
export type WorldsHomeResponse = z.infer<typeof WorldsHomeResponseSchema>;

/** E3.3: GET /api/v1/catalog/search?q= — ready catalog courses matching the words (no model). */
export const CatalogSearchResponseSchema = z.object({
  results: z.array(
    z.object({
      courseId: z.string(),
      title: z.string(),
      description: z.string(),
      icon: z.string(),
    }),
  ),
});
export type CatalogSearchResponse = z.infer<typeof CatalogSearchResponseSchema>;
