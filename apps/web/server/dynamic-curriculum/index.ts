export { decomposeTopic, getFallbackDecomposition, type DecomposeOptions } from "./decomposition";

export {
  generateDynamicItem,
  getFallbackDynamicItem,
  toClientItemView,
  type GenerateItemOptions,
} from "./item-generator";

export {
  evaluateStudentReasoning,
  getFallbackReasoningEvaluation,
  type EvaluateReasoningOptions,
} from "./reasoning-evaluator";

export {
  DynamicCurriculumEngine,
  dynamicCurriculumEngine,
  type DynamicCurriculumOptions,
  type DynamicCurriculumUnit,
} from "./engine";
