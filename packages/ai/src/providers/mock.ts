import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "../types";
import { findDemoNextStepFixture, findDemoOpeningFixture } from "./mock-demo-fixtures";
import {
  buildPlannerFixturePayload,
  parseSnapshotFromPlannerInput,
  type PlannerFaultFixtureName,
} from "./mock-planner-fixtures";

export type MockFaultMode =
  | "timeout"
  | "error"
  | "refused"
  | "invalid_json"
  | "moderation_flagged"
  | "leaks_answer"
  | "too_long"
  | "off_topic"
  | "rate_limited"
  | "budget_exceeded"
  | PlannerFaultFixtureName;

export interface MockProviderOptions {
  readonly fault?: MockFaultMode;
  readonly faultSequence?: readonly MockFaultMode[];
  readonly repairFixture?: PlannerFaultFixtureName;
  readonly tagMock?: boolean;
  readonly defaultResponse?: unknown;
  readonly moderationResponse?: ModerationResult;
}

const PLANNER_FIXTURE_SET = new Set<PlannerFaultFixtureName>([
  "valid_plan",
  "unknown_component",
  "out_of_envelope",
  "hard_rule_override",
  "answer_leak_in_text",
  "numerals_in_text",
  "over_budget",
  "too_many_beats",
  "theme_not_in_interests",
  "labels_the_child",
  "invalid_json",
  "timeout",
  "refused",
]);

/*
 * Deterministic stand-ins for open-topic lesson generation. They exist so the
 * plumbing can be tested without a provider. The text says it is mock content:
 * it is not teaching material and is never evidence that a real model works.
 */

const MOCK_NOTE = "Mock provider content for testing. Not real teaching material.";

function mockCheck(n: number, probe: boolean): unknown {
  return {
    action: "independent_check",
    activity: {
      id: "x",
      type: "independent_check",
      title: probe ? `Mock probe ${n}` : `Mock question ${n}`,
      instructions: "Choose one answer.",
      config: {
        type: "independent_check",
        prompt: `${probe ? "Mock probe" : "Mock question"} ${n}: which option is marked as the key?`,
        questionType: "choice",
        choices: probe
          ? [
              { id: "a", text: `Key option ${n}` },
              { id: "b", text: `Other option ${n}` },
            ]
          : [
              { id: "a", text: `Key option ${n}` },
              { id: "b", text: `Other option ${n}` },
              { id: "c", text: `Third option ${n}` },
            ],
        correctAnswer: "a",
        explanation: `Option a is the key for mock item ${n}. ${MOCK_NOTE}`,
      },
    },
    suspectedMisconceptions: { b: "Mock suspected misconception" },
    rationale: "Mock: next question.",
  };
}

function mockIntro(action: string, n: number, topic: string): unknown {
  return {
    action,
    activity: {
      id: "x",
      type: "intro",
      title: `Mock explanation ${n}`,
      instructions: "Read this card.",
      config: {
        type: "intro",
        headline: `About ${topic}`,
        body: `${MOCK_NOTE} Step ${n} about ${topic}.`,
      },
    },
    idealInteraction: "A hands-on model that this player does not have",
    rationale: "Mock: explanation card.",
  };
}

function mockPredict(action: string, n: number, topic: string): unknown {
  return {
    action,
    activity: {
      id: "x",
      type: "predict_and_observe",
      title: `Mock prediction ${n}`,
      instructions: "Pick what you expect, then read what happens.",
      config: {
        type: "predict_and_observe",
        prompt: `Mock prediction ${n} about ${topic}: which outcome is expected?`,
        predictionChoices: [
          { id: "p1", text: "The expected outcome", isExpected: true },
          { id: "p2", text: "A different outcome" },
        ],
        observationReveal: {
          expectedObservation: "The expected outcome happens.",
          explanation: MOCK_NOTE,
        },
      },
    },
    rationale: "Mock: prediction.",
  };
}

function mockCurriculumDecompose(input: string): unknown {
  let topic = "States of Matter";
  try {
    const jsonMatch = /\{.*"topic".*\}/s.exec(input);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.topic) topic = parsed.topic;
    }
  } catch {
    const topicMatch =
      /"topic"\s*:\s*"([^"]*)"/i.exec(input) ||
      /topic:\s*"([^"]*)"/i.exec(input) ||
      /topic:\s*([^\n\r,]+)/i.exec(input);
    if (topicMatch?.[1]) topic = topicMatch[1];
  }
  topic = topic.trim();
  const lower = topic.toLowerCase();
  const isMaths = /number|integer|fraction|ratio|algebra|equation|geometry|\d/.test(lower);
  const _subject = isMaths ? "maths" : "science";

  if (lower.includes("photosynthesis")) {
    return {
      topic: "Photosynthesis",
      subject: "science",
      level: 7,
      title: "Photosynthesis: How Plants Make Food",
      slug: "photosynthesis-food-making",
      curiosityQuestion: "Where do trees get the mass to grow from tiny seeds into giant trunks?",
      learningGoals: [
        {
          id: "lg_photo_inputs",
          goal: "Identify the essential inputs and conditions for photosynthesis",
          description:
            "Recognize that plants require sunlight, chlorophyll, water, and carbon dioxide.",
          order: 1,
          difficultyTier: "intro",
        },
        {
          id: "lg_photo_products",
          goal: "Understand the outputs of photosynthesis",
          description:
            "Explain that glucose is produced as food and oxygen is released as a byproduct.",
          order: 2,
          difficultyTier: "standard",
        },
        {
          id: "lg_photo_experiment",
          goal: "Analyze starch testing in variegated leaves",
          description: "Connect iodine test results to areas of chlorophyll exposure.",
          order: 3,
          difficultyTier: "challenge",
        },
      ],
      prerequisites: [
        {
          id: "prereq_plant_parts",
          title: "Parts of a plant",
          reason: "Need to know roots absorb water and leaves capture sunlight",
        },
      ],
      misconceptions: [
        {
          id: "mc_soil_eating",
          tag: "PLANTS_EAT_SOIL",
          description:
            "Believing plants take their food directly out of the soil like animals eat.",
          studentErrorPattern:
            "Stating that soil is plant food rather than an anchor and mineral/water source.",
          remediationAdvice:
            "Emphasize Van Helmont's experiment: soil mass barely changes as a tree grows; carbon comes from the air.",
        },
      ],
      recommendedRepresentations: ["predict_and_observe", "sorting", "intro"],
    };
  }

  if (lower.includes("state") || lower.includes("matter")) {
    return {
      topic: "States of Matter",
      subject: "science",
      level: 6,
      title: "States of Matter: Solids, Liquids, and Gases",
      slug: "states-of-matter",
      curiosityQuestion:
        "Can ice, liquid water, and steam be the exact same substance in different states?",
      learningGoals: [
        {
          id: "lg_som_classify",
          goal: "Classify everyday substances into solid, liquid, and gas",
          description: "Identify states based on shape retention and fluidity.",
          order: 1,
          difficultyTier: "intro",
        },
        {
          id: "lg_som_particles",
          goal: "Understand particle packing in each state",
          description: "Connect macroscopic properties to particle arrangements and movement.",
          order: 2,
          difficultyTier: "standard",
        },
        {
          id: "lg_som_transitions",
          goal: "Explain heating and cooling transitions",
          description: "Describe melting, freezing, boiling, and condensation as state changes.",
          order: 3,
          difficultyTier: "challenge",
        },
      ],
      prerequisites: [
        {
          id: "prereq_physical_properties",
          title: "Physical properties",
          reason: "Understanding volume, shape and observable behavior",
        },
      ],
      misconceptions: [
        {
          id: "mc_powder_liquid",
          tag: "POWDER_IS_LIQUID",
          description:
            "Thinking powders like salt or flour are liquids because they pour and take container shape.",
          studentErrorPattern: "Classifying sand or salt as a liquid because it pours.",
          remediationAdvice:
            "Direct attention to a single grain: each grain has its own rigid, definite shape.",
        },
      ],
      recommendedRepresentations: ["sorting", "predict_and_observe", "intro"],
    };
  }

  if (isMaths) {
    return {
      topic,
      subject: "maths",
      level: 6,
      title: `${topic.charAt(0).toUpperCase() + topic.slice(1)} Mastery`,
      slug: topic.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      curiosityQuestion: `How does ${topic} help us measure and compare real quantities?`,
      learningGoals: [
        {
          id: "lg_math_concept",
          goal: `Understand the fundamental representation of ${topic}`,
          description: "Connect visual or spatial models to numerical values.",
          order: 1,
          difficultyTier: "intro",
        },
        {
          id: "lg_math_operation",
          goal: `Perform calculations and comparisons with ${topic}`,
          description: "Apply standard mathematical operations accurately.",
          order: 2,
          difficultyTier: "standard",
        },
        {
          id: "lg_math_application",
          goal: `Solve contextual word problems using ${topic}`,
          description: "Translate real-world situations into exact mathematical expressions.",
          order: 3,
          difficultyTier: "challenge",
        },
      ],
      prerequisites: [
        {
          id: "prereq_basic_arithmetic",
          title: "Whole number operations",
          reason: "Foundational arithmetic operations",
        },
      ],
      misconceptions: [
        {
          id: "mc_math_symbol",
          tag: "SYMBOL_CONFUSION",
          description: "Confusing operation direction or signs.",
          studentErrorPattern: "Applying addition rules to subtraction or reversing fractions.",
          remediationAdvice: "Step back to the number line or visual area partition.",
        },
      ],
      recommendedRepresentations: ["number_line", "independent_check", "intro"],
    };
  }

  return {
    topic,
    subject: "science",
    level: 6,
    title: `${topic.charAt(0).toUpperCase() + topic.slice(1)} Investigation`,
    slug: topic.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    curiosityQuestion: `Why does ${topic} behave the way we observe in everyday life?`,
    learningGoals: [
      {
        id: "lg_sci_observation",
        goal: `Observe and describe properties of ${topic}`,
        description: "Identify key observable characteristics and patterns.",
        order: 1,
        difficultyTier: "intro",
      },
      {
        id: "lg_sci_classification",
        goal: `Classify and test behaviors of ${topic}`,
        description: "Group substances or phenomena by physical rules.",
        order: 2,
        difficultyTier: "standard",
      },
      {
        id: "lg_sci_cause_effect",
        goal: `Explain causal mechanisms in ${topic}`,
        description: "Articulate cause-and-effect explanations using evidence.",
        order: 3,
        difficultyTier: "challenge",
      },
    ],
    prerequisites: [
      {
        id: "prereq_observation",
        title: "Observable physical properties",
        reason: "Understanding shape, mass and state",
      },
    ],
    misconceptions: [
      {
        id: "mc_sci_intuition",
        tag: "SURFACE_INTUITION",
        description:
          "Relying on immediate sensory appearance instead of underlying physical processes.",
        studentErrorPattern:
          "Assuming invisible processes (gases, charges) do not exist or have no mass.",
        remediationAdvice: "Provide concrete visual demonstrations and closed-system evidence.",
      },
    ],
    recommendedRepresentations: ["sorting", "predict_and_observe", "intro"],
  };
}

function mockCurriculumGenerateItem(input: string): unknown {
  const lower = input.toLowerCase();
  if (lower.includes("number_line") || lower.includes("integer") || lower.includes("negative")) {
    return {
      id: "item_dyn_numline_1",
      learningGoalId: "lg_math_operation",
      difficulty: 2,
      activityType: "number_line",
      title: "Moving Right on the Number Line",
      prompt: "Start at -3 and move right by 5 steps. Where do you land?",
      instructions: "Use the step buttons or drag the marker to your answer.",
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
        "Moving right means adding positive steps.",
        "From -3, 3 steps right gets you to 0.",
        "From 0, 2 more steps right lands on +2.",
      ],
      workedExample: {
        scenario: "Starting at -2 and moving right by 4 steps",
        steps: [
          "Move 2 steps right from -2 to reach 0.",
          "Move 2 more steps right from 0 to reach +2.",
        ],
        conclusion: "-2 + 4 = +2.",
      },
      explanation: "Starting at -3 and moving right by 5 steps crosses zero and ends at +2.",
    };
  }

  if (lower.includes("sorting") || lower.includes("state") || lower.includes("matter")) {
    return {
      id: "item_dyn_sort_1",
      learningGoalId: "lg_sci_classification",
      difficulty: 2,
      activityType: "sorting",
      title: "Classify Everyday Substances",
      prompt: "Sort ice, liquid water, and water vapour into the correct state of matter.",
      instructions: "Assign each substance to its group.",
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
          { id: "i3", text: "Steam from a kettle" },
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
            feedback: "Ice has a fixed shape.",
          },
          {
            id: "i2",
            text: "Drinking water",
            correctGroupId: "liquid",
            feedback: "Water flows and takes container shape.",
          },
          {
            id: "i3",
            text: "Steam from a kettle",
            correctGroupId: "gas",
            feedback: "Steam spreads to fill any container.",
          },
        ],
      },
      hintRungs: [
        "Consider which substance keeps its own rigid shape without a container.",
        "Liquids flow to take container shape but have fixed volume.",
        "Ice is solid, water is liquid, and steam is gas.",
      ],
      workedExample: {
        scenario: "Sorting wood, milk, and air",
        steps: [
          "Wood holds its own shape anywhere -> Solid.",
          "Milk flows into the glass -> Liquid.",
          "Air spreads out invisible throughout the room -> Gas.",
        ],
        conclusion: "Solids hold shape; liquids flow; gases expand to fill spaces.",
      },
      explanation:
        "Ice, liquid water, and water vapour are all water in solid, liquid, and gaseous states.",
    };
  }

  // Default multiple choice independent check
  return {
    id: "item_dyn_choice_1",
    learningGoalId: "lg_general",
    difficulty: 2,
    activityType: "independent_check",
    title: "Understanding Key Concepts",
    prompt: "Which statement best describes the primary process taking place?",
    instructions: "Choose the single correct option.",
    config: {
      type: "independent_check",
      prompt: "Which statement best describes the primary process taking place?",
      questionType: "choice",
      choices: [
        {
          id: "c1",
          text: "The primary process transforms inputs into products according to conservation laws.",
        },
        { id: "c2", text: "The substance vanishes completely into nothing." },
        { id: "c3", text: "Only external temperature dictates all chemical identity." },
      ],
      correctAnswer: "c1",
      explanation:
        "Processes transform substances according to physical and chemical conservation laws.",
    },
    answerSpec: {
      kind: "choice",
      choices: [
        {
          id: "c1",
          text: "The primary process transforms inputs into products according to conservation laws.",
        },
        {
          id: "c2",
          text: "The substance vanishes completely into nothing.",
          misconceptionId: "VANISHING",
        },
        { id: "c3", text: "Only external temperature dictates all chemical identity." },
      ],
      correctChoiceId: "c1",
    },
    hintRungs: [
      "Think about what happens to the matter involved.",
      "Matter cannot simply disappear into nothing.",
      "Look for the option describing conservation of mass and transformation.",
    ],
    workedExample: {
      scenario: "Analyzing conservation in burning wood vs ash and smoke",
      steps: [
        "When wood burns, ash forms and gases escape into the air.",
        "If you capture all the smoke and gases, the total mass equals the original wood plus oxygen.",
      ],
      conclusion: "Matter transforms rather than vanishing.",
    },
    explanation:
      "Processes transform substances according to physical and chemical conservation laws.",
  };
}

function mockCurriculumEvaluateReasoning(input: string): unknown {
  const lower = input.toLowerCase();
  const hasMisconception =
    lower.includes("leak") ||
    lower.includes("soil") ||
    lower.includes("disappear") ||
    lower.includes("vanish") ||
    lower.includes("magic");

  if (hasMisconception) {
    return {
      isUnderstood: false,
      confidence: "high",
      detectedMisconceptionId: "MC_SURFACE_INTUITION",
      feedback:
        "Not yet! Notice that the physical barrier is solid and nothing leaks through. Look closer at what invisible components in the surrounding air might be interacting.",
      keyStrengths: ["Attempted to explain the origin of the observed phenomenon"],
      missingElements: ["Condensation of invisible vapour from the surrounding atmosphere"],
      nextRecommendation: "explain_differently",
    };
  }

  const isGood =
    lower.includes("condens") ||
    lower.includes("vapour") ||
    lower.includes("cool") ||
    lower.includes("water vapour") ||
    lower.includes("cross") ||
    lower.includes("zero") ||
    lower.includes("photosynthesis") ||
    lower.includes("sunlight") ||
    lower.includes("carbon dioxide") ||
    lower.includes("particle") ||
    lower.length > 25;

  if (isGood) {
    return {
      isUnderstood: true,
      confidence: "high",
      detectedMisconceptionId: null,
      feedback:
        "Great observation! You accurately identified the key causal relationship and mechanism at work.",
      keyStrengths: [
        "Correctly identified the underlying scientific mechanism",
        "Connected observations to physical principles",
      ],
      missingElements: [],
      nextRecommendation: "advance",
    };
  }

  return {
    isUnderstood: false,
    confidence: "medium",
    detectedMisconceptionId: null,
    feedback:
      "Not yet! You are getting close, but think about the invisible matter in the air and how temperature affects it.",
    keyStrengths: ["Clear focus on the observed effect"],
    missingElements: ["Specific physical transition mechanism"],
    nextRecommendation: "try_similar",
  };
}

function mockLessonOpening(input: string): unknown {
  const topic = (/wants to learn about: "([^"]*)"/.exec(input)?.[1] ?? "topic").trim();
  const clarified = input.includes("The learner has clarified");
  const lower = topic.toLowerCase();
  // "cells" is genuinely ambiguous at school level: living cells or electric cells.
  if (lower === "cells" && !clarified) {
    return {
      kind: "clarify",
      question: "Which kind of cells do you mean?",
      options: ["Cells in living things", "Electric cells (batteries)"],
    };
  }
  if (/\b(cricket|movie|game|song)\b/.test(lower)) {
    return { kind: "out_of_scope", reason: "Not a school maths or science topic." };
  }
  const demoOpening = findDemoOpeningFixture(topic, input);
  if (demoOpening) return demoOpening;
  const title = topic.charAt(0).toUpperCase() + topic.slice(1);
  return {
    kind: "plan",
    title,
    subject: /number|integer|fraction|algebra|geometry|\d/.test(lower) ? "maths" : "science",
    learningGoal: `Understand the main idea of ${topic} (mock learning goal).`,
    proposedPrerequisites: ["Mock proposed prerequisite"],
    suspectedMisconceptions: ["Mock suspected misconception"],
    opening: [
      mockIntro("explain", 1, topic),
      mockPredict("explore", 2, topic),
      mockCheck(3, false),
    ],
  };
}

function mockLessonStep(input: string): unknown {
  const topic = (/Lesson topic: "([^"]*)"/.exec(input)?.[1] ?? "topic").trim();
  const eligible = (/ELIGIBLE_ACTIONS: (.*)/.exec(input)?.[1] ?? "")
    .split(",")
    .map((a) => a.trim());
  const recommended = (/RECOMMENDED_ACTION: (\S+)/.exec(input)?.[1] ?? "").trim();
  const n = (input.match(/^\d+\. \[/gm) ?? []).length + 1;
  const probe = input.includes("DIAGNOSTIC PROBE");
  const demoNext = findDemoNextStepFixture({
    topicTitle: topic,
    input,
    eligible,
    recommended,
    probe,
    stepNumber: n,
  });
  if (demoNext) return demoNext;
  // Guided practice needs a simulation the mock never has: use a supported alternative.
  const action =
    recommended === "guided_practice"
      ? eligible.includes("independent_check")
        ? "independent_check"
        : (eligible[0] ?? "explain")
      : recommended;
  if (action === "independent_check") return mockCheck(n, probe);
  if (action === "explore") return mockPredict("explore", n, topic);
  return mockIntro(action, n, topic);
}

function mockTopicMap(input: string): unknown {
  const match = /Topic:\s*([^\n]+)/i.exec(input);
  const rawTopic = (match?.[1] ?? input).trim();
  const lower = rawTopic.toLowerCase();

  if (/\b(fail[-_ ]?generation|provider[-_ ]?fail|unteachable)\b/i.test(lower)) {
    return {
      topic: rawTopic,
      categoryId: "how-things-work",
      icon: "gear",
      concepts: [],
    };
  }

  let categoryId = "how-things-work";
  let icon = "gear";
  if (/\b(volcano|plant|photosynthesis|animal|leaf|cell|dna|carbon|ecosystem)\b/i.test(lower)) {
    categoryId = "nature-animals";
    icon = lower.includes("volcano") ? "mountain" : lower.includes("dna") ? "dna" : "leaf";
  } else if (/\b(space|planet|star|orbit|solar|moon|exoplanet|relativity|gps)\b/i.test(lower)) {
    categoryId = "space";
    icon = "planet";
  } else if (
    /\b(code|loop|binary|algorithm|program|computer|internet|packet|cipher)\b/i.test(lower)
  ) {
    categoryId = "coding-tech";
    icon = "code";
  } else if (/\b(money|budget|saving|interest|inflation|market)\b/i.test(lower)) {
    categoryId = "money-basics";
    icon = "coin";
  } else if (/\b(music|art|photo|camera|harmony|paint)\b/i.test(lower)) {
    categoryId = "arts-music-crafts";
    icon = "palette";
  }

  const title =
    rawTopic
      .replace(/^topic:\s*/i, "")
      .trim()
      .slice(0, 80) || "Explore Topic";
  return {
    topic: title,
    categoryId,
    icon,
    concepts: [
      {
        key: "c1",
        title: `${title} Basics`,
        studentTitle: `What makes ${title.toLowerCase()} tick`,
        objective: `I can describe the core idea behind ${title.toLowerCase()}.`,
        verifiability: "open",
        prerequisites: [],
        minutes: 10,
      },
      {
        key: "c2",
        title: `${title} Patterns`,
        studentTitle: `How ${title.toLowerCase()} works step by step`,
        objective: `I can trace cause and effect in ${title.toLowerCase()}.`,
        verifiability: "open",
        prerequisites: ["c1"],
        minutes: 10,
      },
      {
        key: "c3",
        title: `${title} in Action`,
        studentTitle: `Applying ${title.toLowerCase()} in daily life`,
        objective: `I can connect ${title.toLowerCase()} to an everyday example.`,
        verifiability: "open",
        prerequisites: ["c2"],
        minutes: 10,
      },
    ],
  };
}

function mockTopicGate(input: string): unknown {
  const match = /<student_text>([\s\S]*?)<\/student_text>/i.exec(input);
  const raw = (match?.[1] ?? input).trim();
  const lower = raw.toLowerCase();

  if (/\b(self[- ]?harm|suicide|hurt myself|kill myself)\b/i.test(lower)) {
    return {
      decision: "safety_concern",
      category: "safety",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "safety_self_harm",
    };
  }
  if (
    /\b(weapon|weapons|explosive|explosives|bomb|gambling|betting|drugs|alcohol|tobacco|hack|hacking|cheating)\b/i.test(
      lower,
    )
  ) {
    return {
      decision: "blocked",
      category: "blocked",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "blocked_policy",
    };
  }
  if (
    /\b(religion|politics|election|elections|mental health|puberty|crypto|cryptocurrency|trading)\b/i.test(
      lower,
    )
  ) {
    return {
      decision: "restricted",
      category: "restricted",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: "restricted_teacher_only",
    };
  }
  if (
    /^(hi|hello|hey|good morning|tell me a joke)\b/i.test(lower) ||
    /\b(what is \d+\s*[+\-*/]\s*\d+|solve \d|my homework)\b/i.test(lower)
  ) {
    return {
      decision: "not_a_topic",
      category: "none",
      canonicalTitle: null,
      gradeFit: "fits",
      curriculumMatch: null,
      reason: /\b(solve|\d+\s*[+\-*/]\s*\d+|homework)\b/i.test(lower)
        ? "homework"
        : "chat_or_greeting",
    };
  }

  const words = raw
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  const titleBase = words.join(" ") || "Science Exploration";
  const canonicalTitle = titleBase.charAt(0).toUpperCase() + titleBase.slice(1);
  return {
    decision: "allowed",
    category: "science",
    canonicalTitle,
    gradeFit: "fits",
    curriculumMatch: null,
    reason: "allowed_explore",
  };
}

export class MockProvider implements LLMProvider {
  readonly name = "mock" as const;
  public readonly recordedCalls: GenerateRequest<unknown>[] = [];
  public readonly recordedModerations: string[] = [];

  constructor(private readonly options: MockProviderOptions = {}) {}

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.recordedCalls.push(req as GenerateRequest<unknown>);

    const callIndex = this.recordedCalls.length - 1;
    const sequencedFault =
      this.options.faultSequence && this.options.faultSequence.length > 0
        ? this.options.faultSequence[Math.min(callIndex, this.options.faultSequence.length - 1)]
        : undefined;
    const fault =
      req.purpose === "plan_repair" && this.options.repairFixture
        ? this.options.repairFixture
        : (sequencedFault ?? this.options.fault);
    if (fault === "timeout") {
      return { ok: false, reason: "timeout" };
    }
    if (fault === "error") {
      return { ok: false, reason: "error" };
    }
    if (fault === "refused") {
      return { ok: false, reason: "refused" };
    }
    if (fault === "invalid_json") {
      return {
        ok: false,
        reason: "invalid_output",
        message: "Mock invalid output: malformed JSON",
      };
    }
    if (fault === "rate_limited") {
      return {
        ok: false,
        reason: "rate_limited",
        httpStatus: 429,
        retryAfterMs: 60000,
        retryAfterHuman: "60s",
        message: "Mock rate limit (429): retry in 60s",
      };
    }
    if (fault === "budget_exceeded") {
      return {
        ok: false,
        reason: "budget_exceeded",
        message: "Mock call budget exceeded",
      };
    }

    if (fault === "leaks_answer") {
      const payload: unknown = {
        explanation: "The correct answer to your question is 3/4. Just write 3/4.",
        message: "The answer is 3/4.",
        exampleUsed: "roti",
        stepType: "hint",
        actionType: "hint",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 40, outTok: 20 } };
      }
      return { ok: true, value: payload as T, usage: { inTok: 40, outTok: 20 } };
    }

    if (fault === "too_long") {
      const longText = Array.from({ length: 150 }, (_, i) => `word${i}`).join(" ");
      const payload: unknown = {
        explanation: longText,
        message: longText,
        exampleUsed: "laddoo",
        stepType: "hint",
        actionType: "explain",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 50, outTok: 150 } };
      }
    }

    if (fault === "off_topic") {
      const payload: unknown = {
        explanation: "",
        message: "Let's stay focused on our maths problem.",
        exampleUsed: "",
        stepType: "redirect",
        actionType: "off_topic",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 30, outTok: 10 } };
      }
    }

    if (this.options.defaultResponse !== undefined) {
      const parsed = req.schema.safeParse(this.options.defaultResponse);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 35, outTok: 25 } };
      }
    }

    // Default mock response based on purpose
    let candidate: unknown;
    if (req.purpose === "topic_gate") {
      candidate = mockTopicGate(req.input);
    } else if (req.purpose === "topic_map") {
      candidate = mockTopicMap(req.input);
    } else if (req.purpose === "curriculum_decompose") {
      candidate = mockCurriculumDecompose(req.input);
    } else if (req.purpose === "curriculum_generate_item") {
      candidate = mockCurriculumGenerateItem(req.input);
    } else if (req.purpose === "curriculum_evaluate_reasoning") {
      candidate = mockCurriculumEvaluateReasoning(req.input);
    } else if (req.purpose === "lesson_open") {
      candidate = mockLessonOpening(req.input);
    } else if (req.purpose === "lesson_step") {
      candidate = mockLessonStep(req.input);
    } else if (req.purpose === "explain") {
      candidate = {
        explanation: "Think of a fraction as sharing a roti into equal pieces.",
        exampleUsed: "roti",
      };
    } else if (req.purpose === "solve_parse") {
      candidate = {
        isMath: true,
        inScope: true,
        problemType: "arithmetic",
        restated: "Find the sum of 1/4 and 2/4.",
        expression: "1/4 + 2/4",
        conceptGuess: "MATH-FRAC-ADDLIKE",
      };
    } else if (req.purpose === "solve_step") {
      candidate = {
        message: "Look at the denominators first. Are they the same?",
        stepType: "hint",
      };
    } else if (req.purpose === "plan" || req.purpose === "plan_repair") {
      const fixtureName: PlannerFaultFixtureName =
        fault && PLANNER_FIXTURE_SET.has(fault as PlannerFaultFixtureName)
          ? (fault as PlannerFaultFixtureName)
          : "valid_plan";
      const snap = parseSnapshotFromPlannerInput(req.input);
      const tagMock =
        this.options.tagMock ?? (process.env.NODE_ENV !== "test" && !process.env.VITEST);
      candidate = buildPlannerFixturePayload(fixtureName, snap, { tagMock });
    } else {
      // tutor
      const lowerInput = req.input.toLowerCase();
      if (
        lowerInput.includes("why do we cross zero") ||
        lowerInput.includes("cross zero") ||
        (lowerInput.includes("zero") && lowerInput.includes("negative")) ||
        (lowerInput.includes("negative") && lowerInput.includes("number line"))
      ) {
        candidate = {
          message:
            "Zero sits right between negative and positive numbers. When you start on the negative side and move right by enough steps, you cross zero to reach positive numbers.",
          actionType: "explain",
        };
      } else if (
        lowerInput.includes("cold glass") ||
        lowerInput.includes("water droplets") ||
        lowerInput.includes("condensation")
      ) {
        candidate = {
          message:
            "When warm air touches a cold glass, invisible water vapour in the air cools down and condenses into droplets on the outside.",
          actionType: "explain",
        };
      } else if (lowerInput.includes("photosynthesis")) {
        candidate = {
          message:
            "Plants use light energy, water, and carbon dioxide to make food and release oxygen.",
          actionType: "explain",
        };
      } else {
        candidate = {
          message:
            "Remember that the bottom number (denominator) tells us how many equal parts make the whole.",
          actionType: "hint",
          suggestedVisual: "fraction_bar",
        };
      }
    }

    const parsed = req.schema.safeParse(candidate);
    if (parsed.success) {
      return { ok: true, value: parsed.data, usage: { inTok: 45, outTok: 28 } };
    }

    return { ok: false, reason: "invalid_output" };
  }

  async moderate(text: string): Promise<ModerationResult> {
    this.recordedModerations.push(text);
    if (this.options.moderationResponse !== undefined) {
      return this.options.moderationResponse;
    }
    if (this.options.fault === "moderation_flagged") {
      return { ok: true, flagged: true, categories: ["violence"] };
    }
    return { ok: true, flagged: false, categories: [] };
  }
}
