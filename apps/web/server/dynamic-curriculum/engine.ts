import type { LLMProvider } from "@gaps/ai";
import type {
  DynamicItemClientView,
  DynamicItemGenerateRequest,
  DynamicItemSpec,
  ReasoningEvaluation,
  ReasoningEvaluationRequest,
  TopicDecomposition,
  TopicDecompositionRequest,
} from "@gaps/contracts";
import { decomposeTopic, type DecomposeOptions } from "./decomposition";
import { generateDynamicItem, toClientItemView, type GenerateItemOptions } from "./item-generator";
import { evaluateStudentReasoning, type EvaluateReasoningOptions } from "./reasoning-evaluator";

export interface DynamicCurriculumOptions {
  provider?: LLMProvider;
  bypassAiDisabled?: boolean;
}

export interface DynamicCurriculumUnit {
  decomposition: TopicDecomposition;
  items: DynamicItemSpec[];
  clientViews: DynamicItemClientView[];
}

/**
 * End-to-End Dynamic Curriculum Engine
 *
 * Provides a unified understanding and generation layer for the AI API:
 * 1. Concept & Topic Decomposition: Breaks down any topic into structured learning goals and misconceptions.
 * 2. Dynamic Item Generation: Generates fully interactive assessment items with hints, worked examples, and answer specs on the fly.
 * 3. Semantic Reasoning Evaluation: Evaluates student explanations and predictions against rubrics, detecting misconceptions.
 */
export class DynamicCurriculumEngine {
  constructor(private readonly defaultOptions: DynamicCurriculumOptions = {}) {}

  /**
   * Deconstructs a curriculum topic into structured learning goals, prerequisites, and misconceptions.
   */
  async decompose(
    request: TopicDecompositionRequest,
    options?: DecomposeOptions,
  ): Promise<TopicDecomposition> {
    return decomposeTopic(request, { ...this.defaultOptions, ...options });
  }

  /**
   * Dynamically generates an interactive assessment item for a learning goal.
   * Replaces the need for manual curriculum template files.
   */
  async generateItem(
    request: DynamicItemGenerateRequest,
    options?: GenerateItemOptions,
  ): Promise<DynamicItemSpec> {
    return generateDynamicItem(request, { ...this.defaultOptions, ...options });
  }

  /**
   * Evaluates student conceptual reasoning, explanations, or predictions semantically.
   */
  async evaluateReasoning(
    request: ReasoningEvaluationRequest,
    options?: EvaluateReasoningOptions,
  ): Promise<ReasoningEvaluation> {
    return evaluateStudentReasoning(request, { ...this.defaultOptions, ...options });
  }

  /**
   * High-level pipeline: Assembles a complete, ready-to-deliver dynamic learning unit
   * for any topic entered in natural language, without pre-authored templates.
   */
  async createDynamicUnit(
    topic: string,
    level: number = 6,
    options?: DynamicCurriculumOptions,
  ): Promise<DynamicCurriculumUnit> {
    const opts = { ...this.defaultOptions, ...options };

    // 1. Decompose topic into learning goals & misconceptions
    const decomposition = await this.decompose({ topic, level }, opts);

    // 2. Generate an assessment item for each primary learning goal
    const items: DynamicItemSpec[] = [];
    for (const lg of decomposition.learningGoals.slice(0, 3)) {
      const difficulty =
        lg.difficultyTier === "intro" ? 1 : lg.difficultyTier === "challenge" ? 3 : 2;
      const preferredActivityType = decomposition.recommendedRepresentations[0];

      const item = await this.generateItem(
        {
          topic: decomposition.topic,
          level: decomposition.level,
          subject: decomposition.subject,
          learningGoalId: lg.id,
          learningGoal: lg.goal,
          difficulty,
          preferredActivityType,
          targetMisconceptions: decomposition.misconceptions.map((m) => m.id),
        },
        opts,
      );
      items.push(item);
    }

    // 3. Create client-safe views with answer keys redacted
    const clientViews = items.map(toClientItemView);

    return {
      decomposition,
      items,
      clientViews,
    };
  }
}

export const dynamicCurriculumEngine = new DynamicCurriculumEngine();
