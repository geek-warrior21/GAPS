import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createRng, type Rng } from "@gaps/domain";
import {
  ALL_COMPONENT_IDS,
  ComponentRoleSchema,
  type ComponentId,
  type IntelTeachingAction,
  type LearnerSnapshot,
  type LessonPlan,
  type Move,
  type MoveSituation,
  SITUATION_CLASSES,
} from "@gaps/contracts/intel";
import {
  BUILTIN_COMPONENT_CATALOG,
  canUseActionUnderCaps,
  checkActionPreconditions,
  computeAttemptAssistance,
  createInitialRuntimeState,
  FREQUENCY_CAPS,
  isActionInEnvelope,
  nextStep,
  validatePlan,
  type IntelRuntimeEvent,
  type ShownComponentRecord,
  type ValidationErrorCode,
} from "./index";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function loadJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8")) as T;
}

function buildRandomValidPlan(rng: Rng, snapshot: LearnerSnapshot): LessonPlan {
  const focusId = snapshot.focus.conceptId;
  const routes = snapshot.content.explanationRoutes;
  const firstRoute = routes[0] ?? "everyday";
  const reducedMotion = snapshot.accessibility.reducedMotion;

  const extraMoves: Partial<Record<MoveSituation, Move[]>> = {
    first_miss: [
      rng.pick<Move>([
        {
          id: "mv_hint",
          action: "GIVE_HINT",
          screen: {
            components: [{ c: "hint.card", ref: "$hint.next", props: { withVisual: true } }],
          },
        },
        {
          id: "mv_exp",
          action: "EXPLAIN",
          params: { route: firstRoute },
          screen: {
            components: [
              {
                c: "explain.card",
                ref: `$explanation.${firstRoute}`,
                props: { length: "short", withVisual: true },
              },
            ],
          },
        },
        {
          id: "mv_vis",
          action: "VISUALIZE",
          screen: {
            components: [
              {
                c: "visual.fraction_bar",
                ref: "$visual.current",
                props: { interactive: true, highlight: "parts", animate: !reducedMotion },
              },
            ],
          },
        },
      ]),
    ],
    first_miss_misconception: [
      {
        id: "mv_refute",
        action: "EXPLAIN",
        params: { route: "refutation" },
        screen: {
          components: [
            {
              c: "explain.refutation",
              ref: "$misconception.MC-ADD-ACROSS",
              props: { showCounterexample: true },
            },
          ],
        },
      },
    ],
    second_miss: [
      {
        id: "mv_we",
        action: "WORKED_EXAMPLE",
        screen: {
          components: [
            {
              c: "worked_example.stepper",
              ref: "$workedExample",
              props: { reveal: "stepwise", selfExplain: false, withVisual: false },
            },
          ],
        },
      },
    ],
    idle: [
      rng.pick<Move>([
        {
          id: "mv_nudge",
          action: "NUDGE",
          screen: { components: [{ c: "nudge.toast", props: { line: "Tap hint anytime." } }] },
        },
        {
          id: "mv_brk",
          action: "BREAK",
          screen: { components: [{ c: "break.offer" }] },
        },
      ]),
    ],
    independent_correct: [
      {
        id: "mv_chal",
        when: { consecutiveIndependentCorrectGte: 2 },
        action: "CHALLENGE",
        maxUses: 1,
        screen: { components: [{ c: "item.card", ref: "$challengeItem" }] },
      },
    ],
    concept_demonstrated: [
      {
        id: "mv_cel",
        action: "CELEBRATE",
        maxUses: 1,
        screen: {
          components: [
            {
              c: "celebrate.moment",
              props: { intensity: reducedMotion ? "small" : "big", line: "Well done today." },
            },
          ],
        },
      },
    ],
  };

  return {
    schema: "gaps.plan/1",
    scope: { conceptId: focusId, mode: snapshot.session.mode },
    intent: "Adaptive sequence respecting learner evidence and pacing.",
    studentGoal: "Keep practising steady steps.",
    voice: {
      mood: rng.pick(["calm", "playful", "focused"]),
      theme: snapshot.interests[0] ?? null,
      readingLevel: snapshot.readingLevel,
      feedback: rng.pick(["brief", "detailed"]),
    },
    itemPolicy: {
      difficultyStart: 1,
      stepUpAfter: 2,
      stepDownAfterMisses: 2,
      preferTemplates: [],
    },
    pacing: {
      reflectEveryItems: 5,
      maxExplanations: rng.pick([1, 2, 3]),
      breakAfterMisses: 4,
    },
    arc: [
      {
        id: "b1",
        purpose: "hook",
        action: "PREVIEW",
        screen: { components: [{ c: "goal.banner" }] },
        until: { once: true },
      },
      {
        id: "b2",
        purpose: "independent",
        action: "INDEPENDENT_PRACTICE",
        screen: { components: [{ c: "item.card", ref: "$item" }] },
        until: { demonstrated: true, maxItems: 5 },
      },
      {
        id: "b3",
        purpose: "reflect",
        action: "REFLECT",
        screen: { components: [{ c: "reflect.confidence" }] },
        until: { once: true },
      },
      {
        id: "b4",
        purpose: "summary",
        action: "ADVANCE",
        screen: {
          components: [
            { c: "summary.card", ref: "$summary", props: { line: "Every step helped today." } },
          ],
        },
        until: { once: true },
      },
    ],
    moves: extraMoves,
    presentation: {
      help_hint: {
        components: [{ c: "hint.card", ref: "$hint.next", props: { withVisual: true } }],
      },
    },
  };
}

describe("Phase I2 property & validation tests (§B4)", () => {
  it("validates the §A9 example plan against the §A7 example snapshot with zero errors", () => {
    const snapshot = loadJson<LearnerSnapshot>("fixtures/intel/snapshot.json");
    const plan = loadJson<LessonPlan>("fixtures/intel/plan.json");

    const res = validatePlan(plan, { snapshot });
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
  });

  it("10,000 random event sequences never breach envelopes, caps, hard rules, preconditions, or assistance invariant I18", () => {
    const baseSnapshot = loadJson<LearnerSnapshot>("fixtures/intel/snapshot.json");
    const rng = createRng(20261130);

    const plans = Array.from({ length: 20 }, (_, i) => {
      const snap: LearnerSnapshot =
        i % 3 === 0
          ? { ...baseSnapshot, accessibility: { reducedMotion: true, screenReader: false } }
          : baseSnapshot;
      const plan = buildRandomValidPlan(rng, snap);
      expect(validatePlan(plan, { snapshot: snap }).ok).toBe(true);
      return { plan, snap };
    });

    for (let seq = 0; seq < 10_000; seq++) {
      const { plan, snap } = plans[seq % plans.length]!;
      let state = createInitialRuntimeState(snap, { currentItemId: "itm_0" });
      const seqLen = 8;

      for (let stepIdx = 0; stepIdx < seqLen; stepIdx++) {
        const event: IntelRuntimeEvent =
          stepIdx === 0
            ? { type: "session_start" }
            : (() => {
                const pick = rng.int(0, 9);
                if (pick === 0) return { type: "help", kind: "hint" };
                if (pick === 1)
                  return {
                    type: "help",
                    kind: "explain",
                    route: rng.pick(["picture", "everyday", "steps"]),
                  };
                if (pick === 2) return { type: "help", kind: "worked_example" };
                if (pick === 3) return { type: "idle", elapsedIdleSeconds: 95 };
                if (pick === 4)
                  return { type: "attempt", outcome: "unparseable", tryNo: 1, assistance: 0 };
                if (pick === 5)
                  return { type: "attempt", outcome: "not_simplified", tryNo: 1, assistance: 0 };
                if (pick === 6 || pick === 7) {
                  return {
                    type: "attempt",
                    outcome: "incorrect",
                    tryNo: rng.pick([1, 2]),
                    assistance: 0,
                    ...(rng.int(0, 1) === 1 ? { misconceptionId: "MC-ADD-ACROSS" } : {}),
                  };
                }
                return {
                  type: "attempt",
                  outcome: "correct",
                  tryNo: rng.pick([1, 2]),
                  assistance: rng.pick([0, 1]),
                  justBecameDemonstrated: pick === 9,
                };
              })();

        const prevState = state;
        const out = nextStep(plan, prevState, event, { snapshot: snap });
        const sitClass = SITUATION_CLASSES[out.situation];

        // 1. Envelope check on open & progress moves
        if (sitClass === "open" && out.source === "plan") {
          expect(isActionInEnvelope(out.situation, out.action)).toBe(true);
        }

        // 2. Hard-rule enforcement: fixed never uses plan; fixed_action keeps referee action
        if (sitClass === "fixed") {
          expect(out.source).toBe("referee");
        }
        if (sitClass === "fixed_action") {
          expect(out.source).toBe("referee");
        }

        // 3. Caps invariant check BEFORE state counters exceed allowed max
        expect(canUseActionUnderCaps(out.action, out.situation, prevState, plan).ok).toBe(true);

        // 4. Reduced motion invariant (V16)
        if (snap.accessibility.reducedMotion) {
          for (const dir of out.screen.components) {
            expect(dir.props?.animate).not.toBe(true);
            expect(dir.props?.intensity).not.toBe("big");
          }
        }

        // 5. Runtime preconditions must hold on emitted step given the event's attempt update unless fallback fired
        if (!out.fallbackUsed) {
          const eventAwareState =
            event.type === "attempt" && event.outcome === "correct" && event.assistance === 0
              ? {
                  ...prevState,
                  consecutiveIndependentCorrect: prevState.consecutiveIndependentCorrect + 1,
                }
              : prevState;
          expect(
            checkActionPreconditions(
              out.action,
              out.params,
              eventAwareState,
              { snapshot: snap },
              out.situation,
            ).ok,
          ).toBe(true);
        }

        // 6. Verify I18 assistance invariant over rendered screen components
        const shown: ShownComponentRecord[] = out.screen.components.map((dir) => {
          const meta = BUILTIN_COMPONENT_CATALOG[dir.c];
          const isPromptVisual =
            dir.c.startsWith("visual.") && out.action === "INDEPENDENT_PRACTICE";
          return {
            c: dir.c as ComponentId,
            role: meta?.role ?? ComponentRoleSchema.parse("meta"),
            isPromptVisual,
            hintRung: out.params.hintRung,
          };
        });
        const computedAssist = computeAttemptAssistance(shown);
        const hasAssistiveComp = shown.some(
          (c) =>
            c.role === "teach" ||
            c.role === "scaffold" ||
            (c.role === "visual" && c.isPromptVisual !== true),
        );
        expect(computedAssist.independent).toBe(!hasAssistiveComp);

        state = {
          ...out.state,
          currentItemId: `itm_${seq}_${stepIdx}`,
          elapsedSeconds: out.state.elapsedSeconds + 30,
          remainingSeconds: Math.max(0, out.state.remainingSeconds - 30),
        };
      }
    }

    // Touch ALL_COMPONENT_IDS so tree coverage stays honest
    expect(ALL_COMPONENT_IDS.length).toBeGreaterThan(20);
    expect(FREQUENCY_CAPS.maxComponentsPerScreen).toBe(5);
  });

  it("mutating a valid plan fails validatePlan with each expected error code V01..V17", () => {
    const snapshot = loadJson<LearnerSnapshot>("fixtures/intel/snapshot.json");
    const validPlan = loadJson<LessonPlan>("fixtures/intel/plan.json");

    const cases: readonly {
      readonly expectedCode: ValidationErrorCode;
      readonly mutate: (p: LessonPlan) => unknown;
      readonly ctxOverride?: Partial<Parameters<typeof validatePlan>[1]>;
    }[] = [
      {
        expectedCode: "V01",
        mutate: (p) => ({ ...p, schema: "gaps.plan/999" }),
      },
      {
        expectedCode: "V02",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [{ c: "unknown.widget" as never }];
          return c;
        },
      },
      {
        expectedCode: "V02",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [{ c: "explain.rephrase" }];
          return c;
        },
      },
      {
        expectedCode: "V03",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [{ c: "text.frame", props: { kind: "bogus", text: "Hi" } }];
          return c;
        },
      },
      {
        expectedCode: "V04",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [
            { c: "text.frame", ref: "$item", props: { kind: "hook", text: "Hi" } },
          ];
          return c;
        },
      },
      {
        expectedCode: "V04",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [{ c: "media.image", ref: "$media.not-existing" }];
          return c;
        },
      },
      {
        expectedCode: "V05",
        mutate: (p) => {
          const c = structuredClone(p);
          c.moves.first_miss = [
            {
              id: "bad",
              action: "CHALLENGE" as IntelTeachingAction,
              screen: { components: [{ c: "item.card", ref: "$item" }] },
            },
          ];
          return c;
        },
      },
      {
        expectedCode: "V06",
        mutate: (p) => {
          const c = structuredClone(p) as unknown as { moves: Record<string, unknown> };
          c.moves.escalate = [
            {
              id: "illegal",
              action: "GIVE_HINT",
              screen: { components: [{ c: "hint.card", ref: "$hint.next" }] },
            },
          ];
          return c;
        },
      },
      {
        expectedCode: "V06",
        mutate: (p) => {
          const c = structuredClone(p) as unknown as { presentation: Record<string, unknown> };
          c.presentation.unparseable = { components: [{ c: "goal.banner" }] };
          return c;
        },
      },
      {
        expectedCode: "V06",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [{ c: "feedback.panel" as never }];
          return c;
        },
      },
      {
        expectedCode: "V07",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[c.arc.length - 1]!.action = "PREVIEW";
          return c;
        },
      },
      {
        expectedCode: "V08",
        mutate: (p) => {
          const c = structuredClone(p);
          c.arc[0]!.screen.components = [
            { c: "goal.banner" },
            { c: "goal.banner" },
            { c: "goal.banner" },
            { c: "goal.banner" },
            { c: "goal.banner" },
            { c: "goal.banner" },
          ];
          return c;
        },
      },
      {
        expectedCode: "V09",
        mutate: (p) => structuredClone(p),
        ctxOverride: {
          snapshot: {
            ...snapshot,
            session: { ...snapshot.session, budgetSeconds: 60 },
          },
        },
      },
      {
        expectedCode: "V10",
        mutate: (p) => {
          const c = structuredClone(p);
          c.studentGoal =
            "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen";
          return c;
        },
      },
      {
        expectedCode: "V11",
        mutate: (p) => {
          const c = structuredClone(p);
          c.studentGoal = "Add 1/2 + 1/3 carefully";
          return c;
        },
      },
      {
        expectedCode: "V12",
        mutate: (p) => {
          const c = structuredClone(p);
          c.studentGoal = "Try writing 42 here";
          return c;
        },
        ctxOverride: { forbiddenAnswerKeys: ["42"] },
      },
      {
        expectedCode: "V13",
        mutate: (p) => {
          const c = structuredClone(p);
          c.studentGoal = "Visit https://example.com";
          return c;
        },
      },
      {
        expectedCode: "V14",
        mutate: (p) => {
          const c = structuredClone(p);
          c.intent = "Student is a visual learner so use pictures.";
          return c;
        },
      },
      {
        expectedCode: "V15",
        mutate: (p) => {
          const c = structuredClone(p);
          c.voice.theme = "kabaddi";
          return c;
        },
      },
      {
        expectedCode: "V16",
        mutate: (p) => structuredClone(p),
        ctxOverride: {
          snapshot: {
            ...snapshot,
            accessibility: { reducedMotion: true, screenReader: false },
          },
        },
      },
      {
        expectedCode: "V17",
        mutate: (p) => {
          const c = structuredClone(p);
          c.scope.conceptId = "OTHER-CONCEPT";
          return c;
        },
      },
    ];

    for (const tc of cases) {
      const res = validatePlan(tc.mutate(validPlan), { snapshot, ...tc.ctxOverride });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === tc.expectedCode)).toBe(true);
    }

    // Exercise screenReader textAlternative, V17 StoredPlan basis checks, beta gating, and duplicate beat ids
    const betaRes = validatePlan(
      {
        ...validPlan,
        arc: [
          {
            id: "b1",
            purpose: "independent",
            action: "INDEPENDENT_PRACTICE",
            screen: {
              components: [
                { c: "visual.fraction_bar", ref: "$visual.current", props: { interactive: true } },
              ],
            },
            until: { items: 1 },
          },
          { ...validPlan.arc[validPlan.arc.length - 1]!, id: "b1" },
        ],
        basis: {
          studentId: "stu_wrong",
          worldId: "wld_wrong",
          contentVersion: 99,
        },
      },
      {
        snapshot: { ...snapshot, accessibility: { reducedMotion: false, screenReader: true } },
        cohortAllowBeta: false,
        expectedStudentId: "stu_01J00000000000000000000001",
        expectedWorldId: "wld_01J00000000000000000000001",
        expectedContentVersion: 1,
        customSpecs: {
          "visual.fraction_bar": {
            id: "visual.fraction_bar",
            role: "visual",
            plannable: true,
            status: "beta",
            modes: ["learn"],
            subjects: ["SCI"],
            estSeconds: 10,
            refs: ["$visual.current"],
            knobs: {},
            a11yNeeds: ["textAlternative"],
          },
        },
        subjectId: "MATH",
      },
    );
    expect(betaRes.ok).toBe(false);
    expect(betaRes.errors.map((e) => e.code)).toContain("V02");
    expect(betaRes.errors.map((e) => e.code)).toContain("V07");
    expect(betaRes.errors.map((e) => e.code)).toContain("V16");
    expect(betaRes.errors.map((e) => e.code)).toContain("V17");
  });

  it("exercises preconditions, frequency caps, progress inserts, prerequisite DIAGNOSE transform, and 3-miss replan trigger", () => {
    const baseSnapshot = loadJson<LearnerSnapshot>("fixtures/intel/snapshot.json");
    const plan = loadJson<LessonPlan>("fixtures/intel/plan.json");

    // Preconditions failure branches in envelopes.ts
    const baseState = createInitialRuntimeState(baseSnapshot);
    expect(
      checkActionPreconditions("RETRIEVAL_REVIEW", { conceptId: "OTHER" }, baseState, {
        snapshot: baseSnapshot,
      }).ok,
    ).toBe(false);
    expect(
      checkActionPreconditions("DIAGNOSE", { conceptId: "MATH-FRAC-EQUIV" }, baseState, {
        snapshot: baseSnapshot,
      }).ok,
    ).toBe(false);
    expect(
      checkActionPreconditions("DIAGNOSE", { conceptId: "UNKNOWN" }, baseState, {
        snapshot: baseSnapshot,
      }).ok,
    ).toBe(false);
    expect(
      checkActionPreconditions("REVIEW_PREREQUISITE", { conceptId: "MATH-FRAC-EQUIV" }, baseState, {
        snapshot: baseSnapshot,
      }).ok,
    ).toBe(false);
    expect(
      checkActionPreconditions("CHALLENGE", undefined, baseState, { snapshot: baseSnapshot }).ok,
    ).toBe(false);
    expect(
      checkActionPreconditions(
        "EXPLAIN",
        { route: "everyday" },
        { ...baseState, explanationRoutesUsedOnItem: ["everyday"] },
        { snapshot: baseSnapshot },
        "second_miss",
      ).ok,
    ).toBe(false);

    // Caps rejection branches in caps.ts
    expect(
      canUseActionUnderCaps(
        "REFLECT",
        "session_start",
        { ...baseState, reflectCount: 1, lastReflectAtItem: 2, itemsAttemptedInSession: 4 },
        plan,
      ).ok,
    ).toBe(false);
    expect(
      canUseActionUnderCaps(
        "CELEBRATE",
        "concept_demonstrated",
        { ...baseState, celebratedConcepts: [baseState.focusConceptId] },
        plan,
      ).ok,
    ).toBe(false);
    expect(
      canUseActionUnderCaps(
        "BREAK",
        "idle",
        { ...baseState, lastBreakAtElapsedSeconds: 100, elapsedSeconds: 200 },
        plan,
      ).ok,
    ).toBe(false);
    expect(
      canUseActionUnderCaps(
        "NUDGE",
        "idle",
        { ...baseState, currentItemId: "i1", nudgedItemIds: ["i1"] },
        plan,
      ).ok,
    ).toBe(false);

    // Focus changed to cold concept -> referee DIAGNOSE
    const focusChangedOut = nextStep(
      plan,
      { ...baseState, focusStatus: "not_assessed", currentItemServed: false },
      { type: "focus_changed" },
      { snapshot: baseSnapshot },
    );
    expect(focusChangedOut.situation).toBe("cold_concept");
    expect(focusChangedOut.action).toBe("DIAGNOSE");

    // REVIEW_PREREQUISITE against not_assessed prereq transforms into DIAGNOSE (§A8)
    const prereqDiagOut = nextStep(
      plan,
      {
        ...baseState,
        incorrectOnConcept: 2,
        prerequisiteStatuses: [{ conceptId: "MATH-NUM-LCM", status: "not_assessed" }],
      },
      { type: "attempt", outcome: "incorrect", tryNo: 1, assistance: 0 },
      { snapshot: baseSnapshot },
    );
    expect(prereqDiagOut.situation).toBe("repeated_miss_prereq");
    expect(prereqDiagOut.action).toBe("DIAGNOSE");
    expect(prereqDiagOut.params.conceptId).toBe("MATH-NUM-LCM");

    // Progress insert (CHALLENGE on 2 consecutive correct), then resume afterInsert
    const inserted = nextStep(
      plan,
      { ...baseState, consecutiveIndependentCorrect: 1, beatIndex: 6 },
      { type: "attempt", outcome: "correct", tryNo: 1, assistance: 0 },
      { snapshot: baseSnapshot },
    );
    expect(inserted.action).toBe("CHALLENGE");
    expect(inserted.state.pendingInsertFor).toBe("independent_correct");

    const resumed = nextStep(
      plan,
      inserted.state,
      { type: "continue", afterInsert: true },
      { snapshot: baseSnapshot },
    );
    expect(resumed.state.pendingInsertFor).toBeUndefined();

    // 3 consecutive open situations with no valid move -> enqueueReplan: "no_valid_moves"
    const exhaustedMovesPlan: LessonPlan = {
      ...plan,
      moves: {
        first_miss: [
          {
            id: "one_use",
            maxUses: 1,
            action: "GIVE_HINT",
            screen: { components: [{ c: "hint.card", ref: "$hint.next" }] },
          },
        ],
      },
    };
    const blockedState = {
      ...baseState,
      moveUses: { one_use: 1 },
      consecutiveNoValidMoveCount: 2,
    };
    const noValidOut = nextStep(
      exhaustedMovesPlan,
      blockedState,
      { type: "attempt", outcome: "incorrect", tryNo: 1, assistance: 0 },
      { snapshot: baseSnapshot },
    );
    expect(noValidOut.source).toBe("rules_default");
    expect(noValidOut.enqueueReplan).toBe("no_valid_moves");
  });
});
