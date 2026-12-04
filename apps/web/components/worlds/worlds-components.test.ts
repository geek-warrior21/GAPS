import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ICON_SET } from "@gaps/content";
import type {
  BridgeLinkDto,
  CategoryDto,
  CatalogSuggestionItem,
  CourseSummaryDto,
  MyMapWorldDto,
  QuestSlot,
  WorldDetailResponse,
  WorldMapResponse,
  WorldSummaryDto,
} from "@gaps/contracts";
import {
  CategoryTile,
  ConceptMap,
  CourseRow,
  MapCanvas,
  NewWorldCard,
  ProgressRing,
  QuestSlotRow,
  SuggestionRow,
  WorldCard,
  WorldChip,
  WorldHeader,
  WorldIcon,
  WorldIsland,
  computeConceptMapLayout,
  computeIslandSpiralLayout,
  resolveCategoryTone,
} from "./index";

function makeWorld(overrides: Partial<WorldSummaryDto> = {}): WorldSummaryDto {
  return {
    id: "wld_01TESTALPHA0000000000001",
    courseId: "crs_alpha",
    title: "Number Sense Studio",
    icon: "compass",
    colour: "primary",
    category: {
      id: "cat_alpha",
      title: "Core Skills",
      group: "school",
      colour: "primary",
      icon: "compass",
    },
    status: "active",
    origin: "browsed",
    pinned: false,
    courseStatus: "ready",
    kind: "curated",
    progress: { done: 2, total: 5 },
    next: {
      conceptId: "ALPHA-SKILL-01",
      studentTitle: "Building ratios",
      status: "developing",
    },
    reviewsDue: 0,
    quickCheckDoneAt: null,
    lastOpenedAt: "2026-11-30T00:00:00.000Z",
    ...overrides,
  };
}

function makeMap(unitCount: number, withBridge = false): WorldMapResponse {
  const units = Array.from({ length: unitCount }, (_, idx) => ({
    id: `unit_${idx + 1}`,
    title: `Unit ${idx + 1}`,
    ord: idx + 1,
  }));

  const nodes: WorldMapResponse["nodes"] = units.flatMap((u, uIdx) => [
    {
      id: `CONCEPT-${uIdx + 1}-A`,
      unitId: u.id,
      title: `Skill ${uIdx + 1}A`,
      studentTitle: `Skill ${uIdx + 1}A`,
      description: `Learn skill ${uIdx + 1}A`,
      topoOrder: uIdx * 2 + 1,
      status: uIdx === 0 ? "demonstrated" : "not_assessed",
      reliability: "supported",
      independentN: uIdx === 0 ? 2 : 0,
      independentCorrectN: uIdx === 0 ? 2 : 0,
      prereqIds: uIdx > 0 ? [`CONCEPT-${uIdx}-A`] : [],
      isBridge: false,
    },
    {
      id: `CONCEPT-${uIdx + 1}-B`,
      unitId: u.id,
      title: `Skill ${uIdx + 1}B`,
      studentTitle: `Skill ${uIdx + 1}B`,
      description: `Apply skill ${uIdx + 1}B`,
      topoOrder: uIdx * 2 + 2,
      status: "not_assessed",
      reliability: "missing",
      independentN: 0,
      independentCorrectN: 0,
      prereqIds: [`CONCEPT-${uIdx + 1}-A`],
      isBridge: false,
    },
  ]);

  if (withBridge && nodes.length > 0) {
    nodes.unshift({
      id: "BRIDGE-SKILL-01",
      unitId: "unit_external_other",
      title: "Foundation Bridge",
      studentTitle: "Foundation Bridge",
      description: "Brought from another world",
      topoOrder: 0,
      status: "retained",
      reliability: "supported",
      independentN: 4,
      independentCorrectN: 4,
      prereqIds: [],
      isBridge: true,
      bridgeCourseId: "crs_bridge",
      bridgeWorldId: "wld_01BRIDGE000000000000001",
      bridgeWorldTitle: "Earlier Foundations",
    });
    nodes[1] = {
      ...nodes[1]!,
      prereqIds: ["BRIDGE-SKILL-01"],
    };
  }

  const edges = nodes.flatMap((n) =>
    n.prereqIds.map((prereqId) => ({
      prereqId,
      conceptId: n.id,
    })),
  );

  return {
    worldId: "wld_01TESTALPHA0000000000001",
    courseId: "crs_alpha",
    title: "Number Sense Studio",
    colour: "green",
    icon: "compass",
    units,
    nodes,
    edges,
  };
}

function makeIslandWorld(idx: number, totalConcepts = 6): MyMapWorldDto {
  return {
    id: `wld_01ISLAND${String(idx).padStart(16, "0")}`,
    courseId: `crs_${idx}`,
    title: `World ${idx + 1}`,
    icon: ICON_SET[idx % ICON_SET.length]!,
    colour: ["primary", "primary-mid", "green", "orange", "tangerine", "honey"][idx % 6]!,
    status: idx === 3 ? "paused" : "active",
    courseStatus: "ready",
    counts: {
      retained: Math.min(2, totalConcepts),
      demonstrated: 1,
      developing: 1,
      needsSupport: 0,
      notAssessed: Math.max(0, totalConcepts - 4),
      total: totalConcepts,
    },
    lastOpenedAt: "2026-11-30T00:00:00.000Z",
  };
}

describe("Worlds components & layout", () => {
  it("resolves all category colour tokens without purple or raw hex codes", () => {
    const tokens = ["primary", "primary-mid", "green", "orange", "tangerine", "honey", "unknown"];
    for (const token of tokens) {
      const style = resolveCategoryTone(token);
      expect(JSON.stringify(style)).not.toMatch(/purple|violet|#/i);
      expect(style.tintBg.length).toBeGreaterThan(0);
    }
  });

  it("renders a crisp SVG icon for every entry in ICON_SET plus fallback", () => {
    for (const iconId of ICON_SET) {
      const html = renderToStaticMarkup(React.createElement(WorldIcon, { icon: iconId, size: 20 }));
      expect(html).toContain("<svg");
    }
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(WorldIcon, { icon: "non_existent_icon" }),
    );
    expect(fallbackHtml).toContain("<svg");
  });

  it("lays out ConceptMap cleanly for 1, 3, and 9 units plus bridge columns", () => {
    const map1 = computeConceptMapLayout(makeMap(1));
    expect(map1.columns).toHaveLength(1);
    expect(Object.keys(map1.positionedNodes)).toHaveLength(2);

    const map3 = computeConceptMapLayout(makeMap(3));
    expect(map3.columns).toHaveLength(3);
    expect(map3.edges.length).toBeGreaterThan(0);

    const map9 = computeConceptMapLayout(makeMap(9, true));
    expect(map9.columns).toHaveLength(10); // 1 leading bridge column + 9 unit columns
    expect(map9.columns[0]?.isBridgeGroup).toBe(true);
    expect(map9.edges.some((e) => e.isBridgeEdge)).toBe(true);

    const rendered = renderToStaticMarkup(
      React.createElement(ConceptMap, { map: makeMap(3, true), onSelectConcept: vi.fn() }),
    );
    expect(rendered).toContain("From other worlds");
    expect(rendered).toContain("border-dashed");
    expect(rendered).toContain("Earlier Foundations");
  });

  it("places 0, 1, 2, and 14 islands in My Map with zero overlap and connects bridge links", () => {
    const empty = computeIslandSpiralLayout([]);
    expect(empty.islands).toHaveLength(0);

    const single = computeIslandSpiralLayout([makeIslandWorld(0, 8)]);
    expect(single.islands).toHaveLength(1);

    const manyWorlds = Array.from({ length: 14 }, (_, i) => makeIslandWorld(i, (i % 5) * 4 + 3));
    const bridges: BridgeLinkDto[] = [
      {
        fromWorldId: manyWorlds[0]!.id,
        toWorldId: manyWorlds[2]!.id,
        conceptId: "SKILL-A",
        targetConceptId: "SKILL-B",
      },
    ];
    const layout14 = computeIslandSpiralLayout(manyWorlds, bridges);
    expect(layout14.islands).toHaveLength(14);
    expect(layout14.bridges).toHaveLength(1);

    // Every pair of distinct islands has positive gap beyond sum of radii.
    for (let i = 0; i < layout14.islands.length; i++) {
      for (let j = i + 1; j < layout14.islands.length; j++) {
        const a = layout14.islands[i]!;
        const b = layout14.islands[j]!;
        const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
        expect(dist).toBeGreaterThanOrEqual(a.radius + b.radius + 20);
      }
    }

    const emptyHtml = renderToStaticMarkup(
      React.createElement(MapCanvas, { worlds: [], bridgeLinks: [], onOpenWorld: vi.fn() }),
    );
    expect(emptyHtml).toContain("Your map is waiting. Add a world to put the first island on it.");

    const twoHtml = renderToStaticMarkup(
      React.createElement(MapCanvas, {
        worlds: manyWorlds.slice(0, 2),
        bridgeLinks: [],
        onOpenWorld: vi.fn(),
      }),
    );
    expect(twoHtml).toContain("World 1");
    expect(twoHtml).toContain("World 2");
  });

  it("renders WorldCard states (ready, preparing, paused, archived) and all supporting tiles cleanly", () => {
    const readyHtml = renderToStaticMarkup(React.createElement(WorldCard, { world: makeWorld() }));
    expect(readyHtml).toContain("Number Sense Studio");
    expect(readyHtml).toContain("Building ratios");

    const preparingHtml = renderToStaticMarkup(
      React.createElement(WorldCard, {
        world: makeWorld({ courseStatus: "preparing", next: null }),
      }),
    );
    expect(preparingHtml).toContain("Getting your world ready");
    expect(preparingHtml).toContain("put it here when it&#x27;s ready.");

    const pausedHtml = renderToStaticMarkup(
      React.createElement(WorldCard, { world: makeWorld({ status: "paused" }) }),
    );
    expect(pausedHtml).toContain("Taking a break");

    const archivedHtml = renderToStaticMarkup(
      React.createElement(WorldCard, {
        world: makeWorld({ status: "archived" }),
        actionLabel: "Bring back",
        onAction: vi.fn(),
      }),
    );
    expect(archivedHtml).toContain("Put away");
    expect(archivedHtml).toContain("You can bring it back anytime. Your progress stays.");
    expect(archivedHtml).toContain("Bring back");

    const newCardHtml = renderToStaticMarkup(React.createElement(NewWorldCard, {}));
    expect(newCardHtml).toContain("+ New world");

    const chipHtml = renderToStaticMarkup(
      React.createElement(WorldChip, { title: "Ocean Life", icon: "leaf", colour: "green" }),
    );
    expect(chipHtml).toContain("Ocean Life");

    const ringHtml = renderToStaticMarkup(
      React.createElement(ProgressRing, { done: 3, total: 6, colour: "honey", showLabel: true }),
    );
    expect(ringHtml).toContain("3/6");

    const category: CategoryDto = {
      id: "cat_earth",
      group: "explore",
      title: "Earth & Sky",
      icon: "globe",
      colour: "green",
      ord: 2,
    };
    expect(
      renderToStaticMarkup(
        React.createElement(CategoryTile, { category, selected: true, onSelect: vi.fn() }),
      ),
    ).toContain("Earth &amp; Sky");

    const course: CourseSummaryDto = {
      id: "crs_sample",
      kind: "curated",
      categoryId: "cat_earth",
      categoryTitle: "Earth & Sky",
      categoryColour: "green",
      subjectId: null,
      title: "Plate Tectonics",
      studentTitle: "How Earth moves",
      description: "Explore continents and quakes",
      icon: "globe",
      gradeMin: 6,
      gradeMax: 8,
      status: "ready",
      conceptCount: 4,
    };
    expect(
      renderToStaticMarkup(React.createElement(CourseRow, { course, onAdd: vi.fn() })),
    ).toContain("How Earth moves");

    const suggestion: CatalogSuggestionItem = {
      kind: "explore_topic",
      id: "sug_1",
      title: "Ancient Trade Routes",
      topicText: "Ancient Silk Road",
      description: "Follow caravans across Asia",
      categoryId: "cat_earth",
      categoryTitle: "History",
      colour: "orange",
      icon: "compass",
    };
    expect(
      renderToStaticMarkup(
        React.createElement(SuggestionRow, { suggestion, aiAllowed: true, onSelect: vi.fn() }),
      ),
    ).toContain("Ancient Trade Routes");

    const slot: QuestSlot = {
      slotId: "qslot_1",
      kind: "focus",
      conceptId: "ALPHA-SKILL-01",
      title: "Building ratios",
      completed: false,
      worldId: "wld_01TESTALPHA0000000000001",
      worldTitle: "Number Sense Studio",
      worldIcon: "compass",
      worldColour: "primary",
    };
    const slotHtml = renderToStaticMarkup(React.createElement(QuestSlotRow, { slot }));
    expect(slotHtml).toContain("Building ratios");
    expect(slotHtml).toContain("Number Sense Studio");

    const detail: WorldDetailResponse = {
      world: makeWorld(),
      description: "Explore everyday numbers",
      units: [
        {
          id: "u1",
          title: "Foundations",
          ord: 1,
          concepts: [],
        },
      ],
      bosses: [],
      continueStep: makeWorld().next,
      isCourseComplete: false,
    };
    const headerHtml = renderToStaticMarkup(
      React.createElement(WorldHeader, {
        detail,
        onContinue: vi.fn(),
        onQuickCheck: vi.fn(),
        onTogglePin: vi.fn(),
        onTogglePause: vi.fn(),
        onToggleArchive: vi.fn(),
      }),
    );
    expect(headerHtml).toContain("Take a break from this world");
    expect(headerHtml).toContain("Put away");
  });

  it('E1.5: practice states only without mastery evidence, normal states once E1 exists, and "Let\'s refresh this" for a concept that fell', () => {
    const base = makeMap(1);
    const generated = (over: Partial<WorldMapResponse["nodes"][number]>) => ({
      ...base.nodes[1]!,
      conceptSource: "generated" as const,
      practiceStatus: "practising" as const,
      ...over,
    });
    const render = (node: WorldMapResponse["nodes"][number]) =>
      renderToStaticMarkup(
        React.createElement(ConceptMap, {
          map: { ...base, nodes: [base.nodes[0]!, node] },
          onSelectConcept: vi.fn(),
        }),
      );

    // No E1 yet: the practice state with its AI-checked mark.
    const practice = render(generated({ status: "not_assessed" }));
    expect(practice).toContain('data-testid="practice-state"');

    // E1 exists (a trusted item): the normal state, no practice state, no AI-checked marker.
    const normal = render(generated({ status: "developing", reliability: "supported" }));
    expect(normal).not.toContain('data-testid="practice-state"');
    expect(normal).toContain("Getting there");

    // Fell from mastery: "Let's refresh this".
    const fell = render(generated({ status: "needs_support", refresh: true }));
    expect(fell).toContain('data-testid="concept-refresh"');
    expect(fell).toContain("Let&#x27;s refresh this");
    expect(render(generated({ status: "needs_support" }))).not.toContain("concept-refresh");
  });

  it('E1.5: My Map islands show "Let\'s refresh this" when a concept in the world fell', () => {
    const island = (refreshCount: number) =>
      renderToStaticMarkup(
        React.createElement(WorldIsland, {
          world: { ...makeIslandWorld(0), refreshCount },
          radius: 60,
          cx: 100,
          cy: 100,
          onOpen: vi.fn(),
        }),
      );
    expect(island(1)).toContain('data-testid="island-refresh"');
    expect(island(1)).toContain("Let&#x27;s refresh this");
    expect(island(0)).not.toContain("island-refresh");
  });
});
