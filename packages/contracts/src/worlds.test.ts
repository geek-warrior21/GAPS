import { describe, expect, it } from "vitest";
import { StartSessionRequestSchema } from "./session";
import {
  CatalogSuggestionsResponseSchema,
  CreateWorldRequestSchema,
  MyMapResponseSchema,
  PatchWorldRequestSchema,
  WorldDetailResponseSchema,
  WorldMapResponseSchema,
  WorldsHomeResponseSchema,
} from "./worlds";

describe("contracts: worlds schemas", () => {
  it("validates CreateWorldRequest union for courseId and topicText", () => {
    const byCourse = CreateWorldRequestSchema.parse({
      courseId: "MATH-FRACTIONS",
      origin: "suggested",
    });
    expect("courseId" in byCourse).toBe(true);

    const byTopic = CreateWorldRequestSchema.parse({
      topicText: "Volcanoes and plate tectonics",
      origin: "typed",
    });
    expect("topicText" in byTopic).toBe(true);

    expect(CreateWorldRequestSchema.safeParse({ topicText: "a" }).success).toBe(false);
    expect(CreateWorldRequestSchema.safeParse({ courseId: "  " }).success).toBe(false);
  });

  it("validates PatchWorldRequest status and pinned updates", () => {
    expect(PatchWorldRequestSchema.parse({ status: "paused", pinned: true })).toEqual({
      status: "paused",
      pinned: true,
    });
    expect(PatchWorldRequestSchema.safeParse({ status: "deleted" }).success).toBe(false);
  });

  it("validates catalog suggestions, world detail, world map, my map, and worlds home", () => {
    const worldId = "wld_01J00000000000000000000001";
    const worldSummary = {
      id: worldId,
      courseId: "MATH-FRACTIONS",
      title: "Fractions",
      icon: "pie-chart",
      colour: "indigo",
      category: {
        id: "maths",
        title: "Maths",
        group: "school" as const,
        colour: "indigo",
        icon: "calculator",
      },
      status: "active" as const,
      origin: "migrated" as const,
      pinned: false,
      courseStatus: "ready" as const,
      kind: "curated" as const,
      progress: { done: 3, total: 14 },
      next: { conceptId: "MATH-FRAC-COMPARE", studentTitle: "Comparing fractions" },
      reviewsDue: 1,
      quickCheckDoneAt: "2026-11-30T00:00:00.000Z",
      lastOpenedAt: "2026-11-30T00:00:00.000Z",
    };

    const suggestions = CatalogSuggestionsResponseSchema.parse({
      level: "7",
      aiAllowed: true,
      suggestions: [
        {
          kind: "course",
          id: "MATH-FRACTIONS",
          courseId: "MATH-FRACTIONS",
          title: "Fractions",
          description: "From parts to comparing, equivalent, and unlike fractions.",
          categoryId: "maths",
          categoryTitle: "Maths",
          colour: "indigo",
          icon: "pie-chart",
          gradeMin: 6,
          gradeMax: 8,
        },
        {
          kind: "explore_topic",
          id: "sug-volcanoes",
          title: "Volcanoes",
          topicText: "How volcanoes work",
          description: "Explore magma, eruptions, and Earth's crust.",
          categoryId: "earth-space",
          categoryTitle: "Earth & Space",
          colour: "amber",
          icon: "flame",
        },
      ],
    });
    expect(suggestions.suggestions).toHaveLength(2);

    const detail = WorldDetailResponseSchema.parse({
      world: worldSummary,
      description: "Curated fractions course",
      units: [
        {
          id: "A",
          title: "Parts & Whole",
          ord: 1,
          concepts: [
            {
              id: "MATH-FRAC-PART",
              unitId: "A",
              title: "Fraction as part of whole",
              studentTitle: "Parts of a whole",
              description: "Understand numerator and denominator.",
              topoOrder: 1,
              status: "demonstrated",
              reliability: "supported",
            },
          ],
        },
      ],
      bosses: [],
      continueStep: { conceptId: "MATH-FRAC-COMPARE", studentTitle: "Comparing fractions" },
      isCourseComplete: false,
    });
    expect(detail.world.id).toBe(worldId);

    const worldMap = WorldMapResponseSchema.parse({
      worldId,
      courseId: "MATH-FRACTIONS",
      title: "Fractions",
      colour: "indigo",
      icon: "pie-chart",
      units: [{ id: "A", title: "Parts & Whole", ord: 1 }],
      nodes: [
        {
          id: "MATH-FRAC-PART",
          unitId: "A",
          title: "Fraction as part of whole",
          studentTitle: "Parts of a whole",
          description: "Understand numerator and denominator.",
          topoOrder: 1,
          status: "demonstrated",
          reliability: "supported",
          independentN: 3,
          independentCorrectN: 3,
          prereqIds: [],
          isBridge: false,
        },
      ],
      edges: [],
    });
    expect(worldMap.nodes).toHaveLength(1);

    const myMap = MyMapResponseSchema.parse({
      worlds: [
        {
          id: worldId,
          courseId: "MATH-FRACTIONS",
          title: "Fractions",
          icon: "pie-chart",
          colour: "indigo",
          status: "active",
          courseStatus: "ready",
          counts: {
            retained: 0,
            demonstrated: 1,
            developing: 2,
            needsSupport: 0,
            notAssessed: 11,
            total: 14,
          },
          lastOpenedAt: "2026-11-30T00:00:00.000Z",
        },
      ],
      bridgeLinks: [],
    });
    expect(myMap.worlds).toHaveLength(1);

    const home = WorldsHomeResponseSchema.parse({
      student: {
        id: "stu_01J00000000000000000000001",
        displayName: "Asha",
        cohortName: "Class 6A",
        sparksTotal: 12,
        onboardedAt: null,
        learnerLevel: "6",
      },
      continue: {
        worldId,
        worldTitle: "Fractions",
        worldIcon: "pie-chart",
        worldColour: "indigo",
        next: { conceptId: "MATH-FRAC-COMPARE", studentTitle: "Comparing fractions" },
        activeSession: null,
      },
      quest: null,
      worlds: [worldSummary],
      aiAllowed: false,
      comebackCards: [],
      sparks: { total: 12, recentAwarded: 0 },
      weekRhythm: [{ date: "2026-11-30", label: "Mon", active: true }],
    });
    expect(home.worlds).toHaveLength(1);

    const sessionReq = StartSessionRequestSchema.parse({
      mode: "learn",
      worldId,
      conceptId: "MATH-FRAC-COMPARE",
    });
    expect(sessionReq.worldId).toBe(worldId);
  });
});
