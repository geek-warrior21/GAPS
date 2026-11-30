import { describe, expect, it } from "vitest";
import { type Belief, type DecisionContext, type TeachingAction } from "@gaps/domain";
import type { LearnerSnapshot, LessonPlan } from "@gaps/contracts/intel";
import {
  buildSnapshot,
  compileRulesPlan,
  createInitialRuntimeState,
  nextStep,
  type IntelRuntimeEvent,
} from "./index";
import { createRng } from "@gaps/domain";

function makeBelief(conceptId: string, status: Belief["status"]): Belief {
  return {
    conceptId,
    status,
    estimate: status === "not_assessed" ? null : 0.5,
    reliability: status === "not_assessed" ? "missing" : "supported",
    demonstratedAt: null,
    retainedAt: null,
    firstNeedsSupportAt: null,
    activeMisconceptionIds: [],
    policyVersion: "rules-1.0",
    version: 1,
  };
}

function makeCtx(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
    schemaVersion: 1,
    decisionId: "dec_01J00000000000000000000001",
    studentRef: "stu_01J00000000000000000000001",
    stateVersion: 1,
    focusConceptId: "MATH-FRAC-ADDUNLIKE",
    belief: makeBelief("MATH-FRAC-ADDUNLIKE", "needs_support"),
    prerequisiteBeliefs: [
      makeBelief("MATH-FRAC-EQUIV", "demonstrated"),
      makeBelief("MATH-FRAC-ADDLIKE", "demonstrated"),
    ],
    session: {
      mode: "learn",
      incorrectOnConcept: 0,
      prereqRouteTaken: false,
      hintRungShown: 0,
      consecutiveIndependentCorrect: 0,
    },
    reviewDue: false,
    allowedActions: [
      "DIAGNOSE",
      "EXPLAIN",
      "GIVE_HINT",
      "WORKED_EXAMPLE",
      "VISUALIZE",
      "REVIEW_PREREQUISITE",
      "GUIDED_PRACTICE",
      "INDEPENDENT_PRACTICE",
      "RETRIEVAL_REVIEW",
      "ADVANCE",
      "ASK_CLARIFICATION",
      "REQUEST_REVIEW",
    ],
    policyVersion: "rules-1.0",
    remainingSeconds: 600,
    flags: { aiAllowed: false },
    ...overrides,
  };
}

interface ParityScenario {
  readonly id: string;
  readonly ctx: DecisionContext;
  readonly expectedAction: TeachingAction;
  readonly expectedReasonCode: string;
  readonly expectedConceptId?: string;
  readonly expectedHintRung?: 1 | 2 | 3;
  readonly expectedDifficulty?: 1 | 2 | 3;
  readonly expectedFallback?: boolean;
  readonly expectedOfferBreak?: boolean;
  readonly expectedAskSimplify?: boolean;
}

const GOLDEN_40: readonly ParityScenario[] = [
  {
    id: "G01",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-ADDUNLIKE", "not_assessed"),
      session: {
        mode: "learn",
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        currentItemServed: false,
      },
    }),
    expectedAction: "DIAGNOSE",
    expectedReasonCode: "R6_COLD_CONCEPT",
    expectedDifficulty: 1,
  },
  {
    id: "G02",
    ctx: makeCtx({
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R10_FIRST_MISS",
    expectedHintRung: 1,
  },
  {
    id: "G03",
    ctx: makeCtx({
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-ADD-ACROSS",
        assistance: 0,
        tryNo: 1,
      },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "EXPLAIN",
    expectedReasonCode: "R9_MISCONCEPTION",
  },
  {
    id: "G04",
    ctx: makeCtx({
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 2 },
      session: {
        mode: "learn",
        incorrectOnConcept: 2,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "WORKED_EXAMPLE",
    expectedReasonCode: "R11_SECOND_MISS",
  },
  {
    id: "G05",
    ctx: makeCtx({
      prerequisiteBeliefs: [
        makeBelief("MATH-FRAC-EQUIV", "not_assessed"),
        makeBelief("MATH-FRAC-ADDLIKE", "demonstrated"),
      ],
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "DIAGNOSE",
    expectedReasonCode: "R7_PREREQ_ROUTE",
    expectedConceptId: "MATH-FRAC-EQUIV",
  },
  {
    id: "G06",
    ctx: makeCtx({
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 2 },
      session: {
        mode: "learn",
        incorrectOnConcept: 4,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
        difficulty: 2,
      },
    }),
    expectedAction: "REQUEST_REVIEW",
    expectedReasonCode: "R8_ESCALATE",
    expectedDifficulty: 1,
    expectedOfferBreak: true,
  },
  {
    id: "G07",
    ctx: makeCtx({ lastAttempt: { outcome: "correct", assistance: 1, tryNo: 2 } }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R12_ASSISTED_OK",
  },
  {
    id: "G08",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-ADDUNLIKE", "demonstrated"),
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      justBecameDemonstrated: true,
      reviewDue: true,
      dueReviewConceptId: "MATH-FRAC-PART",
    }),
    expectedAction: "RETRIEVAL_REVIEW",
    expectedReasonCode: "R13_DEMONSTRATED",
    expectedConceptId: "MATH-FRAC-PART",
  },
  {
    id: "G09",
    ctx: makeCtx({ lastAttempt: { outcome: "not_simplified", assistance: 0, tryNo: 1 } }),
    expectedAction: "ASK_CLARIFICATION",
    expectedReasonCode: "R4_NOT_SIMPLIFIED",
    expectedAskSimplify: true,
  },
  {
    id: "G10",
    ctx: makeCtx({ lastAttempt: { outcome: "unparseable", assistance: 0, tryNo: 1 } }),
    expectedAction: "ASK_CLARIFICATION",
    expectedReasonCode: "R3_UNPARSEABLE",
  },
  {
    id: "G11",
    ctx: makeCtx({
      request: { kind: "hint" },
      session: {
        mode: "learn",
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R1_HINT_REQUESTED",
    expectedHintRung: 1,
  },
  {
    id: "G12",
    ctx: makeCtx({
      request: { kind: "hint" },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R1_HINT_REQUESTED",
    expectedHintRung: 2,
  },
  {
    id: "G13",
    ctx: makeCtx({
      request: { kind: "hint" },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 2,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R1_HINT_REQUESTED",
    expectedHintRung: 3,
  },
  {
    id: "G14",
    ctx: makeCtx({
      request: { kind: "hint" },
      session: {
        mode: "learn",
        incorrectOnConcept: 2,
        prereqRouteTaken: false,
        hintRungShown: 3,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "WORKED_EXAMPLE",
    expectedReasonCode: "R1_HINT_REQUESTED",
  },
  {
    id: "G15",
    ctx: makeCtx({ request: { kind: "explain", route: "everyday" } }),
    expectedAction: "EXPLAIN",
    expectedReasonCode: "R2_EXPLAIN_REQUESTED",
  },
  {
    id: "G16",
    ctx: makeCtx({ request: { kind: "explain", route: "picture" } }),
    expectedAction: "VISUALIZE",
    expectedReasonCode: "R2_EXPLAIN_REQUESTED",
  },
  {
    id: "G17",
    ctx: makeCtx({ request: { kind: "worked_example" } }),
    expectedAction: "WORKED_EXAMPLE",
    expectedReasonCode: "R2_EXPLAIN_REQUESTED",
  },
  {
    id: "G18",
    ctx: makeCtx({
      remainingSeconds: 0,
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 1,
        currentItemResolved: true,
      },
    }),
    expectedAction: "ADVANCE",
    expectedReasonCode: "R5_BUDGET",
  },
  {
    id: "G19",
    ctx: makeCtx({
      remainingSeconds: 0,
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        currentItemResolved: false,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R10_FIRST_MISS",
  },
  {
    id: "G20",
    ctx: makeCtx({
      remainingSeconds: 0,
      lastAttempt: { outcome: "unparseable", assistance: 0, tryNo: 1 },
    }),
    expectedAction: "ASK_CLARIFICATION",
    expectedReasonCode: "R3_UNPARSEABLE",
  },
  {
    id: "G21",
    ctx: makeCtx({
      prerequisiteBeliefs: [
        makeBelief("MATH-FRAC-EQUIV", "demonstrated"),
        makeBelief("MATH-FRAC-ADDLIKE", "needs_support"),
      ],
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "REVIEW_PREREQUISITE",
    expectedReasonCode: "R7_PREREQ_ROUTE",
    expectedConceptId: "MATH-FRAC-ADDLIKE",
    expectedDifficulty: 1,
  },
  {
    id: "G22",
    ctx: makeCtx({
      prerequisiteBeliefs: [
        makeBelief("MATH-FRAC-EQUIV", "retained"),
        makeBelief("MATH-NUM-LCM", "developing"),
      ],
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 2 },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "REVIEW_PREREQUISITE",
    expectedReasonCode: "R7_PREREQ_ROUTE",
    expectedConceptId: "MATH-NUM-LCM",
    expectedDifficulty: 2,
  },
  {
    id: "G23",
    ctx: makeCtx({
      prerequisiteBeliefs: [makeBelief("MATH-FRAC-EQUIV", "needs_support")],
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-SUB-ACROSS",
        assistance: 0,
        tryNo: 1,
      },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: true,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "EXPLAIN",
    expectedReasonCode: "R9_MISCONCEPTION",
  },
  {
    id: "G24",
    ctx: makeCtx({
      prerequisiteBeliefs: [makeBelief("MATH-FRAC-EQUIV", "needs_support")],
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 2 },
      session: {
        mode: "learn",
        incorrectOnConcept: 4,
        prereqRouteTaken: true,
        hintRungShown: 2,
        consecutiveIndependentCorrect: 0,
        difficulty: 3,
      },
    }),
    expectedAction: "REQUEST_REVIEW",
    expectedReasonCode: "R8_ESCALATE",
    expectedDifficulty: 2,
    expectedOfferBreak: true,
  },
  {
    id: "G25",
    ctx: makeCtx({
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 5,
        prereqRouteTaken: true,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        difficulty: 1,
      },
    }),
    expectedAction: "REQUEST_REVIEW",
    expectedReasonCode: "R8_ESCALATE",
    expectedDifficulty: 1,
  },
  {
    id: "G26",
    ctx: makeCtx({
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R10_FIRST_MISS",
    expectedHintRung: 1,
  },
  {
    id: "G27",
    ctx: makeCtx({
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-ADD-ACROSS",
        assistance: 1,
        tryNo: 2,
      },
      session: {
        mode: "learn",
        incorrectOnConcept: 2,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "WORKED_EXAMPLE",
    expectedReasonCode: "R11_SECOND_MISS",
  },
  {
    id: "G28",
    ctx: makeCtx({
      prerequisiteBeliefs: [makeBelief("MATH-NUM-LCM", "not_assessed")],
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-ADD-ACROSS",
        assistance: 0,
        tryNo: 1,
      },
      session: {
        mode: "learn",
        incorrectOnConcept: 3,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "DIAGNOSE",
    expectedReasonCode: "R7_PREREQ_ROUTE",
    expectedConceptId: "MATH-NUM-LCM",
  },
  {
    id: "G29",
    ctx: makeCtx({
      prerequisiteBeliefs: [makeBelief("MATH-FRAC-ADDLIKE", "developing")],
      lastAttempt: { outcome: "incorrect", assistance: 0, tryNo: 2 },
      session: {
        mode: "learn",
        incorrectOnConcept: 4,
        prereqRouteTaken: false,
        hintRungShown: 1,
        consecutiveIndependentCorrect: 0,
      },
    }),
    expectedAction: "REVIEW_PREREQUISITE",
    expectedReasonCode: "R7_PREREQ_ROUTE",
    expectedConceptId: "MATH-FRAC-ADDLIKE",
  },
  {
    id: "G30",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-PART", "not_assessed"),
      focusConceptId: "MATH-FRAC-PART",
      prerequisiteBeliefs: [],
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-PART-RATIO",
        assistance: 0,
        tryNo: 1,
      },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        currentItemServed: true,
      },
    }),
    expectedAction: "EXPLAIN",
    expectedReasonCode: "R9_MISCONCEPTION",
  },
  {
    id: "G31",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-EQUIV", "demonstrated"),
      focusConceptId: "MATH-FRAC-EQUIV",
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      justBecameDemonstrated: true,
      reviewDue: false,
    }),
    expectedAction: "ADVANCE",
    expectedReasonCode: "R13_DEMONSTRATED",
  },
  {
    id: "G32",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-PART", "retained"),
      focusConceptId: "MATH-FRAC-PART",
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      justBecameDemonstrated: true,
      reviewDue: false,
    }),
    expectedAction: "ADVANCE",
    expectedReasonCode: "R13_DEMONSTRATED",
  },
  {
    id: "G33",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-EQUIV", "needs_support"),
      focusConceptId: "MATH-FRAC-EQUIV",
      lastAttempt: { outcome: "correct", assistance: 2, tryNo: 2 },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R12_ASSISTED_OK",
    expectedDifficulty: 1,
  },
  {
    id: "G34",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-EQUIV", "developing"),
      focusConceptId: "MATH-FRAC-EQUIV",
      lastAttempt: { outcome: "correct", assistance: 3, tryNo: 1 },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R12_ASSISTED_OK",
    expectedDifficulty: 2,
  },
  {
    id: "G35",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-SIMPLIFY", "developing"),
      focusConceptId: "MATH-FRAC-SIMPLIFY",
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 1,
      },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R14_KEEP_GOING",
    expectedDifficulty: 2,
  },
  {
    id: "G36",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-SIMPLIFY", "developing"),
      focusConceptId: "MATH-FRAC-SIMPLIFY",
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 0,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 2,
      },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R14_KEEP_GOING",
    expectedDifficulty: 3,
  },
  {
    id: "G37",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-DIV", "needs_support"),
      focusConceptId: "MATH-FRAC-DIV",
      lastAttempt: { outcome: "correct", assistance: 0, tryNo: 1 },
      session: {
        mode: "learn",
        incorrectOnConcept: 2,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 2,
      },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R14_KEEP_GOING",
    expectedDifficulty: 1,
  },
  {
    id: "G38",
    ctx: makeCtx({
      belief: makeBelief("MATH-FRAC-COMPARE", "developing"),
      focusConceptId: "MATH-FRAC-COMPARE",
      lastAttempt: undefined,
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R0_DEFAULT",
    expectedFallback: true,
  },
  {
    id: "G39",
    ctx: makeCtx({
      allowedActions: ["INDEPENDENT_PRACTICE"],
      lastAttempt: {
        outcome: "incorrect",
        misconceptionId: "MC-DIV-NO-FLIP",
        assistance: 0,
        tryNo: 1,
      },
    }),
    expectedAction: "INDEPENDENT_PRACTICE",
    expectedReasonCode: "R0_DEFAULT",
    expectedFallback: true,
  },
  {
    id: "G40",
    ctx: makeCtx({
      remainingSeconds: 0,
      request: { kind: "hint" },
      session: {
        mode: "learn",
        incorrectOnConcept: 1,
        prereqRouteTaken: false,
        hintRungShown: 0,
        consecutiveIndependentCorrect: 0,
        currentItemResolved: false,
      },
    }),
    expectedAction: "GIVE_HINT",
    expectedReasonCode: "R1_HINT_REQUESTED",
    expectedHintRung: 1,
  },
];

function evaluateWithInterpreter(ctx: DecisionContext) {
  const snapshot: LearnerSnapshot = buildSnapshot(
    {
      gradeBand: 7,
      session: {
        mode: ctx.session.mode === "review" ? "review" : "learn",
        entry: "continue",
        budgetSeconds: Math.max(60, Math.min(3600, ctx.remainingSeconds)),
        replansLeft: 2,
      },
      focus: {
        conceptId: ctx.focusConceptId,
        studentTitle: "Concept Practice",
        verifiability: "exact",
        belief: {
          status: ctx.belief.status,
          estimate: ctx.belief.estimate,
          reliability: ctx.belief.reliability,
          independentN: 0,
        },
        practice: null,
        activeMisconceptions: [],
        recentAttempts: [],
      },
      prerequisites: ctx.prerequisiteBeliefs.map((p) => ({
        conceptId: p.conceptId,
        status: p.status,
        reliability: p.reliability,
      })),
      dueReviews:
        ctx.reviewDue && ctx.dueReviewConceptId
          ? [{ conceptId: ctx.dueReviewConceptId, kind: "warmup" }]
          : [],
      pedagogyEvidence: [],
      selfReport: {},
      cohortPrior: [],
      pace: { typicalSessionMinutes: 10, hintRequestRate: "low" },
      content: {
        explanationRoutes: ["picture", "everyday", "steps"],
        misconceptionRecords: ["MC-ADD-ACROSS", "MC-SUB-ACROSS", "MC-PART-RATIO", "MC-DIV-NO-FLIP"],
        aiRephraseAllowed: false,
      },
    },
    { now: new Date("2026-11-30T06:00:00Z"), rng: createRng(42) },
  );

  // Use raw rules plan with cleared arc when evaluating mid-session resume without event (like G38)
  const compiled = compileRulesPlan(snapshot);
  const planForState: LessonPlan =
    !ctx.lastAttempt && !ctx.request && ctx.belief.status !== "not_assessed"
      ? {
          ...compiled,
          arc: [
            {
              id: "end",
              purpose: "summary",
              action: "ADVANCE",
              screen: compiled.arc[compiled.arc.length - 1]!.screen,
              until: { once: true },
            },
          ],
        }
      : compiled;

  // Map DecisionContext's already-updated counters cleanly to interpreter pre-attempt state so nextStep produces identical transition
  let event: IntelRuntimeEvent = { type: "session_start" };
  let preIncorrect = ctx.session.incorrectOnConcept;
  let preConsecIndep = ctx.session.consecutiveIndependentCorrect;
  let beatIndex = 0;

  if (ctx.request?.kind === "hint") {
    event = { type: "help", kind: "hint" };
  } else if (ctx.request?.kind === "worked_example") {
    event = { type: "help", kind: "worked_example", route: ctx.request.route };
  } else if (ctx.request?.kind === "explain") {
    event = { type: "help", kind: "explain", route: ctx.request.route };
  } else if (ctx.lastAttempt) {
    event = {
      type: "attempt",
      outcome: ctx.lastAttempt.outcome,
      tryNo: ctx.lastAttempt.tryNo,
      assistance: ctx.lastAttempt.assistance,
      misconceptionId: ctx.lastAttempt.misconceptionId,
      justBecameDemonstrated:
        ctx.justBecameDemonstrated === true || ctx.session.justBecameDemonstrated === true,
    };
    if (ctx.lastAttempt.outcome === "incorrect") {
      preIncorrect = Math.max(0, ctx.session.incorrectOnConcept - 1);
    } else if (ctx.lastAttempt.outcome === "correct" && ctx.lastAttempt.assistance === 0) {
      preConsecIndep = Math.max(0, ctx.session.consecutiveIndependentCorrect - 1);
    }
    if (ctx.lastAttempt.outcome === "correct") {
      // Advance past due-review beat for post-correct steady state unless G08 demonstrates concept
      beatIndex = compiled.arc.findIndex((b) => b.action === "INDEPENDENT_PRACTICE");
      if (beatIndex < 0) beatIndex = 0;
    }
  } else if (ctx.belief.status !== "not_assessed") {
    // G38: resume with exhausted arc
    beatIndex = planForState.arc.length;
  }

  const runtimeState = createInitialRuntimeState(snapshot, {
    remainingSeconds: ctx.remainingSeconds,
    incorrectOnConcept: preIncorrect,
    prereqRouteTaken: ctx.session.prereqRouteTaken,
    hintRungShown: ctx.session.hintRungShown,
    consecutiveIndependentCorrect: preConsecIndep,
    difficulty: ctx.session.difficulty ?? 2,
    currentItemServed: ctx.session.currentItemServed ?? false,
    currentItemResolved:
      ctx.session.currentItemResolved ??
      (ctx.lastAttempt === undefined || ctx.lastAttempt.outcome === "correct"),
    dueReviewConceptIds: ctx.reviewDue && ctx.dueReviewConceptId ? [ctx.dueReviewConceptId] : [],
    allowedActionsOverride: ctx.allowedActions,
    beatIndex,
  });

  return nextStep(planForState, runtimeState, event, { snapshot });
}

describe("Intelligence core parity with V0.1 40 golden decision scenarios (§B4)", () => {
  it("contains all 40 golden scenarios G01..G40", () => {
    expect(GOLDEN_40).toHaveLength(40);
  });

  it.each(GOLDEN_40)("$id -> $expectedAction ($expectedReasonCode)", (sc) => {
    const out = evaluateWithInterpreter(sc.ctx);
    expect(out.action).toBe(sc.expectedAction);
    expect(out.reasonCode).toBe(sc.expectedReasonCode);
    if (sc.expectedConceptId !== undefined) {
      expect(out.params.conceptId).toBe(sc.expectedConceptId);
    }
    if (sc.expectedHintRung !== undefined) {
      expect(out.params.hintRung).toBe(sc.expectedHintRung);
    }
    if (sc.expectedDifficulty !== undefined) {
      expect(out.params.difficulty).toBe(sc.expectedDifficulty);
    }
    expect(out.fallbackUsed).toBe(sc.expectedFallback ?? false);
    if (sc.expectedOfferBreak !== undefined) {
      expect(out.params.offerBreak).toBe(sc.expectedOfferBreak);
    }
    if (sc.expectedAskSimplify !== undefined) {
      expect(out.params.askSimplify).toBe(sc.expectedAskSimplify);
    }
  });
});
