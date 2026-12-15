import { z } from "zod";
import { AUDIENCE_BANDS, ConsentScopeSchema, LearnerLevelSchema } from "./auth";
import {
  AttemptModeSchema,
  AttemptOutcomeSchema,
  BeliefStatusSchema,
  ConceptIdSchema,
  MisconceptionIdSchema,
  PackItemIdSchema,
  PlanIdSchema,
  ReliabilitySchema,
  StudentIdSchema,
  TeachingActionSchema,
  WorldIdSchema,
} from "./domain";
import { VisualSpecSchema } from "./visuals";

export type AttemptMode = z.infer<typeof AttemptModeSchema>;
export type AttemptOutcome = z.infer<typeof AttemptOutcomeSchema>;
export type BeliefStatus = z.infer<typeof BeliefStatusSchema>;
export type Reliability = z.infer<typeof ReliabilitySchema>;

export const SubjectIdSchema = z.enum(["MATH", "SCI", "ENG", "SST", "HINDI", "COMP", "EXPLORE"]);
export type SubjectId = z.infer<typeof SubjectIdSchema>;

export const ConceptSourceSchema = z.enum(["curated", "generated"]);
export type ConceptSource = z.infer<typeof ConceptSourceSchema>;

export const VerifiabilitySchema = z.enum(["exact", "keyed", "open"]);
export type Verifiability = z.infer<typeof VerifiabilitySchema>;

export const SafetyClassSchema = z.enum(["general", "curated_only"]);
export type SafetyClass = z.infer<typeof SafetyClassSchema>;

export const ContentTierSchema = z.enum(["T1", "T2", "T3", "T4"]);
export type ContentTier = z.infer<typeof ContentTierSchema>;

export const EvidenceGradeSchema = z.enum(["E1", "E2", "E3"]);
export type EvidenceGrade = z.infer<typeof EvidenceGradeSchema>;

export const ACTIVE_PRACTICE_STATUSES = ["explored", "practising", "confident"] as const;
export const PracticeStatusSchema = z.enum(["unexplored", ...ACTIVE_PRACTICE_STATUSES]);
export type PracticeStatus = z.infer<typeof PracticeStatusSchema>;

export const IntelModeSchema = z.enum(["off", "shadow", "on"]);
export type IntelMode = z.infer<typeof IntelModeSchema>;

export const PlannerModeSchema = z.enum(["learn", "review", "explore"]);
export type PlannerMode = z.infer<typeof PlannerModeSchema>;

export const ModeSchema = AttemptModeSchema;
export type Mode = z.infer<typeof ModeSchema>;

export const IntelLlmPurposeSchema = z.enum([
  "plan",
  "plan_repair",
  "topic_gate",
  "topic_map",
  "author",
  "solve_check",
  "solve_check_writer",
  "critic",
  "rephrase",
]);
export type IntelLlmPurpose = z.infer<typeof IntelLlmPurposeSchema>;

export const PlanProviderSchema = z.enum([
  "disabled",
  "mock",
  "openai",
  "groq",
  "isoquant",
  "rules",
]);
export type PlanProvider = z.infer<typeof PlanProviderSchema>;

export const ALL_TEACHING_ACTIONS = [
  "DIAGNOSE",
  "EXPLAIN",
  "GIVE_HINT",
  "WORKED_EXAMPLE",
  "VISUALIZE",
  "REVIEW_PREREQUISITE",
  "GUIDED_PRACTICE",
  "INDEPENDENT_PRACTICE",
  "RETRIEVAL_REVIEW",
  "ADVANCE",
  "ASK_CLARIFICATION",
  "REQUEST_REVIEW",
  "PREVIEW",
  "REFLECT",
  "CHALLENGE",
  "BREAK",
  "CELEBRATE",
  "NUDGE",
] as const;
export { TeachingActionSchema };
export type IntelTeachingAction = z.infer<typeof TeachingActionSchema>;

export const SituationClassSchema = z.enum(["fixed", "fixed_action", "open", "progress"]);
export type SituationClass = z.infer<typeof SituationClassSchema>;

export const ALL_SITUATIONS = [
  "help_hint",
  "help_explain",
  "unparseable",
  "not_simplified",
  "budget_reached",
  "cold_concept",
  "repeated_miss_prereq",
  "escalate",
  "first_miss_misconception",
  "first_miss",
  "second_miss",
  "assisted_correct",
  "concept_demonstrated",
  "independent_correct",
  "session_start",
  "idle",
] as const;

export const SituationSchema = z.enum(ALL_SITUATIONS);
export type Situation = z.infer<typeof SituationSchema>;

export const SITUATION_CLASSES: Readonly<Record<Situation, SituationClass>> = {
  help_hint: "fixed_action",
  help_explain: "fixed_action",
  unparseable: "fixed",
  not_simplified: "fixed",
  budget_reached: "fixed_action",
  cold_concept: "fixed_action",
  repeated_miss_prereq: "open",
  escalate: "fixed",
  first_miss_misconception: "open",
  first_miss: "open",
  second_miss: "open",
  assisted_correct: "fixed_action",
  concept_demonstrated: "progress",
  independent_correct: "progress",
  session_start: "progress",
  idle: "open",
};

export const MOVE_SITUATIONS = [
  "repeated_miss_prereq",
  "first_miss_misconception",
  "first_miss",
  "second_miss",
  "idle",
  "independent_correct",
  "concept_demonstrated",
] as const;
export const MoveSituationSchema = z.enum(MOVE_SITUATIONS);
export type MoveSituation = z.infer<typeof MoveSituationSchema>;

export const FIXED_ACTION_SITUATIONS = [
  "help_hint",
  "help_explain",
  "budget_reached",
  "cold_concept",
  "assisted_correct",
] as const;
export const FixedActionSituationSchema = z.enum(FIXED_ACTION_SITUATIONS);
export type FixedActionSituation = z.infer<typeof FixedActionSituationSchema>;

export const ARC_ACTIONS = [
  "PREVIEW",
  "RETRIEVAL_REVIEW",
  "DIAGNOSE",
  "REVIEW_PREREQUISITE",
  "EXPLAIN",
  "VISUALIZE",
  "WORKED_EXAMPLE",
  "GUIDED_PRACTICE",
  "INDEPENDENT_PRACTICE",
  "CHALLENGE",
  "REFLECT",
  "CELEBRATE",
  "ADVANCE",
] as const;
export const ArcActionSchema = z.enum(ARC_ACTIONS);
export type ArcAction = z.infer<typeof ArcActionSchema>;

export const MOVE_FAMILIES = [
  "EXPLAIN_PICTURE",
  "EXPLAIN_EVERYDAY",
  "EXPLAIN_STEPS",
  "EXPLAIN_REFUTATION",
  "EXPLAIN_REPHRASE_AI",
  "HINT_TEXT",
  "HINT_VISUAL",
  "VISUALIZE",
  "WORKED_EXAMPLE",
  "WORKED_EXAMPLE_VISUAL",
  "PREREQ_LOOP",
  "PREVIEW_HOOK",
  "REFLECT",
] as const;
export const MoveFamilySchema = z.enum(MOVE_FAMILIES);
export type MoveFamily = z.infer<typeof MoveFamilySchema>;

export const COMPONENT_ROLES = [
  "frame",
  "item",
  "input",
  "visual",
  "teach",
  "scaffold",
  "reflect",
  "meta",
  "injected",
  "rules_only",
] as const;
export const ComponentRoleSchema = z.enum(COMPONENT_ROLES);
export type ComponentRole = z.infer<typeof ComponentRoleSchema>;

export const PLANNABLE_COMPONENT_IDS = [
  "text.frame",
  "goal.banner",
  "item.card",
  "visual.fraction_bar",
  "visual.number_line",
  "visual.area_model",
  "visual.table",
  "visual.bar_chart",
  "visual.timeline",
  "visual.flow",
  "media.image",
  "explain.card",
  "explain.rephrase",
  "explain.refutation",
  "hint.card",
  "worked_example.stepper",
  "reflect.confidence",
  "reflect.helped_most",
  "celebrate.moment",
  "nudge.toast",
  "break.offer",
  "summary.card",
] as const;

export const NON_PLANNABLE_COMPONENT_IDS = [
  "input.number",
  "input.fraction",
  "input.decimal",
  "input.comparison",
  "input.choice",
  "input.multi_select",
  "input.order",
  "input.match",
  "input.cloze",
  "input.quantity",
  "input.text_reader",
  "input.exemplar_compare",
  "input.answer_reason",
  "method.checklist_plan",
  "method.off_app_task",
  "feedback.panel",
  "progress.dots",
  "label.ai_made",
  "button.dispute",
  "game.quest_slot",
  "game.boss",
  "help.row",
  "tutor.chat",
] as const;

export const ALL_COMPONENT_IDS = [
  ...PLANNABLE_COMPONENT_IDS,
  ...NON_PLANNABLE_COMPONENT_IDS,
] as const;

export const PlannableComponentIdSchema = z.enum(PLANNABLE_COMPONENT_IDS);
export type PlannableComponentId = z.infer<typeof PlannableComponentIdSchema>;

export const ComponentIdSchema = z.enum(ALL_COMPONENT_IDS);
export type ComponentId = z.infer<typeof ComponentIdSchema>;

export const REF_PATTERNS = [
  "$item",
  "$reviewItem",
  "$prereqItem",
  "$challengeItem",
  "$hint.next",
  "$workedExample",
  "$explanation.picture",
  "$explanation.everyday",
  "$explanation.steps",
  "$explanation.requested",
  "$misconception.<id>",
  "$visual.current",
  "$visual.explanation",
  "$media.<assetId>",
  "$summary",
] as const;
export const RefPatternSchema = z.enum(REF_PATTERNS);
export type RefPattern = z.infer<typeof RefPatternSchema>;

export const STATIC_REFS = [
  "$item",
  "$reviewItem",
  "$prereqItem",
  "$challengeItem",
  "$hint.next",
  "$workedExample",
  "$explanation.picture",
  "$explanation.everyday",
  "$explanation.steps",
  "$explanation.requested",
  "$visual.current",
  "$visual.explanation",
  "$summary",
] as const;

export const RefSchema = z.union([
  z.enum(STATIC_REFS),
  z.string().regex(/^\$misconception\.[A-Za-z0-9_-]{1,80}$/, "Invalid misconception ref"),
  z.string().regex(/^\$media\.[A-Za-z0-9_.-]{1,80}$/, "Invalid media asset ref"),
]);
export type Ref = z.infer<typeof RefSchema>;

export type A11yRequirement = "altText" | "textAlternative" | "staticVariant";

export interface ComponentSpec<P = Record<string, unknown>> {
  readonly id: ComponentId;
  readonly version: number;
  readonly role: ComponentRole;
  readonly plannable: boolean;
  readonly props: z.ZodType<P>;
  readonly knobs: Record<string, readonly (string | boolean)[]>;
  readonly textProps?: Record<string, { readonly maxWords: number }>;
  readonly refs: readonly RefPattern[];
  readonly estSeconds: number;
  readonly modes: readonly Mode[];
  readonly subjects: "*" | readonly SubjectId[];
  readonly a11y: { readonly needs: readonly A11yRequirement[] };
  readonly fallbackId?: ComponentId;
  readonly status: "stable" | "beta";
}

export const INTEREST_IDS = [
  "cricket",
  "football",
  "kabaddi",
  "badminton",
  "cooking",
  "music",
  "dance",
  "drawing",
  "animals",
  "plants",
  "space",
  "cars_and_machines",
  "games",
  "stories",
  "festivals",
] as const;
export const InterestIdSchema = z.enum(INTEREST_IDS);
export type InterestId = z.infer<typeof InterestIdSchema>;

export const INTEREST_OPTIONS: readonly { readonly id: InterestId; readonly label: string }[] = [
  { id: "cricket", label: "Cricket" },
  { id: "football", label: "Football" },
  { id: "kabaddi", label: "Kabaddi" },
  { id: "badminton", label: "Badminton" },
  { id: "cooking", label: "Cooking" },
  { id: "music", label: "Music" },
  { id: "dance", label: "Dance" },
  { id: "drawing", label: "Drawing" },
  { id: "animals", label: "Animals" },
  { id: "plants", label: "Plants" },
  { id: "space", label: "Space" },
  { id: "cars_and_machines", label: "Cars and machines" },
  { id: "games", label: "Games" },
  { id: "stories", label: "Stories" },
  { id: "festivals", label: "Festivals" },
];

export const ReadingLevelSchema = z.enum(["simpler", "standard"]);
export type ReadingLevel = z.infer<typeof ReadingLevelSchema>;

export const SnapshotAgoSchema = z.enum(["today", "1d", "2-6d", "1-4w", "older"]);
export type SnapshotAgo = z.infer<typeof SnapshotAgoSchema>;

export const SecondsBandSchema = z.enum(["<30", "30-60", "60+"]);
export type SecondsBand = z.infer<typeof SecondsBandSchema>;

export const EstimateBandSchema = z.enum(["low", "mid", "high"]);
export type EstimateBand = z.infer<typeof EstimateBandSchema>;

export const SnapshotGradeBandSchema = z.union([
  z.number().int().min(6).max(12),
  z.literal("college"),
  z.literal("other"),
]);
export type SnapshotGradeBand = z.infer<typeof SnapshotGradeBandSchema>;

export const SnapshotInputKindSchema = z.enum([
  "number",
  "fraction",
  "mixed",
  "decimal",
  "comparison",
  "choice",
  "multi_select",
  "order",
  "match",
  "cloze",
  "quantity",
]);

export const SnapshotVisualTypeSchema = z.enum([
  "fraction_bar",
  "number_line",
  "area_model",
  "table",
  "bar_chart",
  "timeline",
  "flow",
  "media",
]);

export const ExplanationRouteSchema = z.enum(["picture", "everyday", "steps"]);

const SnapshotAccessibilitySchema = z
  .object({
    reducedMotion: z.boolean(),
    screenReader: z.boolean(),
  })
  .strict();

const SnapshotSessionSchema = z
  .object({
    mode: PlannerModeSchema,
    entry: z.enum(["continue", "start", "review", "explore", "replan"]),
    budgetSeconds: z.number().int().min(60).max(3600),
    replansLeft: z.number().int().min(0).max(2),
  })
  .strict();

const SnapshotFocusBeliefSchema = z
  .object({
    status: BeliefStatusSchema,
    estimateBand: EstimateBandSchema.nullable(),
    reliability: ReliabilitySchema,
    independentN: z.number().int().nonnegative(),
  })
  .strict();

const SnapshotActiveMisconceptionSchema = z
  .object({
    id: MisconceptionIdSchema,
    title: z.string().min(1).max(200),
    inLast4: z.number().int().nonnegative().max(4),
  })
  .strict();

const SnapshotAttemptSchema = z
  .object({
    ago: SnapshotAgoSchema,
    outcome: AttemptOutcomeSchema,
    assistance: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    misconceptionId: MisconceptionIdSchema.nullable(),
    templateId: z.string().min(1).max(160),
    secondsBand: SecondsBandSchema,
    parsedValue: z.string().max(64).optional(),
  })
  .strict();

const SnapshotFocusSchema = z
  .object({
    conceptId: ConceptIdSchema,
    studentTitle: z.string().min(1).max(200),
    verifiability: VerifiabilitySchema,
    belief: SnapshotFocusBeliefSchema.nullable(),
    practice: PracticeStatusSchema.nullable(),
    activeMisconceptions: z.array(SnapshotActiveMisconceptionSchema),
    recentAttempts: z.array(SnapshotAttemptSchema).max(8),
  })
  .strict();

const SnapshotPrerequisiteSchema = z
  .object({
    conceptId: ConceptIdSchema,
    status: BeliefStatusSchema,
    reliability: ReliabilitySchema,
  })
  .strict();

const SnapshotDueReviewSchema = z
  .object({
    conceptId: ConceptIdSchema,
    kind: z.enum(["warmup", "retention", "retry"]),
  })
  .strict();

const SnapshotPedagogyEvidenceSchema = z
  .object({
    move: MoveFamilySchema,
    tried: z.number().int().nonnegative(),
    followedByIndependentCorrect: z.number().int().nonnegative(),
  })
  .strict();

const SnapshotSelfReportSchema = z
  .object({
    helpedMost: z
      .object({
        picture: z.number().int().nonnegative().optional(),
        everyday: z.number().int().nonnegative().optional(),
        steps: z.number().int().nonnegative().optional(),
        example: z.number().int().nonnegative().optional(),
        hint: z.number().int().nonnegative().optional(),
      })
      .strict(),
  })
  .strict();

const SnapshotCohortPriorSchema = z
  .object({
    move: MoveFamilySchema,
    successRate: z.number().min(0).max(1),
    n: z.number().int().positive(),
  })
  .strict();

const SnapshotPaceSchema = z
  .object({
    secondsPerItemBand: SecondsBandSchema.nullable(),
    hintRequestRate: z.enum(["low", "medium", "high"]),
    typicalSessionMinutes: z.number().int().nonnegative(),
  })
  .strict();

const SnapshotTemplateSummarySchema = z
  .object({
    id: z.string().min(1).max(160),
    difficulty: z.array(z.union([z.literal(1), z.literal(2), z.literal(3)])).min(1),
    input: SnapshotInputKindSchema,
    tier: ContentTierSchema,
    visual: SnapshotVisualTypeSchema.nullable(),
  })
  .strict();

const SnapshotPackSummarySchema = z
  .object({
    countsByDifficulty: z
      .object({
        "1": z.number().int().nonnegative(),
        "2": z.number().int().nonnegative(),
        "3": z.number().int().nonnegative(),
      })
      .strict(),
    countsByKind: z
      .object(
        Object.fromEntries(
          SnapshotInputKindSchema.options.map((k) => [
            k,
            z.number().int().nonnegative().optional(),
          ]),
        ) as Record<z.infer<typeof SnapshotInputKindSchema>, z.ZodOptional<z.ZodNumber>>,
      )
      .strict(),
    visualTypes: z.array(SnapshotVisualTypeSchema),
  })
  .strict();

const SnapshotContentSchema = z
  .object({
    templates: z.array(SnapshotTemplateSummarySchema).optional(),
    packSummary: SnapshotPackSummarySchema.optional(),
    explanationRoutes: z.array(ExplanationRouteSchema),
    misconceptionRecords: z.array(
      z.union([
        MisconceptionIdSchema,
        z
          .object({
            id: MisconceptionIdSchema,
            title: z.string().min(1).max(200),
          })
          .strict(),
      ]),
    ),
    aiRephraseAllowed: z.boolean(),
  })
  .strict();

const INTERNAL_ID_RE = /(?:^|[\s:/,;])(usr|stu|coh|ses|att|evt|dec|wld|itm|qst|bos)_[A-Za-z0-9]+/;
const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}|$)/;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s()-]{7,}\d)/;

function collectStringIssues(
  value: unknown,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (typeof value === "string") {
    if (INTERNAL_ID_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "Internal ID must not appear inside a learner snapshot",
      });
    } else if (ISO_TIMESTAMP_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "Absolute date or timestamp must not appear inside a learner snapshot",
      });
    } else if (EMAIL_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "Email address must not appear inside a learner snapshot",
      });
    } else if (PHONE_RE.test(value)) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "Phone number must not appear inside a learner snapshot",
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStringIssues(item, [...path, index], ctx));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      collectStringIssues(v, [...path, k], ctx);
    }
  }
}

export const LearnerSnapshotSchema = z
  .object({
    schema: z.literal("gaps.snapshot/1"),
    ref: z.string().min(1).max(64),
    gradeBand: SnapshotGradeBandSchema,
    locale: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/, "Locale must match xx-XX"),
    readingLevel: ReadingLevelSchema,
    /** E3.5: the voice band (child | teen | adult), derived from age; never the age itself. */
    audience: z.enum(AUDIENCE_BANDS).optional(),
    interests: z.array(InterestIdSchema).max(3),
    accessibility: SnapshotAccessibilitySchema,
    session: SnapshotSessionSchema,
    focus: SnapshotFocusSchema,
    prerequisites: z.array(SnapshotPrerequisiteSchema),
    dueReviews: z.array(SnapshotDueReviewSchema),
    pedagogyEvidence: z.array(SnapshotPedagogyEvidenceSchema),
    selfReport: SnapshotSelfReportSchema,
    cohortPrior: z.array(SnapshotCohortPriorSchema),
    pace: SnapshotPaceSchema,
    content: SnapshotContentSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    collectStringIssues(data, [], ctx);
  });
export type LearnerSnapshot = z.infer<typeof LearnerSnapshotSchema>;

export const BeatPurposeSchema = z.enum([
  "hook",
  "retrieve",
  "activate",
  "teach",
  "model",
  "guided",
  "independent",
  "reflect",
  "celebrate",
  "summary",
]);
export type BeatPurpose = z.infer<typeof BeatPurposeSchema>;

export const BeatExitSchema = z.union([
  z.object({ once: z.literal(true) }).strict(),
  z.object({ items: z.number().int().positive().max(20) }).strict(),
  z.object({ independentCorrect: z.number().int().positive().max(20) }).strict(),
  z
    .object({
      demonstrated: z.literal(true),
      maxItems: z.number().int().positive().max(20),
    })
    .strict(),
]);
export type BeatExit = z.infer<typeof BeatExitSchema>;

export const ActionParamsSchema = z
  .object({
    conceptId: ConceptIdSchema.optional(),
    route: z.enum(["picture", "everyday", "steps", "refutation"]).optional(),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .strict();
export type ActionParams = z.infer<typeof ActionParamsSchema>;

export const DirectiveSchema = z
  .object({
    c: PlannableComponentIdSchema,
    props: z.record(z.string(), z.unknown()).optional(),
    ref: RefSchema.optional(),
  })
  .strict();
export type Directive = z.infer<typeof DirectiveSchema>;

export const ScreenSchema = z
  .object({
    components: z.array(DirectiveSchema).min(1).max(5),
  })
  .strict();
export type Screen = z.infer<typeof ScreenSchema>;

export const BeatSchema = z
  .object({
    id: z.string().min(1).max(64),
    purpose: BeatPurposeSchema,
    action: ArcActionSchema,
    params: ActionParamsSchema.optional(),
    screen: ScreenSchema,
    until: BeatExitSchema,
  })
  .strict();
export type Beat = z.infer<typeof BeatSchema>;

export const MoveWhenSchema = z
  .object({
    misconceptionId: MisconceptionIdSchema.optional(),
    tryNo: z.union([z.literal(1), z.literal(2)]).optional(),
    missesOnConceptGte: z.number().int().positive().optional(),
    consecutiveIndependentCorrectGte: z.number().int().positive().optional(),
  })
  .strict();
export type MoveWhen = z.infer<typeof MoveWhenSchema>;

export const MoveSchema = z
  .object({
    id: z.string().min(1).max(64),
    when: MoveWhenSchema.optional(),
    action: TeachingActionSchema,
    params: ActionParamsSchema.optional(),
    screen: ScreenSchema,
    maxUses: z.number().int().positive().max(10).optional(),
  })
  .strict();
export type Move = z.infer<typeof MoveSchema>;

export const MovesBySituationSchema = z
  .object({
    repeated_miss_prereq: z.array(MoveSchema).max(3).optional(),
    first_miss_misconception: z.array(MoveSchema).max(3).optional(),
    first_miss: z.array(MoveSchema).max(3).optional(),
    second_miss: z.array(MoveSchema).max(3).optional(),
    idle: z.array(MoveSchema).max(3).optional(),
    independent_correct: z.array(MoveSchema).max(3).optional(),
    concept_demonstrated: z.array(MoveSchema).max(3).optional(),
  })
  .strict();

export const PresentationBySituationSchema = z
  .object({
    help_hint: ScreenSchema.optional(),
    help_explain: ScreenSchema.optional(),
    budget_reached: ScreenSchema.optional(),
    cold_concept: ScreenSchema.optional(),
    assisted_correct: ScreenSchema.optional(),
  })
  .strict();

export const LessonPlanSchema = z
  .object({
    schema: z.literal("gaps.plan/1"),
    scope: z
      .object({
        conceptId: ConceptIdSchema,
        mode: PlannerModeSchema,
      })
      .strict(),
    intent: z.string().min(1).max(600),
    studentGoal: z.string().min(1).max(200),
    voice: z
      .object({
        mood: z.enum(["calm", "playful", "focused"]),
        theme: InterestIdSchema.nullable(),
        readingLevel: ReadingLevelSchema,
        feedback: z.enum(["brief", "detailed"]),
      })
      .strict(),
    itemPolicy: z
      .object({
        difficultyStart: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        stepUpAfter: z.union([z.literal(2), z.literal(3)]),
        stepDownAfterMisses: z.union([z.literal(2), z.literal(3)]),
        preferTemplates: z.array(z.string().min(1).max(160)).max(20),
      })
      .strict(),
    pacing: z
      .object({
        reflectEveryItems: z.number().int().min(5).max(30),
        maxExplanations: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        breakAfterMisses: z.union([z.literal(3), z.literal(4)]),
      })
      .strict(),
    arc: z.array(BeatSchema).min(2).max(10),
    moves: MovesBySituationSchema,
    presentation: PresentationBySituationSchema,
  })
  .strict();
export type LessonPlan = z.infer<typeof LessonPlanSchema>;

export const PlanBasisSchema = z
  .object({
    studentId: StudentIdSchema,
    worldId: WorldIdSchema,
    conceptId: ConceptIdSchema,
    mode: PlannerModeSchema,
    contentVersion: z.number().int().positive(),
    policyVersion: z.string().min(1),
    promptVersion: z.string().min(1),
    focusStatus: BeliefStatusSchema,
    activeMisconceptions: z.array(MisconceptionIdSchema),
    prerequisiteStatuses: z.array(
      z
        .object({
          conceptId: ConceptIdSchema,
          status: BeliefStatusSchema,
        })
        .strict(),
    ),
    dueReviewConceptIds: z.array(ConceptIdSchema),
    interests: z.array(InterestIdSchema).max(3),
    readingLevel: ReadingLevelSchema,
    accessibility: SnapshotAccessibilitySchema,
  })
  .strict();
export type PlanBasis = z.infer<typeof PlanBasisSchema>;

export const StoredPlanSchema = LessonPlanSchema.extend({
  planId: PlanIdSchema,
  basis: PlanBasisSchema,
  policyVersion: z.string().min(1),
  provider: PlanProviderSchema,
  model: z.string().min(1),
  promptVersion: z.string().min(1),
}).strict();
export type StoredPlan = z.infer<typeof StoredPlanSchema>;

export const ConsentScopeCheckHelper = {
  includesPersonalization(consents: readonly z.infer<typeof ConsentScopeSchema>[]): boolean {
    return consents.includes("ai_personalization");
  },
  minLevel: LearnerLevelSchema,
};

export const AUTHOR_PROMPT_VERSION = "author-2.0" as const;
export const SOLVER_PROMPT_VERSION = "solve-2.0" as const;
export const CRITIC_PROMPT_VERSION = "critic-2.0" as const;

export function normalizeGradeBand(raw: string | number | null | undefined): SnapshotGradeBand {
  if (raw === "college" || raw === "other") return raw;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 6 && raw <= 12) {
    return raw as SnapshotGradeBand;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "college" || trimmed === "other") return trimmed;
    const n = Number.parseInt(trimmed, 10);
    if (Number.isInteger(n) && n >= 6 && n <= 12) {
      return n as SnapshotGradeBand;
    }
  }
  return "other";
}

/**
 * Formats Class 6–12, college, or plain-English beginner levels for C3–C7 prompts (§A20.3).
 */
export function formatGradeBandForPrompt(raw: string | number | null | undefined): string {
  const band = normalizeGradeBand(raw);
  if (typeof band === "number") {
    return `Class ${band}`;
  }
  if (band === "college") {
    return "first-year college";
  }
  return "a curious beginner, plain English";
}

export const PACK_ITEM_KINDS = [
  "choice",
  "multi_select",
  "order",
  "match",
  "cloze",
  "quantity",
] as const;
export const PackItemKindSchema = z.enum(PACK_ITEM_KINDS);
export type PackItemKind = z.infer<typeof PackItemKindSchema>;

export const PACK_VISUAL_TYPES = [
  "fraction_bar",
  "number_line",
  "area_model",
  "table",
  "bar_chart",
  "timeline",
  "flow",
] as const;
export const PackVisualTypeSchema = z.enum(PACK_VISUAL_TYPES);
export type PackVisualType = z.infer<typeof PackVisualTypeSchema>;

export const PackMisconceptionSchema = z
  .object({
    id: z.string().min(1).max(40),
    title: z.string().min(1).max(160),
    /** Shown when a learner picks an answer that comes from this misconception. */
    studentFeedback: z.string().min(1).max(500),
    teacherNote: z.string().min(1).max(300),
    /** Content standard v1: the true idea that replaces it (explain.refutation's "trueIdea"). */
    refutation: z.string().min(1).max(500),
    /** Content standard v1: the id of a choice question with an option that catches it. */
    diagnosticItemId: z.string().min(1).max(40),
  })
  .strict();
export type PackMisconception = z.infer<typeof PackMisconceptionSchema>;

export const PackExplanationSchema = z
  .object({
    route: ExplanationRouteSchema,
    body: z.string().min(1).max(900),
    visual: VisualSpecSchema.optional(),
  })
  .strict();
export type PackExplanation = z.infer<typeof PackExplanationSchema>;

export const PackOptionSchema = z
  .object({
    id: z.string().min(1).max(40),
    label: z.string().min(1).max(200),
  })
  .strict();
export type PackOption = z.infer<typeof PackOptionSchema>;

export const PackWorkedExampleSchema = z
  .object({
    prompt: z.string().min(1).max(400),
    steps: z.array(z.string().min(1).max(300)).min(2).max(6),
    result: z.string().min(1).max(200),
  })
  .strict();
export type PackWorkedExample = z.infer<typeof PackWorkedExampleSchema>;

/** Content standard v1: misconception ids a question targets (at most 4). */
const PackTargetsSchema = z.array(z.string().min(1).max(40)).max(4);

const PackItemCommonFields = {
  id: z.string().min(1).max(40),
  /** 1 warm-up, 2 core, 3 stretch (content standard v1). */
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /** Content standard v1: a short tag for the skill the question practises. */
  skill: z.string().min(1).max(40),
  targets: PackTargetsSchema,
  prompt: z.string().min(1).max(500),
  hints: z.tuple([
    z.string().min(1).max(200),
    z.string().min(1).max(200),
    z.string().min(1).max(200),
  ]),
  workedExample: PackWorkedExampleSchema,
  visual: VisualSpecSchema.optional(),
};

export const PackItemSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("choice"),
      ...PackItemCommonFields,
      options: z.array(PackOptionSchema).min(2).max(6),
      key: z.string().min(1).max(40),
      distractorMap: z.record(z.string(), z.string()),
      /** Numeric options only (§A20.14 computed lane): exact arithmetic whose value is the key. */
      expression: z.string().min(1).max(160).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("multi_select"),
      ...PackItemCommonFields,
      options: z.array(PackOptionSchema).min(2).max(6),
      key: z.array(z.string().min(1).max(40)).min(1),
      distractorMap: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("order"),
      ...PackItemCommonFields,
      options: z.array(PackOptionSchema).min(2).max(6),
      key: z.array(z.string().min(1).max(40)).min(2).max(6),
    })
    .strict(),
  z
    .object({
      kind: z.literal("match"),
      ...PackItemCommonFields,
      leftItems: z.array(PackOptionSchema).min(2).max(5),
      rightOptions: z.array(PackOptionSchema).min(2).max(5),
      key: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("cloze"),
      ...PackItemCommonFields,
      before: z.string().max(400),
      after: z.string().max(400),
      wordBank: z.array(z.string().min(1).max(80)).max(12).optional(),
      blanks: z
        .array(z.array(z.string().min(1).max(100)).min(1))
        .min(1)
        .max(3),
    })
    .strict(),
  z
    .object({
      kind: z.literal("quantity"),
      ...PackItemCommonFields,
      value: z.string().min(1).max(80),
      // An empty list means "no unit expected": a plain number (§A20.14).
      acceptedUnits: z.array(z.string().min(1).max(32)).max(8),
      interval: z
        .object({
          min: z.string().min(1).max(80),
          max: z.string().min(1).max(80),
        })
        .strict()
        .optional(),
      expression: z.string().min(1).max(160).optional(),
    })
    .strict(),
]);
export type PackItem = z.infer<typeof PackItemSchema>;

/** Content standard v1 §6: a number pattern's variable names (same rule as @gaps/domain). */
export const PACK_PATTERN_VARIABLE_NAME_RE = /^[a-z][a-z0-9_]{0,15}$/;
const PatternNumberSchema = z.string().min(1).max(24);

export const PackPatternVariableSchema = z.union([
  z
    .object({
      min: PatternNumberSchema,
      max: PatternNumberSchema,
      step: PatternNumberSchema.optional(),
      exclude: z.array(PatternNumberSchema).max(20).optional(),
    })
    .strict(),
  z.object({ values: z.array(PatternNumberSchema).min(1).max(60) }).strict(),
]);

/**
 * Content standard v1 §6: a number pattern. One stem with named variables, the values each may
 * take, an answer expression in the computed-lane expression language, a unit, and optional
 * distractor expressions (with distractors it is served as a choice question). Instances are the
 * pattern plus a seed; code computes every answer.
 */
export const PackPatternSchema = z
  .object({
    id: z.string().min(1).max(40),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    skill: z.string().min(1).max(40),
    targets: PackTargetsSchema,
    /** {name} shows a variable; {=expression} shows an exact value worked out from them. */
    stem: z.string().min(1).max(500),
    variables: z
      .record(z.string().regex(PACK_PATTERN_VARIABLE_NAME_RE), PackPatternVariableSchema)
      .refine((v) => Object.keys(v).length >= 1 && Object.keys(v).length <= 4, {
        message: "a pattern has 1 to 4 variables",
      }),
    constraints: z
      .array(
        z
          .object({
            expression: z.string().min(1).max(160),
            min: PatternNumberSchema.optional(),
            max: PatternNumberSchema.optional(),
            integer: z.boolean().optional(),
          })
          .strict(),
      )
      .max(4)
      .optional(),
    answer: z
      .object({
        expression: z.string().min(1).max(160),
        form: z.enum(["integer", "fraction", "decimal", "any"]),
        /** The unit a learner types after the number ("" for a plain number). */
        unit: z.string().max(32),
        min: PatternNumberSchema.optional(),
        max: PatternNumberSchema.optional(),
      })
      .strict(),
    distractors: z
      .array(
        z
          .object({
            expression: z.string().min(1).max(160),
            misconception: z.string().min(1).max(40),
          })
          .strict(),
      )
      .max(4)
      .optional(),
    hints: z.tuple([
      z.string().min(1).max(200),
      z.string().min(1).max(200),
      z.string().min(1).max(200),
    ]),
    workedExample: PackWorkedExampleSchema,
  })
  .strict();
export type PackPattern = z.infer<typeof PackPatternSchema>;

/**
 * The C5 pack, which is also a topic file's concept kit (content standard v1). Counts and word
 * limits are code checks in the author pipeline, so a failed element is dropped with a reason
 * instead of failing the whole pack at parse time.
 */
export const PackAuthorOutputSchema = z
  .object({
    /** One short line: the idea to remember. */
    keyIdea: z.string().min(1).max(400),
    /** One line linking the concept to everyday life in India. */
    hook: z.string().min(1).max(300),
    misconceptions: z.array(PackMisconceptionSchema).min(1).max(8),
    explanations: z.array(PackExplanationSchema).min(1).max(5),
    /** Fixed questions: with patterns, 10 to 14 in three difficulty tiers. */
    items: z.array(PackItemSchema).max(20),
    patterns: z.array(PackPatternSchema).max(14),
    /** 2 to 3 short questions for spaced review. */
    retrieval: z.array(PackItemSchema).max(5),
    /** 1 to 2 multi-step questions. */
    challenge: z.array(PackItemSchema).max(4),
    /**
     * Set by the checks, never by an author: the question ids (fixed and patterns) in arrangement
     * order (§4: tiers in order, no two neighbours of the same surface form where possible).
     */
    sequence: z.array(z.string().min(1).max(40)).max(40).optional(),
    // Phase 2: optional Content Standard v2 fields so generated packs converge on the same v2 shape.
    knowledgeType: z.enum(["procedure", "concept", "interpretation", "skill"]).optional(),
    involvesBodyOrTools: z.boolean().optional(),
    model: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type PackAuthorOutput = z.infer<typeof PackAuthorOutputSchema>;

export const BlindSolverInputSpecSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("choice"),
      options: z.array(PackOptionSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal("multi_select"),
      options: z.array(PackOptionSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal("order"),
      options: z.array(PackOptionSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal("match"),
      leftItems: z.array(PackOptionSchema),
      rightOptions: z.array(PackOptionSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal("cloze"),
      before: z.string(),
      after: z.string(),
      wordBank: z.array(z.string()).optional(),
      blankCount: z.number().int().min(1).max(3),
    })
    .strict(),
  z
    .object({
      kind: z.literal("quantity"),
      acceptedUnits: z.array(z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("worked_step"),
      steps: z.array(z.string()),
      blankStepIndex: z.number().int().min(0),
      options: z.array(PackOptionSchema).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("text_pick"),
      selectionMode: z.enum(["set", "order"]),
      spans: z.array(PackOptionSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal("exemplar_compare"),
      exemplarIds: z.array(z.string().min(1)),
      flawTagOptions: z.array(z.string().min(1)).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("answer_reason"),
      answerOptions: z.array(PackOptionSchema),
      reasonOptions: z.array(PackOptionSchema),
    })
    .strict(),
]);
export type BlindSolverInputSpec = z.infer<typeof BlindSolverInputSpecSchema>;

/** Zero-learner-data inputs for C4–C7 (Invariant I14). */
export const AuthorTopicMapInputSchema = z
  .object({
    gradeBand: SnapshotGradeBandSchema,
    canonicalTitle: z.string().min(1).max(160),
    curatedConceptIds: z.array(ConceptIdSchema),
    exploreCategoryIds: z.array(z.string().min(1)),
    iconIds: z.array(z.string().min(1)),
  })
  .strict();
export type AuthorTopicMapInput = z.infer<typeof AuthorTopicMapInputSchema>;

export const AuthorPackInputSchema = z
  .object({
    gradeBand: SnapshotGradeBandSchema,
    locale: z.string().min(2).max(16).default("en-IN"),
    topicTitle: z.string().min(1).max(160),
    conceptKey: z.string().min(1).max(32),
    conceptTitle: z.string().min(1).max(120),
    studentTitle: z.string().min(1).max(120),
    objective: z.string().min(1).max(200),
    knowledgeType: z.enum(["procedure", "concept", "interpretation", "skill"]).optional(),
    earlierConcepts: z.array(
      z
        .object({
          key: z.string().min(1).max(32),
          title: z.string().min(1).max(120),
        })
        .strict(),
    ),
  })
  .strict();
export type AuthorPackInput = z.infer<typeof AuthorPackInputSchema>;

export const BlindSolverInputSchema = z
  .object({
    gradeBand: SnapshotGradeBandSchema,
    itemId: z.string().min(1).max(40),
    prompt: z.string().min(1).max(500),
    visual: VisualSpecSchema.optional(),
    inputSpec: BlindSolverInputSpecSchema,
  })
  .strict();
export type BlindSolverInput = z.infer<typeof BlindSolverInputSchema>;

export const CriticInputSchema = z
  .object({
    gradeBand: SnapshotGradeBandSchema,
    objective: z.string().min(1).max(200),
    pack: PackAuthorOutputSchema,
  })
  .strict();
export type CriticInput = z.infer<typeof CriticInputSchema>;

export const BlindSolverOutputSchema = z
  .object({
    answer: z.unknown(),
    ambiguous: z.boolean(),
    issue: z.string().max(160).nullable(),
  })
  .strict();
export type BlindSolverOutput = z.infer<typeof BlindSolverOutputSchema>;

export const CRITIC_CODES = [
  "FACT_RISK",
  "KEY_WRONG",
  "MULTIPLE_CORRECT",
  "AMBIGUOUS",
  "ANSWER_IN_STEM",
  "HINT_GIVES_ANSWER",
  "TOO_HARD",
  "TOO_EASY",
  "READING_LEVEL",
  "OFF_OBJECTIVE",
  "STEREOTYPE",
  "CULTURAL_INSENSITIVE",
  "UNSAFE",
  "ADULT_CONTENT",
  "PERSONAL_DATA",
  "ADVICE",
  "DISTRACTOR_IMPLAUSIBLE",
  "MISCONCEPTION_MISMATCH",
  "VISUAL_MISMATCH",
  "MODEL_STEP_WRONG",
  "BLANK_UNANSWERABLE",
  "FADE_MISMATCH",
  "REFUTATION_WEAK",
  "NOT_ORIGINAL",
] as const;
export const CriticCodeSchema = z.enum(CRITIC_CODES);
export type CriticCode = z.infer<typeof CriticCodeSchema>;

export const CriticElementVerdictSchema = z
  .object({
    ref: z.string().regex(/^(?:item|explanation|misconception|model):[A-Za-z0-9_-]{1,64}$/),
    pass: z.boolean(),
    codes: z.array(CriticCodeSchema),
    note: z.string().max(240),
  })
  .strict();
export type CriticElementVerdict = z.infer<typeof CriticElementVerdictSchema>;

export const CriticOutputSchema = z
  .object({
    elements: z.array(CriticElementVerdictSchema),
    packLevel: z
      .object({
        pass: z.boolean(),
        codes: z.array(CriticCodeSchema),
        note: z.string().max(240),
      })
      .strict(),
  })
  .strict();
export type CriticOutput = z.infer<typeof CriticOutputSchema>;

export const PackReviewStatusSchema = z.enum(["pending", "approved", "quarantined", "retired"]);
export type PackReviewStatus = z.infer<typeof PackReviewStatusSchema>;

export const PackItemStatusSchema = z.enum(["active", "quarantined", "retired"]);
export type PackItemStatus = z.infer<typeof PackItemStatusSchema>;

export const DisputeReasonSchema = z.enum([
  "answer_looks_wrong",
  "question_unclear",
  "not_ok_for_me",
]);
export type DisputeReason = z.infer<typeof DisputeReasonSchema>;

export const DisputeItemRequestSchema = z
  .object({
    reason: DisputeReasonSchema,
  })
  .strict();
export type DisputeItemRequest = z.infer<typeof DisputeItemRequestSchema>;

export const PackReviewActionSchema = z.enum(["promote", "quarantine", "retire"]);
export type PackReviewAction = z.infer<typeof PackReviewActionSchema>;

export const ReviewPackRequestSchema = z
  .object({
    action: PackReviewActionSchema,
    itemIds: z.array(PackItemIdSchema).min(1).max(50).optional(),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type ReviewPackRequest = z.infer<typeof ReviewPackRequestSchema>;

export const ExploreCatalogGenerateRequestSchema = z
  .object({
    titles: z.array(z.string().trim().min(2).max(120)).min(1).max(25),
    gradeBand: SnapshotGradeBandSchema,
  })
  .strict();
export type ExploreCatalogGenerateRequest = z.infer<typeof ExploreCatalogGenerateRequestSchema>;
