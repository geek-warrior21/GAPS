import { type LLMProvider, getLlmProvider, isAiRuntimeEnabled, scrubPii } from "@gaps/ai";
import {
  type TopicDecomposition,
  type TopicDecompositionRequest,
  TopicDecompositionRequestSchema,
  TopicDecompositionSchema,
} from "@gaps/contracts";

export interface DecomposeOptions {
  provider?: LLMProvider;
  bypassAiDisabled?: boolean;
}

const DECOMPOSITION_SYSTEM_PROMPT = `You are the Curriculum Understanding Engine for Gaps, an adaptive learning system for Class 6–8 maths and science in India.
Your job is to deconstruct any school syllabus topic into an authentic, rigorous, bite-sized pedagogical learning progression.

Output ONLY valid JSON matching this structure:
{
  "topic": string,
  "subject": "maths" | "science",
  "level": 6 | 7 | 8,
  "title": string (engaging, student-friendly topic title),
  "slug": string (lowercase kebab-case, e.g. "states-of-matter"),
  "curiosityQuestion": string (an intriguing real-world hook question that sparks curiosity),
  "learningGoals": [
    {
      "id": string (unique ID like "lg_1"),
      "goal": string (concise measurable capability, max 240 chars),
      "description": string (explanation of what student will be able to do),
      "order": number (1, 2, 3),
      "difficultyTier": "intro" | "standard" | "challenge"
    }
  ],
  "prerequisites": [
    {
      "id": string,
      "title": string,
      "reason": string
    }
  ],
  "misconceptions": [
    {
      "id": string,
      "tag": string (ALL_CAPS_SNAKE_CASE identifier),
      "description": string,
      "studentErrorPattern": string (what the student says or does when holding this misconception),
      "remediationAdvice": string (pedagogical method to address it)
    }
  ],
  "recommendedRepresentations": array of activity types chosen from:
    ["intro", "predict_and_observe", "independent_check", "number_line", "sorting", "interactive_manipulation", "guided_practice"]
}

Guidelines:
1. Provide 2 to 4 sequential, granular learning goals.
2. Ground explanations in tangible, intuitive mental models.
3. Identify 1 to 4 genuine student misconceptions from classroom research.
4. Recommend representation capabilities that naturally fit the concept (e.g. number_line for integers/distances, sorting for states/materials/categories, predict_and_observe for science experiments, interactive_manipulation for fractions/circuits).
5. Never invent fictional or non-existent tools. Output configuration only.`;

export async function decomposeTopic(
  rawRequest: TopicDecompositionRequest,
  options: DecomposeOptions = {},
): Promise<TopicDecomposition> {
  const request = TopicDecompositionRequestSchema.parse(rawRequest);
  const cleanTopic = scrubPii(request.topic).trim();

  // If AI runtime is disabled and bypass is not set, use deterministic fallback
  const isEnabled = options.bypassAiDisabled || isAiRuntimeEnabled();
  const provider = options.provider ?? (isEnabled ? getLlmProvider() : undefined);

  if (!provider || provider.name === "disabled") {
    return getFallbackDecomposition(cleanTopic, request.level, request.subject);
  }

  const promptInput = JSON.stringify({
    topic: cleanTopic,
    level: request.level,
    subject: request.subject,
  });

  const result = await provider.generate<TopicDecomposition>({
    purpose: "curriculum_decompose",
    system: DECOMPOSITION_SYSTEM_PROMPT,
    input: `Deconstruct this curriculum topic into learning goals, prerequisites, and misconceptions: ${promptInput}`,
    schema: TopicDecompositionSchema,
    maxOutputTokens: 1200,
    timeoutMs: 12000,
  });

  if (result.ok) {
    return result.value;
  }

  // Fallback on any failure
  return getFallbackDecomposition(cleanTopic, request.level, request.subject);
}

export function getFallbackDecomposition(
  topic: string,
  level: number,
  subjectOverride?: "maths" | "science",
): TopicDecomposition {
  const lower = topic.toLowerCase();
  const isMaths =
    subjectOverride === "maths" ||
    (!subjectOverride && /number|integer|fraction|ratio|algebra|equation|geometry|\d/.test(lower));
  const subject = isMaths ? "maths" : "science";
  const slug =
    topic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "topic";
  const title = topic.charAt(0).toUpperCase() + topic.slice(1);

  if (lower.includes("photosynthesis")) {
    return {
      topic: "Photosynthesis",
      subject: "science",
      level: level || 7,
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
      level: level || 6,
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

  // General fallback
  return {
    topic,
    subject,
    level,
    title,
    slug,
    curiosityQuestion: `How does ${topic} help us make sense of the world around us?`,
    learningGoals: [
      {
        id: "lg_foundations",
        goal: `Explore the core definition and visual intuition of ${topic}`,
        description: "Connect tangible examples to fundamental concepts.",
        order: 1,
        difficultyTier: "intro",
      },
      {
        id: "lg_application",
        goal: `Apply rules and solve standard tasks in ${topic}`,
        description: "Practice step-by-step reasoning on standard problems.",
        order: 2,
        difficultyTier: "standard",
      },
      {
        id: "lg_analysis",
        goal: `Analyze non-routine cases and identify boundary conditions in ${topic}`,
        description: "Test understanding against edge cases and reverse reasoning.",
        order: 3,
        difficultyTier: "challenge",
      },
    ],
    prerequisites: [
      {
        id: "prereq_basics",
        title: "Basic prerequisite understanding",
        reason: "Foundational definitions and terminology",
      },
    ],
    misconceptions: [
      {
        id: "mc_general",
        tag: "SURFACE_REASONING",
        description: "Focusing on surface appearance rather than underlying structure.",
        studentErrorPattern: "Applying rules without verifying preconditions.",
        remediationAdvice: "Step back to concrete visual and physical models.",
      },
    ],
    recommendedRepresentations: isMaths
      ? ["number_line", "independent_check", "intro"]
      : ["sorting", "predict_and_observe", "intro"],
  };
}
