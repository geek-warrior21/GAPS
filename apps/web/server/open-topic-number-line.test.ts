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
import type { LessonActivity, NumberLineActivityConfig } from "@gaps/contracts";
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

function makeNumberLineActivity(overrides?: Partial<NumberLineActivityConfig>): LessonActivity {
  return {
    id: "act_test_number_line",
    type: "number_line",
    title: "Start at -3, Move 5 Right",
    instructions: "Move 5 units right from -3, then answer where you land.",
    config: {
      type: "number_line",
      start: -3,
      min: -6,
      max: 6,
      stepSize: 1,
      allowedMovement: "right_only",
      target: 2,
      prompt: "Start at -3 and move 5 units to the right (-3 + 5). Where do you land?",
      question: "What number did you land on?",
      questionType: "number",
      correctAnswer: "2",
      explanation:
        "Starting at -3, moving 3 units right reaches 0, and moving 2 more units right lands on +2.",
      ...overrides,
    },
  };
}

describe("Number Line Activity: Validation and Redaction", () => {
  it("accepts a well-formed number line activity and verifies answerCheck deterministically", () => {
    const raw = {
      action: "independent_check",
      activity: makeNumberLineActivity(),
      answerCheck: { expression: "-3 + 5" },
      rationale: "Interactive number line practice.",
    };
    const result = validateGeneratedStep(raw, baseCtx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.step.verification).toBe("deterministic_answer_key");
    expect(result.step.activity.type).toBe("number_line");
  });

  it("rejects invalid bounds and start values", () => {
    // min >= max
    const invalidRange = validateGeneratedStep(
      {
        action: "independent_check",
        activity: makeNumberLineActivity({ min: 10, max: -10 }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(invalidRange.ok).toBe(false);
    if (invalidRange.ok) return;
    expect(invalidRange.issues).toContain("NUMBER_LINE_RANGE_INVALID: min must be less than max");

    // range too large (> 40)
    const tooLarge = validateGeneratedStep(
      {
        action: "independent_check",
        activity: makeNumberLineActivity({ min: -50, max: 50 }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(tooLarge.ok).toBe(false);
    if (tooLarge.ok) return;
    expect(tooLarge.issues).toContain("NUMBER_LINE_RANGE_TOO_LARGE: max - min must be at most 40");

    // start out of range
    const outOfRange = validateGeneratedStep(
      {
        action: "independent_check",
        activity: makeNumberLineActivity({ start: -10, min: -5, max: 5 }),
        rationale: "test",
      },
      baseCtx,
    );
    expect(outOfRange.ok).toBe(false);
    if (outOfRange.ok) return;
    expect(outOfRange.issues).toContain(
      "NUMBER_LINE_START_OUT_OF_RANGE: start must be between min and max",
    );
  });

  it("redacts correctAnswer and explanation for student delivery before completion (Non-negotiable 8)", () => {
    const activity = makeNumberLineActivity();
    const redacted = redactActivityForStudent(activity);
    expect(redacted.config.type).toBe("number_line");
    if (redacted.config.type === "number_line") {
      expect(redacted.config.correctAnswer).toBe("");
      expect(redacted.config.explanation).toBe("");
      expect(redacted.config.start).toBe(-3);
      expect(redacted.config.min).toBe(-6);
      expect(redacted.config.max).toBe(6);
    }
  });
});

describe("Number Line Activity: Server Grading & Response Evaluation", () => {
  const step: OpenStep = {
    seq: 2,
    action: "independent_check",
    role: "assessment",
    activity: makeNumberLineActivity(),
    assistanceLevel: 0,
    decision: {
      rationale: "Number line check",
      eligibleActions: ["independent_check"],
      lessonStage: "teaching",
      suspectedMisconceptions: { "-8": "Added sizes and kept negative sign" },
      idealInteraction: null,
      usedSourceIds: [],
      origin: "generated",
      policyVersion: OPEN_TOPIC_POLICY_VERSION,
    },
    deliveredAt: new Date().toISOString(),
  };

  it("grades correct numeric responses exactly with integer/rational equality", () => {
    const outcome = gradeOpenStep(step, { answer: "2", position: 2 });
    expect(outcome.isCorrect).toBe(true);
    expect(outcome.submittedAnswer).toBe("2");
    expect(outcome.feedback).toContain("Starting at -3");
    expect(outcome.countedAsEvidence).toBe(false);
  });

  it("detects incorrect response and associates suspected misconception without promoting mastery", () => {
    const outcome = gradeOpenStep(step, { answer: "-8", position: -8 });
    expect(outcome.isCorrect).toBe(false);
    expect(outcome.submittedAnswer).toBe("-8");
    expect(outcome.suspectedMisconception).toBe("Added sizes and kept negative sign");
    expect(outcome.countedAsEvidence).toBe(false);
  });

  it("throws OpenResponseError on empty input", () => {
    expect(() => gradeOpenStep(step, { answer: "" })).toThrow(OpenResponseError);
  });
});

describe("Number Line Activity: Multi-Case Demonstration & Persistence", () => {
  const db = getDb();
  let studentCounter = 0;

  async function createTestLearner() {
    studentCounter += 1;
    const cid = `coh_nl_${Date.now()}_${studentCounter}`;
    const sid = `stu_nl_${Date.now()}_${studentCounter}`;
    await db
      .insert(cohorts)
      .values({
        id: cid,
        orgId: ORG_ID,
        name: "Number Line Test Cohort",
        grade: 7,
        joinCode: `NL${studentCounter}${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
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
        displayName: "Number Line Learner",
        username: `nl_learner_${Date.now()}_${studentCounter}`,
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
          id: `con_nl_${sid}_${scope}`,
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

  it("Demonstrates -3 + 5: moving from -3 to 0 and +2, retry flow, and refresh persistence", async () => {
    const learner = await createTestLearner();
    const deps = depsFor(new ScriptedGenerator());

    // 1. Create and open lesson on -3 + 5
    const created = await createOpenLesson(
      learner.studentId,
      { topic: "Moving right from -3", level: 7 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(started.activeActivity?.type).toBe("intro");

    // 2. Acknowledge Step 1 intro, advance to Step 2
    const step2Res = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    expect(step2Res.activeActivity?.type).toBe("number_line");
    expect(step2Res.activeActivity?.title).toBe("Start at -3, Move 5 Right");

    const nlConfig = step2Res.activeActivity!.config as NumberLineActivityConfig;
    expect(nlConfig.start).toBe(-3);
    expect(nlConfig.allowedMovement).toBe("right_only");
    expect(nlConfig.target).toBe(2);

    // 3. Learner submits an incorrect answer first (-8), with deferMissAction
    const missRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      step2Res.activeActivity!.id,
      { answer: "-8", position: -8, deferMissAction: true },
      db,
      deps,
    );
    expect(missRes.isCorrect).toBe(false);
    expect(missRes.adaptive?.pendingMissChoice).toBeDefined();

    // 4. Refreshing preserves the pending state
    const refreshed = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(refreshed.adaptive?.pendingMissChoice?.activityId).toBe(step2Res.activeActivity!.id);

    // 5. Learner chooses "Let me try again"
    const tryAgainRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      step2Res.activeActivity!.id,
      { missChoice: "try_again" },
      db,
      deps,
    );
    expect(tryAgainRes.activeActivity?.type).toBe("number_line");

    // 6. Learner moves from -3 to 0 and to +2, answers "2"
    const hitRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      step2Res.activeActivity!.id,
      { answer: "2", position: 2, hops: [-3, -2, -1, 0, 1, 2] },
      db,
      deps,
    );
    expect(hitRes.isCorrect).toBe(true);
    expect(hitRes.feedback).toContain("Starting at -3");
    expect(hitRes.feedback).toContain("reaches 0");
  });

  it("Demonstrates configuring a second number-line example (2 - 6 = -4) without topic-specific engine branches", async () => {
    const learner = await createTestLearner();
    const deps = depsFor(new ScriptedGenerator());

    // Start second lesson: 2 - 6 on the number line
    const created = await createOpenLesson(
      learner.studentId,
      { topic: "Subtracting on a number line", level: 7 },
      db,
      deps,
    );
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;

    const started = await startOrResumeOpenLesson(learner.studentId, created.lessonId, db, deps);
    expect(started.activeActivity?.type).toBe("intro");

    // Advance to Step 2
    const step2Res = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      started.activeActivity!.id,
      { acknowledged: true },
      db,
      deps,
    );
    expect(step2Res.activeActivity?.type).toBe("number_line");
    expect(step2Res.activeActivity?.title).toBe("Start at 2, Move 6 Left");

    const nlConfig = step2Res.activeActivity!.config as NumberLineActivityConfig;
    expect(nlConfig.start).toBe(2);
    expect(nlConfig.allowedMovement).toBe("left_only");
    expect(nlConfig.target).toBe(-4);

    // Answer with "-4"
    const hitRes = await respondToOpenLesson(
      learner.studentId,
      created.lessonId,
      step2Res.activeActivity!.id,
      { answer: "-4", position: -4, hops: [2, 1, 0, -1, -2, -3, -4] },
      db,
      deps,
    );
    expect(hitRes.isCorrect).toBe(true);
    expect(hitRes.feedback).toContain(
      "Starting at 2 and moving 6 units left passes 0 after 2 steps and lands on -4",
    );
  });
});
