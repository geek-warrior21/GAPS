/**
 * Declarative mock demo fixtures used ONLY by MockProvider for local,
 * zero-network demonstrations of the open-topic predict -> observe -> explain
 * -> try-a-new-case loop.
 *
 * These fixtures live strictly inside the mock provider and are never imported
 * or branched on by the open-topic teaching engine.
 */

export interface MockDemoScenario {
  readonly id: string;
  readonly matchesTopic: (lowerTopic: string) => boolean;
  readonly matchesTitle: (lowerTitle: string) => boolean;
  readonly buildOpening: () => unknown;
  readonly buildNextStep: (params: {
    input: string;
    eligible: readonly string[];
    recommended: string;
    probe: boolean;
    stepNumber: number;
  }) => unknown | null;
}

const COLD_GLASS_LEARNING_GOAL =
  "Explain how water droplets form on a cold surface by condensation of invisible water vapour from the surrounding air.";

function extractField(input: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}:\\s*"([^"]*)"`).exec(input);
  return match?.[1]?.trim() ?? "";
}

const COLD_GLASS_NEW_CASES = [
  {
    title: "Try a New Case: The Cold Steel Bottle",
    prompt:
      "Take a tightly sealed cold steel bottle out of the fridge and wipe the outside completely dry. Then seal it inside a bag filled with completely dry air (no water vapour). Would new drops form on the outside?",
    choices: [
      {
        id: "a",
        text: "No — no new drops would form, because there is no water vapour in the dry air to condense.",
      },
      {
        id: "b",
        text: "Yes — new drops would still form, because the bottle is still cold.",
      },
      {
        id: "c",
        text: "Yes — new drops would form faster, because the sealed bag traps coldness.",
      },
    ],
    correctAnswer: "a",
    explanation:
      "Coldness alone does not make new drops. Condensation needs water vapour in the surrounding air, so in completely dry air the wiped-dry bottle stays dry.",
    suspectedMisconceptions: {
      b: "Thinks coldness alone produces water without vapour in the air.",
      c: "Treats coldness as a substance trapped inside the bag.",
    },
  },
  {
    title: "Try a New Case: The Bathroom Mirror",
    prompt:
      "After a hot shower, tiny water droplets fog up a cooler bathroom mirror. Where did those droplets come from?",
    choices: [
      {
        id: "a",
        text: "Warm water vapour in the bathroom air cooled on the mirror and condensed into droplets.",
      },
      {
        id: "b",
        text: "Water seeped out from behind the mirror glass.",
      },
      {
        id: "c",
        text: "The mirror glass melted slightly from the warm room.",
      },
    ],
    correctAnswer: "a",
    explanation:
      "Warm air from the shower carries invisible water vapour. When it meets the cooler mirror, the vapour cools and condenses into tiny liquid droplets — just like on a cold glass.",
    suspectedMisconceptions: {
      b: "Thinks liquid water passes through solid glass.",
      c: "Confuses surface droplets with the solid melting.",
    },
  },
  {
    title: "Try a New Case: Cool Spectacles Outside",
    prompt:
      "Someone steps out of a cool air-conditioned car into humid outdoor air, and their spectacles suddenly mist over. Why did the lenses fog up?",
    choices: [
      {
        id: "a",
        text: "Water vapour in the humid outdoor air cooled on the cold lenses and condensed.",
      },
      {
        id: "b",
        text: "The car air conditioner sprayed water onto the lenses from inside.",
      },
      {
        id: "c",
        text: "Cold glass creates water on its own whenever it warms up.",
      },
    ],
    correctAnswer: "a",
    explanation:
      "Stepping into humid air brings invisible water vapour against the cold glass lenses, where it cools and condenses into a fine mist of liquid droplets.",
    suspectedMisconceptions: {
      b: "Attributes droplets to liquid spray rather than invisible vapour.",
      c: "Thinks cold glass generates water on its own.",
    },
  },
] as const;

const COLD_GLASS_SCENARIO: MockDemoScenario = {
  id: "cold-glass-condensation",
  matchesTopic: (lower) =>
    lower.includes("cold glass") ||
    lower.includes("water droplets") ||
    lower.includes("condensation"),
  matchesTitle: (lower) =>
    lower.includes("cold glass") ||
    lower.includes("condensation") ||
    lower.includes("water droplets"),
  buildOpening: () => ({
    kind: "plan",
    title: "Water Droplets on a Cold Glass",
    subject: "science",
    learningGoal: COLD_GLASS_LEARNING_GOAL,
    proposedPrerequisites: ["Water can exist as an invisible gas (water vapour) in air"],
    suspectedMisconceptions: [
      "Thinking liquid water passes through tiny gaps in solid glass",
      "Thinking coldness alone creates water without vapour in the air",
    ],
    // 1-step concrete prediction opening so the next move immediately adapts
    // to whichever option the learner picks.
    opening: [
      {
        action: "explore",
        activity: {
          id: "x",
          type: "predict_and_observe",
          title: "The Cold Glass Mystery",
          instructions: "Pick what you think happened first, then reveal what is observed.",
          config: {
            type: "predict_and_observe",
            prompt:
              "Water droplets appear on the outside of a cold glass. Where did the water come from?",
            predictionChoices: [
              {
                id: "p_glass",
                text: "Water passed through tiny gaps in the glass from inside.",
              },
              {
                id: "p_air",
                text: "Invisible water vapour in the air cooled on the cold glass.",
                isExpected: true,
              },
              {
                id: "p_spill",
                text: "Ice melted inside and spilled over the rim.",
              },
            ],
            observationReveal: {
              expectedObservation:
                "The rim stays completely dry and the glass has a tight lid, yet cool droplets still cover the outside.",
              explanation:
                "Nothing spilled over the top — so the droplets either passed through the glass or came from the air around it.",
            },
          },
        },
        rationale:
          "[Mock demo fixture] Concrete opening prediction before revealing a short observation.",
      },
    ],
  }),
  buildNextStep: ({ input, eligible, probe, stepNumber }) => {
    const selectedOptionText = extractField(input, "Selected option text").toLowerCase();
    const observationShown = extractField(input, "Observation already shown");
    const lowerHistory = input.toLowerCase();

    // 1. Diagnostic probe after a missed check (must be 2 choices).
    if (probe && eligible.includes("independent_check")) {
      return {
        action: "independent_check",
        activity: {
          id: "x",
          type: "independent_check",
          title: "Quick Check: What Does Condensation Need?",
          instructions: "Choose the better explanation.",
          config: {
            type: "independent_check",
            prompt:
              "To get water droplets on the outside of a cold can, what must be in the air around the can?",
            questionType: "choice",
            choices: [
              { id: "a", text: "Invisible water vapour that cools on the cold surface." },
              { id: "b", text: "Tiny holes in the metal wall letting liquid out." },
            ],
            correctAnswer: "a",
            explanation:
              "Condensation happens when invisible water vapour in the surrounding air cools on a cold surface.",
          },
        },
        rationale: "[Mock demo fixture] 2-choice diagnostic probe after a missed check.",
      };
    }

    // 2. React directly to the meaning of the learner's selected prediction clue.
    if (selectedOptionText) {
      // Path A: Learner predicted water passed through the glass -> offer a comparison to test that idea.
      if (
        (selectedOptionText.includes("passed through") ||
          selectedOptionText.includes("tiny gaps")) &&
        !lowerHistory.includes("red-water comparison") &&
        eligible.includes("explore")
      ) {
        return {
          action: "explore",
          activity: {
            id: "x",
            type: "predict_and_observe",
            title: "Test That Idea: The Red-Water Comparison",
            instructions:
              "Compare two cold glasses to test whether water travels through the glass.",
            config: {
              type: "predict_and_observe",
              prompt:
                "Fill one dry glass with plain ice water and an identical second glass with bright red-dyed ice water. Suppose the red liquid inside leaked through the glass. What colour would you expect the drops outside to be?",
              predictionChoices: [
                {
                  id: "c_red",
                  text: "Red",
                  revealNote:
                    "That fits the leak idea. Now look: the drops outside are clear. What else could explain them?",
                },
                {
                  id: "c_clear",
                  text: "Clear",
                  isExpected: true,
                  revealNote:
                    "You expected clear — and look, the drops outside really are clear, not red. What else besides a leak could explain them?",
                },
              ],
              observationReveal: {
                expectedObservation:
                  "Both the plain-water glass and the red-water glass have clear drops on the outside.",
                explanation:
                  "Because no red dye crossed the glass, the outside drops did not leak from inside — they came from invisible water vapour in the surrounding air.",
              },
            },
          },
          rationale: `[Mock demo fixture] Learner predicted "${selectedOptionText}" (after observing "${observationShown.slice(0, 60)}"). Offered a red-water comparison test to test whether water crosses glass.`,
        };
      }

      // Path C: Learner predicted water spilled over the rim -> offer a sealed-bottle comparison.
      if (
        selectedOptionText.includes("spilled over the rim") &&
        !lowerHistory.includes("sealed cold bottle") &&
        eligible.includes("explore")
      ) {
        return {
          action: "explore",
          activity: {
            id: "x",
            type: "predict_and_observe",
            title: "Test That Idea: The Sealed Cold Bottle",
            instructions:
              "Compare with a sealed bottle to test whether water had to spill over the rim.",
            config: {
              type: "predict_and_observe",
              prompt:
                "Wipe a tightly capped steel bottle of cold water completely dry so nothing can splash out. After five minutes on a warm table, what do you expect on the outside?",
              predictionChoices: [
                {
                  id: "c_dry",
                  text: "Still completely dry, because the tight cap stops any water from spilling.",
                },
                {
                  id: "c_wet",
                  text: "Cool droplets on the outside anyway, formed from water vapour in the air.",
                  isExpected: true,
                },
              ],
              observationReveal: {
                expectedObservation:
                  "Cool droplets still cover the outside of the tightly capped bottle even though nothing escaped past the cap.",
                explanation:
                  "Because the bottle stayed sealed, the water had to come from invisible water vapour in the surrounding air cooling on the cold surface.",
              },
            },
          },
          rationale: `[Mock demo fixture] Learner predicted "${selectedOptionText}". Offered a sealed-bottle comparison to test spilling over the rim.`,
        };
      }

      // After completing a comparison test -> short explain card connecting both observations.
      if (
        (lowerHistory.includes("red-water comparison") ||
          lowerHistory.includes("sealed cold bottle")) &&
        !lowerHistory.includes("connecting the clues: condensation") &&
        eligible.includes("explain")
      ) {
        return {
          action: "explain",
          activity: {
            id: "x",
            type: "intro",
            title: "Connecting the Clues: Condensation",
            instructions: "Connect what both observations showed before trying a new case.",
            config: {
              type: "intro",
              headline: "Cold surfaces turn invisible air vapour into liquid drops",
              body: "Air around you always holds invisible water vapour (water as a gas). When warmer air touches a cold glass, that vapour cools down and turns back into tiny liquid droplets on the outside. Scientists call this change from gas to liquid condensation — no water passes through the glass.",
              hookQuestion: "Ready to test this condensation idea on a new everyday case?",
            },
          },
          rationale:
            "[Mock demo fixture] Synthesising the comparison observation into a short explanation before a new case.",
        };
      }

      // Path B: Learner predicted water came from the air -> apply reasoning to a new case right away.
      if (
        (selectedOptionText.includes("water vapour") || selectedOptionText.includes("air")) &&
        eligible.includes("independent_check")
      ) {
        const firstUnused = COLD_GLASS_NEW_CASES.find(
          (c) => !lowerHistory.includes(c.prompt.toLowerCase()),
        );
        if (firstUnused) {
          return {
            action: "independent_check",
            activity: {
              id: "x",
              type: "independent_check",
              title: firstUnused.title,
              instructions: "Apply your air-vapour reasoning to this new case.",
              config: {
                type: "independent_check",
                prompt: firstUnused.prompt,
                questionType: "choice",
                choices: firstUnused.choices.map((c) => ({ id: c.id, text: c.text })),
                correctAnswer: firstUnused.correctAnswer,
                explanation: firstUnused.explanation,
              },
            },
            suspectedMisconceptions: { ...firstUnused.suspectedMisconceptions },
            rationale: `[Mock demo fixture] Learner predicted "${selectedOptionText}". Offered a new case to apply air-vapour condensation reasoning.`,
          };
        }
      }
    }

    // 3. After explain card or earlier new cases -> next unused new case check.
    if (eligible.includes("independent_check")) {
      const nextCase = COLD_GLASS_NEW_CASES.find(
        (c) => !lowerHistory.includes(c.prompt.toLowerCase()),
      );
      if (nextCase) {
        return {
          action: "independent_check",
          activity: {
            id: "x",
            type: "independent_check",
            title: nextCase.title,
            instructions: "Choose the explanation that fits the condensation idea.",
            config: {
              type: "independent_check",
              prompt: nextCase.prompt,
              questionType: "choice",
              choices: nextCase.choices.map((c) => ({ id: c.id, text: c.text })),
              correctAnswer: nextCase.correctAnswer,
              explanation: nextCase.explanation,
            },
          },
          suspectedMisconceptions: { ...nextCase.suspectedMisconceptions },
          rationale: `[Mock demo fixture] New case ${stepNumber} to apply condensation reasoning.`,
        };
      }
    }

    // 4. Fallback explanation if remediation requests explain/demonstrate.
    if (eligible.includes("explain") || eligible.includes("demonstrate")) {
      const action = eligible.includes("explain") ? "explain" : "demonstrate";
      return {
        action,
        activity: {
          id: "x",
          type: "intro",
          title: `Another Look at Condensation (${stepNumber})`,
          instructions: "Read this quick recap before trying another case.",
          config: {
            type: "intro",
            headline: "Two things must meet for condensation",
            body: "Condensation needs two things at the same place: invisible water vapour in the air and a cooler surface. If either one is missing — for example, completely dry air or a warm surface — droplets do not form.",
          },
        },
        rationale: "[Mock demo fixture] Short recap card during follow-up.",
      };
    }

    return null;
  },
};

export const MOCK_DEMO_SCENARIOS: readonly MockDemoScenario[] = [COLD_GLASS_SCENARIO];

export function findDemoOpeningFixture(topic: string): unknown | null {
  const lower = topic.trim().toLowerCase();
  const scenario = MOCK_DEMO_SCENARIOS.find((s) => s.matchesTopic(lower));
  return scenario ? scenario.buildOpening() : null;
}

export function findDemoNextStepFixture(params: {
  topicTitle: string;
  input: string;
  eligible: readonly string[];
  recommended: string;
  probe: boolean;
  stepNumber: number;
}): unknown | null {
  const lower = params.topicTitle.trim().toLowerCase();
  const scenario = MOCK_DEMO_SCENARIOS.find((s) => s.matchesTitle(lower));
  return scenario ? scenario.buildNextStep(params) : null;
}
