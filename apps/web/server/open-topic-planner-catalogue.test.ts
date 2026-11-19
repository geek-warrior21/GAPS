import { afterEach, describe, expect, it } from "vitest";
import { getDb, users, attempts, conceptBeliefs, eq } from "@gaps/db";
import { MockProvider } from "@gaps/ai";
import { createModelCaller } from "./ai/gateway";
import { OpenTopicEngine, isTextSubstantiallyRepeated } from "./open-topic/engine";
import {
  type OpenTopicDeps,
  createOpenLesson,
  respondToOpenLesson,
  startOrResumeOpenLesson,
} from "./open-topic/session";
import { validateGeneratedStep } from "./open-topic/validation";
import { getPreviewTrace } from "./open-topic/dev-preview";

describe("Open-topic planner activity catalogue & capability-based selection", () => {
  const db = getDb();
  const createdUserIds: string[] = [];

  async function createTestStudent(prefix: string) {
    const id = `stu_cat_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    createdUserIds.push(id);
    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Catalogue test ${prefix}`,
      status: "active",
      avatar: { color: "teal", icon: "spark" },
      settings: {},
    });
    return id;
  }

  afterEach(async () => {
    for (const id of createdUserIds.splice(0)) {
      await db.delete(users).where(eq(users.id, id));
    }
  });

  describe("Catalogue descriptions and selection principles", () => {
    it("contains consistent descriptions for all supported activities and capability-based principles", async () => {
      const mock = new MockProvider();
      const caller = createModelCaller({ db, provider: mock });
      const engine = new OpenTopicEngine(caller);

      await engine.planOpening({
        topic: "photosynthesis",
        level: 6,
        sources: { references: [], packs: [] },
        allowedSimulations: [],
        learnerEvidence: [],
      });

      const openingCall = mock.recordedCalls.find((c) => c.purpose === "lesson_open");
      expect(openingCall).toBeDefined();
      const input = openingCall!.input;

      // 1. All 6 activity types are described with consistent structure
      expect(input).toContain('1. type "intro"');
      expect(input).toContain("Teaching purpose: Conceptual grounding");
      expect(input).toContain("Parameter limits:");
      expect(input).toContain("Learner actions: Reads text card");
      expect(input).toContain("Evidence produced: None");
      expect(input).toContain("Prerequisites: None");

      expect(input).toContain('2. type "predict_and_observe"');
      expect(input).toContain("Teaching purpose: Testing an idea");
      expect(input).toContain("Evidence produced: None (zero belief evidence");

      expect(input).toContain('3. type "independent_check"');
      expect(input).toContain("Teaching purpose: Targeted assessment");
      expect(input).toContain("Evidence produced: Provisional practice check attempt");

      expect(input).toContain('4. type "interactive_manipulation"');
      expect(input).toContain("Teaching purpose: Hands-on parameter manipulation");

      expect(input).toContain('5. type "number_line"');
      expect(input).toContain("Teaching purpose: Spatial reasoning about position");
      expect(input).toContain("Limits: min < max, max - min <= 40");
      expect(input).toContain("Prerequisites: Objective involves numbers, integers, signs");

      expect(input).toContain('6. type "sorting"');
      expect(input).toContain("Teaching purpose: Classification, property-based grouping");
      expect(input).toContain("Limits: 2 to 5 groups, 2 to 12 items");
      expect(input).toContain("Prerequisites: Objective involves categorical distinctions");

      // 2. Capability-based matching rules (not hardcoded topic-to-widget assignments)
      expect(input).toContain("SELECTION PRINCIPLES (Capability-Based Matching):");
      expect(input).toContain(
        "Number lines support position, distance, sign, and directional change",
      );
      expect(input).toContain("Sorting supports classification, grouping by properties");
      expect(input).toContain("Predictions support testing an idea");
      expect(input).toContain("Intro cards support direct conceptual grounding");

      // 3. 'Show me another way' guidance
      expect(input).toContain(
        'Do not repeat an equivalent explanation or question immediately after "Show me another way."',
      );
      expect(input).toContain("Switch to a DIFFERENT pedagogical representation");
    });
  });

  describe("Three mock cases through the same planner interface", () => {
    it("Case 1: Integer movement on number_line (-3 + 5), another-way representation shift, and decision reason in trace", async () => {
      const studentId = await createTestStudent("math_int");
      const mock = new MockProvider();
      const deps: OpenTopicDeps = {
        resolveEngine: async () => ({
          engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
        }),
      };

      // 1. Opening plan creates number_line activity
      const lesson = await createOpenLesson(
        studentId,
        { topic: "moving right from -3 on a number line", level: 6 },
        db,
        deps,
      );
      expect(lesson.status).toBe("ready");
      if (lesson.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
      expect(started.activeActivity?.type).toBe("intro");

      // Acknowledge intro -> step 2 is number_line check
      const qStep = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        started.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );
      expect(qStep.activeActivity?.type).toBe("number_line");
      expect(qStep.activeActivity?.config).toMatchObject({
        type: "number_line",
        start: -3,
        // Student copy redacts correctAnswer to "" until resolved (Non-negotiable 8)
        correctAnswer: "",
      });

      // Missed answer with deferMissAction: true -> offers try again / another way
      const missed = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        qStep.activeActivity!.id,
        { answer: "-8", deferMissAction: true },
        db,
        deps,
      );
      expect(missed.feedback).toContain("Not yet");

      // Learner chooses "Show me another way"
      const anotherWayStep = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        qStep.activeActivity!.id,
        { missChoice: "another_way" },
        db,
        deps,
      );

      // Representation shifted to lift metaphor at zero (Split the Move at Zero)
      expect(anotherWayStep.activeActivity?.type).toBe("intro");
      expect(anotherWayStep.activeActivity?.title).toBe("Split the Move at Zero");

      // Check developer trace records the short decision reason
      const trace = await getPreviewTrace(lesson.lessonId, db, studentId);
      expect(trace).not.toBeNull();
      const step3Trace = trace!.steps.find((s) => s.title === "Split the Move at Zero");
      expect(step3Trace).toBeDefined();
      expect(step3Trace!.decisionReason).toContain("lift representation instead of repeating");
      expect(step3Trace!.modelRationale).toContain("lift representation instead of repeating");
    });

    it("Case 2: States-of-matter sorting, another-way building-blocks shift, and decision reason in trace", async () => {
      const studentId = await createTestStudent("states_sort");
      const mock = new MockProvider();
      const deps: OpenTopicDeps = {
        resolveEngine: async () => ({
          engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
        }),
      };

      // 1. Opening plan creates sorting activity
      const lesson = await createOpenLesson(
        studentId,
        { topic: "states of matter: solid, liquid, gas", level: 6 },
        db,
        deps,
      );
      expect(lesson.status).toBe("ready");
      if (lesson.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
      expect(started.activeActivity?.type).toBe("sorting");
      expect(started.activeActivity?.title).toBe("Sort the States of Water");

      // Learner solves sorting correctly
      const step2 = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        started.activeActivity!.id,
        {
          mapping: {
            ice: "solid",
            liquid_water: "liquid",
            water_vapour: "gas",
          },
        },
        db,
        deps,
      );
      expect(step2.activeActivity?.type).toBe("independent_check");
      expect(step2.activeActivity?.title).toBe("State Changes Check");

      // Learner misses step 2 check with deferMissAction: true
      const missedCheck = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step2.activeActivity!.id,
        { answer: "b", deferMissAction: true },
        db,
        deps,
      );
      expect(missedCheck.feedback).toContain("Not yet");

      // Learner chooses "Show me another way"
      const anotherWayStep = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step2.activeActivity!.id,
        { missChoice: "another_way" },
        db,
        deps,
      );

      // Representation shifted to building-block arrangement
      expect(anotherWayStep.activeActivity?.type).toBe("intro");
      expect(anotherWayStep.activeActivity?.title).toBe("Building Blocks of Water");

      // Developer trace records short decision reason
      const trace = await getPreviewTrace(lesson.lessonId, db, studentId);
      expect(trace).not.toBeNull();
      const altStepTrace = trace!.steps.find((s) => s.title === "Building Blocks of Water");
      expect(altStepTrace).toBeDefined();
      expect(altStepTrace!.decisionReason).toContain("building-block arrangement representation");
    });

    it("Case 3: Condensation prediction, testing hypothesis with red-water comparison, and sponge analogy on another-way", async () => {
      const studentId = await createTestStudent("cold_glass");
      const mock = new MockProvider();
      const deps: OpenTopicDeps = {
        resolveEngine: async () => ({
          engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
        }),
      };

      // 1. Opening plan creates predict_and_observe
      const lesson = await createOpenLesson(
        studentId,
        { topic: "water droplets on a cold glass", level: 6 },
        db,
        deps,
      );
      expect(lesson.status).toBe("ready");
      if (lesson.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
      expect(started.activeActivity?.type).toBe("predict_and_observe");
      expect(started.activeActivity?.title).toBe("The Cold Glass Mystery");

      // Learner predicts water passed through tiny gaps in glass
      const step2 = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        started.activeActivity!.id,
        { answer: "p_glass" },
        db,
        deps,
      );

      // Follow-up offers red-water comparison test to test that hypothesis
      expect(step2.activeActivity?.type).toBe("predict_and_observe");
      expect(step2.activeActivity?.title).toBe("Test That Idea: The Red-Water Comparison");

      // Complete red-water test
      const step3 = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step2.activeActivity!.id,
        { answer: "c_red" },
        db,
        deps,
      );
      expect(step3.activeActivity?.type).toBe("intro");
      expect(step3.activeActivity?.title).toBe("Connecting the Clues: Condensation");

      // Proceed to new case check
      const step4 = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step3.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );
      expect(step4.activeActivity?.type).toBe("independent_check");

      // Miss check and choose "Show me another way"
      await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step4.activeActivity!.id,
        { answer: "b", deferMissAction: true },
        db,
        deps,
      );
      const spongeStep = await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        step4.activeActivity!.id,
        { missChoice: "another_way" },
        db,
        deps,
      );

      // Representation shifted to sponge analogy
      expect(spongeStep.activeActivity?.type).toBe("intro");
      expect(spongeStep.activeActivity?.title).toBe("The Air as a Sponge");

      const trace = await getPreviewTrace(lesson.lessonId, db, studentId);
      expect(trace).not.toBeNull();
      const spongeTrace = trace!.steps.find((s) => s.title === "The Air as a Sponge");
      expect(spongeTrace).toBeDefined();
      expect(spongeTrace!.decisionReason).toContain("sponge-analogy representation");
    });
  });

  describe("Unsupported configuration rejection and repetition avoidance", () => {
    const baseCtx = {
      eligibleActions: ["explore", "independent_check", "explain"],
      allowedSimulations: [],
      suppliedSourceIds: [],
    } as const;

    it("rejects number_line with range exceeding 40 or start out of bounds", () => {
      const tooWide = validateGeneratedStep(
        {
          action: "independent_check",
          activity: {
            id: "x",
            type: "number_line",
            title: "Out of bounds",
            instructions: "Step along.",
            config: {
              type: "number_line",
              start: 0,
              min: -30,
              max: 20, // 50 > 40
              stepSize: 1,
              allowedMovement: "both",
              prompt: "Move.",
              question: "Where are you?",
              questionType: "number",
              correctAnswer: "5",
              explanation: "Lands on 5.",
            },
          },
          rationale: "Testing bounds limit.",
        },
        baseCtx,
      );
      expect(tooWide.ok).toBe(false);
      if (!tooWide.ok) {
        expect(tooWide.issues).toContain(
          "NUMBER_LINE_RANGE_TOO_LARGE: max - min must be at most 40",
        );
      }

      const startOutOfBounds = validateGeneratedStep(
        {
          action: "independent_check",
          activity: {
            id: "x",
            type: "number_line",
            title: "Start out of bounds",
            instructions: "Step along.",
            config: {
              type: "number_line",
              start: 10,
              min: -5,
              max: 5,
              stepSize: 1,
              allowedMovement: "both",
              prompt: "Move.",
              question: "Where are you?",
              questionType: "number",
              correctAnswer: "0",
              explanation: "Lands on 0.",
            },
          },
          rationale: "Testing start bound.",
        },
        baseCtx,
      );
      expect(startOutOfBounds.ok).toBe(false);
      if (!startOutOfBounds.ok) {
        expect(startOutOfBounds.issues).toContain(
          "NUMBER_LINE_START_OUT_OF_RANGE: start must be between min and max",
        );
      }
    });

    it("rejects sorting with missing group mapping or invalid group count", () => {
      const invalidGroups = validateGeneratedStep(
        {
          action: "explore",
          activity: {
            id: "x",
            type: "sorting",
            title: "One group only",
            instructions: "Sort items.",
            config: {
              type: "sorting",
              prompt: "Sort.",
              groups: [{ id: "only_one", label: "Solo" }],
              items: [
                { id: "i1", text: "Item 1" },
                { id: "i2", text: "Item 2" },
              ],
              correctMapping: { i1: "only_one", i2: "only_one" },
              explanation: "One group.",
            },
          },
          rationale: "Testing group count.",
        },
        baseCtx,
      );
      expect(invalidGroups.ok).toBe(false);
      if (!invalidGroups.ok) {
        expect(invalidGroups.issues[0]).toContain("activity.config.groups");
      }

      const missingMapping = validateGeneratedStep(
        {
          action: "explore",
          activity: {
            id: "x",
            type: "sorting",
            title: "Missing item map",
            instructions: "Sort items.",
            config: {
              type: "sorting",
              prompt: "Sort.",
              groups: [
                { id: "g1", label: "Group 1" },
                { id: "g2", label: "Group 2" },
              ],
              items: [
                { id: "i1", text: "Item 1" },
                { id: "i2", text: "Item 2" },
              ],
              correctMapping: { i1: "g1" }, // i2 missing!
              explanation: "Two groups.",
            },
          },
          rationale: "Testing missing map.",
        },
        baseCtx,
      );
      expect(missingMapping.ok).toBe(false);
      if (!missingMapping.ok) {
        expect(missingMapping.issues).toContain(
          "SORTING_MAPPING_MISSING: item i2 has no target group",
        );
      }
    });

    it("detects substantially repeated explanations to prevent repeating after another-way", () => {
      const seen = [
        "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right. Whenever you add a positive number, you count that many steps to the right.",
      ];

      // Exact repetition
      expect(
        isTextSubstantiallyRepeated(
          "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right. Whenever you add a positive number, you count that many steps to the right.",
          seen,
        ),
      ).toBe(true);

      // Minor rephrasing with >80% word overlap
      expect(
        isTextSubstantiallyRepeated(
          "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right. When you add a positive number, you count steps to the right.",
          seen,
        ),
      ).toBe(true);

      // Completely different representation (e.g. lift metaphor)
      expect(
        isTextSubstantiallyRepeated(
          "Think of a lift starting at basement floor -3 and going up 5 floors. Break the move into two parts at ground floor 0.",
          seen,
        ),
      ).toBe(false);
    });

    it("engine.nextStep rejects a generated step that repeats an earlier explanation after another_way", async () => {
      // Set up state with a missed question and missChoice: "another_way"
      const state = {
        version: "open-topic-1.0",
        topicText: "negative numbers",
        level: 6,
        title: "Negative Numbers",
        subject: "maths" as const,
        learningGoal: "Understand negative numbers on a number line.",
        slug: "negative-numbers",
        modelProposed: { prerequisites: [], misconceptions: [] },
        contentStatus: {
          basis: "model_knowledge" as const,
          generatedPreview: true,
          practiceOnly: true,
          sources: [],
        },
        generator: { provider: "mock", model: "mock" },
        steps: [
          {
            seq: 1,
            action: "explain" as const,
            role: "teach" as const,
            activity: {
              id: "act_o1_intro",
              type: "intro" as const,
              title: "Intro to Numbers",
              instructions: "Read.",
              config: {
                type: "intro" as const,
                headline: "Adding a positive number moves right on the number line",
                body: "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right.",
              },
            },
            assistanceLevel: 0 as const,
            decision: {
              rationale: "Intro",
              eligibleActions: ["explain" as const],
              lessonStage: "teaching" as const,
              suspectedMisconceptions: {},
              idealInteraction: null,
              usedSourceIds: [],
              origin: "generated" as const,
              policyVersion: "open-topic-rules-1.0",
            },
            deliveredAt: new Date().toISOString(),
          },
          {
            seq: 2,
            action: "independent_check" as const,
            role: "assessment" as const,
            activity: {
              id: "act_o2_independent_check",
              type: "independent_check" as const,
              title: "Check",
              instructions: "Answer.",
              config: {
                type: "independent_check" as const,
                prompt: "Start at -3 and move 5 right.",
                questionType: "number" as const,
                correctAnswer: "2",
                explanation: "Lands on 2.",
              },
            },
            assistanceLevel: 0 as const,
            decision: {
              rationale: "Check",
              eligibleActions: ["independent_check" as const],
              lessonStage: "teaching" as const,
              suspectedMisconceptions: {},
              idealInteraction: null,
              usedSourceIds: [],
              origin: "generated" as const,
              policyVersion: "open-topic-rules-1.0",
            },
            deliveredAt: new Date().toISOString(),
            outcome: {
              submittedAnswer: "-8",
              isCorrect: false,
              suspectedMisconception: null,
              countedAsEvidence: false as const,
              feedback: "Not yet.",
            },
            missChoice: "another_way" as const,
          },
        ],
        queue: [],
        remediationCycles: 0,
        round: 1,
        stoppingPointSaved: false,
        awaitingNextStep: false,
      };

      let attempt = 0;
      const generator = {
        providerName: "mock",
        model: "mock",
        async generate<T>(req: { input: string }) {
          attempt++;
          if (attempt === 1) {
            // First attempt: repeats the exact same headline and body from step 1!
            return {
              ok: true as const,
              value: {
                action: "explain",
                activity: {
                  id: "x",
                  type: "intro",
                  title: "Intro repeated",
                  instructions: "Read again.",
                  config: {
                    type: "intro",
                    headline: "Adding a positive number moves right on the number line",
                    body: "Picture a number line with 0 in the middle, negative numbers to the left, and positive numbers to the right.",
                  },
                },
                rationale: "Repeated explanation",
              } as T,
              usage: { inTok: 10, outTok: 20 },
            };
          }
          // Second attempt receives correction and provides a DIFFERENT representation
          expect(req.input).toContain("EXPLANATION_REPEATED: the learner requested another way");
          return {
            ok: true as const,
            value: {
              action: "explain",
              activity: {
                id: "x",
                type: "intro",
                title: "Lift Metaphor",
                instructions: "Read the lift metaphor.",
                config: {
                  type: "intro",
                  headline: "Picture a lift in a building",
                  body: "Think of floors below ground level 0 as negative floors. Going up 5 floors from basement -3 brings you to +2.",
                },
              },
              rationale: "Switched to building lift representation",
            } as T,
            usage: { inTok: 10, outTok: 20 },
          };
        },
      };

      const engine = new OpenTopicEngine(generator);
      const res = await engine.nextStep(
        state,
        {
          kind: "generate",
          eligibleActions: ["explain", "demonstrate", "explore"],
          recommendedAction: "explain",
          isDiagnostic: false,
          stage: "remediating",
          policyRationale: "Another way",
        },
        { references: [], packs: [] },
        [],
      );

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.step.activity.title).toBe("Lift Metaphor");
        expect(res.step.rationale).toBe("Switched to building lift representation");
      }
      expect(attempt).toBe(2);
    });
  });

  describe("Evidence and mastery non-negotiables across all mock cases", () => {
    it("never creates attempts or concept beliefs, remaining practice-only", async () => {
      const studentId = await createTestStudent("no_mastery");
      const mock = new MockProvider();
      const deps: OpenTopicDeps = {
        resolveEngine: async () => ({
          engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
        }),
      };

      const lesson = await createOpenLesson(
        studentId,
        { topic: "moving right from -3 on a number line", level: 6 },
        db,
        deps,
      );
      if (lesson.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, lesson.lessonId, db, deps);
      await respondToOpenLesson(
        studentId,
        lesson.lessonId,
        started.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );

      // Check DB: strictly 0 attempts, 0 concept beliefs
      const studentAttempts = await db
        .select()
        .from(attempts)
        .where(eq(attempts.studentId, studentId));
      expect(studentAttempts).toHaveLength(0);

      const studentBeliefs = await db
        .select()
        .from(conceptBeliefs)
        .where(eq(conceptBeliefs.studentId, studentId));
      expect(studentBeliefs).toHaveLength(0);
    });
  });
});
