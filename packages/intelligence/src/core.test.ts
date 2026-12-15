import type { ItemV2 } from "@gaps/contracts";
import type { LessonPlan } from "@gaps/contracts/intel";
import { describe, expect, it } from "vitest";
import { createRng } from "@gaps/domain";
import { buildSnapshot, bucketAgo, bucketSeconds, bandEstimate } from "./snapshot";
import { compileRulesPlan } from "./rules-compiler";
import { computeAttemptAssistance } from "./assistance";
import { canResolveRefNow, componentAcceptsRef, parseRef } from "./refs";
import {
  mapActionToMoveFamily,
  projectPedagogyStats,
  type PedagogyTraceItem,
} from "./pedagogy-stats";
import {
  createInitialPracticeState,
  reducePracticeStatus,
  replayPracticeStatus,
  type PracticeAttempt,
} from "./practice-reducer";
import { validateFrameText, validatePlan } from "./validate";
import {
  chooseLeadRouteR4,
  evaluateR1FastLane,
  evaluateR2PrereqLoop,
  evaluateR3FadeSpeed,
  evaluateR5Misconception,
  extractRouteUsesFromTrace,
  planR6Review,
  selectTwinItem,
} from "./method/referee";
import { validatePlanInsideMethodV1 } from "./method/validator";

describe("snapshot & PII canary (§B4, §A7)", () => {
  it("strips all PII, names, classes, phone numbers, free-text answers, and internal IDs (canary test)", () => {
    const canaryInput = {
      name: "Zyxwvut Qwerty",
      displayName: "Zyxwvut Qwerty",
      username: "zyxwvut_q",
      cohort: "Canary 7Z",
      cohortName: "Canary 7Z",
      cohortId: "coh_01J00000000000000000000001",
      studentId: "stu_01J00000000000000000000001",
      userId: "usr_01J00000000000000000000001",
      email: "zyxwvut@example.com",
      phone: "9876543210",
      teacherNotes: "Note about Zyxwvut Qwerty",
      freeText: "my phone 9876543210",
      gradeBand: "9",
      locale: "en-IN",
      readingLevel: "simpler" as const,
      interests: ["cricket", "music", "badminton", "cooking"],
      reducedMotion: false,
      screenReader: false,
      session: {
        mode: "learn" as const,
        entry: "continue" as const,
        budgetSeconds: 900,
        replansLeft: 2,
      },
      focus: {
        conceptId: "GEN-TOPIC-1",
        studentTitle: "Key ideas in electricity",
        verifiability: "keyed" as const,
        belief: {
          status: "developing" as const,
          estimate: 0.55,
          reliability: "supported" as const,
          independentN: 3,
        },
        practice: "practising" as const,
        activeMisconceptions: [],
        recentAttempts: [
          {
            at: "2026-11-30T01:00:00.000Z",
            outcome: "incorrect" as const,
            assistance: 0 as const,
            templateId: "GEN-TOPIC-1/item-1",
            latencyMs: 25_000,
            parsedValue: "my phone 9876543210",
          },
          {
            at: "2026-11-29T10:00:00.000Z",
            outcome: "correct" as const,
            assistance: 1 as const,
            templateId: "GEN-TOPIC-1/item-2",
            latencyMs: 45_000,
          },
        ],
      },
      prerequisites: [],
      dueReviews: [],
      pedagogyEvidence: [],
      selfReport: { picture: 2, example: 1 },
      cohortPrior: [],
      pace: {
        typicalSessionMinutes: 10,
        hintRequestRate: "medium" as const,
        medianAttemptLatencyMs: 75_000,
      },
      content: {
        packSummary: {
          countsByDifficulty: { "1": 4, "2": 4, "3": 4 },
          countsByKind: { choice: 8, order: 4 },
          visualTypes: ["flow" as const],
        },
        explanationRoutes: ["picture" as const, "everyday" as const, "steps" as const],
        misconceptionRecords: ["GMC-1"],
        aiRephraseAllowed: false,
      },
    };

    const snapshot = buildSnapshot(canaryInput, {
      now: new Date("2026-11-30T01:30:00.000Z"),
      rng: createRng(7),
    });

    const json = JSON.stringify(snapshot);
    expect(json).not.toContain("Zyxwvut");
    expect(json).not.toContain("Qwerty");
    expect(json).not.toContain("Canary 7Z");
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("my phone");
    expect(json).not.toContain("example.com");
    expect(json).not.toMatch(/(usr|stu|coh|ses|att|evt|dec)_/);
    expect(snapshot.interests).toHaveLength(3);
    expect(snapshot.gradeBand).toBe(9);
  });

  it("buckets time, latency, and belief estimates accurately", () => {
    const now = "2026-11-30T06:00:00Z";
    expect(bucketAgo("2026-11-30T01:00:00Z", now)).toBe("today");
    expect(bucketAgo("2026-11-29T05:00:00Z", now)).toBe("1d");
    expect(bucketAgo("2026-11-26T05:00:00Z", now)).toBe("2-6d");
    expect(bucketAgo("2026-11-15T05:00:00Z", now)).toBe("1-4w");
    expect(bucketAgo("2026-10-01T05:00:00Z", now)).toBe("older");

    expect(bucketSeconds(12_000)).toBe("<30");
    expect(bucketSeconds(45_000)).toBe("30-60");
    expect(bucketSeconds(61_000)).toBe("60+");

    expect(bandEstimate(null)).toBeNull();
    expect(bandEstimate(0.25)).toBe("low");
    expect(bandEstimate(0.55)).toBe("mid");
    expect(bandEstimate(0.85)).toBe("high");
  });
});

describe("rules-compiler, refs, assistance (I18), text guards, pedagogy stats & practice reducer", () => {
  it("compiles valid LessonPlans across learn, review, explore modes and varied budgets", () => {
    const now = "2026-11-30T06:00:00Z";
    for (const mode of ["learn", "review", "explore"] as const) {
      for (const budgetSeconds of [120, 300, 900]) {
        const snap = buildSnapshot(
          {
            gradeBand: mode === "explore" ? "other" : 7,
            session: { mode, entry: "continue", budgetSeconds, replansLeft: 2 },
            focus: {
              conceptId: "GEN-CONCEPT-1",
              studentTitle: "Exploring key ideas",
              verifiability: "keyed",
              belief:
                mode === "explore"
                  ? null
                  : {
                      status: "not_assessed",
                      estimate: null,
                      reliability: "missing",
                      independentN: 0,
                    },
              practice: mode === "explore" ? "explored" : null,
              activeMisconceptions: [],
              recentAttempts: [],
            },
            prerequisites: [],
            dueReviews: mode === "review" ? [{ conceptId: "GEN-PRIOR-1", kind: "warmup" }] : [],
            pedagogyEvidence: [],
            selfReport: {},
            cohortPrior: [],
            pace: { typicalSessionMinutes: 10, hintRequestRate: "low" },
            content: {
              templates: [{ id: "T1", difficulty: [1], input: "choice", tier: "T1", visual: null }],
              explanationRoutes: ["picture", "everyday", "steps"],
              misconceptionRecords: [],
              aiRephraseAllowed: false,
            },
          },
          { now, rng: createRng(1) },
        );
        const compiled = compileRulesPlan(snap);
        const res = validatePlan(compiled, { snapshot: snap });
        expect(res.errors).toEqual([]);
        expect(res.ok).toBe(true);
      }
    }
  });

  it("enforces I18 assistance computation strictly from rendered components", () => {
    expect(
      computeAttemptAssistance([
        { c: "item.card", role: "item" },
        { c: "visual.number_line", role: "visual", isPromptVisual: true },
      ]),
    ).toEqual({ level: 0, independent: true, source: [] });

    expect(
      computeAttemptAssistance([
        { c: "item.card", role: "item" },
        { c: "visual.fraction_bar", role: "visual", isPromptVisual: false },
      ]).level,
    ).toBe(1);

    expect(
      computeAttemptAssistance([{ c: "hint.card", role: "scaffold", hintRung: 2 }]).level,
    ).toBe(2);

    expect(computeAttemptAssistance([{ c: "explain.card", role: "teach" }]).level).toBe(2);

    expect(
      computeAttemptAssistance([{ c: "worked_example.stepper", role: "scaffold" }]).level,
    ).toBe(3);
  });

  it("parses and checks symbolic refs against component allowances and snapshot availability", () => {
    expect(parseRef("$misconception.GMC-1")).toEqual({
      raw: "$misconception.GMC-1",
      pattern: "$misconception.<id>",
      id: "GMC-1",
    });
    expect(parseRef("$unknown")).toBeNull();
    expect(componentAcceptsRef("hint.card", "$hint.next")).toBe(true);
    expect(componentAcceptsRef("hint.card", "$item")).toBe(false);

    const snap = buildSnapshot(
      {
        gradeBand: "college",
        session: { mode: "explore", entry: "explore", budgetSeconds: 600, replansLeft: 1 },
        focus: {
          conceptId: "GEN-LIGHT-1",
          studentTitle: "Light reflection",
          verifiability: "keyed",
          belief: null,
          practice: "unexplored",
          activeMisconceptions: [],
          recentAttempts: [],
        },
        prerequisites: [],
        dueReviews: [],
        pedagogyEvidence: [],
        selfReport: {},
        cohortPrior: [],
        pace: { typicalSessionMinutes: 10, hintRequestRate: "low" },
        content: {
          explanationRoutes: ["everyday"],
          misconceptionRecords: [{ id: "GMC-1", title: "Misconception 1" }],
          aiRephraseAllowed: false,
        },
      },
      { now: "2026-11-30T06:00:00Z", rng: createRng(9) },
    );

    expect(canResolveRefNow("$explanation.everyday", undefined, { snapshot: snap })).toBe(true);
    expect(canResolveRefNow("$explanation.steps", undefined, { snapshot: snap })).toBe(false);
    expect(
      canResolveRefNow(
        "$explanation.requested",
        undefined,
        { snapshot: snap },
        { inHelpExplain: true },
      ),
    ).toBe(true);
    expect(canResolveRefNow("$misconception.GMC-1", undefined, { snapshot: snap })).toBe(true);
    expect(canResolveRefNow("$reviewItem", undefined, { snapshot: snap })).toBe(false);
    expect(
      canResolveRefNow("$media.diagram-1", undefined, {
        snapshot: snap,
        availableMediaIds: new Set(["diagram-1"]),
      }),
    ).toBe(true);
  });

  it("rejects markup, styles and code in plan-written text with V13 (I12)", () => {
    for (const text of [
      "Let us <b>look closely</b> today",
      "Read this <script>run()</script>",
      "Try ```code``` here",
      'A calm <span style="color: red">start</span>',
      "Open javascript:go now",
      "Hello {{name}} let us begin",
    ]) {
      expect(
        validateFrameText(text, { path: "t", maxWords: 20 }).map((e) => e.code),
        text,
      ).toContain("V13");
    }
    expect(validateFrameText("A calm start for today", { path: "t", maxWords: 20 })).toEqual([]);
  });

  it("validates frame text word limits, math notation, answer key leak, safety, and trait labels", () => {
    expect(validateFrameText("Let us explore step by step.", { path: "t", maxWords: 10 })).toEqual(
      [],
    );
    expect(
      validateFrameText("Your score on 3 questions is 4/5 + 1", { path: "t", maxWords: 20 }).map(
        (e) => e.code,
      ),
    ).toContain("V11");
    expect(
      validateFrameText("The answer is 12 here", {
        path: "t",
        maxWords: 10,
        forbiddenAnswerKeys: ["12"],
      }).map((e) => e.code),
    ).toContain("V12");
    expect(
      validateFrameText("Hurry up, that was easy and fast!", { path: "t", maxWords: 20 }).map(
        (e) => e.code,
      ),
    ).toContain("V13");
    expect(
      validateFrameText("This gifted student looks anxious.", { path: "t", maxWords: 20 }).map(
        (e) => e.code,
      ),
    ).toContain("V14");
  });

  it("projects 30-day pedagogy stats and reduces E2 practice status without mastery pollution", () => {
    const now = "2026-11-30T06:00:00Z";
    const events: PedagogyTraceItem[] = [
      {
        kind: "move",
        at: "2026-11-29T06:00:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        moveFamily: "EXPLAIN_PICTURE",
      },
      {
        kind: "attempt",
        at: "2026-11-29T06:01:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        outcome: "incorrect",
        assistance: 1,
        evidenceGrade: "E1",
      },
      {
        kind: "attempt",
        at: "2026-11-29T06:02:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E1",
      },
      {
        kind: "reflect",
        at: "2026-11-29T06:03:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        helpedMostChoice: "picture",
      },
      // Boss mode must be excluded
      {
        kind: "move",
        at: "2026-11-29T07:00:00Z",
        sessionId: "s2",
        unitId: "u1",
        conceptId: "c1",
        mode: "boss",
        moveFamily: "HINT_TEXT",
      },
      {
        kind: "attempt",
        at: "2026-11-29T07:01:00Z",
        sessionId: "s2",
        unitId: "u1",
        conceptId: "c1",
        mode: "boss",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E1",
      },
    ];
    const proj = projectPedagogyStats(events, now, 30);
    expect(proj.stats).toEqual([
      { unitId: "u1", move: "EXPLAIN_PICTURE", tried: 1, followedByIndependentCorrect: 1 },
    ]);
    expect(proj.selfReport.picture).toBe(1);
    expect(mapActionToMoveFamily("EXPLAIN", { route: "picture" })).toBe("EXPLAIN_PICTURE");
    expect(mapActionToMoveFamily("WORKED_EXAMPLE", { hasVisual: true })).toBe(
      "WORKED_EXAMPLE_VISUAL",
    );

    const attempts: PracticeAttempt[] = [
      {
        attemptId: "a0",
        conceptId: "c1",
        itemInstanceId: "i0",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E1",
        at: "2026-11-30T01:00:00Z",
      },
      {
        attemptId: "a1",
        conceptId: "c1",
        itemInstanceId: "i1",
        outcome: "incorrect",
        assistance: 0,
        evidenceGrade: "E2",
        at: "2026-11-30T01:01:00Z",
      },
      {
        attemptId: "a2",
        conceptId: "c1",
        itemInstanceId: "i2",
        outcome: "correct",
        assistance: 1,
        evidenceGrade: "E2",
        at: "2026-11-30T01:02:00Z",
      },
      {
        attemptId: "a3",
        conceptId: "c1",
        itemInstanceId: "i3",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E2",
        at: "2026-11-30T01:03:00Z",
      },
      {
        attemptId: "a4",
        conceptId: "c1",
        itemInstanceId: "i4",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E2",
        at: "2026-11-30T01:04:00Z",
      },
      {
        attemptId: "a5",
        conceptId: "c1",
        itemInstanceId: "i5",
        outcome: "correct",
        assistance: 0,
        evidenceGrade: "E2",
        at: "2026-11-30T01:05:00Z",
      },
    ];
    // E1 attempt does not affect E2 practice status
    expect(reducePracticeStatus(createInitialPracticeState("c1"), attempts[0]!).status).toBe(
      "unexplored",
    );
    // Only missed E2 -> explored
    expect(replayPracticeStatus("c1", [attempts[1]!]).status).toBe("explored");
    // 1 independent E2 correct -> practising
    expect(replayPracticeStatus("c1", [attempts[1]!, attempts[3]!]).status).toBe("practising");
    // 3 distinct independent E2 correct in last 4, last 2 correct -> confident
    expect(replayPracticeStatus("c1", attempts).status).toBe("confident");
  });

  it("covers all move family mappings, 5-item horizon, and 30-day pedagogy cutoff", () => {
    expect(mapActionToMoveFamily("PREVIEW")).toBe("PREVIEW_HOOK");
    expect(mapActionToMoveFamily("REFLECT")).toBe("REFLECT");
    expect(mapActionToMoveFamily("REVIEW_PREREQUISITE")).toBe("PREREQ_LOOP");
    expect(mapActionToMoveFamily("VISUALIZE")).toBe("VISUALIZE");
    expect(mapActionToMoveFamily("WORKED_EXAMPLE", { hasVisual: false })).toBe("WORKED_EXAMPLE");
    expect(mapActionToMoveFamily("GIVE_HINT", { hasVisual: true })).toBe("HINT_VISUAL");
    expect(mapActionToMoveFamily("GIVE_HINT", { hasVisual: false })).toBe("HINT_TEXT");
    expect(mapActionToMoveFamily("EXPLAIN", { isAiRephrase: true })).toBe("EXPLAIN_REPHRASE_AI");
    expect(mapActionToMoveFamily("EXPLAIN", { route: "refutation" })).toBe("EXPLAIN_REFUTATION");
    expect(mapActionToMoveFamily("EXPLAIN", { route: "steps" })).toBe("EXPLAIN_STEPS");
    expect(mapActionToMoveFamily("EXPLAIN", { route: "everyday" })).toBe("EXPLAIN_EVERYDAY");
    expect(mapActionToMoveFamily("ADVANCE")).toBeNull();

    // More than 5 checked attempts after a move must not credit the move
    const now = "2026-11-30T06:00:00Z";
    const oldOrFarEvents: PedagogyTraceItem[] = [
      {
        kind: "move",
        at: "2026-10-01T06:00:00Z",
        sessionId: "s0",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        moveFamily: "HINT_TEXT",
      },
      {
        kind: "attempt",
        at: "2026-10-01T06:01:00Z",
        sessionId: "s0",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        outcome: "correct",
        assistance: 0,
      },
      {
        kind: "move",
        at: "2026-11-29T06:00:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        moveFamily: "EXPLAIN_STEPS",
      },
      ...[1, 2, 3, 4, 5].map((n) => ({
        kind: "attempt" as const,
        at: `2026-11-29T06:0${n}:00Z`,
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn" as const,
        outcome: "incorrect" as const,
        assistance: 1 as const,
      })),
      {
        kind: "attempt",
        at: "2026-11-29T06:06:00Z",
        sessionId: "s1",
        unitId: "u1",
        conceptId: "c1",
        mode: "learn",
        outcome: "correct",
        assistance: 0,
      },
    ];
    expect(projectPedagogyStats(oldOrFarEvents, now, 30).stats).toEqual([]);
  });
});

describe("Show–Guide–Solo (method-1.0) referee rules R1–R6 and twin serving", () => {
  it("table test covering R1–R6, mid-concept route lock, and never-same-item-twice twin serving", () => {
    // R1: fast lane
    expect(
      evaluateR1FastLane({
        phase: "PREVIEW",
        role: "probe",
        outcome: "correct",
        assistanceLevel: 0,
      }),
    ).toEqual({ jumpToPhase: "SOLO", ruleFired: "R1_FAST_LANE" });
    expect(
      evaluateR1FastLane({
        phase: "PREVIEW",
        role: "probe",
        outcome: "correct",
        assistanceLevel: 1,
      }),
    ).toEqual({ jumpToPhase: null, ruleFired: null });

    // R2: prerequisite loop
    expect(
      evaluateR2PrereqLoop({
        phase: "PREVIEW",
        isPrereqCheck: true,
        prereqConceptId: "pre_1",
        outcome: "not_yet",
      }),
    ).toEqual({
      insertPrereqLoop: true,
      prereqConceptId: "pre_1",
      itemCount: 3,
      ruleFired: "R2_PREREQ_LOOP",
    });

    // R3: early exit on 2 unassisted streak; spare model on 2 rung-2+ items (capped at 1)
    expect(
      evaluateR3FadeSpeed({
        phase: "GUIDE",
        guideUnassistedStreak: 2,
        guideRung2PlusCount: 0,
        extraModelsUsed: 0,
      }),
    ).toEqual({ action: "early_exit_to_solo", ruleFired: "R3_EARLY_EXIT" });
    expect(
      evaluateR3FadeSpeed({
        phase: "GUIDE",
        guideUnassistedStreak: 0,
        guideRung2PlusCount: 2,
        extraModelsUsed: 0,
      }),
    ).toEqual({ action: "serve_spare_model", ruleFired: "R3_SPARE_MODEL" });
    expect(
      evaluateR3FadeSpeed({
        phase: "GUIDE",
        guideUnassistedStreak: 0,
        guideRung2PlusCount: 2,
        extraModelsUsed: 1,
      }),
    ).toEqual({ action: "continue", ruleFired: null });

    // R4: route selection, §A14 trace extraction, cohort default, switch to untried, and NEVER mid-concept
    const extracted = extractRouteUsesFromTrace(
      [
        {
          kind: "show_route",
          sessionId: "s1",
          conceptId: "c1",
          knowledgeType: "procedure",
          route: "steps",
        },
        {
          kind: "attempt",
          sessionId: "s1",
          conceptId: "c1",
          knowledgeType: "procedure",
          outcome: "not_yet",
          assistanceLevel: 0,
          evidenceGrade: "E1",
        },
      ],
      "procedure",
    );
    expect(extracted).toEqual([{ route: "steps", succeeded: false }]);

    const poorSteps = [
      { route: "steps" as const, succeeded: false },
      { route: "steps" as const, succeeded: false },
      { route: "steps" as const, succeeded: false },
    ];
    // At concept start -> switches from steps to untried picture (order: picture -> steps -> everyday)
    const r4Switch = chooseLeadRouteR4({
      knowledgeType: "procedure",
      learnerHistory: poorSteps,
      currentRoute: "steps",
      midConcept: false,
    });
    expect(r4Switch.route).toBe("picture");
    expect(r4Switch.switched).toBe(true);
    expect(r4Switch.ruleFired).toBe("R4_ROUTE_SWITCH");

    // Mid-concept -> NEVER switches even with poor score
    const r4Mid = chooseLeadRouteR4({
      knowledgeType: "procedure",
      learnerHistory: poorSteps,
      currentRoute: "steps",
      midConcept: true,
    });
    expect(r4Mid.route).toBe("steps");
    expect(r4Mid.switched).toBe(false);

    // Cohort >= 50 uses -> starts from cohort best
    const r4Cohort = chooseLeadRouteR4({
      knowledgeType: "procedure",
      learnerHistory: [],
      cohortTotals: {
        picture: { uses: 30, successes: 27 },
        steps: { uses: 25, successes: 10 },
      },
    });
    expect(r4Cohort.route).toBe("picture");
    expect(r4Cohort.ruleFired).toBe("R4_COHORT_DEFAULT");

    // R5: first misconception -> refute + twin; second same misconception -> picture + transfer
    expect(evaluateR5Misconception("mc_sign", {})).toEqual({
      action: "refute_and_twin",
      ruleFired: "R5_REFUTE_TWIN",
    });
    expect(evaluateR5Misconception("mc_sign", { mc_sign: 1 })).toEqual({
      action: "picture_and_transfer",
      ruleFired: "R5_PICTURE_TRANSFER",
    });

    // R6: mixed spaced review across concepts
    expect(planR6Review("c_curr", ["c_prev_1", "c_prev_2"])).toEqual({
      conceptIds: ["c_curr", "c_prev_1", "c_prev_2"],
      ruleFired: "R6_SPACED_REVIEW",
    });

    // Twin serving: same variantGroup first, fallback to same role+difficulty, NEVER same item twice
    const mkItem = (
      id: string,
      role: "solo",
      difficulty: 1 | 2,
      variantGroup?: string,
    ): ItemV2 => ({
      id,
      kind: "choice",
      role,
      difficulty,
      prompt: "p",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ],
      key: "a",
      distractorMap: { b: "mc_1", c: "careless" },
      hints: ["h1", "h2", "h3"],
      ...(variantGroup ? { variantGroup } : {}),
    });

    const pool = [
      mkItem("i1", "solo", 1, "vg1"),
      mkItem("i2", "solo", 1, "vg1"),
      mkItem("i3", "solo", 1, "vg2"),
    ];
    const seen = new Set<string>(["i1"]);
    const firstTwin = selectTwinItem(pool, pool[0]!, seen);
    expect(firstTwin?.id).toBe("i2");
    seen.add("i2");
    // No twin left in vg1 -> falls back to same role+difficulty (i3), never repeats i1 or i2
    const secondTwin = selectTwinItem(pool, pool[0]!, seen);
    expect(secondTwin?.id).toBe("i3");
    seen.add("i3");
    expect(selectTwinItem(pool, pool[0]!, seen)).toBeNull();
  });

  it("planner validator accepts a full method-1.0 plan and rejects skipped or reordered phases on v2 concepts", () => {
    const basePlan: LessonPlan = {
      schema: "gaps.plan/1",
      scope: { conceptId: "quad.factorise", mode: "learn" },
      intent: "Rules baseline sequence.",
      studentGoal: "Practise factorising quadratics",
      voice: { mood: "calm", theme: null, readingLevel: "standard", feedback: "brief" },
      itemPolicy: {
        difficultyStart: 1,
        stepUpAfter: 2,
        stepDownAfterMisses: 2,
        preferTemplates: [],
      },
      pacing: { reflectEveryItems: 5, maxExplanations: 2, breakAfterMisses: 4 },
      arc: [
        {
          id: "r_indep",
          purpose: "independent",
          action: "INDEPENDENT_PRACTICE",
          screen: { components: [{ c: "item.card", ref: "$item" }] },
          until: { items: 3 },
        },
        {
          id: "r_summary",
          purpose: "summary",
          action: "ADVANCE",
          screen: { components: [{ c: "summary.card", ref: "$summary" }] },
          until: { once: true },
        },
      ],
      moves: {},
      presentation: {},
    };
    // v1 concept: rules-1.0 arc is accepted unchanged
    expect(validatePlanInsideMethodV1(basePlan, false).ok).toBe(true);
    // v2 concept: missing PREVIEW/SHOW/GUIDE/REFLECT is rejected
    const skipped = validatePlanInsideMethodV1(basePlan, true);
    expect(skipped.ok).toBe(false);
    expect(skipped.violations.some((v) => v.code === "V_METHOD_SKIPPED_PHASE")).toBe(true);

    // Valid 6-phase plan passes; reordered plan fails
    const fullV2Plan: LessonPlan = {
      ...basePlan,
      arc: [
        {
          id: "p1",
          purpose: "hook",
          action: "PREVIEW",
          screen: { components: [{ c: "goal.banner" }] },
          until: { once: true },
        },
        {
          id: "p2",
          purpose: "teach",
          action: "EXPLAIN",
          params: { route: "picture" },
          screen: { components: [{ c: "explain.card" }] },
          until: { once: true },
        },
        {
          id: "p3",
          purpose: "guided",
          action: "GUIDED_PRACTICE",
          screen: { components: [{ c: "item.card" }] },
          until: { items: 2 },
        },
        {
          id: "p4",
          purpose: "independent",
          action: "INDEPENDENT_PRACTICE",
          screen: { components: [{ c: "item.card" }] },
          until: { items: 4 },
        },
        {
          id: "p5",
          purpose: "reflect",
          action: "REFLECT",
          screen: { components: [{ c: "reflect.helped_most" }] },
          until: { once: true },
        },
        {
          id: "p6",
          purpose: "summary",
          action: "ADVANCE",
          screen: { components: [{ c: "summary.card" }] },
          until: { once: true },
        },
      ],
    };
    expect(validatePlanInsideMethodV1(fullV2Plan, true).ok).toBe(true);

    const reordered: LessonPlan = {
      ...fullV2Plan,
      arc: [
        fullV2Plan.arc[0]!,
        fullV2Plan.arc[3]!,
        fullV2Plan.arc[1]!,
        fullV2Plan.arc[2]!,
        fullV2Plan.arc[4]!,
        fullV2Plan.arc[5]!,
      ],
    };
    const reorderRes = validatePlanInsideMethodV1(reordered, true);
    expect(reorderRes.ok).toBe(false);
    expect(reorderRes.violations.some((v) => v.code === "V_METHOD_REORDERED_PHASE")).toBe(true);
  });
});
