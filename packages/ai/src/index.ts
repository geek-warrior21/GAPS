export {
  DEFAULT_GROQ_BASE_URL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  getLlmHealthStatus,
  isAiRuntimeEnabled,
  isPlannerAiEnabled,
  readAiEnv,
  readPlannerEnv,
  resolveGroqBaseUrl,
  resolveGroqModel,
  resolveGroqModelForPurpose,
  resolveOpenAiBaseUrl,
  resolveOpenAiModel,
  resolveOpenAiModelForPurpose,
  type AiEnvConfig,
  type LlmHealthStatus,
  type LlmProviderKind,
  type ModelPurposeEnvConfig,
} from "./env";

export {
  BudgetedProvider,
  CallBudgetTracker,
  type BudgetStatus,
  type CallBudgetOptions,
} from "./budget";

export { checkAnswerLeak, countWords, isWithinWordLimit, scrubPii } from "./guards";

export { DisabledProvider } from "./providers/disabled";

export { GroqProvider, type GroqProviderOptions, parseRetryTime } from "./providers/groq";

export { MockProvider, type MockFaultMode, type MockProviderOptions } from "./providers/mock";

export {
  buildPlannerFixturePayload,
  buildValidMockPlan,
  parseSnapshotFromPlannerInput,
  type PlannerFaultFixtureName,
} from "./providers/mock-planner-fixtures";

export { OpenAiProvider, type OpenAiProviderOptions } from "./providers/openai";

export { getLlmProvider } from "./factory";

export {
  PLANNER_PROMPT_VERSION,
  buildPlanPrompt,
  buildPlanSystemPrompt,
  formatEnvelopesForPrompt,
  formatRefsForPrompt,
  getPlanSchemaTextForPrompt,
} from "./prompts/plan";

export { PLAN_REPAIR_PROMPT_VERSION, buildPlanRepairPrompt } from "./prompts/plan-repair";

export {
  RawPlanObjectSchema,
  runPlannerPipeline,
  type RunPlannerPipelineInput,
  type RunPlannerPipelineResult,
} from "./pipelines/planner";

export {
  TopicGateDecisionSchema,
  buildTopicGatePrompt,
  type TopicGateModelDecision,
  type TopicGatePromptParams,
} from "./prompts/topic-gate";

export {
  TOPIC_MAP_PROMPT_VERSION,
  TopicMapConceptRawSchema,
  TopicMapOutputSchema,
  buildTopicMapPrompt,
  normalizeTopicMapOutput,
  validateTopicMapMetadata,
  type NormalizedTopicMap,
  type TopicMapConceptRaw,
  type TopicMapOutput,
  type TopicMapPromptParams,
} from "./prompts/topic-map";

export type {
  GenerateFailureReason,
  GenerateRequest,
  GenerateResult,
  GenerateUsage,
  LLMProvider,
  LlmPurpose,
  ModerationResult,
} from "./types";
