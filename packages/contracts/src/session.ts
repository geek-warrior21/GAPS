import { MessageRefSchema } from "./message-ref";
import { z } from "zod";
import {
  BeliefSchema,
  ConceptIdSchema,
  ItemInstanceIdSchema,
  SessionIdSchema,
  StudentIdSchema,
  TeachingActionSchema,
  WorldIdSchema,
} from "./domain";
import { StepSchema } from "./step";

export const SessionModeSchema = z.enum([
  "learn",
  "review",
  "explore",
  "quest",
  "boss",
  "quick_check",
  "solve_followup",
  "diagnostic",
  "lesson",
]);
export type SessionMode = z.infer<typeof SessionModeSchema>;

export const StartSessionRequestSchema = z.object({
  mode: SessionModeSchema.default("learn"),
  worldId: WorldIdSchema.optional(),
  focusConceptId: ConceptIdSchema.optional(),
  conceptId: ConceptIdSchema.optional(),
  budgetS: z.number().int().min(60).max(3600).default(900),
  startedFromPwa: z.boolean().optional(),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequestSchema>;

export const LearningSessionDtoSchema = z.object({
  id: SessionIdSchema,
  studentId: StudentIdSchema,
  worldId: WorldIdSchema.nullable().optional(),
  mode: SessionModeSchema,
  focusConceptId: ConceptIdSchema.nullable().optional(),
  status: z.enum(["active", "completed", "abandoned"]),
  budgetS: z.number(),
  stepSeq: z.number(),
  startedAt: z.string(),
  endedAt: z.string().nullable().optional(),
});
export type LearningSessionDto = z.infer<typeof LearningSessionDtoSchema>;

export const StartSessionResponseSchema = z.object({
  session: LearningSessionDtoSchema,
  initialStep: StepSchema,
});
export type StartSessionResponse = z.infer<typeof StartSessionResponseSchema>;

export const SubmitAttemptRequestSchema = z.object({
  clientAttemptId: z.string().uuid("clientAttemptId must be a valid UUID v4"),
  itemInstanceId: ItemInstanceIdSchema,
  rawAnswer: z.string().min(1).max(64),
  assistanceLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  tryNo: z.union([z.literal(1), z.literal(2)]).default(1),
  latencyMs: z.number().int().min(0).default(0),
});
export type SubmitAttemptRequest = z.infer<typeof SubmitAttemptRequestSchema>;

export const ComebackCardDtoSchema = z.object({
  id: z.string(),
  conceptId: ConceptIdSchema,
  message: z.object({
    headline: z.string(),
    story: z.string(),
    pastPrompt: z.string(),
    presentPrompt: z.string(),
  }),
  pastAttemptIds: z.array(z.string()),
  presentAttemptIds: z.array(z.string()),
  seenAt: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type ComebackCardDto = z.infer<typeof ComebackCardDtoSchema>;

export const SubmitAttemptResponseSchema = z.object({
  attemptId: z.string(),
  outcome: z.enum(["correct", "incorrect", "unparseable", "not_simplified"]),
  misconceptionId: z.string().nullable().optional(),
  feedback: z.string(),
  tryAgain: z.boolean(),
  teachingAction: TeachingActionSchema,
  nextStep: StepSchema.nullable().optional(),
  belief: BeliefSchema.optional(),
  sparksAwarded: z.number().default(0),
  totalSparks: z.number(),
  comebackCard: ComebackCardDtoSchema.nullable().optional(),
  sessionCompleted: z.boolean(),
  /** The learner's student_state.state_version after this attempt (SPEC §19.8). */
  stateVersion: z.number().int().min(0).optional(),
  /**
   * Copy for the escalation screen (R8 / R7), chosen by context: it mentions the teacher only
   * when a needs_teacher flag was raised for the learner's class (class join follow-up F3).
   */
  escalationMessage: z.string().optional(),
});
export type SubmitAttemptResponse = z.infer<typeof SubmitAttemptResponseSchema>;

export const RequestHelpRequestSchema = z.object({
  kind: z.enum(["hint", "explanation", "worked_example"]),
  rung: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  route: z.enum(["picture", "everyday", "steps"]).optional(),
});
export type RequestHelpRequest = z.infer<typeof RequestHelpRequestSchema>;

export const RequestHelpResponseSchema = z.object({
  kind: z.enum(["hint", "explanation", "worked_example"]),
  content: z.unknown(),
  assistanceLevel: z.number(),
  step: StepSchema.optional(),
});
export type RequestHelpResponse = z.infer<typeof RequestHelpResponseSchema>;

export const QuestSlotSchema = z.object({
  slotId: z.string(),
  worldId: z.string().nullable().optional(),
  worldTitle: z.string().nullable().optional(),
  worldIcon: z.string().nullable().optional(),
  worldColour: z.string().nullable().optional(),
  title: z.string(),
  kind: z.enum(["review", "focus", "stretch", "learn", "challenge"]),
  conceptId: ConceptIdSchema.optional(),
  completed: z.boolean(),
});
export type QuestSlot = z.infer<typeof QuestSlotSchema>;

export const QuestDtoSchema = z.object({
  id: z.string(),
  questDate: z.string(),
  status: z.enum(["in_progress", "completed"]),
  slots: z.array(QuestSlotSchema),
  completedAt: z.string().nullable().optional(),
});
export type QuestDto = z.infer<typeof QuestDtoSchema>;

export const DueReviewItemSchema = z.object({
  id: z.string(),
  conceptId: ConceptIdSchema,
  conceptTitle: z.string(),
  kind: z.enum(["warmup", "retention", "retry"]),
  dueAt: z.string(),
});
export type DueReviewItem = z.infer<typeof DueReviewItemSchema>;

export const HomeDashboardResponseSchema = z.object({
  student: z.object({
    id: z.string(),
    displayName: z.string(),
    cohortName: z.string().nullable().optional(),
    sparksTotal: z.number(),
    onboardedAt: z.string().nullable().optional(),
    learnerLevel: z.string().nullable().optional(),
  }),
  focusConcept: z.object({
    id: ConceptIdSchema,
    title: z.string(),
    studentTitle: z.string(),
    status: z.string(),
  }),
  dailyQuest: QuestDtoSchema,
  dueReviews: z.array(DueReviewItemSchema),
  recentComebackCard: ComebackCardDtoSchema.nullable().optional(),
  activeSession: z
    .object({
      id: z.string(),
      mode: z.string(),
      focusConceptId: ConceptIdSchema.nullable().optional(),
      lessonId: z.string().nullable().optional(),
      stepSeq: z.number(),
    })
    .nullable()
    .optional(),
});
export type HomeDashboardResponse = z.infer<typeof HomeDashboardResponseSchema>;

export const GapMapConceptNodeSchema = z.object({
  id: ConceptIdSchema,
  chapterId: z.string(),
  title: z.string(),
  studentTitle: z.string(),
  description: z.string(),
  topoOrder: z.number(),
  status: z.enum(["not_assessed", "needs_support", "developing", "demonstrated", "retained"]),
  reliability: z.enum(["missing", "low", "medium", "high"]),
  independentN: z.number(),
  independentCorrectN: z.number(),
  prereqIds: z.array(ConceptIdSchema),
});
export type GapMapConceptNode = z.infer<typeof GapMapConceptNodeSchema>;

export const GapMapResponseSchema = z.object({
  chapters: z.array(
    z.object({
      id: z.string(),
      strand: z.string(),
      title: z.string(),
      ord: z.number(),
    }),
  ),
  concepts: z.array(GapMapConceptNodeSchema),
  summary: z.object({
    totalConcepts: z.number(),
    demonstratedCount: z.number(),
    retainedCount: z.number(),
    needsSupportCount: z.number(),
    developingCount: z.number(),
    notAssessedCount: z.number(),
  }),
});
export type GapMapResponse = z.infer<typeof GapMapResponseSchema>;

export const ConceptItemSchema = z.object({
  id: ConceptIdSchema,
  chapterId: z.string(),
  title: z.string(),
  studentTitle: z.string(),
  description: z.string(),
  topoOrder: z.number(),
  status: z.enum(["not_assessed", "needs_support", "developing", "demonstrated", "retained"]),
});
export type ConceptItemDto = z.infer<typeof ConceptItemSchema>;

export const ChapterWithConceptsSchema = z.object({
  id: z.string(),
  strand: z.string(),
  title: z.string(),
  ord: z.number(),
  concepts: z.array(ConceptItemSchema),
});
export type ChapterWithConceptsDto = z.infer<typeof ChapterWithConceptsSchema>;

export const ConceptsResponseSchema = z.object({
  chapters: z.array(ChapterWithConceptsSchema),
});
export type ConceptsResponse = z.infer<typeof ConceptsResponseSchema>;

export const BossBattleInfoSchema = z.object({
  chapterId: z.string(),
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
export type BossBattleInfoDto = z.infer<typeof BossBattleInfoSchema>;

export const BossesResponseSchema = z.object({
  bosses: z.array(BossBattleInfoSchema),
});
export type BossesResponse = z.infer<typeof BossesResponseSchema>;

export const SolveInitRequestSchema = z.object({
  text: z.string().max(500).optional(),
  conceptId: ConceptIdSchema.optional(),
  problemType: z.enum(["arithmetic", "word_problem"]).default("arithmetic"),
});
export type SolveInitRequest = z.infer<typeof SolveInitRequestSchema>;

export const SolveInitResponseSchema = z.object({
  threadId: z.string(),
  conceptId: ConceptIdSchema,
  conceptTitle: z.string(),
  restated: z.string(),
  problemType: z.enum(["arithmetic", "word_problem"]),
  /**
   * The authored explanation: what guided mode shows, and what a chat thread falls back to when
   * any AI gate refuses.
   */
  initialStep: StepSchema,
  /** E4.2: "chat" when a recall-first thread was opened; the learner confirms `restated` first. */
  mode: z.enum(["chat", "guided"]).default("guided"),
  /** A learner-facing line when typed text was not sent on (support message or a redirect). */
  notice: z.string().nullable().default(null),
  /** The notice as an en.json key; the screen renders it (Session 9). */
  noticeRef: MessageRefSchema.nullable().default(null),
});
export type SolveInitResponse = z.infer<typeof SolveInitResponseSchema>;

/** E4.2 (B7): one learner action in a Solve With Me chat thread. */
export const SolveTurnRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("message"), text: z.string().trim().min(1).max(500) }),
]);
export type SolveTurnRequest = z.infer<typeof SolveTurnRequestSchema>;

export const SolveTutorStepTypeSchema = z.enum(["recall", "question", "hint", "check", "redirect"]);
export type SolveTutorStepType = z.infer<typeof SolveTutorStepTypeSchema>;

export const SolveTurnResponseSchema = z.object({
  /** "guided" when a gate refused: the client shows the authored explanation instead. */
  mode: z.enum(["chat", "guided"]),
  message: z.string().nullable(),
  stepType: SolveTutorStepTypeSchema.nullable(),
  /** True once the learner has tried enough for "Show me the answer" to work. */
  canReveal: z.boolean(),
  /** After a reveal or 12 tutor turns; the client then offers "Try one like it". */
  closed: z.boolean(),
  notice: z.string().nullable(),
  /** The notice as an en.json key; the screen renders it (Session 9). */
  noticeRef: MessageRefSchema.nullable(),
});
export type SolveTurnResponse = z.infer<typeof SolveTurnResponseSchema>;

export const SolveRevealResponseSchema = z.object({
  /** Equals the server's verified answer; null when the question has none (word problems). */
  revealedValue: z.string().nullable(),
  message: z.string(),
  closed: z.literal(true),
});
export type SolveRevealResponse = z.infer<typeof SolveRevealResponseSchema>;
