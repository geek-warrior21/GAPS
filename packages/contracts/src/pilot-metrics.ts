import { z } from "zod";
import { KNOWLEDGE_TYPES } from "./topic-file-v2";

export const DEFAULT_GATE_MIN_LESSONS = 300;

export const MetricRateSchema = z.object({
  count: z.number().int().min(0),
  total: z.number().int().min(0),
  rate: z.number().min(0).max(1).nullable(),
});
export type MetricRateDto = z.infer<typeof MetricRateSchema>;

export const RouteMetricRateSchema = z.object({
  route: z.enum(["picture", "steps", "everyday"]),
  success: z.number().int().min(0),
  tried: z.number().int().min(0),
  rate: z.number().min(0).max(1).nullable(),
});
export type RouteMetricRateDto = z.infer<typeof RouteMetricRateSchema>;

export const PilotInviteBatchStatSchema = z.object({
  label: z.string(),
  created: z.number().int().min(0),
  redeemed: z.number().int().min(0),
  active: z.number().int().min(0),
  expired: z.number().int().min(0),
  revoked: z.number().int().min(0),
});
export type PilotInviteBatchStat = z.infer<typeof PilotInviteBatchStatSchema>;

export const PwaInstallFunnelSchema = z.object({
  shown: z.number().int().min(0),
  accepted: z.number().int().min(0),
  dismissed: z.number().int().min(0),
  installed: z.number().int().min(0),
});
export type PwaInstallFunnelDto = z.infer<typeof PwaInstallFunnelSchema>;

export const MethodKnowledgeTypeMetricsSchema = z.object({
  knowledgeType: z.enum(KNOWLEDGE_TYPES),
  conceptLessons: z.number().int().min(0),
  gateEvaluated: z.boolean(),
  gateFlags: z.array(z.string()),
  m1MasteryInSession: MetricRateSchema,
  m2SuccessAfterHelpByRoute: z.array(RouteMetricRateSchema),
  m3SevenDayReviewPass: MetricRateSchema,
  m4RepeatMisconceptionAfterRefutation: MetricRateSchema,
  m5AbandonedBeforeSolo: MetricRateSchema,
  m6SkillCheckInsAnswered: MetricRateSchema,
});
export type MethodKnowledgeTypeMetrics = z.infer<typeof MethodKnowledgeTypeMetricsSchema>;

export const PilotDailySignupStatSchema = z.object({
  date: z.string(),
  total: z.number().int().min(0),
  fromInvites: z.number().int().min(0),
});
export type PilotDailySignupStat = z.infer<typeof PilotDailySignupStatSchema>;

export const PilotMetricsResponseSchema = z.object({
  computedAt: z.string().datetime(),
  gateMinLessons: z.number().int().min(1),
  basics: z.object({
    inviteBatches: z.array(PilotInviteBatchStatSchema),
    signupsByDay: z.array(PilotDailySignupStatSchema),
    under13Learners: z.number().int().min(0),
    age13PlusLearners: z.number().int().min(0),
    ageUnknownLearners: z.number().int().min(0),
    activeLearnersThisWeek: z.number().int().min(0),
    sessionsPerActiveLearner: z.number().min(0),
    lessonsFinished: z.number().int().min(0),
    medianSessionMinutes: z.number().min(0).nullable(),
    installedAppSessions: z.number().int().min(0),
    totalSessions: z.number().int().min(0),
    installedAppSessionPct: z.number().min(0).max(100).nullable(),
    pwaInstallFunnel: PwaInstallFunnelSchema,
    errorsLast24Hours: z.number().int().min(0).default(0),
    newErrorGroupsToday: z.number().int().min(0).default(0),
  }),
  methodByKnowledgeType: z.array(MethodKnowledgeTypeMetricsSchema),
});
export type PilotMetricsResponse = z.infer<typeof PilotMetricsResponseSchema>;
