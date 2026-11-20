import { z } from "zod";
import { LessonActivityConfigSchema, LessonActivityTypeSchema, SubjectIdSchema } from "./lesson";

// ---------------------------------------------------------------------------
// 1. Topic & Concept Decomposition
// ---------------------------------------------------------------------------

export const TopicDecompositionRequestSchema = z.object({
  topic: z.string().min(2).max(120),
  level: z.number().int().min(6).max(8).default(6),
  subject: SubjectIdSchema.optional(),
});
export type TopicDecompositionRequest = z.infer<typeof TopicDecompositionRequestSchema>;

export const LearningGoalSchema = z.object({
  id: z.string().min(1).max(60),
  goal: z.string().min(5).max(240),
  description: z.string().min(5).max(500),
  order: z.number().int().positive(),
  difficultyTier: z.enum(["intro", "standard", "challenge"]),
});
export type LearningGoal = z.infer<typeof LearningGoalSchema>;

export const TopicPrerequisiteSchema = z.object({
  id: z.string().min(1).max(60),
  title: z.string().min(2).max(120),
  reason: z.string().min(5).max(300),
});
export type TopicPrerequisite = z.infer<typeof TopicPrerequisiteSchema>;

export const TopicMisconceptionSchema = z.object({
  id: z.string().min(1).max(60),
  tag: z.string().min(2).max(60),
  description: z.string().min(5).max(300),
  studentErrorPattern: z.string().min(5).max(300),
  remediationAdvice: z.string().min(5).max(400),
});
export type TopicMisconception = z.infer<typeof TopicMisconceptionSchema>;

export const TopicDecompositionSchema = z.object({
  topic: z.string().min(2).max(120),
  subject: SubjectIdSchema,
  level: z.number().int().min(6).max(8),
  title: z.string().min(2).max(120),
  slug: z.string().min(2).max(80),
  curiosityQuestion: z.string().min(5).max(300),
  learningGoals: z.array(LearningGoalSchema).min(1).max(6),
  prerequisites: z.array(TopicPrerequisiteSchema).max(5).default([]),
  misconceptions: z.array(TopicMisconceptionSchema).max(6).default([]),
  recommendedRepresentations: z.array(LessonActivityTypeSchema).min(1),
});
export type TopicDecomposition = z.infer<typeof TopicDecompositionSchema>;

// ---------------------------------------------------------------------------
// 2. Dynamic Assessment & Item Generation
// ---------------------------------------------------------------------------

export const DynamicItemGenerateRequestSchema = z.object({
  topic: z.string().min(2).max(120),
  level: z.number().int().min(6).max(8).default(6),
  subject: SubjectIdSchema,
  learningGoalId: z.string().min(1).max(60),
  learningGoal: z.string().min(5).max(240),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  preferredActivityType: LessonActivityTypeSchema.optional(),
  targetMisconceptions: z.array(z.string().max(60)).max(5).optional(),
});
export type DynamicItemGenerateRequest = z.infer<typeof DynamicItemGenerateRequestSchema>;

export const DynamicAnswerRationalSchema = z.object({
  kind: z.literal("rational"),
  expression: z.string().min(1).max(120),
  canonicalNumerator: z.number().int(),
  canonicalDenominator: z.number().int().positive(),
});
export type DynamicAnswerRational = z.infer<typeof DynamicAnswerRationalSchema>;

export const DynamicAnswerChoiceSchema = z.object({
  kind: z.literal("choice"),
  choices: z
    .array(
      z.object({
        id: z.string().min(1).max(20),
        text: z.string().min(1).max(300),
        misconceptionId: z.string().max(60).optional(),
      }),
    )
    .min(2)
    .max(5),
  correctChoiceId: z.string().min(1).max(20),
});
export type DynamicAnswerChoice = z.infer<typeof DynamicAnswerChoiceSchema>;

export const DynamicAnswerSortingSchema = z.object({
  kind: z.literal("sorting"),
  groups: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label: z.string().min(1).max(60),
      }),
    )
    .min(2)
    .max(5),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        text: z.string().min(1).max(100),
        correctGroupId: z.string().min(1).max(40),
        feedback: z.string().max(300).optional(),
      }),
    )
    .min(2)
    .max(12),
});
export type DynamicAnswerSorting = z.infer<typeof DynamicAnswerSortingSchema>;

export const DynamicAnswerNumberLineSchema = z.object({
  kind: z.literal("number_line"),
  min: z.number().int(),
  max: z.number().int(),
  start: z.number().int(),
  target: z.number().int(),
  stepSize: z.number().int().positive().default(1),
  allowedMovement: z.enum(["both", "right_only", "left_only"]).default("both"),
});
export type DynamicAnswerNumberLine = z.infer<typeof DynamicAnswerNumberLineSchema>;

export const DynamicAnswerRubricSchema = z.object({
  kind: z.literal("semantic_rubric"),
  requiredConcepts: z.array(z.string().min(2).max(150)).min(1).max(5),
  prohibitedMisconceptions: z.array(z.string().min(2).max(150)).max(5).optional(),
  sampleGoodResponse: z.string().min(5).max(400),
});
export type DynamicAnswerRubric = z.infer<typeof DynamicAnswerRubricSchema>;

export const DynamicAnswerSpecSchema = z.discriminatedUnion("kind", [
  DynamicAnswerRationalSchema,
  DynamicAnswerChoiceSchema,
  DynamicAnswerSortingSchema,
  DynamicAnswerNumberLineSchema,
  DynamicAnswerRubricSchema,
]);
export type DynamicAnswerSpec = z.infer<typeof DynamicAnswerSpecSchema>;

export const DynamicWorkedExampleSchema = z.object({
  scenario: z.string().min(5).max(300),
  steps: z.array(z.string().min(5).max(250)).min(2).max(5),
  conclusion: z.string().min(5).max(200),
});
export type DynamicWorkedExample = z.infer<typeof DynamicWorkedExampleSchema>;

export const DynamicItemSpecSchema = z.object({
  id: z.string().min(1).max(60),
  learningGoalId: z.string().min(1).max(60),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  activityType: LessonActivityTypeSchema,
  title: z.string().min(2).max(80),
  prompt: z.string().min(5).max(500),
  instructions: z.string().min(2).max(200),
  config: LessonActivityConfigSchema,
  answerSpec: DynamicAnswerSpecSchema,
  hintRungs: z.tuple([
    z.string().min(5).max(250),
    z.string().min(5).max(250),
    z.string().min(5).max(250),
  ]),
  workedExample: DynamicWorkedExampleSchema,
  explanation: z.string().min(5).max(600),
  distractorMisconceptions: z.record(z.string(), z.string()).optional(),
});
export type DynamicItemSpec = z.infer<typeof DynamicItemSpecSchema>;

/** Client-safe dynamic item view (answers, keys, and misconceptions redacted). */
export const DynamicItemClientViewSchema = z.object({
  id: z.string(),
  learningGoalId: z.string(),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  activityType: LessonActivityTypeSchema,
  title: z.string(),
  prompt: z.string(),
  instructions: z.string(),
  config: LessonActivityConfigSchema,
  serverGraded: z.literal(true),
});
export type DynamicItemClientView = z.infer<typeof DynamicItemClientViewSchema>;

// ---------------------------------------------------------------------------
// 3. Semantic Reasoning & Student Understanding
// ---------------------------------------------------------------------------

export const ReasoningEvaluationRequestSchema = z.object({
  topic: z.string().min(2).max(120),
  learningGoal: z.string().min(5).max(240),
  questionPrompt: z.string().min(5).max(500),
  studentResponse: z.string().min(1).max(600),
  rubric: z.object({
    requiredConcepts: z.array(z.string().min(2).max(150)).min(1).max(5),
    prohibitedMisconceptions: z.array(z.string().min(2).max(150)).max(5).optional(),
  }),
  knownMisconceptions: z.array(TopicMisconceptionSchema).max(6).optional(),
});
export type ReasoningEvaluationRequest = z.infer<typeof ReasoningEvaluationRequestSchema>;

export const ReasoningEvaluationSchema = z.object({
  isUnderstood: z.boolean(),
  confidence: z.enum(["high", "medium", "low"]),
  detectedMisconceptionId: z.string().nullable(),
  feedback: z.string().min(5).max(400),
  keyStrengths: z.array(z.string().max(200)).default([]),
  missingElements: z.array(z.string().max(200)).default([]),
  nextRecommendation: z.enum(["advance", "try_similar", "explain_differently", "pause"]),
});
export type ReasoningEvaluation = z.infer<typeof ReasoningEvaluationSchema>;
