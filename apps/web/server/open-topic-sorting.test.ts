import { describe, it, expect } from "vitest";
import { getDb, users, cohorts, consentRecords, hashPin } from "@gaps/db";
import { MockProvider } from "@gaps/ai";
import { validateGeneratedStep, type ValidationContext } from "./open-topic/validation";
import {
  gradeOpenStep,
  OpenResponseError,
  type OpenStep,
  OPEN_TOPIC_POLICY_VERSION,
} from "./open-topic/machine";
import {
  createOpenLesson,
  startOrResumeOpenLesson,
  respondToOpenLesson,
  type OpenTopicDeps,
} from "./open-topic/session";
import { OpenTopicEngine, type TextGenerator } from "./open-topic/engine";
import { redactActivityForStudent } from "./lesson/redact";
import type { LessonActivity, SortingActivityConfig } from "@gaps/contracts";
import type { GenerateRequest, GenerateResult } from "@gaps/ai";

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001";

class ScriptedGenerator implements TextGenerator {
  readonly providerName = "scripted-test-double";
  readonly model = "none";
  readonly calls: GenerateRequest<unknown>[] = [];
  private readonly fallback = new MockProvider();

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.calls.push(req as GenerateRequest<unknown>);
    return this.fallback.generate(req);
  }
}

const depsFor = (generator: TextGenerator): OpenTopicDeps => ({
  resolveEngine: async () => ({ engine: new OpenTopicEngine(generator, 1000) }),
});

const baseCtx: ValidationContext = {
  eligibleActions: ["explore", "guided_practice", "independent_check"],
  allowedSimulations: [],
  suppliedSourceIds: [],
};

function makeSortingActivity(overrides?: Partial<SortingActivityConfig>): LessonActivity {
  return {
    id: "act_test_sorting",
    type: "sorting",
    title: "Sort the States of Water",
    instructions: "Place each form of water into its correct state: solid, liquid, or gas.",
    config: {
      type: "sorting",
      prompt:
        "Water can exist in three different states. Place ice, liquid water, and water vapour into the right group.",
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
        liquid_water: "Liquid water flows and takes the shape of whatever container holds it.",
        water_vapour: "Water vapour expands and fills space like any other gas.",
      },
      ...overrides,
    },
  };
}

describe("Sorting Activity: Validation and Redaction", () => {
  it("accepts a well-formed sorting activity", () => {
    const raw = {
      action: "explore",
      activity: makeSortingActivity(),
      rationale: "Interactive sorting exploration for states of matter.",
    };
    const result = validateGeneratedStep(raw, baseCtx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.step.verification).toBe("model_key");
    expect(result.step.activity.type).toBe("sorting");
  });

  it("rejects invalid group counts (less than 2 or more than 5)", () => {
    const tooFewGroups = validateGeneratedStep(
      {
        action: "explore",
        activity: makeSortingActivity({
          groups: [{ id: "solid", label: "Solid" }],
        }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(tooFewGroups.ok).toBe(false);
    if (tooFewGroups.ok) return;
    expect(
      tooFewGroups.issues.some((i) => i.includes("groups") || i.includes("SORTING_GROUPS_INVALID")),
    ).toBe(true);
  });

  it("rejects invalid item counts or duplicate item texts", () => {
    const duplicateItems = validateGeneratedStep(
      {
        action: "explore",
        activity: makeSortingActivity({
          items: [
            { id: "item1", text: "Ice" },
            { id: "item2", text: "Ice" },
          ],
          correctMapping: { item1: "solid", item2: "solid" },
        }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(duplicateItems.ok).toBe(false);
    if (duplicateItems.ok) return;
    expect(duplicateItems.issues).toContain(
      "SORTING_ITEMS_DUPLICATED: item texts must be distinct",
    );
  });

  it("rejects when an item is not mapped or mapped to a non-existent group", () => {
    const missingMapping = validateGeneratedStep(
      {
        action: "explore",
        activity: makeSortingActivity({
          correctMapping: {
            ice: "solid",
            liquid_water: "liquid",
            // water_vapour missing
          },
        }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(missingMapping.ok).toBe(false);
    if (missingMapping.ok) return;
    expect(missingMapping.issues).toContain(
      "SORTING_MAPPING_MISSING: item water_vapour has no target group",
    );

    const invalidGroup = validateGeneratedStep(
      {
        action: "explore",
        activity: makeSortingActivity({
          correctMapping: {
            ice: "solid",
            liquid_water: "liquid",
            water_vapour: "plasma", // not in groups
          },
        }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(invalidGroup.ok).toBe(false);
    if (invalidGroup.ok) return;
    expect(invalidGroup.issues).toContain(
      "SORTING_MAPPING_INVALID: target group plasma is not a valid group",
    );
  });

  it("redacts correctMapping and explanation on student-facing copies (Non-negotiable 8)", () => {
    const original = makeSortingActivity();
    const redacted = redactActivityForStudent(original);
    expect(redacted.config.type).toBe("sorting");
    if (redacted.config.type === "sorting") {
      expect(redacted.config.correctMapping).toEqual({});
      expect(redacted.config.explanation).toBe("");
      expect(redacted.config.serverGraded).toBe(true);
      // Items and groups remain intact for interaction
      expect(redacted.config.groups).toHaveLength(3);
      expect(redacted.config.items).toHaveLength(3);
    }
  });
});

describe("Sorting Activity: Server-Side Grading", () => {
  const dummyStep: OpenStep = {
    seq: 1,
    action: "explore",
    role: "teach",
    activity: makeSortingActivity(),
    assistanceLevel: 0,
    decision: {
      rationale: "test",
      eligibleActions: ["explore"],
      lessonStage: "teaching",
      suspectedMisconceptions: {
        ice: "Thinks ice is liquid when melting",
      },
      idealInteraction: null,
      usedSourceIds: [],
      origin: "generated",
      policyVersion: OPEN_TOPIC_POLICY_VERSION,
    },
    deliveredAt: new Date().toISOString(),
  };

  it("throws OpenResponseError if not all items are placed", () => {
    expect(() =>
      gradeOpenStep(dummyStep, {
        mapping: { ice: "solid" }, // 2 items missing
      }),
    ).toThrow(OpenResponseError);

    expect(() => gradeOpenStep(dummyStep, {})).toThrow(OpenResponseError);
  });

  it("returns targeted reconsidering feedback when items are misplaced", () => {
    const outcome = gradeOpenStep(dummyStep, {
      mapping: {
        ice: "liquid", // misplaced
        liquid_water: "liquid",
        water_vapour: "gas",
      },
    });

    expect(outcome.isCorrect).toBe(false);
    expect(outcome.feedback).toContain("Ice has a fixed shape");
    expect(outcome.feedback).toContain("Reconsider whether it is a solid, liquid, or gas");
    expect(outcome.countedAsEvidence).toBe(false);
  });

  it("returns correct result with full explanation when all items are correctly sorted", () => {
    const outcome = gradeOpenStep(dummyStep, {
      mapping: {
        ice: "solid",
        liquid_water: "liquid",
        water_vapour: "gas",
      },
    });

    expect(outcome.isCorrect).toBe(true);
    expect(outcome.feedback).toContain("All three are water in different states");
    expect(outcome.feedback).toContain("Heating or cooling can change water between these states");
    expect(outcome.countedAsEvidence).toBe(false);
  });
});

describe("Sorting Activity: End-to-End Lesson Journeys with Mock Provider", () => {
  let studentCounter = 0;

  async function createTestLearner() {
    const db = getDb();
    studentCounter += 1;
    const cid = `coh_st_${Date.now()}_${studentCounter}`;
    const sid = `stu_st_${Date.now()}_${studentCounter}`;
    await db
      .insert(cohorts)
      .values({
        id: cid,
        orgId: ORG_ID,
        name: "Sorting Test Cohort",
        grade: 6,
        joinCode: `ST${studentCounter}${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        aiEnabled: true,
      })
      .onConflictDoNothing();
    await db
      .insert(users)
      .values({
        id: sid,
        role: "student",
        orgId: ORG_ID,
        cohortId: cid,
        displayName: "Sorting Learner",
        username: `sort_learner_${Date.now()}_${studentCounter}`,
        pinHash: hashPin("123456"),
        status: "active",
        avatar: { color: "teal", icon: "spark" },
        settings: {},
      })
      .onConflictDoNothing();
    for (const scope of ["core_learning", "ai_free_text"]) {
      await db
        .insert(consentRecords)
        .values({
          id: `con_st_${sid}_${scope}`,
          studentId: sid,
          scope,
          method: "school_paper",
          evidenceRef: "E2E-FIXTURE",
          recordedBy: TEACHER_ID,
          grantedAt: new Date(),
        })
        .onConflictDoNothing();
    }
    return { studentId: sid, cohortId: cid };
  }

  it("runs the Class 6 states of matter sorting loop: retry reconsidering -> correct -> continue", async () => {
    const learner = await createTestLearner();
    const db = getDb();
    const deps = depsFor(new ScriptedGenerator());

    // 1. Create and start lesson on states of matter
    const created = await createOpenLesson(
      learner.studentId,
      { topic: "sorting states of matter", level: 6 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(started.activeActivity?.type).toBe("sorting");
    expect(started.activeActivity?.title).toBe("Sort the States of Water");

    // 2. Misplace ice into liquid to test reconsider feedback
    const missRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      {
        mapping: {
          ice: "liquid",
          liquid_water: "liquid",
          water_vapour: "gas",
        },
        deferMissAction: true,
      },
      db,
      deps,
    );

    expect(missRes.isCorrect).toBe(false);
    expect(missRes.feedback).toContain("Ice has a fixed shape");
    expect(missRes.adaptive?.pendingMissChoice).toBeDefined();

    // 3. Learner chooses "Let me try again"
    const tryAgainRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      { missChoice: "try_again" },
      db,
      deps,
    );
    expect(tryAgainRes.activeActivity?.type).toBe("sorting");

    // 4. Retry with correct placements
    const correctRes = await respondToOpenLesson(
      learner.studentId,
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

    expect(correctRes.isCorrect).toBe(true);
    expect(correctRes.feedback).toContain("All three are water in different states");
    expect(correctRes.feedback).toContain("ice is water as a solid");

    // 5. Progresses to Step 2 (State Changes Check)
    expect(correctRes.activeActivity?.type).toBe("independent_check");
    expect(correctRes.activeActivity?.title).toBe("State Changes Check");

    // 6. Verify refresh preservation
    const reloaded = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(reloaded.activeActivity?.id).toBe(correctRes.activeActivity?.id);
    expect(reloaded.activeActivity?.type).toBe("independent_check");
  });

  it("configures and runs a second sorting activity (Conductors & Insulators) through the same engine", async () => {
    const learner = await createTestLearner();
    const db = getDb();
    const deps = depsFor(new ScriptedGenerator());

    // 1. Create and start lesson on Conductors and Insulators
    const created = await createOpenLesson(
      learner.studentId,
      { topic: "sorting conductors and insulators", level: 6 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(started.activeActivity?.type).toBe("sorting");
    expect(started.activeActivity?.title).toBe("Classify Materials: Conductors vs Insulators");

    const cfg = started.activeActivity?.config as SortingActivityConfig;
    expect(cfg.groups).toHaveLength(2);
    expect(cfg.items).toHaveLength(4);

    // 2. Submit correct sorting: metals to conductors, non-metals to insulators
    const correctRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      {
        mapping: {
          copper_wire: "conductor",
          iron_nail: "conductor",
          rubber_eraser: "insulator",
          plastic_ruler: "insulator",
        },
      },
      db,
      deps,
    );

    expect(correctRes.isCorrect).toBe(true);
    expect(correctRes.feedback).toContain("Metals like copper and iron are electrical conductors");
    expect(correctRes.feedback).toContain("Rubber and plastic are electrical insulators");
  });

  it("configures and runs integer sorting (Positive, Negative, Zero) through the shared component lifecycle", async () => {
    const learner = await createTestLearner();
    const db = getDb();
    const deps = depsFor(new ScriptedGenerator());

    // 1. Create and start lesson on Classifying Integers
    const created = await createOpenLesson(
      learner.studentId,
      { topic: "sorting integers: positive, negative, zero", level: 6 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(started.activeActivity?.type).toBe("sorting");
    expect(started.activeActivity?.title).toBe("Sort Integers: Positive, Negative, or Zero");

    const cfg = started.activeActivity?.config as SortingActivityConfig;
    expect(cfg.groups).toHaveLength(3);
    expect(cfg.groups.map((g) => g.id)).toEqual(["positive", "zero", "negative"]);
    expect(cfg.items).toHaveLength(5);

    // Unresolved key protection: student payload has empty correctMapping and no explanation
    expect(cfg.correctMapping).toEqual({});
    expect(cfg.explanation).toBe("");
    expect(cfg.serverGraded).toBe(true);

    // 2. Submit misplaced attempt: placing 0 into positive integers
    const missRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      {
        mapping: {
          num_pos_7: "positive",
          num_neg_4: "negative",
          num_zero: "positive", // Misplaced! 0 is neither positive nor negative
          num_pos_15: "positive",
          num_neg_9: "negative",
        },
        deferMissAction: true,
      },
      db,
      deps,
    );

    expect(missRes.isCorrect).toBe(false);
    expect(missRes.feedback).toContain("Zero is neither positive nor negative");
    expect(missRes.feedback).toContain("neutral boundary");

    // 3. Reconsider and retry with correct grouping
    const retryRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      { missChoice: "try_again" },
      db,
      deps,
    );
    expect(retryRes.activeActivity?.type).toBe("sorting");

    const correctRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      {
        mapping: {
          num_pos_7: "positive",
          num_neg_4: "negative",
          num_zero: "zero",
          num_pos_15: "positive",
          num_neg_9: "negative",
        },
      },
      db,
      deps,
    );

    expect(correctRes.isCorrect).toBe(true);
    expect(correctRes.feedback).toContain("Integers are partitioned into positive numbers");
    expect(correctRes.feedback).toContain("neutral origin separating positive and negative values");

    // Advances to Step 2: Properties of Zero Check
    expect(correctRes.activeActivity?.type).toBe("independent_check");
    expect(correctRes.activeActivity?.title).toBe("Properties of Zero Check");
  });
});
