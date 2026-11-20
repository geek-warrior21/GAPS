import { describe, expect, it } from "vitest";
import { MockProvider } from "@gaps/ai";
import {
  DynamicCurriculumEngine,
  decomposeTopic,
  evaluateStudentReasoning,
  generateDynamicItem,
  toClientItemView,
} from "./dynamic-curriculum";

describe("Dynamic Curriculum Understanding Layer", () => {
  const mockProvider = new MockProvider();

  describe("Topic & Concept Decomposition", () => {
    it("decomposes a science topic (Photosynthesis) into structured goals and misconceptions", async () => {
      const result = await decomposeTopic(
        {
          topic: "Photosynthesis",
          level: 7,
          subject: "science",
        },
        { provider: mockProvider },
      );

      expect(result.topic).toBe("Photosynthesis");
      expect(result.subject).toBe("science");
      expect(result.level).toBe(7);
      expect(result.title).toContain("Photosynthesis");
      expect(result.curiosityQuestion).toBeTruthy();
      expect(result.learningGoals.length).toBeGreaterThanOrEqual(2);
      expect(result.learningGoals[0]?.difficultyTier).toBe("intro");
      expect(result.misconceptions.length).toBeGreaterThanOrEqual(1);
      expect(result.misconceptions[0]?.tag).toBe("PLANTS_EAT_SOIL");
      expect(result.recommendedRepresentations).toContain("sorting");
    });

    it("decomposes a mathematics topic (Negative Numbers) into structured goals", async () => {
      const result = await decomposeTopic(
        {
          topic: "Negative numbers on a number line",
          level: 6,
        },
        { provider: mockProvider },
      );

      expect(result.subject).toBe("maths");
      expect(result.title).toContain("Negative");
      expect(result.recommendedRepresentations).toContain("number_line");
      expect(result.learningGoals).toBeDefined();
    });

    it("scrubs PII such as email addresses and phone numbers from the topic text", async () => {
      const result = await decomposeTopic(
        {
          topic: "Photosynthesis with rahul@school.org call 9876543210",
          level: 7,
        },
        { provider: mockProvider },
      );

      expect(result.topic).not.toContain("rahul@school.org");
      expect(result.topic).not.toContain("9876543210");
    });

    it("operates with 100% deterministic fallback when AI provider is disabled", async () => {
      // Disabled provider option
      const disabledProvider = {
        name: "disabled" as const,
        generate: async () => ({ ok: false as const, reason: "disabled" as const }),
        moderate: async () => ({ ok: true, flagged: false }),
      };

      const result = await decomposeTopic(
        {
          topic: "States of matter",
          level: 6,
        },
        { provider: disabledProvider },
      );

      expect(result.title).toContain("States of Matter");
      expect(result.learningGoals.length).toBeGreaterThanOrEqual(2);
      expect(result.recommendedRepresentations).toContain("sorting");
    });
  });

  describe("Dynamic Item Generation (Replacing Manual Curriculum Templates)", () => {
    it("dynamically generates an interactive sorting item with hints and worked example", async () => {
      const item = await generateDynamicItem(
        {
          topic: "States of matter",
          level: 6,
          subject: "science",
          learningGoalId: "lg_som_classify",
          learningGoal: "Classify substances into solid, liquid, and gas",
          difficulty: 2,
          preferredActivityType: "sorting",
        },
        { provider: mockProvider },
      );

      expect(item.activityType).toBe("sorting");
      expect(item.difficulty).toBe(2);
      expect(item.prompt).toBeTruthy();
      expect(item.config.type).toBe("sorting");

      if (item.config.type === "sorting") {
        expect(item.config.groups.length).toBeGreaterThanOrEqual(2);
        expect(item.config.items.length).toBeGreaterThanOrEqual(2);
      }

      // 3-rung hint ladder
      expect(item.hintRungs).toHaveLength(3);
      expect(item.hintRungs[0]).toBeTruthy(); // nudge
      expect(item.hintRungs[1]).toBeTruthy(); // strategy
      expect(item.hintRungs[2]).toBeTruthy(); // nearComplete

      // Worked example
      expect(item.workedExample.scenario).toBeTruthy();
      expect(item.workedExample.steps.length).toBeGreaterThanOrEqual(2);
      expect(item.workedExample.conclusion).toBeTruthy();
    });

    it("dynamically generates an interactive number line item", async () => {
      const item = await generateDynamicItem(
        {
          topic: "Integer movement",
          level: 6,
          subject: "maths",
          learningGoalId: "lg_int_move",
          learningGoal: "Move right from negative integers",
          difficulty: 2,
          preferredActivityType: "number_line",
        },
        { provider: mockProvider },
      );

      expect(item.activityType).toBe("number_line");
      expect(item.answerSpec.kind).toBe("number_line");
      if (item.answerSpec.kind === "number_line") {
        expect(item.answerSpec.start).toBe(-3);
        expect(item.answerSpec.target).toBe(2);
      }
    });

    it("strictly redacts correct answers and misconceptions before client delivery (Invariant #8)", async () => {
      const item = await generateDynamicItem(
        {
          topic: "States of matter",
          level: 6,
          subject: "science",
          learningGoalId: "lg_1",
          learningGoal: "Classify states",
          difficulty: 2,
        },
        { provider: mockProvider },
      );

      const clientView = toClientItemView(item);

      // Verify that answerSpec is completely absent from client view
      expect((clientView as Record<string, unknown>).answerSpec).toBeUndefined();
      expect((clientView as Record<string, unknown>).distractorMisconceptions).toBeUndefined();
      expect(clientView.serverGraded).toBe(true);
      expect(clientView.id).toBe(item.id);
      expect(clientView.prompt).toBe(item.prompt);
    });

    it("evaluates numeric items with exact rational arithmetic (Invariant #2)", async () => {
      // Mock provider returning a rational answer spec with an arithmetic expression
      const customMock = new MockProvider({
        defaultResponse: {
          id: "item_dyn_math_1",
          learningGoalId: "lg_frac_add",
          difficulty: 2,
          activityType: "independent_check",
          title: "Add fractions",
          prompt: "What is 1/4 + 2/4?",
          instructions: "Enter the fraction.",
          config: {
            type: "independent_check",
            prompt: "What is 1/4 + 2/4?",
            questionType: "choice",
            choices: [{ id: "c1", text: "3/4" }],
            correctAnswer: "3/4",
            explanation: "1/4 + 2/4 = 3/4",
          },
          answerSpec: {
            kind: "rational",
            expression: "1/4 + 2/4",
            canonicalNumerator: 3,
            canonicalDenominator: 4,
          },
          hintRungs: ["Keep denominator.", "Add numerators.", "1 + 2 = 3."],
          workedExample: {
            scenario: "Adding fractions with matching denominator: 1/5 + 2/5",
            steps: ["Denominators match at 5.", "Add numerators: 1 + 2 = 3."],
            conclusion: "The resulting sum is 3/5.",
          },
          explanation: "Add the numerators when denominators match.",
        },
      });

      const item = await generateDynamicItem(
        {
          topic: "Fractions",
          level: 6,
          subject: "maths",
          learningGoalId: "lg_frac_add",
          learningGoal: "Add fractions with like denominators",
          difficulty: 2,
        },
        { provider: customMock },
      );

      expect(item.answerSpec.kind).toBe("rational");
      if (item.answerSpec.kind === "rational") {
        expect(item.answerSpec.canonicalNumerator).toBe(3);
        expect(item.answerSpec.canonicalDenominator).toBe(4);
      }
    });
  });

  describe("Semantic Reasoning & Student Understanding Evaluation", () => {
    it("evaluates a conceptually sound student explanation with high confidence", async () => {
      const evaluation = await evaluateStudentReasoning(
        {
          topic: "Cold glass condensation",
          learningGoal: "Understand condensation of water vapour from air",
          questionPrompt: "Why did water droplets appear on the outside of the glass?",
          studentResponse:
            "Water vapour present in the surrounding air cooled down upon touching the cold glass and condensed into liquid droplets.",
          rubric: {
            requiredConcepts: ["water vapour", "cooling", "condensation"],
          },
        },
        { provider: mockProvider },
      );

      expect(evaluation.isUnderstood).toBe(true);
      expect(evaluation.confidence).toBe("high");
      expect(evaluation.detectedMisconceptionId).toBeNull();
      expect(evaluation.nextRecommendation).toBe("advance");
    });

    it("detects student misconceptions and responds with gentle 'not yet!' copy (Invariant #9)", async () => {
      const evaluation = await evaluateStudentReasoning(
        {
          topic: "Cold glass condensation",
          learningGoal: "Understand condensation",
          questionPrompt: "Why did water droplets appear?",
          studentResponse: "Water leaked through the microscopic cracks in the cold glass.",
          rubric: {
            requiredConcepts: ["water vapour", "cooling"],
            prohibitedMisconceptions: ["leaking through glass"],
          },
        },
        { provider: mockProvider },
      );

      expect(evaluation.isUnderstood).toBe(false);
      expect(evaluation.detectedMisconceptionId).toBe("MC_SURFACE_INTUITION");
      expect(evaluation.nextRecommendation).toBe("explain_differently");

      // Verify Non-Negotiable #9: Feedback copy must say "not yet", never "wrong" or "failed"
      expect(evaluation.feedback.toLowerCase()).toContain("not yet");
      expect(evaluation.feedback.toLowerCase()).not.toContain("wrong");
      expect(evaluation.feedback.toLowerCase()).not.toContain("failed");
      expect(evaluation.feedback.toLowerCase()).not.toContain("incorrect");
    });
  });

  describe("Unified Dynamic Curriculum Engine", () => {
    it("assembles a full dynamic curriculum unit without pre-authored template files", async () => {
      const engine = new DynamicCurriculumEngine({ provider: mockProvider });
      const unit = await engine.createDynamicUnit("States of matter", 6);

      // 1. Topic decomposed
      expect(unit.decomposition.title).toContain("States of Matter");
      expect(unit.decomposition.learningGoals.length).toBeGreaterThanOrEqual(2);

      // 2. Dynamic items generated across goals
      expect(unit.items.length).toBeGreaterThanOrEqual(2);
      for (const item of unit.items) {
        expect(item.hintRungs).toHaveLength(3);
        expect(item.workedExample).toBeDefined();
        expect(item.explanation).toBeTruthy();
      }

      // 3. Client views strictly redacted
      expect(unit.clientViews.length).toBe(unit.items.length);
      for (const view of unit.clientViews) {
        expect(view.serverGraded).toBe(true);
        expect((view as Record<string, unknown>).answerSpec).toBeUndefined();
      }
    });
  });
});
