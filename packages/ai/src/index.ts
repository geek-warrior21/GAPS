export {
  DEFAULT_GROQ_BASE_URL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  getLlmHealthStatus,
  isAiRuntimeEnabled,
  isPlannerAiEnabled,
  areProviderTermsConfirmed,
  isRealProvider,
  readAiEnv,
  readAuthorEnv,
  readIsoquantEnv,
  readPlannerEnv,
  readProviderTerms,
  resolveGroqBaseUrl,
  resolveGroqModel,
  resolveGroqModelForPurpose,
  resolveOpenAiBaseUrl,
  resolveOpenAiModel,
  resolveOpenAiModelForPurpose,
  providerTermsEnv,
  setProviderTermsEnv,
  type AiEnvConfig,
  type AuthorEnvConfig,
  type IsoquantEnvConfig,
  type IsoquantModelConfig,
  type ProviderTerms,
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
export {
  IsoquantProvider,
  parseStrictJsonReply,
  type IsoquantProviderOptions,
  type ReasoningControl,
} from "./providers/isoquant";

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
  TOPIC_GATE_PROMPT_VERSION,
  TopicGateDecisionSchema,
  buildTopicGatePrompt,
  type TopicGateModelDecision,
  type TopicGatePromptParams,
} from "./prompts/topic-gate";

export {
  AUTHOR_FAULT_FIXTURE_NAMES,
  buildMockAuthorPackPayload,
  buildMockBlindSolverPayload,
  buildMockCriticPayload,
  buildMockGatePayload,
  buildMockTopicMapPayload,
  type AuthorFaultFixtureName,
  AUTHOR_TRUST_FIXTURE_NAMES,
  type AuthorTrustFixtureName,
} from "./providers/mock-author-fixtures";
export {
  V2_AUTHOR_FAULT_FIXTURE_NAMES,
  createMockV2AuthorRunner,
  type V2AuthorFaultFixtureName,
} from "./providers/mock-author-v2-fixtures";

export {
  AUTHOR_V2_CORE_MAX_OUTPUT_TOKENS,
  AUTHOR_V2_ITEMS_MAX_OUTPUT_TOKENS,
  AUTHOR_V2_SPLIT_CALLS,
  buildAuthorPackPrompt,
  buildAuthorPackV2CorePrompt,
  buildAuthorPackV2ItemsPrompt,
} from "./prompts/author";
export { buildBlindSolverPrompt, isUnscoredItemKind } from "./prompts/solve-check";
export { buildCriticPrompt } from "./prompts/critic";

export {
  adjacentSameForm,
  arrangeQuestions,
  averageSentenceWords,
  checkConceptKit,
  computedLaneKind,
  itemToBlindSolverSpec,
  runAuthorTopicPipeline,
  runPackAuthorPipeline,
  tokenJaccard,
  verifyPackItemAnswer,
  type AuthorPipelineRunner,
  type ComputedLaneKind,
  type DroppedElementRecord,
  type ItemSolverAudit,
  type PackAttemptTrace,
  type PackCheckOutcome,
  type RunAuthorTopicPipelineResult,
  type RunPackAuthorPipelineResult,
} from "./pipelines/author";
export {
  V2ConceptCoreOutputSchema,
  V2ConceptItemsOutputSchema,
  checkV2ConceptKit,
  itemV2ToBlindSolverSpec,
  runV2ConceptAuthorPipeline,
  runV2TopicAuthorPipeline,
  verifyV2ItemSolverAnswer,
  type RunV2ConceptAuthorResult,
  type RunV2TopicAuthorResult,
  type V2AuthorUsage,
  type V2ConceptCheckOutcome,
  type V2ConceptCoreOutput,
  type V2ConceptItemsOutput,
} from "./pipelines/author-v2";
export {
  PATTERN_HASH_SEEDS,
  PATTERN_SAMPLE_SEED,
  patternInstanceItem,
  patternItem,
  patternProblems,
  patternSampleOutputs,
  patternSpecOf,
  type PatternItemOutcome,
} from "./pipelines/pattern-item";

export {
  TOPIC_MAP_PROMPT_VERSION,
  TopicMapConceptRawSchema,
  TopicMapOutputSchema,
  buildAuthorTopicMapPrompt,
  buildTopicMapPrompt,
  normalizeTopicMapOutput,
  resolveKnowledgeTypeFallback,
  validateAuthorTopicMap,
  validateTopicMapMetadata,
  type NormalizedTopicMap,
  type TopicMapConceptNormalized,
  type TopicMapConceptRaw,
  type TopicMapOutput,
  type TopicMapPromptParams,
} from "./prompts/topic-map";

export { checkNumericGrounding, extractNumericTokens } from "./guards";
export {
  REPHRASE_PROMPT_VERSION,
  RephraseOutputSchema,
  RephraseRouteSchema,
  buildRephrasePrompt,
  validateRephraseOutput,
  type RephraseOutput,
  type RephrasePromptInput,
  type RephraseRoute,
  type ValidateRephraseResult,
} from "./prompts/rephrase";

export type {
  GenerateFailureReason,
  GenerateRequest,
  GenerateResult,
  GenerateUsage,
  ReasoningEffort,
  LLMProvider,
  LlmPurpose,
  ModerationResult,
} from "./types";

export {
  MODEL_NOTES,
  ROLE_MAP,
  ROLE_SETTINGS,
  ROLE_SETTINGS_VERSION,
  DEFAULT_REASONING_ALLOWANCE_TOKENS,
  REASONING_BY_FAMILY,
  applyRoleSettings,
  callMayReason,
  isEffortValidForFamily,
  reasoningEffortProblems,
  roleFamily,
  checkModelPair,
  reasoningIsSent,
  roleForPurpose,
  roleOutputCap,
  roleReasoningAllowance,
  roleReasoningEffort,
  roleTimeoutMs,
  withModelNotes,
  type ModelNote,
  type ModelNotes,
  type ModelPairCheck,
  type ModelRole,
  type ReasoningEffortProblem,
  type RoleSettings,
} from "./roles";

export {
  budgetWarning,
  callCostMicroInr,
  dailyTopicCap,
  daysLeftInIstMonth,
  estimateInputTokens,
  istMonthStart,
  priceForPurpose,
  DEFAULT_USD_INR,
  PUBLISHED_PRICES_USD,
  readModelPrices,
  readMonthlyBudgetInr,
  readUsdInr,
  readUsdPrices,
  readTopicCostEstimateInr,
  worstCaseCostMicroInr,
  type ModelPrice,
  type UsdPrices,
} from "./cost";

export {
  INSUFFICIENT_CREDIT_STATUS,
  NO_RETRY_STATUSES,
  TEMPORARY_STATUSES,
  nextRetryStep,
  readRetrySettings,
  type RetrySettings,
  type RetryStep,
} from "./retry";

export {
  JSON_SCHEMA_PURPOSES,
  contractJsonSchema,
  jsonSchemaEnabled,
  roleResponseFormat,
  type ResponseFormat,
} from "./response-format";

export { formatPingRows, runAiPing, type PingOutcome, type PingRow } from "./ping";
export {
  SOLVE_RESTATE_PROMPT_VERSION,
  SOLVE_TUTOR_PROMPT_VERSION,
  SOLVE_TURN_MAX_WORDS,
  SOLVE_TUTOR_STRICT_SUFFIX,
  SolveRestateOutputSchema,
  SolveTutorOutputSchema,
  buildSolveRestatePrompt,
  buildSolveTutorPrompt,
  checkSolveTutorTurn,
  type SolveRestateOutput,
  type SolveTutorOutput,
  type SolveTutorTurn,
  type SolveTurnRejection,
} from "./prompts/solve-chat";
