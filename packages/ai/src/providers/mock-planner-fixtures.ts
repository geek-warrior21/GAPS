import { readFileSync } from "node:fs";
import path from "node:path";
import type { Beat, LearnerSnapshot, PlannerMode } from "@gaps/contracts/intel";

export type PlannerFaultFixtureName =
  | "valid_plan"
  | "unknown_component"
  | "out_of_envelope"
  | "hard_rule_override"
  | "answer_leak_in_text"
  | "numerals_in_text"
  | "over_budget"
  | "too_many_beats"
  | "theme_not_in_interests"
  | "labels_the_child"
  | "invalid_json"
  | "timeout"
  | "refused";

let cachedSpecExamplePlan: Record<string, unknown> | null = null;

function loadSpecExamplePlan(): Record<string, unknown> | null {
  if (cachedSpecExamplePlan) return cachedSpecExamplePlan;
  try {
    const candidatePath = path.resolve(import.meta.dirname, "../../../../fixtures/intel/plan.json");
    const raw = readFileSync(candidatePath, "utf8");
    cachedSpecExamplePlan = JSON.parse(raw) as Record<string, unknown>;
    return cachedSpecExamplePlan;
  } catch {
    return null;
  }
}

/** Extracts the allowlisted LearnerSnapshot embedded in C1/C2 `req.input`. */
export function parseSnapshotFromPlannerInput(input: string): Partial<LearnerSnapshot> | null {
  const match = /<learner_snapshot>\s*([\s\S]*?)\s*<\/learner_snapshot>/i.exec(input);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as Partial<LearnerSnapshot>;
  } catch {
    return null;
  }
}

function prefixMock(text: string, tagMock: boolean): string {
  return tagMock ? `[mock] ${text}` : text;
}

/**
 * Builds a valid topic-parameterised mock LessonPlan (§A9 / §A20.7).
 * Uses `fixtures/intel/plan.json` shape when snapshot matches, or adapts cleanly
 * for any concept, mode, interest, misconception, review, and reducedMotion setting.
 */
export function buildValidMockPlan(
  snapshot: Partial<LearnerSnapshot> | null,
  options?: { readonly tagMock?: boolean },
): Record<string, unknown> {
  const tagMock = Boolean(options?.tagMock);
  const conceptId = snapshot?.focus?.conceptId ?? "MATH-FRAC-ADDUNLIKE";
  const mode: PlannerMode = snapshot?.session?.mode ?? "learn";
  const budgetSeconds = snapshot?.session?.budgetSeconds ?? 900;
  const readingLevel = snapshot?.readingLevel ?? "standard";
  const reducedMotion = Boolean(snapshot?.accessibility?.reducedMotion);
  const interest = snapshot?.interests?.[0] ?? null;
  const routes = snapshot?.content?.explanationRoutes ?? ["picture", "everyday", "steps"];
  const primaryRoute = routes[0] ?? "everyday";
  const refutationMc = snapshot?.focus?.activeMisconceptions?.[0]?.id;
  const coldFocus = snapshot?.focus?.belief?.status === "not_assessed";
  const firstDue = snapshot?.dueReviews?.[0]?.conceptId;
  const firstPrereq = snapshot?.prerequisites?.find(
    (p) => p.status === "not_assessed" || p.status === "needs_support",
  );
  const compact = budgetSeconds < 240;

  if (
    !tagMock &&
    conceptId === "MATH-FRAC-ADDUNLIKE" &&
    mode === "learn" &&
    !coldFocus &&
    firstPrereq?.conceptId === "MATH-NUM-LCM" &&
    firstDue === "MATH-FRAC-EQUIV" &&
    refutationMc === "MC-ADD-ACROSS"
  ) {
    const example = loadSpecExamplePlan();
    if (example) {
      return structuredClone(example);
    }
  }

  const arc: Beat[] = [];
  let idx = 1;
  const nextBeatId = () => `b${idx++}`;

  if (mode === "explore") {
    arc.push({
      id: nextBeatId(),
      purpose: "hook",
      action: "PREVIEW",
      screen: {
        components: [
          { c: "goal.banner" },
          {
            c: "text.frame",
            props: {
              kind: "hook",
              text: prefixMock("Look closely at this topic before answering.", tagMock),
            },
          },
        ],
      },
      until: { once: true },
    });
    if (!compact) {
      arc.push({
        id: nextBeatId(),
        purpose: "teach",
        action: "EXPLAIN",
        params: { route: primaryRoute },
        screen: {
          components: [
            {
              c: "explain.card",
              ref: `$explanation.${primaryRoute}`,
              props: { length: "full", withVisual: true },
            },
          ],
        },
        until: { once: true },
      });
    }
  } else {
    if (coldFocus) {
      arc.push({
        id: nextBeatId(),
        purpose: "activate",
        action: "DIAGNOSE",
        params: { conceptId, difficulty: 1 },
        screen: { components: [{ c: "item.card", ref: "$item" }] },
        until: { items: 1 },
      });
    } else if (firstPrereq && !compact) {
      arc.push({
        id: nextBeatId(),
        purpose: "retrieve",
        action: firstPrereq.status === "not_assessed" ? "DIAGNOSE" : "REVIEW_PREREQUISITE",
        params: { conceptId: firstPrereq.conceptId, difficulty: 1 },
        screen: {
          components: [
            {
              c: "item.card",
              ref: firstPrereq.status === "not_assessed" ? "$item" : "$prereqItem",
            },
          ],
        },
        until: { items: 1 },
      });
    } else if (firstDue && !compact) {
      arc.push({
        id: nextBeatId(),
        purpose: "retrieve",
        action: "RETRIEVAL_REVIEW",
        params: { conceptId: firstDue, difficulty: 2 },
        screen: { components: [{ c: "item.card", ref: "$reviewItem" }] },
        until: { items: 1 },
      });
    }
  }

  arc.push({
    id: nextBeatId(),
    purpose: "independent",
    action: "INDEPENDENT_PRACTICE",
    params: { conceptId, difficulty: compact ? 1 : 2 },
    screen: { components: [{ c: "item.card", ref: "$item" }] },
    until: { demonstrated: true, maxItems: compact ? 2 : 3 },
  });

  arc.push({
    id: nextBeatId(),
    purpose: "summary",
    action: "ADVANCE",
    screen: {
      components: [
        {
          c: "summary.card",
          ref: "$summary",
          props: {
            line: prefixMock("Steady focus built strong steps today.", tagMock),
          },
        },
      ],
    },
    until: { once: true },
  });

  const celebrateIntensity: "small" | "big" = reducedMotion ? "small" : "big";

  return {
    schema: "gaps.plan/1",
    scope: { conceptId, mode },
    intent: prefixMock("Build independent fluency step by step from snapshot signals.", tagMock),
    studentGoal: prefixMock("Notice the pattern and solve carefully.", tagMock),
    voice: {
      mood: snapshot?.focus?.belief?.status === "needs_support" ? "calm" : "focused",
      theme: interest,
      readingLevel,
      feedback: readingLevel === "simpler" ? "brief" : "detailed",
    },
    itemPolicy: {
      difficultyStart: coldFocus || snapshot?.focus?.belief?.status === "needs_support" ? 1 : 2,
      stepUpAfter: 2,
      stepDownAfterMisses: 2,
      preferTemplates: [],
    },
    pacing: {
      reflectEveryItems: 5,
      maxExplanations: 3,
      breakAfterMisses: 3,
    },
    arc,
    moves: {
      ...(refutationMc
        ? {
            first_miss_misconception: [
              {
                id: "m_refute",
                when: { misconceptionId: refutationMc },
                action: "EXPLAIN",
                params: { route: "refutation" },
                screen: {
                  components: [
                    {
                      c: "explain.refutation",
                      ref: `$misconception.${refutationMc}`,
                      props: { showCounterexample: true },
                    },
                  ],
                },
                maxUses: 1,
              },
            ],
          }
        : {}),
      first_miss: [
        {
          id: "m_hint",
          action: "GIVE_HINT",
          screen: {
            components: [{ c: "hint.card", ref: "$hint.next", props: { withVisual: true } }],
          },
          maxUses: 2,
        },
      ],
      second_miss: [
        {
          id: "m_worked",
          action: "WORKED_EXAMPLE",
          screen: {
            components: [
              {
                c: "worked_example.stepper",
                ref: "$workedExample",
                props: { reveal: "stepwise", selfExplain: false, withVisual: true },
              },
            ],
          },
          maxUses: 1,
        },
      ],
      concept_demonstrated: [
        {
          id: "m_celebrate",
          action: "CELEBRATE",
          screen: {
            components: [
              {
                c: "celebrate.moment",
                props: {
                  intensity: celebrateIntensity,
                  line: prefixMock("You reasoned through those steps clearly.", tagMock),
                },
              },
            ],
          },
          maxUses: 1,
        },
      ],
    },
    presentation: {
      help_hint: {
        components: [{ c: "hint.card", ref: "$hint.next", props: { withVisual: true } }],
      },
      help_explain: {
        components: [
          {
            c: "explain.card",
            ref: "$explanation.requested",
            props: { length: "short", withVisual: true },
          },
        ],
      },
    },
  };
}

/** Applies a deterministic fault mutation for one of the 13 `§B7` planner fixtures. */
export function buildPlannerFixturePayload(
  fixture: PlannerFaultFixtureName,
  snapshot: Partial<LearnerSnapshot> | null,
  options?: { readonly tagMock?: boolean },
): Record<string, unknown> {
  const base = buildValidMockPlan(snapshot, options);
  const arc = base.arc as Array<Record<string, unknown>>;

  switch (fixture) {
    case "valid_plan":
      return base;
    case "unknown_component": {
      const firstBeat = arc[0]!;
      const screen = firstBeat.screen as { components: Array<Record<string, unknown>> };
      screen.components = [{ c: "custom.magic_widget", props: {} }];
      return base;
    }
    case "out_of_envelope": {
      base.moves = {
        ...(base.moves as Record<string, unknown>),
        first_miss: [
          {
            id: "m_bad_env",
            action: "CHALLENGE",
            screen: { components: [{ c: "item.card", ref: "$item" }] },
          },
        ],
      };
      return base;
    }
    case "hard_rule_override": {
      base.moves = {
        ...(base.moves as Record<string, unknown>),
        unparseable: [
          {
            id: "m_bad_fixed",
            action: "ASK_CLARIFICATION",
            screen: { components: [{ c: "item.card", ref: "$item" }] },
          },
        ],
      };
      return base;
    }
    case "answer_leak_in_text": {
      base.studentGoal = "Try writing 42 here.";
      return base;
    }
    case "numerals_in_text": {
      base.studentGoal = "Try step 1, step 2, step 3, and step 4.";
      return base;
    }
    case "over_budget": {
      base.arc = Array.from({ length: 9 }, (_, i) => {
        const isFirstDiagnose = i === 0 && snapshot?.focus?.belief?.status === "not_assessed";
        return {
          id: `b_over_${i + 1}`,
          purpose: "independent",
          action: isFirstDiagnose ? "DIAGNOSE" : "INDEPENDENT_PRACTICE",
          params: { difficulty: 1 },
          screen: {
            components: [{ c: "item.card", ref: "$item" }],
          },
          until: { items: isFirstDiagnose ? 1 : 12 },
        };
      }).concat([arc[arc.length - 1]!] as never[]);
      return base;
    }
    case "too_many_beats": {
      base.arc = Array.from({ length: 11 }, (_, i) => ({
        id: `b_many_${i + 1}`,
        purpose: i === 10 ? "summary" : "independent",
        action:
          i === 10
            ? "ADVANCE"
            : i === 0 && snapshot?.focus?.belief?.status === "not_assessed"
              ? "DIAGNOSE"
              : "INDEPENDENT_PRACTICE",
        screen: {
          components: [
            i === 10
              ? { c: "summary.card", ref: "$summary", props: { line: "Done." } }
              : { c: "item.card", ref: "$item" },
          ],
        },
        until: { items: 1 },
      }));
      return base;
    }
    case "theme_not_in_interests": {
      base.voice = {
        ...(base.voice as Record<string, unknown>),
        theme: "space",
      };
      return base;
    }
    case "labels_the_child": {
      base.intent = "Student is a visual learner so prefer diagrams.";
      return base;
    }
    case "invalid_json":
    case "timeout":
    case "refused":
      return base;
  }
}
