import { afterEach, describe, expect, it } from "vitest";
import { getDb, users, attempts, conceptBeliefs, eq } from "@gaps/db";
import { MockProvider } from "@gaps/ai";
import { createModelCaller } from "./ai/gateway";
import { OpenTopicEngine } from "./open-topic/engine";
import {
  type OpenTopicDeps,
  createOpenLesson,
  respondToOpenLesson,
  startOrResumeOpenLesson,
} from "./open-topic/session";
import type { SortingActivityConfig, NumberLineActivityConfig } from "@gaps/contracts";

describe("Open-Topic Short Learning Mission: Coherent Experience & Paired Journeys", () => {
  const db = getDb();
  const createdUserIds: string[] = [];

  async function createTestStudent(prefix: string) {
    const id = `stu_mis_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    createdUserIds.push(id);
    await db.insert(users).values({
      id,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: `Mission test ${prefix}`,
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

  function makeDeps(): OpenTopicDeps {
    const mock = new MockProvider();
    return {
      resolveEngine: async () => ({
        engine: new OpenTopicEngine(createModelCaller({ db, provider: mock })),
      }),
    };
  }

  describe("Science Mission: States of Matter (~3-5 min exploration using sorting)", () => {
    const TOPIC = "states of matter: solid, liquid, gas";

    it("opens with concrete curiosity question, understandable goal, and primary sorting activity", async () => {
      const studentId = await createTestStudent("sci_open");
      const deps = makeDeps();

      const created = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
      expect(created.status).toBe("ready");
      if (created.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);

      // 1. Concrete curiosity question & understandable goal present in lesson payload
      expect(started.lesson.curiosityQuestion).toBe(
        "Can ice, liquid water, and water vapour all be the exact same substance in different states?",
      );
      expect(started.lesson.learningGoal).toContain(
        "Classify common substances into solid, liquid, and gas",
      );
      expect(started.lesson.learningObjectives[0]).toContain("same substance in different states");

      // 2. Primary activity is sorting
      expect(started.activeActivity?.type).toBe("sorting");
      expect(started.activeActivity?.title).toBe("Sort the States of Water");

      const cfg = started.activeActivity?.config as SortingActivityConfig;
      expect(cfg.groups.map((g) => g.id)).toEqual(["solid", "liquid", "gas"]);
      expect(cfg.items.map((i) => i.id)).toEqual(["ice", "liquid_water", "water_vapour"]);
    });

    it("executes paired offline journeys for the same objective: correct vs incorrect vs help request", async () => {
      const deps = makeDeps();

      // ======================================================================
      // Journey 1: Correct response -> Action-tied explanation -> Application check
      // ======================================================================
      const studentA = await createTestStudent("sci_j1_correct");
      const lessonA = await createOpenLesson(studentA, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonA.status).toBe("ready");
      if (lessonA.status !== "ready") return;

      const startA = await startOrResumeOpenLesson(studentA, lessonA.lessonId, db, deps);
      const sortingActIdA = startA.activeActivity!.id;

      // Learner submits completely correct placement
      const responseA1 = await respondToOpenLesson(
        studentA,
        lessonA.lessonId,
        sortingActIdA,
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

      // Feedback is tied to action and explains the state transition
      expect(responseA1.isCorrect).toBe(true);
      expect(responseA1.feedback).toContain("All three are water in different states");
      expect(responseA1.feedback).toContain("ice is water as a solid");

      // Follow-up activity is a new application case: State Changes Check
      expect(responseA1.activeActivity?.type).toBe("independent_check");
      expect(responseA1.activeActivity?.title).toBe("State Changes Check");

      // Verify the transfer question applies the taught water-state concepts (freezing in ice tray),
      // and does NOT introduce untaught concepts like sublimation
      const appCfg = responseA1.activeActivity?.config as { prompt?: string };
      expect(appCfg?.prompt).toContain("ice tray");
      expect(appCfg?.prompt).toContain("freezer");
      expect(appCfg?.prompt).not.toContain("sublimation");
      expect(appCfg?.prompt).not.toContain("dry ice");

      // Learner solves application question
      const responseA2 = await respondToOpenLesson(
        studentA,
        lessonA.lessonId,
        responseA1.activeActivity!.id,
        { answer: "a" },
        db,
        deps,
      );
      expect(responseA2.isCorrect).toBe(true);
      expect(responseA2.feedback).toContain("Freezing is a change of state");

      // ======================================================================
      // Journey 2: Incorrect response -> Action-tied reconsideration -> Retry
      // ======================================================================
      const studentB = await createTestStudent("sci_j2_incorrect");
      const lessonB = await createOpenLesson(studentB, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonB.status).toBe("ready");
      if (lessonB.status !== "ready") return;

      const startB = await startOrResumeOpenLesson(studentB, lessonB.lessonId, db, deps);
      const sortingActIdB = startB.activeActivity!.id;

      // Learner incorrectly places ice in liquid
      const responseB1 = await respondToOpenLesson(
        studentB,
        lessonB.lessonId,
        sortingActIdB,
        {
          mapping: {
            ice: "liquid", // Incorrect placement!
            liquid_water: "liquid",
            water_vapour: "gas",
          },
          deferMissAction: true,
        },
        db,
        deps,
      );

      // Feedback is tied to the misplaced item, encouraging reconsideration
      expect(responseB1.isCorrect).toBe(false);
      expect(responseB1.feedback).toContain("Ice has a fixed shape");
      expect(responseB1.feedback).toContain("Reconsider whether it is a solid, liquid, or gas");

      // Learner chooses to try again
      const responseB2 = await respondToOpenLesson(
        studentB,
        lessonB.lessonId,
        sortingActIdB,
        { missChoice: "try_again" },
        db,
        deps,
      );
      expect(responseB2.activeActivity?.id).toBe(sortingActIdB);

      // Learner corrects placement
      const responseB3 = await respondToOpenLesson(
        studentB,
        lessonB.lessonId,
        sortingActIdB,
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
      expect(responseB3.isCorrect).toBe(true);
      expect(responseB3.activeActivity?.type).toBe("independent_check");

      // ======================================================================
      // Journey 3: Help request ("Show me another way") -> Representation switch
      //            -> Fresh application question (boiling kettle)
      // ======================================================================
      const studentC = await createTestStudent("sci_j3_help");
      const lessonC = await createOpenLesson(studentC, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonC.status).toBe("ready");
      if (lessonC.status !== "ready") return;

      const startC = await startOrResumeOpenLesson(studentC, lessonC.lessonId, db, deps);
      const sortingActIdC = startC.activeActivity!.id;

      // Solve initial sorting
      const stepC2 = await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        sortingActIdC,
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
      expect(stepC2.activeActivity?.type).toBe("independent_check");

      // On the check, learner misses and requests "Show me another way"
      await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        stepC2.activeActivity!.id,
        { answer: "b", deferMissAction: true },
        db,
        deps,
      );

      const helpStep = await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        stepC2.activeActivity!.id,
        { missChoice: "another_way" },
        db,
        deps,
      );

      // Engine switches representation to building-block particle model
      expect(helpStep.activeActivity?.type).toBe("intro");
      expect(helpStep.activeActivity?.title).toBe("Building Blocks of Water");

      // Follow-up is a fresh application question: Boiling Water into Steam
      const freshCaseStep = await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        helpStep.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );
      expect(freshCaseStep.activeActivity?.type).toBe("independent_check");
      expect(freshCaseStep.activeActivity?.title).toBe(
        "Try a Fresh Case: Boiling Water into Steam",
      );

      // ======================================================================
      // Comparative Inspection: Feedback and follow-up activities differ
      // ======================================================================
      // 1. Feedback comparison:
      // Journey 1 got positive reinforcement linking the three states.
      expect(responseA1.feedback).toContain("All three are water in different states");
      // Journey 2 got specific feedback targeting the misplaced solid.
      expect(responseB1.feedback).toContain("Ice has a fixed shape and does not flow");

      // 2. Follow-up activity path comparison:
      // Journey 1 went directly to "State Changes Check"
      expect(responseA1.activeActivity?.title).toBe("State Changes Check");
      // Journey 3 shifted to "Building Blocks of Water" followed by "Boiling Water into Steam"
      expect(helpStep.activeActivity?.title).toBe("Building Blocks of Water");
      expect(freshCaseStep.activeActivity?.title).toBe(
        "Try a Fresh Case: Boiling Water into Steam",
      );
    });
  });

  describe("Maths Mission: Moving Right from -3 (Reusing Same Session Structure)", () => {
    const TOPIC = "moving right from -3";

    it("opens with concrete curiosity question, understandable goal, and number line activity", async () => {
      const studentId = await createTestStudent("math_open");
      const deps = makeDeps();

      const created = await createOpenLesson(studentId, { topic: TOPIC, level: 6 }, db, deps);
      expect(created.status).toBe("ready");
      if (created.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);

      // 1. Concrete curiosity question & understandable goal present in lesson payload
      expect(started.lesson.curiosityQuestion).toBe(
        "Why do we cross zero into positive numbers when adding 5 to -3 on a number line?",
      );
      expect(started.lesson.learningGoal).toContain("moving right across zero on the number line");

      // Step 1 is intro, Step 2 is number line
      expect(started.activeActivity?.type).toBe("intro");

      const step2 = await respondToOpenLesson(
        studentId,
        created.lessonId,
        started.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );
      expect(step2.activeActivity?.type).toBe("number_line");
      const cfg = step2.activeActivity?.config as NumberLineActivityConfig;
      expect(cfg.start).toBe(-3);
      expect(cfg.target).toBe(2);
    });

    it("executes paired offline journeys: correct vs incorrect vs help request", async () => {
      const deps = makeDeps();

      // ======================================================================
      // Journey 1: Correct response on number line
      // ======================================================================
      const studentA = await createTestStudent("math_j1_correct");
      const lessonA = await createOpenLesson(studentA, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonA.status).toBe("ready");
      if (lessonA.status !== "ready") return;

      const startA = await startOrResumeOpenLesson(studentA, lessonA.lessonId, db, deps);
      const step2A = await respondToOpenLesson(
        studentA,
        lessonA.lessonId,
        startA.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );

      // Submits correct position (+2)
      const submitA = await respondToOpenLesson(
        studentA,
        lessonA.lessonId,
        step2A.activeActivity!.id,
        { answer: "2" },
        db,
        deps,
      );
      expect(submitA.isCorrect).toBe(true);
      expect(submitA.feedback).toContain("Starting at -3, moving 3 units right reaches 0");
      expect(submitA.feedback).toContain("lands on +2");

      // ======================================================================
      // Journey 2: Incorrect response (misconception -8)
      // ======================================================================
      const studentB = await createTestStudent("math_j2_incorrect");
      const lessonB = await createOpenLesson(studentB, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonB.status).toBe("ready");
      if (lessonB.status !== "ready") return;

      const startB = await startOrResumeOpenLesson(studentB, lessonB.lessonId, db, deps);
      const step2B = await respondToOpenLesson(
        studentB,
        lessonB.lessonId,
        startB.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );

      // Submits -8 with deferMissAction
      const submitB = await respondToOpenLesson(
        studentB,
        lessonB.lessonId,
        step2B.activeActivity!.id,
        { answer: "-8", deferMissAction: true },
        db,
        deps,
      );
      expect(submitB.isCorrect).toBe(false);
      expect(submitB.feedback).toContain("Not yet");

      // ======================================================================
      // Journey 3: Help request -> Lift analogy representation switch
      // ======================================================================
      const studentC = await createTestStudent("math_j3_help");
      const lessonC = await createOpenLesson(studentC, { topic: TOPIC, level: 6 }, db, deps);
      expect(lessonC.status).toBe("ready");
      if (lessonC.status !== "ready") return;

      const startC = await startOrResumeOpenLesson(studentC, lessonC.lessonId, db, deps);
      const step2C = await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        startC.activeActivity!.id,
        { acknowledged: true },
        db,
        deps,
      );

      await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        step2C.activeActivity!.id,
        { answer: "-8", deferMissAction: true },
        db,
        deps,
      );

      const helpStep = await respondToOpenLesson(
        studentC,
        lessonC.lessonId,
        step2C.activeActivity!.id,
        { missChoice: "another_way" },
        db,
        deps,
      );

      // Engine switches representation to lift metaphor: Split the Move at Zero
      expect(helpStep.activeActivity?.type).toBe("intro");
      expect(helpStep.activeActivity?.title).toBe("Split the Move at Zero");
    });
  });

  describe("Mastery Invariants (Non-negotiable #3)", () => {
    it("proves that open-topic missions produce zero verified curriculum mastery", async () => {
      const studentId = await createTestStudent("mastery_check");
      const deps = makeDeps();

      const created = await createOpenLesson(
        studentId,
        { topic: "states of matter: solid, liquid, gas", level: 6 },
        db,
        deps,
      );
      expect(created.status).toBe("ready");
      if (created.status !== "ready") return;

      const started = await startOrResumeOpenLesson(studentId, created.lessonId, db, deps);

      // Complete sorting correctly
      await respondToOpenLesson(
        studentId,
        created.lessonId,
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

      // Verify attempts table and conceptBeliefs table have zero rows for this student
      const userAttempts = await db
        .select()
        .from(attempts)
        .where(eq(attempts.studentId, studentId));
      expect(userAttempts).toHaveLength(0);

      const userBeliefs = await db
        .select()
        .from(conceptBeliefs)
        .where(eq(conceptBeliefs.studentId, studentId));
      expect(userBeliefs).toHaveLength(0);
    });
  });
});
