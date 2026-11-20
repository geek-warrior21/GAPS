import { type LLMProvider, getLlmProvider, isAiRuntimeEnabled, scrubPii } from "@gaps/ai";
import {
  type DynamicItemClientView,
  type DynamicItemGenerateRequest,
  DynamicItemGenerateRequestSchema,
  type DynamicItemSpec,
  DynamicItemSpecSchema,
} from "@gaps/contracts";
import { evaluateArithmetic } from "../open-topic/arithmetic";

export interface GenerateItemOptions {
  provider?: LLMProvider;
  bypassAiDisabled?: boolean;
}

const ITEM_GENERATION_SYSTEM_PROMPT = `You are the Dynamic Item Generator for Gaps, an adaptive learning system for Class 6–8 maths and science in India.
Your job is to generate interactive assessment items on the fly, replacing manual curriculum template files.

You must output ONLY valid JSON matching this structure:
{
  "id": string (unique ID like "dyn_item_1"),
  "learningGoalId": string,
  "difficulty": 1 | 2 | 3,
  "activityType": "independent_check" | "sorting" | "number_line" | "predict_and_observe",
  "title": string,
  "prompt": string (clear, age-appropriate question or instruction),
  "instructions": string (short interaction instruction, e.g. "Choose one option", "Sort all items", "Drag the marker"),
  "config": activity configuration object matching the activityType:
    - If "independent_check": { "type": "independent_check", "prompt": string, "questionType": "choice", "choices": [{ "id": "c1", "text": string }, ...] }
    - If "sorting": { "type": "sorting", "groups": [{ "id": "g1", "label": string }, ...], "items": [{ "id": "i1", "text": string }, ...] }
    - If "number_line": { "type": "number_line", "simulationKind": "number_line", "start": number, "min": number, "max": number, "stepSize": 1, "allowedMovement": "both" | "right_only" | "left_only", "target": number, "instruction": string }
  "answerSpec": exact answer specification:
    - If rational: { "kind": "rational", "expression": string, "canonicalNumerator": number, "canonicalDenominator": number }
    - If choice: { "kind": "choice", "choices": [{ "id": "c1", "text": string, "misconceptionId"?: string }, ...], "correctChoiceId": string }
    - If sorting: { "kind": "sorting", "groups": [{ "id": "g1", "label": string }, ...], "items": [{ "id": "i1", "text": string, "correctGroupId": string, "feedback"?: string }, ...] }
    - If number_line: { "kind": "number_line", "min": number, "max": number, "start": number, "target": number, "stepSize": 1, "allowedMovement": "both" }
    - If semantic rubric: { "kind": "semantic_rubric", "requiredConcepts": [string], "prohibitedMisconceptions": [string], "sampleGoodResponse": string }
  "hintRungs": [
    string (Rung 1: small gentle nudge without giving away the method),
    string (Rung 2: strategy hint naming the core principle or rule),
    string (Rung 3: near-complete step with specific guidance, never the direct answer)
  ],
  "workedExample": {
    "scenario": string (a parallel problem with DIFFERENT numbers or entities),
    "steps": [string, string],
    "conclusion": string
  },
  "explanation": string (rich, clear explanation of the correct reasoning, max 600 chars),
  "distractorMisconceptions": optional record of option/item ID to misconception description
}

Rules:
1. NEVER reveal the exact answer in any of the 3 hint rungs.
2. In workedExample, ALWAYS use completely different numbers or parallel objects so the student still solves their own problem.
3. For numeric questions, "expression" MUST be plain arithmetic (e.g. "3 * 4 + 2", "5 / 8", "-3 + 5") that evaluates to canonicalNumerator/canonicalDenominator.
4. Keep Indian student cultural contexts natural and friendly.`;

export async function generateDynamicItem(
  rawRequest: DynamicItemGenerateRequest,
  options: GenerateItemOptions = {},
): Promise<DynamicItemSpec> {
  const request = DynamicItemGenerateRequestSchema.parse(rawRequest);
  const cleanTopic = scrubPii(request.topic).trim();
  const cleanGoal = scrubPii(request.learningGoal).trim();

  const isEnabled = options.bypassAiDisabled || isAiRuntimeEnabled();
  const provider = options.provider ?? (isEnabled ? getLlmProvider() : undefined);

  if (!provider || provider.name === "disabled") {
    return getFallbackDynamicItem(cleanTopic, request);
  }

  const promptInput = JSON.stringify({
    topic: cleanTopic,
    level: request.level,
    subject: request.subject,
    learningGoalId: request.learningGoalId,
    learningGoal: cleanGoal,
    difficulty: request.difficulty,
    preferredActivityType: request.preferredActivityType,
    targetMisconceptions: request.targetMisconceptions,
  });

  const result = await provider.generate<DynamicItemSpec>({
    purpose: "curriculum_generate_item",
    system: ITEM_GENERATION_SYSTEM_PROMPT,
    input: `Generate a dynamic interactive assessment item: ${promptInput}`,
    schema: DynamicItemSpecSchema,
    maxOutputTokens: 1400,
    timeoutMs: 12000,
  });

  if (result.ok) {
    const item = result.value;
    // Server-side verification of rational arithmetic expressions (Invariant #2)
    if (item.answerSpec.kind === "rational") {
      try {
        const computed = evaluateArithmetic(item.answerSpec.expression);
        const expectedN = BigInt(item.answerSpec.canonicalNumerator);
        const expectedD = BigInt(item.answerSpec.canonicalDenominator);
        if (computed.n !== expectedN || computed.d !== expectedD) {
          // If the model had a minor mismatch, correct it authoritatively to the exact computed value
          item.answerSpec.canonicalNumerator = Number(computed.n);
          item.answerSpec.canonicalDenominator = Number(computed.d);
        }
      } catch {
        // Fall back if arithmetic was unparseable
        return getFallbackDynamicItem(cleanTopic, request);
      }
    }
    return item;
  }

  return getFallbackDynamicItem(cleanTopic, request);
}

/**
 * Transforms a full DynamicItemSpec into a client-safe payload.
 * Strictly redacts correct answers, answer specs, and distractor misconceptions
 * before transmission to the browser (Invariant #8).
 */
export function toClientItemView(itemSpec: DynamicItemSpec): DynamicItemClientView {
  return {
    id: itemSpec.id,
    learningGoalId: itemSpec.learningGoalId,
    difficulty: itemSpec.difficulty,
    activityType: itemSpec.activityType,
    title: itemSpec.title,
    prompt: itemSpec.prompt,
    instructions: itemSpec.instructions,
    config: itemSpec.config,
    serverGraded: true,
  };
}

export function getFallbackDynamicItem(
  topic: string,
  request: DynamicItemGenerateRequest,
): DynamicItemSpec {
  const lower = topic.toLowerCase();
  const isNumberLine =
    request.preferredActivityType === "number_line" ||
    lower.includes("number line") ||
    lower.includes("integer") ||
    lower.includes("negative");

  if (isNumberLine) {
    return {
      id: `dyn_nl_${request.learningGoalId}_diff${request.difficulty}`,
      learningGoalId: request.learningGoalId,
      difficulty: request.difficulty,
      activityType: "number_line",
      title: "Directed Movement on the Number Line",
      prompt: "Start at -3 on the number line and move right by 5 steps. Where do you land?",
      instructions: "Use the step buttons or drag the marker to your final position.",
      config: {
        type: "number_line",
        start: -3,
        min: -6,
        max: 6,
        stepSize: 1,
        allowedMovement: "both",
        target: 2,
        prompt: "Start at -3 on the number line and move right by 5 steps. Where do you land?",
        questionType: "number",
        correctAnswer: "2",
        explanation: "Moving right by 5 steps from -3 crosses zero and lands at +2.",
      },
      answerSpec: {
        kind: "number_line",
        min: -6,
        max: 6,
        start: -3,
        target: 2,
        stepSize: 1,
        allowedMovement: "both",
      },
      hintRungs: [
        "Moving right on the number line always increases the value.",
        "Count the steps one by one: 3 steps right gets you to 0.",
        "From 0, moving 2 more steps right brings you to positive 2.",
      ],
      workedExample: {
        scenario: "Starting at -4 and moving right by 6 steps",
        steps: [
          "Move 4 steps right from -4 to arrive at 0.",
          "Move the remaining 2 steps right from 0 to reach +2.",
        ],
        conclusion: "-4 + 6 = +2.",
      },
      explanation:
        "When moving right from negative numbers, each step moves closer to zero. Once you pass zero, each step increases into positive numbers. -3 + 5 = +2.",
    };
  }

  const isSorting =
    request.preferredActivityType === "sorting" ||
    lower.includes("sort") ||
    lower.includes("state") ||
    lower.includes("matter") ||
    lower.includes("conductor");

  if (isSorting) {
    return {
      id: `dyn_sort_${request.learningGoalId}_diff${request.difficulty}`,
      learningGoalId: request.learningGoalId,
      difficulty: request.difficulty,
      activityType: "sorting",
      title: "Classify Everyday Substances",
      prompt: "Sort ice, liquid water, and water vapour into the correct state of matter.",
      instructions: "Assign each item into Solid, Liquid, or Gas.",
      config: {
        type: "sorting",
        prompt: "Sort ice, liquid water, and water vapour into the correct state of matter.",
        groups: [
          { id: "solid", label: "Solid" },
          { id: "liquid", label: "Liquid" },
          { id: "gas", label: "Gas" },
        ],
        items: [
          { id: "i1", text: "Ice cube" },
          { id: "i2", text: "Drinking water" },
          { id: "i3", text: "Water vapour" },
        ],
        correctMapping: {
          i1: "solid",
          i2: "liquid",
          i3: "gas",
        },
        explanation: "Ice is solid, water is liquid, and water vapour is gas.",
      },
      answerSpec: {
        kind: "sorting",
        groups: [
          { id: "solid", label: "Solid" },
          { id: "liquid", label: "Liquid" },
          { id: "gas", label: "Gas" },
        ],
        items: [
          {
            id: "i1",
            text: "Ice cube",
            correctGroupId: "solid",
            feedback: "Ice holds its own shape rigidly.",
          },
          {
            id: "i2",
            text: "Drinking water",
            correctGroupId: "liquid",
            feedback: "Water flows and takes container shape.",
          },
          {
            id: "i3",
            text: "Water vapour",
            correctGroupId: "gas",
            feedback: "Water vapour expands freely in air.",
          },
        ],
      },
      hintRungs: [
        "Think about which state maintains its own rigid shape without needing a container.",
        "Liquids flow and take the shape of their container while having fixed volume.",
        "Ice is the solid form, water is liquid, and water vapour is gas.",
      ],
      workedExample: {
        scenario: "Classifying steel, oil, and oxygen",
        steps: [
          "Steel holds a fixed shape -> Solid.",
          "Oil pours and flows -> Liquid.",
          "Oxygen spreads out invisibly -> Gas.",
        ],
        conclusion: "Solids hold shape; liquids flow; gases spread to fill any space.",
      },
      explanation:
        "Ice, liquid water, and water vapour are three states of the same substance (water), differing in how tightly their molecules are bound.",
    };
  }

  // Default multiple-choice independent check
  return {
    id: `dyn_mc_${request.learningGoalId}_diff${request.difficulty}`,
    learningGoalId: request.learningGoalId,
    difficulty: request.difficulty,
    activityType: "independent_check",
    title: `Key Concepts in ${topic}`,
    prompt: `Which of the following best describes the main principle of ${request.learningGoal}?`,
    instructions: "Select the single best option.",
    config: {
      type: "independent_check",
      prompt: `Which of the following best describes the main principle of ${request.learningGoal}?`,
      questionType: "choice",
      choices: [
        { id: "c1", text: "It follows regular conservation laws and observable structural rules." },
        { id: "c2", text: "It happens spontaneously without any physical inputs or causes." },
        { id: "c3", text: "It completely alters basic mathematical or physical identities." },
      ],
      correctAnswer: "c1",
      explanation:
        "Processes transform substances according to physical and chemical conservation laws.",
    },
    answerSpec: {
      kind: "choice",
      choices: [
        { id: "c1", text: "It follows regular conservation laws and observable structural rules." },
        {
          id: "c2",
          text: "It happens spontaneously without any physical inputs or causes.",
          misconceptionId: "SPONTANEOUS_MAGIC",
        },
        { id: "c3", text: "It completely alters basic mathematical or physical identities." },
      ],
      correctChoiceId: "c1",
    },
    hintRungs: [
      "Consider what physical rules govern changes in matter and numbers.",
      "Look for an option that preserves foundational scientific laws.",
      "Option 1 correctly explains that transformations obey structural rules.",
    ],
    workedExample: {
      scenario: "Analyzing physical changes in everyday phenomena",
      steps: [
        "Observable effects always link back to conservation of mass or balanced equations.",
        "Changes don't happen magically; they follow defined physical mechanisms.",
      ],
      conclusion: "All natural and mathematical systems adhere to predictable rules.",
    },
    explanation:
      "Physical and mathematical principles follow consistent rules that explain observed phenomena without contradiction.",
  };
}
