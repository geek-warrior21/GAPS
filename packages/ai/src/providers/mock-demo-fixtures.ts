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
  readonly buildOpening: (input?: string) => unknown;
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
    curiosityQuestion:
      "Water droplets appear on the outside of a cold glass. Where did the water come from?",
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

    // 4. "Show me another way": switch to sponge analogy representation rather than repeating dry-air explanation
    const learnerChoice = extractField(input, "Learner choice").toLowerCase();
    if (
      learnerChoice === "show me another way" &&
      !lowerHistory.includes("air as a sponge") &&
      (eligible.includes("explain") || eligible.includes("demonstrate"))
    ) {
      return {
        action: eligible.includes("explain") ? "explain" : "demonstrate",
        activity: {
          id: "x",
          type: "intro",
          title: "The Air as a Sponge",
          instructions:
            "Think about air moisture with a sponge analogy before trying another case.",
          config: {
            type: "intro",
            headline: "Air holds moisture just like a sponge holds water",
            body: "Think of warm air as an open sponge holding invisible water vapour. When the sponge touches cold glass, it is like cold fingers gently squeezing the sponge: it can no longer hold as much moisture, so water droplets appear on the cold surface.",
          },
        },
        rationale:
          "[Mock demo fixture] Switched to sponge-analogy representation of water vapour capacity after learner requested another way, avoiding repetition of dry-air explanation.",
      };
    }

    // 5. Fallback explanation if remediation requests explain/demonstrate.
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

const NEGATIVE_MOVE_LEARNING_GOAL =
  "Add a positive integer to a negative integer by moving right across zero on the number line.";

const NEGATIVE_MOVE_FRESH_CASES = [
  {
    title: "Try a Fresh Case: Start at -4, Move 7 Right",
    prompt:
      "Start at -4 on a number line and move 7 units to the right. What number do you land on?",
    correctAnswer: "3",
    expression: "-4 + 7",
    explanation:
      "Break 7 into two parts at zero: 4 steps right from -4 reaches 0, and 3 more steps right reaches +3 (3).",
  },
  {
    title: "Try a Fresh Case: Start at -6, Move 8 Right",
    prompt:
      "Start at -6 on a number line and move 8 units to the right. What number do you land on?",
    correctAnswer: "2",
    expression: "-6 + 8",
    explanation:
      "Break 8 into two parts at zero: 6 steps right from -6 reaches 0, and 2 more steps right reaches +2 (2).",
  },
  {
    title: "Try a Fresh Case: Start at -2, Move 6 Right",
    prompt:
      "Start at -2 on a number line and move 6 units to the right. What number do you land on?",
    correctAnswer: "4",
    expression: "-2 + 6",
    explanation:
      "Break 6 into two parts at zero: 2 steps right from -2 reaches 0, and 4 more steps right reaches +4 (4).",
  },
] as const;

const NEGATIVE_MOVE_SCENARIO: MockDemoScenario = {
  id: "moving-right-from-minus-3",
  matchesTopic: (lower) =>
    lower.includes("moving right from -3") ||
    lower.includes("starting at -3") ||
    lower.includes("-3 + 5"),
  matchesTitle: (lower) => lower.includes("moving right from -3"),
  buildOpening: (input?: string) => {
    const priorContextSection = input ? (input.split("PRIOR LEARNER CONTEXT")[1] ?? "") : "";
    const hasReturningZeroContext =
      priorContextSection.includes("Questions Asked by Learner") &&
      priorContextSection.toLowerCase().includes("cross zero") &&
      priorContextSection.includes("Help Requested by Learner");

    if (hasReturningZeroContext) {
      return {
        kind: "plan",
        title: "Moving Right from -3: Crossing Zero",
        subject: "maths",
        learningGoal:
          "Explain why moving right from -3 passes 0 into positive numbers, and use the split-at-zero strategy to find the landing point.",
        curiosityQuestion: "How does splitting a move at zero help us see why -3 + 5 lands at +2?",
        proposedPrerequisites: ["Splitting directed moves into parts around zero"],
        suspectedMisconceptions: [
          "Adding the two sizes and keeping the minus sign (getting -8 for -3 + 5)",
        ],
        opening: [
          {
            action: "explain",
            activity: {
              id: "x",
              type: "intro",
              title: "Crossing Zero on the Number Line",
              instructions:
                "Read how splitting the move at zero answers your question, then try a fresh move.",
              config: {
                type: "intro",
                headline: "Zero is the bridge between negative and positive",
                body: "Welcome back! You previously asked why we cross zero. Think of 0 as ground level: starting at basement -3, it takes 3 steps up just to reach ground level (0). Once you reach 0, you still have 2 of your 5 steps remaining. Those 2 extra steps take you into positive territory (+2). That is why -3 + 5 crosses zero and lands on +2.",
                hookQuestion:
                  "Let's apply this split-at-zero strategy to a fresh move across zero.",
              },
            },
            rationale:
              "[Mock demo fixture] Returning learner previously asked 'Why do we cross zero?' and requested another explanation. Opened with a targeted split-at-zero representation instead of repeating the basic intro.",
          },
          {
            action: "independent_check",
            activity: {
              id: "x",
              type: "number_line",
              title: "Fresh Move: Start at -4, Move 6 Right",
              instructions:
                "Move 6 units to the right from -4 across zero, then answer where you land.",
              config: {
                type: "number_line",
                start: -4,
                min: -6,
                max: 6,
                stepSize: 1,
                allowedMovement: "right_only",
                target: 2,
                prompt:
                  "Apply your split-at-zero strategy: start at -4 on the number line and move 6 units right. After 4 steps to 0, where do the remaining 2 steps land you?",
                question: "What number do you land on?",
                questionType: "number",
                correctAnswer: "2",
                explanation:
                  "Starting at -4, moving 4 units right reaches 0, and moving the remaining 2 units right lands on +2.",
              },
            },
            answerCheck: { expression: "-4 + 6" },
            rationale:
              "[Mock demo fixture] Fresh application question (-4 + 6) testing the zero-crossing move for the returning learner.",
          },
        ],
      };
    }

    return {
      kind: "plan",
      title: "Moving Right from -3",
      subject: "maths",
      learningGoal: NEGATIVE_MOVE_LEARNING_GOAL,
      curiosityQuestion:
        "Why do we cross zero into positive numbers when adding 5 to -3 on a number line?",
      proposedPrerequisites: ["Locating negative and positive integers on a number line"],
      suspectedMisconceptions: [
        "Adding the two sizes and keeping the minus sign (getting -8 for -3 + 5)",
      ],
      opening: [
        {
          action: "explain",
          activity: {
            id: "x",
            type: "intro",
            title: "Moving Right on the Number Line",
            instructions: "Read this quick introduction, then try the first move.",
            config: {
              type: "intro",
              headline: "Adding a positive number moves right on the number line",
              body: "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right. Whenever you add a positive number, you count that many steps to the right — even when you start on the negative side.",
              hookQuestion: "Let's try starting at -3 and moving 5 units right.",
            },
          },
          rationale: "[Mock demo fixture] First explanation before the -3 + 5 practice question.",
        },
        {
          action: "independent_check",
          activity: {
            id: "x",
            type: "number_line",
            title: "Start at -3, Move 5 Right",
            instructions: "Move 5 units to the right from -3, then answer where you land.",
            config: {
              type: "number_line",
              start: -3,
              min: -6,
              max: 6,
              stepSize: 1,
              allowedMovement: "right_only",
              target: 2,
              prompt:
                "You start at -3 on a number line and move 5 units to the right. What number do you land on?",
              question: "What number do you land on?",
              questionType: "number",
              correctAnswer: "2",
              explanation:
                "Starting at -3, moving 3 units right reaches 0, and moving 2 more units right lands on +2.",
            },
          },
          answerCheck: { expression: "-3 + 5" },
          rationale:
            "[Mock demo fixture] First practice question (-3 + 5) on the interactive number line.",
        },
      ],
    };
  },
  buildNextStep: ({ input, eligible, probe, stepNumber }) => {
    const lowerHistory = input.toLowerCase();
    const learnerChoice = extractField(input, "Learner choice").toLowerCase();
    const missedAnswer = extractField(input, "Learner's missed answer");

    if (probe && eligible.includes("independent_check")) {
      return {
        action: "independent_check",
        activity: {
          id: "x",
          type: "independent_check",
          title: "Quick Check: Direction on the Number Line",
          instructions: "Choose the better match.",
          config: {
            type: "independent_check",
            prompt:
              "When you start at -3 and move 5 units to the right, do you end up greater than 0 or less than -3?",
            questionType: "choice",
            choices: [
              { id: "a", text: "Greater than 0, because moving right passes 0 after 3 steps." },
              { id: "b", text: "Less than -3, because you started on a negative number." },
            ],
            correctAnswer: "a",
            explanation:
              "Moving right increases the number: 3 steps take -3 to 0, and 2 more steps take it to +2.",
          },
        },
        rationale: "[Mock demo fixture] 2-choice diagnostic probe after a missed integer move.",
      };
    }

    // "Show me another way": show the move in two parts around zero (3 steps to 0, then 2 more to +2)
    if (
      learnerChoice === "show me another way" &&
      !lowerHistory.includes("split the move at zero") &&
      (eligible.includes("explain") || eligible.includes("demonstrate"))
    ) {
      return {
        action: eligible.includes("explain") ? "explain" : "demonstrate",
        activity: {
          id: "x",
          type: "intro",
          title: "Split the Move at Zero",
          instructions: "Follow the move in two parts around zero, then try a fresh case.",
          config: {
            type: "intro",
            headline: "Split the 5-step move into two parts around 0",
            body: "Think of a lift starting at basement floor -3 and going up 5 floors. Break the move into two parts at ground floor 0: first go 3 steps right from -3 to reach 0. That leaves 2 more steps to go. Move 2 more steps right from 0 to reach +2.",
            hookQuestion: "Now try splitting a fresh move at zero.",
          },
        },
        rationale: `[Mock demo fixture] Learner missed with "${missedAnswer}" and chose "Show me another way". Used a two-part split-at-zero lift representation instead of repeating the first explanation.`,
      };
    }

    if (eligible.includes("independent_check")) {
      const nextCase = NEGATIVE_MOVE_FRESH_CASES.find(
        (c) => !lowerHistory.includes(c.prompt.toLowerCase()),
      );
      if (nextCase) {
        return {
          action: "independent_check",
          activity: {
            id: "x",
            type: "independent_check",
            title: nextCase.title,
            instructions: "Type the integer you land on.",
            config: {
              type: "independent_check",
              prompt: nextCase.prompt,
              questionType: "number",
              correctAnswer: nextCase.correctAnswer,
              explanation: nextCase.explanation,
            },
          },
          answerCheck: { expression: nextCase.expression },
          rationale: `[Mock demo fixture] Fresh case ${stepNumber} after seeing the two-part move at zero.`,
        };
      }
    }

    if (eligible.includes("explain") || eligible.includes("demonstrate")) {
      return {
        action: eligible.includes("explain") ? "explain" : "demonstrate",
        activity: {
          id: "x",
          type: "intro",
          title: `Zero as a Stepping Stone (${stepNumber})`,
          instructions: "Read this short reminder before the next fresh case.",
          config: {
            type: "intro",
            headline: "Always hop to 0 first, then count what is left",
            body: "Whenever you start at a negative number and move right, first ask: how many steps reach 0? Subtract those from your total move, and count the remaining steps right from 0.",
          },
        },
        rationale: "[Mock demo fixture] Alternative recap card.",
      };
    }

    return null;
  },
};

const SUBTRACTING_INTEGERS_SCENARIO: MockDemoScenario = {
  id: "subtracting-integers-number-line",
  matchesTopic: (lower) =>
    lower.includes("subtracting on a number line") ||
    lower.includes("2 - 6") ||
    lower.includes("moving left on a number line"),
  matchesTitle: (lower) =>
    lower.includes("subtracting on a number line") || lower.includes("2 - 6"),
  buildOpening: () => ({
    kind: "plan",
    title: "Subtracting on the Number Line: 2 - 6",
    subject: "maths",
    learningGoal:
      "Understand subtracting positive integers on a number line by moving left past zero into negative numbers.",
    proposedPrerequisites: ["Locating integers on a number line"],
    suspectedMisconceptions: [
      "Subtracting smaller from larger and keeping the positive sign (getting 4 for 2 - 6)",
    ],
    opening: [
      {
        action: "explain",
        activity: {
          id: "x",
          type: "intro",
          title: "Moving Left on the Number Line",
          instructions: "Read this quick introduction, then try moving left.",
          config: {
            type: "intro",
            headline: "Subtracting a positive number moves left on the number line",
            body: "Whenever you subtract a positive number, you count that many steps to the left. If you move left past zero, you enter negative numbers.",
            hookQuestion: "Let's try starting at 2 and moving 6 units left (2 - 6).",
          },
        },
        rationale: "[Mock demo fixture] Introduction for 2 - 6 on the number line.",
      },
      {
        action: "independent_check",
        activity: {
          id: "x",
          type: "number_line",
          title: "Start at 2, Move 6 Left",
          instructions: "Move 6 units to the left from 2, then answer where you land.",
          config: {
            type: "number_line",
            start: 2,
            min: -6,
            max: 6,
            stepSize: 1,
            allowedMovement: "left_only",
            target: -4,
            prompt:
              "You start at 2 on a number line and move 6 units to the left (2 - 6). Where do you land?",
            question: "What number did you land on?",
            questionType: "number",
            correctAnswer: "-4",
            explanation:
              "Starting at 2 and moving 6 units left passes 0 after 2 steps and lands on -4.",
          },
        },
        answerCheck: { expression: "2 - 6" },
        rationale: "[Mock demo fixture] Second supported number-line example: 2 - 6.",
      },
    ],
  }),
  buildNextStep: ({ eligible }) => {
    if (eligible.includes("independent_check")) {
      return {
        action: "independent_check",
        activity: {
          id: "x",
          type: "number_line",
          title: "Start at 1, Move 4 Left",
          instructions: "Move 4 units left from 1, then answer where you land.",
          config: {
            type: "number_line",
            start: 1,
            min: -6,
            max: 6,
            stepSize: 1,
            allowedMovement: "left_only",
            target: -3,
            prompt:
              "Start at 1 on the number line and move 4 units left (1 - 4). Where do you land?",
            question: "What number did you land on?",
            questionType: "number",
            correctAnswer: "-3",
            explanation:
              "Starting at 1, moving 1 unit left reaches 0, and moving 3 more units left lands on -3.",
          },
        },
        answerCheck: { expression: "1 - 4" },
        rationale: "[Mock demo fixture] Fresh case for leftward movement.",
      };
    }
    return null;
  },
};

const STATES_OF_MATTER_SCENARIO: MockDemoScenario = {
  id: "states-of-matter-sorting",
  matchesTopic: (lower) =>
    (lower.includes("sort") &&
      (lower.includes("state") ||
        lower.includes("matter") ||
        lower.includes("water") ||
        lower.includes("ice"))) ||
    lower.includes("solid liquid gas") ||
    lower.includes("solid, liquid, gas") ||
    lower.includes("states of water") ||
    lower.includes("three states"),
  matchesTitle: (lower) =>
    lower.includes("states of matter: solid") ||
    lower.includes("sort the states") ||
    lower.includes("three states") ||
    lower.includes("states of water"),
  buildOpening: () => ({
    kind: "plan",
    title: "States of Matter: Solid, Liquid, Gas",
    subject: "science",
    learningGoal:
      "Classify common substances into solid, liquid, and gas, and understand that all three are the same substance in different states.",
    curiosityQuestion:
      "Can ice, liquid water, and water vapour all be the exact same substance in different states?",
    proposedPrerequisites: ["Substances can take different forms depending on temperature"],
    suspectedMisconceptions: [
      "Thinking ice, water, and water vapour are completely different substances",
      "Confusing state changes with chemical reactions",
    ],
    opening: [
      {
        action: "explore",
        activity: {
          id: "act_1_states_sorting",
          type: "sorting",
          title: "Sort the States of Water",
          instructions: "Place ice, liquid water, and water vapour into solid, liquid, or gas.",
          config: {
            type: "sorting",
            prompt:
              "Water can exist in three different states. Place ice, liquid water, and water vapour into the right group.",
            instruction: "Tap an item, then choose its group (or use the group buttons).",
            groups: [
              { id: "solid", label: "Solid", description: "Holds its own shape" },
              { id: "liquid", label: "Liquid", description: "Flows and takes container shape" },
              { id: "gas", label: "Gas", description: "Spreads out to fill any space" },
            ],
            items: [
              { id: "ice", text: "Ice", hint: "Firm and cold" },
              { id: "liquid_water", text: "Liquid Water", hint: "Flows from a tap" },
              { id: "water_vapour", text: "Water Vapour", hint: "Invisible moisture in air" },
            ],
            correctMapping: {
              ice: "solid",
              liquid_water: "liquid",
              water_vapour: "gas",
            },
            explanation:
              "All three are water in different states: ice is water as a solid, liquid water is its liquid state, and water vapour is water as a gas. Heating or cooling can change water between these states without changing what substance it is.",
            itemFeedback: {
              ice: "Ice has a fixed shape and does not flow like a liquid or fill a room like a gas. Reconsider whether it is a solid, liquid, or gas.",
              liquid_water:
                "Liquid water flows and takes the shape of whatever container holds it.",
              water_vapour: "Water vapour expands and fills space like any other gas.",
            },
          },
        },
        rationale: "[Mock demo fixture] Opening sorting activity for states of matter.",
      },
    ],
  }),
  buildNextStep: ({ input, eligible, probe, stepNumber }) => {
    const learnerChoice = extractField(input, "Learner choice").toLowerCase();
    const lowerHistory = input.toLowerCase();

    if (probe && eligible.includes("independent_check")) {
      return {
        action: "independent_check",
        activity: {
          id: "act_probe_states",
          type: "independent_check",
          title: "Quick Check: Ice and Water",
          instructions: "Choose the better match.",
          config: {
            type: "independent_check",
            prompt: "Is an ice cube made of the same substance as liquid water?",
            questionType: "choice",
            choices: [
              { id: "a", text: "Yes — both are water in different states." },
              { id: "b", text: "No — ice is a completely different chemical compound." },
            ],
            correctAnswer: "a",
            explanation:
              "Ice and liquid water are both H2O (water); only their physical state differs.",
          },
        },
        rationale: "[Mock demo fixture] 2-choice diagnostic probe after missed state check.",
      };
    }

    if (
      learnerChoice === "show me another way" &&
      !lowerHistory.includes("building blocks of water") &&
      (eligible.includes("explain") || eligible.includes("demonstrate"))
    ) {
      return {
        action: eligible.includes("explain") ? "explain" : "demonstrate",
        activity: {
          id: "act_alt_states",
          type: "intro",
          title: "Building Blocks of Water",
          instructions: "Look at the arrangement of water particles in another way.",
          config: {
            type: "intro",
            headline: "Picture water particles like building blocks",
            body: "Think of water particles as toy building blocks: in ice (solid), the blocks are locked tightly in fixed rows. When heated, the blocks loosen and slide around each other as liquid water, but every block is still the exact same piece — no new material was made.",
          },
        },
        rationale:
          "[Mock demo fixture] Switched to building-block arrangement representation to explain physical state change after learner requested another way, avoiding repetition of chemical vs physical definition.",
      };
    }

    if (
      lowerHistory.includes("building blocks of water") &&
      eligible.includes("independent_check") &&
      !lowerHistory.includes("boiling water into steam")
    ) {
      return {
        action: "independent_check",
        activity: {
          id: "act_fresh_states",
          type: "independent_check",
          title: "Try a Fresh Case: Boiling Water into Steam",
          instructions: "Apply the particle state idea to boiling.",
          config: {
            type: "independent_check",
            prompt:
              "When liquid water boils in a kettle and turns into steam (water vapour), did the water turn into a new substance?",
            questionType: "choice",
            choices: [
              {
                id: "a",
                text: "No — steam is still water, with the particles spread far apart as a gas.",
              },
              { id: "b", text: "Yes — boiling destroys the water and creates smoke." },
            ],
            correctAnswer: "a",
            explanation:
              "Boiling spreads water particles out into gas (steam), but the substance remains water.",
          },
        },
        rationale: "[Mock demo fixture] Fresh case check on boiling after another-way explanation.",
      };
    }

    if (stepNumber === 2 && eligible.includes("independent_check")) {
      return {
        action: "independent_check",
        activity: {
          id: "act_2_states_check",
          type: "independent_check",
          title: "State Changes Check",
          instructions: "Answer the question to check your understanding.",
          config: {
            type: "independent_check",
            prompt:
              "You pour liquid water into an ice tray and place it into a freezer. A few hours later, solid ice cubes have formed. What happened to the water?",
            questionType: "choice",
            choices: [
              {
                id: "a",
                text: "The liquid water cooled and froze into solid ice, but the substance is still water.",
              },
              {
                id: "b",
                text: "The cold air reacted with the water to create a completely new chemical compound.",
              },
              {
                id: "c",
                text: "The liquid water was destroyed by the cold and new solid blocks appeared.",
              },
            ],
            correctAnswer: "a",
            explanation:
              "Freezing is a change of state from liquid to solid. When liquid water loses heat in the freezer, it turns into ice, but it remains the exact same substance: water.",
          },
        },
        rationale:
          "[Mock demo fixture] Follow-up check on freezing water in an ice tray, reinforcing that state changes do not alter the substance.",
        suspectedMisconceptions: {
          b: "Thinks freezing is a chemical reaction creating a new substance.",
          c: "Thinks matter is destroyed and created during phase change.",
        },
      };
    }
    if (stepNumber >= 3 && (eligible.includes("explain") || eligible.includes("demonstrate"))) {
      return {
        action: eligible.includes("explain") ? "explain" : "demonstrate",
        activity: {
          id: "act_3_states_summary",
          type: "intro",
          title: "States of Water Summary",
          instructions: "Key takeaways on the states of matter.",
          config: {
            type: "intro",
            headline: "Water in All Three States",
            body: "You classified ice as a solid, liquid water as a liquid, and water vapour as a gas. Remember: whether frozen into ice cubes or evaporated as steam, it is always the same water molecules behaving differently as temperature changes.",
          },
        },
        rationale: "[Mock demo fixture] Closing summary of states of matter.",
      };
    }
    return null;
  },
};

const CONDUCTORS_AND_INSULATORS_SORTING_SCENARIO: MockDemoScenario = {
  id: "conductors-insulators-sorting",
  matchesTopic: (lower) =>
    lower.includes("conductor") ||
    lower.includes("insulator") ||
    lower.includes("sorting materials"),
  matchesTitle: (lower) => lower.includes("conductor") || lower.includes("insulator"),
  buildOpening: () => ({
    kind: "plan",
    title: "Sorting Conductors and Insulators",
    subject: "science",
    learningGoal:
      "Classify everyday materials into electrical conductors and insulators based on whether they permit electric charges to flow.",
    proposedPrerequisites: [
      "An electric circuit needs complete conductive pathways for a bulb to light",
    ],
    suspectedMisconceptions: [
      "Thinking all shiny or hard materials conduct electricity",
      "Thinking insulators destroy or absorb current",
    ],
    opening: [
      {
        action: "explore",
        activity: {
          id: "act_1_conductors_sorting",
          type: "sorting",
          title: "Classify Materials: Conductors vs Insulators",
          instructions: "Sort each object into Conductors or Insulators.",
          config: {
            type: "sorting",
            prompt:
              "Sort these everyday materials into electrical conductors (allow electric current to flow) and insulators (block electric current).",
            instruction: "Place metals and non-metals into the appropriate group.",
            groups: [
              {
                id: "conductor",
                label: "Conductors",
                description: "Allow electric current to flow through",
              },
              {
                id: "insulator",
                label: "Insulators",
                description: "Do not allow electric current to flow through",
              },
            ],
            items: [
              { id: "copper_wire", text: "Copper Wire", hint: "Metal wire" },
              { id: "iron_nail", text: "Iron Nail", hint: "Metal nail" },
              { id: "rubber_eraser", text: "Rubber Eraser", hint: "Flexible rubber" },
              { id: "plastic_ruler", text: "Plastic Ruler", hint: "Rigid plastic" },
            ],
            correctMapping: {
              copper_wire: "conductor",
              iron_nail: "conductor",
              rubber_eraser: "insulator",
              plastic_ruler: "insulator",
            },
            explanation:
              "Metals like copper and iron are electrical conductors because electric charges move freely through them. Rubber and plastic are electrical insulators because they resist the flow of electric charges.",
            itemFeedback: {
              copper_wire:
                "Copper is a metal widely used in cables because it allows electric current to flow easily.",
              rubber_eraser:
                "Rubber does not conduct electric current, which makes it safe for handles and insulation.",
            },
          },
        },
        rationale: "[Mock demo fixture] Opening sorting activity for conductors and insulators.",
      },
    ],
  }),
  buildNextStep: ({ stepNumber }) => {
    if (stepNumber === 2) {
      return {
        action: "independent_check",
        activity: {
          id: "act_2_conductors_check",
          type: "independent_check",
          title: "Conductor Safety Check",
          instructions: "Select the correct answer.",
          config: {
            type: "independent_check",
            prompt: "Why are electrical wires covered in plastic coating?",
            questionType: "choice",
            choices: [
              {
                id: "a",
                text: "Plastic is an insulator that prevents electric shock when touching the wire.",
              },
              { id: "b", text: "Plastic speeds up the electric current inside the metal." },
              { id: "c", text: "Plastic generates electricity for the wire." },
            ],
            correctAnswer: "a",
            explanation:
              "Plastic is an electrical insulator. Covering conductive copper wires with plastic protects us from electric shocks because charges cannot travel easily through the plastic.",
          },
        },
        rationale: "[Mock demo fixture] Follow-up check on electrical insulation.",
      };
    }
    return null;
  },
};

const INTEGERS_SORTING_SCENARIO: MockDemoScenario = {
  id: "integers-sorting",
  matchesTopic: (lower) =>
    (lower.includes("integer") &&
      (lower.includes("sort") ||
        lower.includes("group") ||
        lower.includes("classif") ||
        lower.includes("sign"))) ||
    lower.includes("positive negative zero") ||
    lower.includes("positive, negative, zero") ||
    lower.includes("positive negative and zero") ||
    lower.includes("sorting integers") ||
    lower.includes("grouping integers"),
  matchesTitle: (lower) =>
    lower.includes("integer") ||
    lower.includes("positive, negative") ||
    lower.includes("positive and negative"),
  buildOpening: () => ({
    kind: "plan",
    title: "Classifying Integers: Positive, Negative, and Zero",
    subject: "maths",
    learningGoal:
      "Classify integers into positive numbers, negative numbers, and zero, and understand zero as the neutral boundary on the integer number line.",
    proposedPrerequisites: ["Whole numbers and basic number line concepts"],
    suspectedMisconceptions: [
      "Thinking zero is a positive integer",
      "Thinking zero is a negative integer because it represents nothing",
      "Confusing positive and negative signs",
    ],
    opening: [
      {
        action: "explore",
        activity: {
          id: "act_1_integers_sorting",
          type: "sorting",
          title: "Sort Integers: Positive, Negative, or Zero",
          instructions:
            "Place each number into its correct category: Positive Integers, Zero, or Negative Integers.",
          config: {
            type: "sorting",
            prompt:
              "Integers can be positive, negative, or zero. Place each number into its correct group.",
            instruction:
              "Use touch, mouse, or number keys (1: Positive, 2: Zero, 3: Negative) to sort.",
            groups: [
              {
                id: "positive",
                label: "Positive Integers",
                description: "Greater than 0 (to the right on number line)",
              },
              {
                id: "zero",
                label: "Zero (0)",
                description: "Neither positive nor negative (the origin)",
              },
              {
                id: "negative",
                label: "Negative Integers",
                description: "Less than 0 (to the left on number line)",
              },
            ],
            items: [
              { id: "num_pos_7", text: "+7", hint: "Greater than 0" },
              { id: "num_neg_4", text: "-4", hint: "Less than 0" },
              { id: "num_zero", text: "0", hint: "Center origin" },
              { id: "num_pos_15", text: "+15", hint: "Greater than 0" },
              { id: "num_neg_9", text: "-9", hint: "Less than 0" },
            ],
            correctMapping: {
              num_pos_7: "positive",
              num_neg_4: "negative",
              num_zero: "zero",
              num_pos_15: "positive",
              num_neg_9: "negative",
            },
            explanation:
              "Integers are partitioned into positive numbers (greater than 0), negative numbers (less than 0), and 0 itself. Zero is unique: it is an integer, but it is neither positive nor negative—it serves as the neutral origin separating positive and negative values on the number line.",
            itemFeedback: {
              num_zero:
                "Zero is neither positive nor negative. It is the neutral boundary at 0 on the number line.",
              num_pos_7: "+7 is greater than zero, making it a positive integer.",
              num_neg_4:
                "-4 has a negative sign and is less than zero, making it a negative integer.",
              num_pos_15: "+15 is greater than zero, making it a positive integer.",
              num_neg_9: "-9 is less than zero, making it a negative integer.",
            },
          },
        },
        rationale: "[Mock demo fixture] Opening sorting activity for integers classification.",
      },
    ],
  }),
  buildNextStep: ({ stepNumber }) => {
    if (stepNumber === 2) {
      return {
        action: "independent_check",
        activity: {
          id: "act_2_integers_check",
          type: "independent_check",
          title: "Properties of Zero Check",
          instructions: "Select the correct statement.",
          config: {
            type: "independent_check",
            prompt: "Which statement about zero on the number line is correct?",
            questionType: "choice",
            choices: [
              {
                id: "a",
                text: "Zero is an integer that is neither positive nor negative.",
              },
              { id: "b", text: "Zero is the smallest positive integer." },
              { id: "c", text: "Zero is a negative integer because it has no positive value." },
            ],
            correctAnswer: "a",
            explanation:
              "Zero is an integer, but it is neither positive nor negative. It sits exactly between negative and positive integers on the number line.",
          },
        },
        rationale: "[Mock demo fixture] Follow-up check reinforcing zero's neutral integer status.",
      };
    }
    return null;
  },
};

export const MOCK_DEMO_SCENARIOS: readonly MockDemoScenario[] = [
  COLD_GLASS_SCENARIO,
  NEGATIVE_MOVE_SCENARIO,
  SUBTRACTING_INTEGERS_SCENARIO,
  STATES_OF_MATTER_SCENARIO,
  INTEGERS_SORTING_SCENARIO,
  CONDUCTORS_AND_INSULATORS_SORTING_SCENARIO,
];

export function findDemoOpeningFixture(topic: string, input?: string): unknown | null {
  const lower = topic.trim().toLowerCase();
  const scenario = MOCK_DEMO_SCENARIOS.find((s) => s.matchesTopic(lower));
  return scenario ? scenario.buildOpening(input) : null;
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
