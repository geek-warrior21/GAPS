import { describe, expect, it } from "vitest";
import { LessonPlanSchema, CurriculumTopicsResponseSchema, type LessonPlan } from "./lesson";

describe("Lesson Contracts & Validation", () => {
  const validMathLesson: LessonPlan = {
    lessonId: "lesson-maths-frac-part-1",
    version: "1.0",
    subject: "maths",
    level: 6,
    topicId: "maths-frac-part",
    title: "Fractions: Parts of a Whole",
    description: "Understand numerator and denominator as equal parts of a whole.",
    learningObjectives: [
      "Identify equal shares",
      "Manipulate fraction strips",
      "Connect shaded parts to fraction notation",
    ],
    activities: [
      {
        id: "act_1_intro",
        type: "intro",
        title: "Sharing Fairly",
        instructions: "Read the story below",
        config: {
          type: "intro",
          headline: "Sharing Chapatis",
          body: "Imagine sharing 1 whole chapati equally among friends.",
          hookQuestion: "How do we write each share?",
        },
      },
      {
        id: "act_2_explore",
        type: "interactive_manipulation",
        title: "Fraction Strip Sandbox",
        instructions: "Adjust parts and shaded count",
        config: {
          type: "interactive_manipulation",
          simulation: {
            simulationKind: "fraction_strip",
            initialParts: 4,
            initialShaded: 1,
            allowChangeParts: true,
            allowChangeShaded: true,
            minParts: 1,
            maxParts: 12,
            instruction: "Slide to change parts",
          },
        },
      },
      {
        id: "act_3_predict",
        type: "predict_and_observe",
        title: "Predicting Slices",
        instructions: "Make a prediction first, then test in the simulator",
        config: {
          type: "predict_and_observe",
          prompt: "If we slice into 4 parts and shade 3, what fraction is that?",
          predictionChoices: [
            { id: "c1", text: "1/4" },
            { id: "c2", text: "3/4", isExpected: true },
            { id: "c3", text: "4/3" },
          ],
          simulation: {
            simulationKind: "fraction_strip",
            initialParts: 4,
            initialShaded: 1,
            allowChangeParts: true,
            allowChangeShaded: true,
            minParts: 1,
            maxParts: 12,
            instruction: "Set to 4 parts and shade 3",
          },
          observationReveal: {
            expectedObservation: "3 out of 4 parts are shaded",
            explanation: "The denominator 4 shows total parts; numerator 3 shows shaded parts.",
          },
        },
      },
      {
        id: "act_4_guided",
        type: "guided_practice",
        title: "Make 2/5",
        instructions: "Model the fraction 2/5",
        config: {
          type: "guided_practice",
          prompt: "Adjust the strip to represent 2/5",
          targetCriteria: {
            property: "parts_shaded",
            expectedValue: "2/5",
          },
          successFeedback: "Spot on! 2 out of 5 parts are shaded.",
          retryFeedback: "Not yet. Make sure total parts is 5 and shaded is 2.",
        },
      },
      {
        id: "act_5_check",
        type: "independent_check",
        title: "Check Your Understanding",
        instructions: "Answer independently",
        config: {
          type: "independent_check",
          conceptId: "MATH-FRAC-PART",
          prompt: "A shape is split into 6 equal parts. 5 parts are shaded. What is the fraction?",
          questionType: "choice",
          choices: [
            { id: "a", text: "5/6" },
            { id: "b", text: "1/6" },
            { id: "c", text: "6/5" },
          ],
          correctAnswer: "a",
          explanation: "5 shaded parts out of 6 equal parts is 5/6.",
        },
      },
    ],
  };

  it("validates a well-formed Maths fraction lesson plan", () => {
    const parsed = LessonPlanSchema.safeParse(validMathLesson);
    expect(parsed.success).toBe(true);
  });

  it("validates a well-formed Science simple circuits lesson plan", () => {
    const scienceLesson: LessonPlan = {
      lessonId: "lesson-sci-circuits-1",
      version: "1.0",
      subject: "science",
      level: 6,
      topicId: "sci-elec-circuits",
      title: "Electric Current and Simple Circuits",
      description: "Explore complete loops and switches in simple circuits.",
      learningObjectives: [
        "Explain complete circuit loops",
        "Demonstrate how switches break or close circuits",
      ],
      activities: [
        {
          id: "act_1_intro",
          type: "intro",
          title: "Torch Mystery",
          instructions: "Think about how a torch works",
          config: {
            type: "intro",
            headline: "Lighting the Torch",
            body: "Pressing the switch turns on the bulb. How does electricity get there?",
          },
        },
        {
          id: "act_2_explore",
          type: "interactive_manipulation",
          title: "Circuit Sandbox",
          instructions: "Flip the switch and observe current",
          config: {
            type: "interactive_manipulation",
            simulation: {
              simulationKind: "circuit_loop",
              initialSwitchState: "open",
              initialWireConnected: true,
              hasBattery: true,
              hasBulb: true,
              conductiveObject: "none",
              instruction: "Click the switch to open or close the loop",
            },
          },
        },
      ],
    };

    const parsed = LessonPlanSchema.safeParse(scienceLesson);
    expect(parsed.success).toBe(true);
  });

  it("rejects lessons with fewer than 2 activities", () => {
    const invalid = {
      ...validMathLesson,
      activities: [validMathLesson.activities[0]],
    };
    const parsed = LessonPlanSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it("rejects invalid activity configurations or mismatched discriminator types", () => {
    const invalidActivity = {
      ...validMathLesson,
      activities: [
        validMathLesson.activities[0],
        {
          id: "bad_act",
          type: "intro",
          title: "Bad",
          instructions: "None",
          config: {
            type: "interactive_manipulation", // Mismatch with activity type
            simulation: {
              simulationKind: "unknown_simulation",
            },
          },
        },
      ],
    };
    const parsed = LessonPlanSchema.safeParse(invalidActivity);
    expect(parsed.success).toBe(false);
  });

  it("validates curriculum topic catalog schema", () => {
    const catalog = {
      topics: [
        {
          id: "maths-frac-part",
          subject: "maths",
          level: 6,
          title: "Parts of a Whole",
          studentTitle: "Parts of a whole",
          description: "Understanding equal pieces and fractions",
          defaultLessonId: "lesson-maths-frac-part-1",
          conceptId: "MATH-FRAC-PART",
          strand: "fractions",
        },
        {
          id: "sci-elec-circuits",
          subject: "science",
          level: 6,
          title: "Simple Circuits",
          studentTitle: "Simple circuits",
          description: "Complete loops, batteries, bulbs and switches",
          defaultLessonId: "lesson-sci-circuits-1",
          strand: "electricity",
        },
      ],
    };

    const parsed = CurriculumTopicsResponseSchema.safeParse(catalog);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.topics).toHaveLength(2);
    }
  });

  it("validates lesson activities with authored adaptive remediation branch and stopping point", () => {
    const adaptiveActivity: LessonPlan = {
      lessonId: "lesson-adaptive-test",
      version: "1.0",
      subject: "maths",
      level: 6,
      topicId: "maths-adaptive",
      title: "Adaptive Lesson",
      description: "Testing adaptive remediation",
      learningObjectives: ["Test adaptive flow"],
      activities: [
        {
          id: "act_intro",
          type: "intro",
          title: "Intro",
          instructions: "Intro",
          config: {
            type: "intro",
            headline: "Intro",
            body: "Intro text",
          },
        },
        {
          id: "act_predict_adaptive",
          type: "predict_and_observe",
          title: "Predict with Remediation",
          instructions: "Predict",
          config: {
            type: "predict_and_observe",
            prompt: "What is 3 parts of 4?",
            predictionChoices: [
              { id: "c1", text: "3/4", isExpected: true },
              { id: "c2", text: "4/3" },
            ],
            simulation: {
              simulationKind: "fraction_strip",
              initialParts: 4,
              initialShaded: 1,
              allowChangeParts: false,
              allowChangeShaded: true,
              minParts: 4,
              maxParts: 4,
              instruction: "Observe",
            },
            observationReveal: {
              expectedObservation: "3/4",
              explanation: "3 parts of 4 is 3/4",
            },
          },
          remediation: {
            branchId: "branch_remediation_test",
            targetedExplanation: "Denominator means total equal pieces.",
            remediationActivity: {
              id: "act_remediation_sim",
              type: "interactive_manipulation",
              title: "Remediation Simulation",
              instructions: "Adjust",
              config: {
                type: "interactive_manipulation",
                simulation: {
                  simulationKind: "fraction_strip",
                  initialParts: 4,
                  initialShaded: 2,
                  allowChangeParts: false,
                  allowChangeShaded: true,
                  minParts: 4,
                  maxParts: 4,
                  instruction: "Notice 4",
                },
              },
            },
            followUpCheck: {
              id: "act_remediation_fresh_check",
              type: "independent_check",
              title: "Fresh Question",
              instructions: "Check again",
              config: {
                type: "independent_check",
                prompt: "What is 1 of 4 equal parts?",
                questionType: "choice",
                choices: [
                  { id: "f1", text: "1/4" },
                  { id: "f2", text: "4/1" },
                ],
                correctAnswer: "f1",
                explanation: "1 of 4 is 1/4",
              },
            },
            stoppingPoint: {
              id: "act_remediation_stop",
              type: "stopping_point",
              title: "Stopping Point",
              instructions: "Pause and review",
              config: {
                type: "stopping_point",
                headline: "Let's Pause & Review",
                body: "Fractions take time.",
                recommendation: "Take a break and try again later.",
                keyTakeaways: ["Part over whole"],
              },
            },
          },
        },
      ],
    };

    const parsed = LessonPlanSchema.safeParse(adaptiveActivity);
    expect(parsed.success).toBe(true);
  });

  it("validates a lesson plan with interactive number_line activity and simulation", () => {
    const numberLineLesson: LessonPlan = {
      lessonId: "lesson-maths-numline-demo",
      version: "1.0",
      subject: "maths",
      level: 7,
      topicId: "maths-integers-numberline",
      title: "Adding Integers on the Number Line",
      description: "Move left or right on the number line to add and subtract integers.",
      learningObjectives: ["Add positive integer to negative integer", "Cross zero on number line"],
      activities: [
        {
          id: "act_1_intro",
          type: "intro",
          title: "Introduction to Moving on the Number Line",
          instructions: "Read the concept overview",
          config: {
            type: "intro",
            headline: "Moving Right Adds Positive Integers",
            body: "Zero sits in the middle. Moving right increases the number.",
          },
        },
        {
          id: "act_2_numline",
          type: "number_line",
          title: "Start at -3, Move 5 Right",
          instructions: "Use the step buttons to move from -3 to 0 and +2",
          config: {
            type: "number_line",
            start: -3,
            min: -10,
            max: 10,
            stepSize: 1,
            allowedMovement: "right_only",
            prompt: "Start at -3 and move 5 units right. What number do you land on?",
            question: "Where did you land?",
            questionType: "number",
            correctAnswer: "2",
            explanation:
              "Starting at -3 and moving 5 units right takes 3 steps to 0 and 2 more to +2. So -3 + 5 = 2.",
          },
        },
        {
          id: "act_3_guided",
          type: "guided_practice",
          title: "Guided Number Line Challenge",
          instructions: "Move the marker to land on -4",
          config: {
            type: "guided_practice",
            prompt: "Start at 2 and move 6 units to the left.",
            simulation: {
              simulationKind: "number_line",
              start: 2,
              min: -10,
              max: 10,
              stepSize: 1,
              allowedMovement: "left_only",
              instruction: "Step left 6 units",
            },
            targetCriteria: {
              property: "position",
              expectedValue: "-4",
            },
            successFeedback: "Great job! 2 - 6 = -4.",
            retryFeedback: "Not quite yet. Remember each step left decreases by 1.",
          },
        },
      ],
    };

    const parsed = LessonPlanSchema.safeParse(numberLineLesson);
    expect(parsed.success).toBe(true);
  });

  it("validates a lesson plan with sorting activity", () => {
    const sortingLesson = {
      lessonId: "lesson-sci-states-sorting",
      version: "1.0",
      subject: "science",
      level: 6,
      topicId: "sci-states-of-matter",
      title: "States of Matter: Solid, Liquid, Gas",
      description: "Classify substances by state and understand changes of state.",
      learningObjectives: ["Sort common forms of water into solid, liquid, and gas"],
      activities: [
        {
          id: "act_1_sort",
          type: "sorting",
          title: "Sort the States of Water",
          instructions: "Place each form of water into solid, liquid, or gas.",
          config: {
            type: "sorting",
            prompt: "Sort ice, liquid water, and water vapour into solid, liquid, and gas.",
            groups: [
              { id: "solid", label: "Solid", description: "Fixed shape" },
              { id: "liquid", label: "Liquid", description: "Flows and fills container" },
              { id: "gas", label: "Gas", description: "Expands to fill any space" },
            ],
            items: [
              { id: "ice", text: "Ice", hint: "Cold and hard" },
              { id: "liquid_water", text: "Liquid Water" },
              { id: "water_vapour", text: "Water Vapour" },
            ],
            correctMapping: {
              ice: "solid",
              liquid_water: "liquid",
              water_vapour: "gas",
            },
            explanation:
              "All three are water in different states: ice is solid water, liquid water is the liquid state, and water vapour is the gas state.",
            itemFeedback: {
              ice: "Ice holds its shape—it is a solid.",
            },
          },
        },
        {
          id: "act_2_stopping",
          type: "stopping_point",
          title: "Wrap Up",
          instructions: "Review what you learned",
          config: {
            type: "stopping_point",
            headline: "Three States of Water",
            body: "Ice, water, and steam are the solid, liquid, and gas forms of the same substance.",
            recommendation: "Continue to see how temperature changes state.",
          },
        },
      ],
    };

    const parsed = LessonPlanSchema.safeParse(sortingLesson);
    expect(parsed.success).toBe(true);
  });
});
