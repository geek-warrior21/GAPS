import type { Beat, LearnerSnapshot, LessonPlan } from "@gaps/contracts/intel";

/**
 * Compiles rules-1.0 into a standard valid LessonPlan for learn, review and explore
 * so rules mode runs through the exact same interpreter loop (§A8, §B4).
 */
export function compileRulesPlan(snapshot: LearnerSnapshot): LessonPlan {
  const focusId = snapshot.focus.conceptId;
  const mode = snapshot.session.mode;
  const routes = snapshot.content.explanationRoutes;
  const firstRoute = routes[0] ?? "everyday";
  const firstDue = snapshot.dueReviews[0]?.conceptId;
  const coldFocus = snapshot.focus.belief?.status === "not_assessed";

  const budgetSeconds = snapshot.session.budgetSeconds;
  const arc: Beat[] = [];

  if (mode === "explore") {
    const compact = budgetSeconds < 240;
    arc.push({
      id: "r_preview",
      purpose: "hook",
      action: "PREVIEW",
      screen: {
        components: [
          { c: "goal.banner" },
          {
            c: "text.frame",
            props: {
              kind: "hook",
              text: "Take a closer look at this idea before trying a few questions.",
            },
          },
        ],
      },
      until: { once: true },
    });

    if (!compact) {
      arc.push({
        id: "r_explain",
        purpose: "teach",
        action: "EXPLAIN",
        params: { route: firstRoute },
        screen: {
          components: [
            {
              c: "explain.card",
              ref: `$explanation.${firstRoute}`,
              props: { length: "full", withVisual: true },
            },
          ],
        },
        until: { once: true },
      });

      arc.push({
        id: "r_guided",
        purpose: "guided",
        action: "GUIDED_PRACTICE",
        params: { difficulty: 1 },
        screen: {
          components: [
            { c: "item.card", ref: "$item" },
            { c: "hint.card", ref: "$hint.next", props: { withVisual: true } },
          ],
        },
        until: { items: 1 },
      });
    }

    arc.push({
      id: "r_indep",
      purpose: "independent",
      action: "INDEPENDENT_PRACTICE",
      params: { difficulty: 1 },
      screen: { components: [{ c: "item.card", ref: "$item" }] },
      until: { items: compact ? 1 : 3 },
    });

    if (!compact && budgetSeconds >= 420) {
      arc.push({
        id: "r_reflect",
        purpose: "reflect",
        action: "REFLECT",
        screen: {
          components: [{ c: "reflect.confidence" }, { c: "reflect.helped_most" }],
        },
        until: { once: true },
      });
    }

    arc.push({
      id: "r_summary",
      purpose: "summary",
      action: "ADVANCE",
      screen: {
        components: [
          {
            c: "summary.card",
            ref: "$summary",
            props: { line: "Good exploring today. Every try builds understanding." },
          },
        ],
      },
      until: { once: true },
    });
  } else {
    if (firstDue && budgetSeconds >= 180) {
      arc.push({
        id: "r_retrieve",
        purpose: "retrieve",
        action: "RETRIEVAL_REVIEW",
        params: { conceptId: firstDue },
        screen: { components: [{ c: "item.card", ref: "$reviewItem" }] },
        until: { items: 1 },
      });
    }

    if (coldFocus) {
      arc.push({
        id: "r_diagnose",
        purpose: "activate",
        action: "DIAGNOSE",
        params: { conceptId: focusId, difficulty: 1 },
        screen: { components: [{ c: "item.card", ref: "$item" }] },
        until: { items: 1 },
      });
    }

    const maxIndepItems = budgetSeconds < 180 ? 1 : budgetSeconds < 360 ? 3 : 5;
    const alreadyDemonstrated =
      snapshot.focus.belief?.status === "demonstrated" ||
      snapshot.focus.belief?.status === "retained";
    arc.push({
      id: "r_indep",
      purpose: "independent",
      action: "INDEPENDENT_PRACTICE",
      params: {
        conceptId: focusId,
      },
      screen: { components: [{ c: "item.card", ref: "$item" }] },
      until:
        maxIndepItems === 1
          ? { items: 1 }
          : alreadyDemonstrated
            ? { items: maxIndepItems }
            : { demonstrated: true, maxItems: maxIndepItems },
    });

    arc.push({
      id: "r_summary",
      purpose: "summary",
      action: "ADVANCE",
      screen: {
        components: [
          {
            c: "summary.card",
            ref: "$summary",
            props: { line: "Every try today moved your skill forward." },
          },
        ],
      },
      until: { once: true },
    });
  }

  return {
    schema: "gaps.plan/1",
    scope: { conceptId: focusId, mode },
    intent: "Rules baseline sequence compiled cleanly for reliable practice progression.",
    studentGoal: `Practise ${snapshot.focus.studentTitle}`.split(/\s+/).slice(0, 12).join(" "),
    voice: {
      mood: "calm",
      theme: null,
      readingLevel: snapshot.readingLevel,
      feedback: "brief",
    },
    itemPolicy: {
      difficultyStart: snapshot.focus.belief?.status === "developing" ? 2 : 1,
      stepUpAfter: 2,
      stepDownAfterMisses: 2,
      preferTemplates: [],
    },
    pacing: {
      reflectEveryItems: 5,
      maxExplanations: 2,
      breakAfterMisses: 4,
    },
    arc,
    moves: {},
    presentation: {},
  };
}
