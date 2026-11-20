import { describe, expect, it } from "vitest";
import {
  DynamicAnswerSpecSchema,
  DynamicItemClientViewSchema,
  DynamicItemSpecSchema,
  ReasoningEvaluationRequestSchema,
  ReasoningEvaluationSchema,
  TopicDecompositionRequestSchema,
  TopicDecompositionSchema,
} from "./dynamic-curriculum";

describe("dynamic-curriculum contracts", () => {
  describe("TopicDecomposition", () => {
    it("validates a complete topic decomposition", () => {
      const valid = {
        topic: "States of Matter",
        subject: "science",
        level: 6,
        title: "States of Matter: Solids, Liquids, and Gases",
        slug: "states-of-matter",
        curiosityQuestion: "Can ice, water, and steam be the exact same substance?",
        learningGoals: [
          {
            id: "lg_1",
            goal: "Classify everyday substances into solid, liquid, and gas",
            description: "Observe shape retention and fluidity.",
            order: 1,
            difficultyTier: "intro",
          },
          {
            id: "lg_2",
            goal: "Explain particle arrangement",
            description: "Connect macroscopic properties to particle packing.",
            order: 2,
            difficultyTier: "standard",
          },
        ],
        prerequisites: [
          { id: "pr_1", title: "Physical properties", reason: "Understand mass and volume" },
        ],
        misconceptions: [
          {
            id: "mc_1",
            tag: "POWDER_IS_LIQUID",
            description: "Believing powders are liquids because they pour.",
            studentErrorPattern: "Says sand is a liquid.",
            remediationAdvice: "Look at an individual grain.",
          },
        ],
        recommendedRepresentations: ["sorting", "predict_and_observe", "intro"],
      };

      const parsed = TopicDecompositionSchema.parse(valid);
      expect(parsed.title).toBe("States of Matter: Solids, Liquids, and Gases");
      expect(parsed.learningGoals).toHaveLength(2);
      expect(parsed.misconceptions[0]?.tag).toBe("POWDER_IS_LIQUID");
    });

    it("rejects invalid level or empty learning goals", () => {
      expect(() =>
        TopicDecompositionRequestSchema.parse({
          topic: "Algebra",
          level: 11, // only 6-8 supported
        }),
      ).toThrow();

      expect(() =>
        TopicDecompositionSchema.parse({
          topic: "Algebra",
          subject: "maths",
          level: 7,
          title: "Algebra Basics",
          slug: "algebra-basics",
          curiosityQuestion: "What is x?",
          learningGoals: [], // must have at least 1 goal
          recommendedRepresentations: ["intro"],
        }),
      ).toThrow();
    });
  });

  describe("DynamicItemSpec", () => {
    it("validates a dynamic sorting item specification", () => {
      const item = {
        id: "dyn_sort_1",
        learningGoalId: "lg_1",
        difficulty: 2,
        activityType: "sorting",
        title: "Classify States of Matter",
        prompt: "Sort each item into solid, liquid, or gas.",
        instructions: "Assign every item to a group.",
        config: {
          type: "sorting",
          prompt: "Sort each item into solid, liquid, or gas.",
          groups: [
            { id: "solid", label: "Solid" },
            { id: "liquid", label: "Liquid" },
          ],
          items: [
            { id: "i1", text: "Ice cube" },
            { id: "i2", text: "Water" },
          ],
          correctMapping: { i1: "solid", i2: "liquid" },
          explanation: "Ice is solid; water is liquid.",
        },
        answerSpec: {
          kind: "sorting",
          groups: [
            { id: "solid", label: "Solid" },
            { id: "liquid", label: "Liquid" },
          ],
          items: [
            { id: "i1", text: "Ice cube", correctGroupId: "solid" },
            { id: "i2", text: "Water", correctGroupId: "liquid" },
          ],
        },
        hintRungs: [
          "Check which object maintains its own shape.",
          "Solids have rigid shapes, liquids flow.",
          "Ice is solid and water is liquid.",
        ],
        workedExample: {
          scenario: "Sorting iron and milk",
          steps: ["Iron holds its shape -> Solid.", "Milk flows -> Liquid."],
          conclusion: "Solids hold shape; liquids flow.",
        },
        explanation: "Solids maintain a definite shape; liquids flow to take the container shape.",
      };

      const parsed = DynamicItemSpecSchema.parse(item);
      expect(parsed.activityType).toBe("sorting");
      expect(parsed.answerSpec.kind).toBe("sorting");
    });

    it("validates dynamic rational answer specification", () => {
      const answer = {
        kind: "rational",
        expression: "3 * 4 + 2",
        canonicalNumerator: 14,
        canonicalDenominator: 1,
      };

      const parsed = DynamicAnswerSpecSchema.parse(answer);
      expect(parsed.kind).toBe("rational");
      if (parsed.kind === "rational") {
        expect(parsed.canonicalNumerator).toBe(14);
      }
    });

    it("validates client view schema and enforces serverGraded=true", () => {
      const clientView = {
        id: "dyn_1",
        learningGoalId: "lg_1",
        difficulty: 2,
        activityType: "independent_check",
        title: "Question 1",
        prompt: "What is 2 + 3?",
        instructions: "Enter the number.",
        config: {
          type: "independent_check",
          prompt: "What is 2 + 3?",
          questionType: "number",
          correctAnswer: "",
          explanation: "",
          serverGraded: true,
        },
        serverGraded: true,
      };

      const parsed = DynamicItemClientViewSchema.parse(clientView);
      expect(parsed.serverGraded).toBe(true);
    });
  });

  describe("ReasoningEvaluation", () => {
    it("validates a semantic reasoning evaluation", () => {
      const req = {
        topic: "Water condensation",
        learningGoal: "Understand condensation from water vapour",
        questionPrompt: "Why did droplets appear on the cold glass?",
        studentResponse: "The water vapour in the air cooled down when touching the cold glass.",
        rubric: {
          requiredConcepts: ["water vapour", "cooling", "condensation"],
          prohibitedMisconceptions: ["leaking through glass"],
        },
      };

      const parsedReq = ReasoningEvaluationRequestSchema.parse(req);
      expect(parsedReq.rubric.requiredConcepts).toHaveLength(3);

      const evaluation = {
        isUnderstood: true,
        confidence: "high",
        detectedMisconceptionId: null,
        feedback: "Great thinking! You correctly identified the cooling of water vapour.",
        keyStrengths: ["Accurately identified water vapour as the source"],
        missingElements: [],
        nextRecommendation: "advance",
      };

      const parsedEval = ReasoningEvaluationSchema.parse(evaluation);
      expect(parsedEval.isUnderstood).toBe(true);
      expect(parsedEval.nextRecommendation).toBe("advance");
    });
  });
});
