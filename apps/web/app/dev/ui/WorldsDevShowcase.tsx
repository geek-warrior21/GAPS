"use client";

import React, { useState } from "react";
import { ICON_SET } from "@gaps/content";
import type {
  BridgeLinkDto,
  CatalogSuggestionItem,
  CategoryDto,
  CourseSummaryDto,
  MyMapWorldDto,
  QuestSlot,
  WorldDetailResponse,
  WorldMapResponse,
  WorldSummaryDto,
} from "@gaps/contracts";
import { Card } from "@/components/ui/Card";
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
} from "@/components/worlds";

function makeFixtureWorld(idx: number, overrides: Partial<WorldSummaryDto> = {}): WorldSummaryDto {
  const colours = ["primary", "primary-mid", "green", "orange", "tangerine", "honey"] as const;
  const colour = colours[idx % colours.length]!;
  return {
    id: `wld_01DEVFIXTURE${String(idx).padStart(12, "0")}`,
    courseId: `crs_dev_${idx}`,
    title: idx === 0 ? "Core Reasoning" : `Discovery World ${idx + 1}`,
    icon: ICON_SET[idx % ICON_SET.length]!,
    colour,
    category: {
      id: `cat_dev_${idx % 4}`,
      title: idx % 2 === 0 ? "School Studio" : "Explore Studio",
      group: idx % 2 === 0 ? "school" : "explore",
      colour,
      icon: ICON_SET[idx % ICON_SET.length]!,
    },
    status: "active",
    origin: "browsed",
    pinned: idx === 0,
    courseStatus: "ready",
    kind: "curated",
    progress: { done: Math.min(5, idx + 1), total: 6 },
    next: {
      conceptId: `DEV-SKILL-${idx}`,
      studentTitle: "Comparing patterns step by step",
      status: "developing",
    },
    reviewsDue: idx === 0 ? 1 : 0,
    quickCheckDoneAt: null,
    lastOpenedAt: "2026-11-30T00:00:00.000Z",
    ...overrides,
  };
}

function makeFixtureMap(unitCount: number): WorldMapResponse {
  const units = Array.from({ length: unitCount }, (_, idx) => ({
    id: `dev_unit_${idx + 1}`,
    title: `Unit ${idx + 1}`,
    ord: idx + 1,
  }));

  const nodes: WorldMapResponse["nodes"] = units.flatMap((u, idx) => [
    {
      id: `DEV-${unitCount}-${idx + 1}-A`,
      unitId: u.id,
      title: `Concept ${idx + 1}A`,
      studentTitle: `Foundation idea ${idx + 1}A`,
      description: "Preview concept",
      topoOrder: idx * 2 + 1,
      status: idx === 0 ? "retained" : idx === 1 ? "developing" : "not_assessed",
      reliability: idx < 2 ? "supported" : "missing",
      independentN: idx < 2 ? 2 : 0,
      independentCorrectN: idx === 0 ? 2 : 1,
      prereqIds: idx > 0 ? [`DEV-${unitCount}-${idx}-A`] : [],
      isBridge: false,
    },
    {
      id: `DEV-${unitCount}-${idx + 1}-B`,
      unitId: u.id,
      title: `Concept ${idx + 1}B`,
      studentTitle: `Applying idea ${idx + 1}B`,
      description: "Preview concept B",
      topoOrder: idx * 2 + 2,
      status: idx === 0 ? "demonstrated" : "needs_support",
      reliability: "stale",
      independentN: 1,
      independentCorrectN: idx === 0 ? 1 : 0,
      prereqIds: [`DEV-${unitCount}-${idx + 1}-A`],
      isBridge: false,
    },
  ]);

  if (unitCount === 3 && nodes.length > 0) {
    nodes.unshift({
      id: "DEV-BRIDGE-1",
      unitId: "other_unit",
      title: "Cross-World Foundation",
      studentTitle: "Cross-world prereq skill",
      description: "Shared concept across worlds",
      topoOrder: 0,
      status: "demonstrated",
      reliability: "supported",
      independentN: 3,
      independentCorrectN: 3,
      prereqIds: [],
      isBridge: true,
      bridgeCourseId: "crs_bridge",
      bridgeWorldId: "wld_01DEVFIXTURE000000000000",
      bridgeWorldTitle: "Earlier Studio",
    });
    nodes[1] = {
      ...nodes[1]!,
      prereqIds: ["DEV-BRIDGE-1"],
    };
  }

  return {
    worldId: "wld_01DEVFIXTURE000000000000",
    courseId: "crs_dev_0",
    title: `Preview Map (${unitCount} units)`,
    colour: unitCount > 3 ? "green" : "primary",
    icon: "compass",
    units,
    nodes,
    edges: nodes.flatMap((n) => n.prereqIds.map((prereqId) => ({ prereqId, conceptId: n.id }))),
  };
}

function makeIslandWorld(idx: number): MyMapWorldDto {
  const colours = ["primary", "primary-mid", "green", "orange", "tangerine", "honey"] as const;
  return {
    id: `wld_01ISLANDDEV${String(idx).padStart(10, "0")}`,
    courseId: `crs_isl_${idx}`,
    title:
      idx === 0
        ? "A Very Long Custom World Name About How Ancient Engineering Solved Water Flow"
        : `World Island ${idx + 1}`,
    icon: ICON_SET[idx % ICON_SET.length]!,
    colour: colours[idx % colours.length]!,
    status: idx === 4 ? "paused" : "active",
    courseStatus: "ready",
    counts: {
      retained: idx % 3,
      demonstrated: (idx + 1) % 3,
      developing: 1,
      needsSupport: idx % 2,
      notAssessed: 2,
      total: 4 + (idx % 6),
    },
    lastOpenedAt: "2026-11-30T00:00:00.000Z",
  };
}

export function WorldsDevShowcase() {
  const [unitMode, setUnitMode] = useState<3 | 9>(3);
  const [islandCountMode, setIslandCountMode] = useState<0 | 1 | 12>(12);
  const [selectedCat, setSelectedCat] = useState("cat_dev_0");

  const readyWorld = makeFixtureWorld(0);
  const longTitleWorld = makeFixtureWorld(1, {
    title:
      "Exploring How Ancient Builders Designed Long Bridges and Irrigation Aqueducts Across Continents",
  });
  const preparingWorld = makeFixtureWorld(2, {
    title: "Starlight & Telescopes",
    courseStatus: "preparing",
    next: null,
    progress: { done: 0, total: 4 },
  });
  const pausedWorld = makeFixtureWorld(3, {
    title: "Sound Waves Lab",
    status: "paused",
  });
  const archivedWorld = makeFixtureWorld(4, {
    title: "Story Crafting",
    status: "archived",
  });

  const twelveWorlds = Array.from({ length: 12 }, (_, idx) => makeFixtureWorld(idx));
  const twelveIslands = Array.from({ length: 12 }, (_, idx) => makeIslandWorld(idx));
  const displayedIslands =
    islandCountMode === 0 ? [] : islandCountMode === 1 ? twelveIslands.slice(0, 1) : twelveIslands;

  const sampleBridges: BridgeLinkDto[] =
    islandCountMode === 12
      ? [
          {
            fromWorldId: twelveIslands[0]!.id,
            toWorldId: twelveIslands[2]!.id,
            conceptId: "A",
            targetConceptId: "B",
          },
          {
            fromWorldId: twelveIslands[1]!.id,
            toWorldId: twelveIslands[5]!.id,
            conceptId: "C",
            targetConceptId: "D",
          },
        ]
      : [];

  const detailFixture: WorldDetailResponse = {
    world: readyWorld,
    description: "Build fluency across step-by-step patterns.",
    units: [],
    bosses: [],
    continueStep: readyWorld.next,
    isCourseComplete: false,
  };

  const sampleCategory: CategoryDto = {
    id: "cat_dev_0",
    group: "school",
    title: "Number & Logic",
    icon: "compass",
    colour: "primary",
    ord: 1,
  };

  const exploreCategory: CategoryDto = {
    id: "cat_dev_1",
    group: "explore",
    title: "Earth & Space",
    icon: "globe",
    colour: "green",
    ord: 2,
  };

  const sampleCourse: CourseSummaryDto = {
    id: "crs_dev_row",
    kind: "curated",
    categoryId: "cat_dev_0",
    categoryTitle: "Number & Logic",
    categoryColour: "primary",
    subjectId: null,
    title: "Foundational Patterns",
    studentTitle: "Patterns in everyday life",
    description: "Spot repeating structures and missing values.",
    icon: "compass",
    gradeMin: 6,
    gradeMax: 7,
    status: "ready",
    conceptCount: 6,
  };

  const sampleSuggestion: CatalogSuggestionItem = {
    kind: "explore_topic",
    id: "sug_dev",
    title: "Deep Sea Trenches",
    topicText: "Deep sea ocean trenches",
    description: "Explore how extreme pressure shapes ocean life.",
    categoryId: "cat_dev_1",
    categoryTitle: "Earth & Space",
    colour: "green",
    icon: "waves",
  };

  const sampleSlots: QuestSlot[] = [
    {
      slotId: "q_dev_1",
      kind: "review",
      conceptId: "DEV-SKILL-0",
      title: "Ratio check",
      completed: true,
      worldId: readyWorld.id,
      worldTitle: readyWorld.title,
      worldIcon: readyWorld.icon,
      worldColour: readyWorld.colour,
    },
    {
      slotId: "q_dev_2",
      kind: "focus",
      conceptId: "DEV-SKILL-1",
      title: "Reading starlight spectra",
      completed: false,
      worldId: preparingWorld.id,
      worldTitle: preparingWorld.title,
      worldIcon: "sparkles",
      worldColour: "honey",
    },
  ];

  return (
    <section
      aria-labelledby="section-worlds"
      className="space-y-6"
      data-testid="dev-worlds-showcase"
    >
      <div className="space-y-1">
        <h2
          id="section-worlds"
          className="font-display font-bold text-[22px] sm:text-[28px] leading-[1.2] text-ink"
        >
          Worlds components &amp; edge cases
        </h2>
        <p className="font-body text-[14px] text-muted">
          0 / 1 / 12 worlds, long titles, preparing, paused, put away, 3 vs 9 units, and My Map
          islands.
        </p>
      </div>

      {/* WorldHeader & primitives */}
      <WorldHeader
        detail={detailFixture}
        onContinue={() => {}}
        onQuickCheck={() => {}}
        onTogglePin={() => {}}
        onTogglePause={() => {}}
        onToggleArchive={() => {}}
      />

      <Card tone="surface" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <WorldChip title="Primary Chip" icon="compass" colour="primary" />
          <WorldChip title="Explore Chip" icon="globe" colour="green" />
          <WorldChip title="Amber Chip" icon="flame" colour="orange" />
          <WorldChip title="Honey Chip" icon="star-spark" colour="honey" />
          <ProgressRing done={4} total={6} colour="green" showLabel />
          <ProgressRing done={0} total={4} colour="primary" preparing showLabel={false} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ICON_SET.slice(0, 12).map((iconId) => (
            <span
              key={iconId}
              className="w-9 h-9 rounded-[var(--radius-sm)] border border-line bg-surface-2 inline-flex items-center justify-center text-ink"
              title={iconId}
            >
              <WorldIcon icon={iconId} size={18} />
            </span>
          ))}
        </div>

        <div className="space-y-2">
          {sampleSlots.map((slot) => (
            <QuestSlotRow key={slot.slotId} slot={slot} />
          ))}
        </div>
      </Card>

      {/* WorldCard states + NewWorldCard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <WorldCard world={readyWorld} />
        <WorldCard world={longTitleWorld} />
        <WorldCard world={preparingWorld} />
        <WorldCard world={pausedWorld} actionLabel="Resume world" onAction={() => {}} />
        <WorldCard world={archivedWorld} actionLabel="Bring back" onAction={() => {}} />
        <NewWorldCard />
      </div>

      {/* 12 worlds shelf stress test */}
      <Card tone="surface" className="space-y-3">
        <h3 className="font-display font-bold text-[18px] text-ink">
          12-world shelf fixture ({twelveWorlds.length} worlds)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {twelveWorlds.map((w) => (
            <WorldCard key={w.id} world={w} />
          ))}
        </div>
      </Card>

      {/* Catalog tiles */}
      <Card tone="surface" className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <CategoryTile
            category={sampleCategory}
            selected={selectedCat === sampleCategory.id}
            onSelect={(c) => setSelectedCat(c.id)}
          />
          <CategoryTile
            category={exploreCategory}
            selected={selectedCat === exploreCategory.id}
            onSelect={(c) => setSelectedCat(c.id)}
          />
        </div>
        <SuggestionRow suggestion={sampleSuggestion} aiAllowed onSelect={() => {}} />
        <CourseRow course={sampleCourse} onAdd={() => {}} />
      </Card>

      {/* ConceptMap 3 vs 9 units */}
      <Card tone="surface" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-[18px] text-ink">
            ConceptMap ({unitMode} units{unitMode === 3 ? " + bridge node" : ""})
          </h3>
          <div className="flex gap-2">
            {([3, 9] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setUnitMode(n)}
                className={`min-h-[44px] px-3 rounded-[var(--radius-sm)] border font-body text-[13px] font-bold cursor-pointer ui-focus-ring ${
                  unitMode === n
                    ? "bg-primary-soft border-primary text-primary-deep"
                    : "bg-surface border-line text-muted"
                }`}
              >
                {n} units
              </button>
            ))}
          </div>
        </div>

        <ConceptMap map={makeFixtureMap(unitMode)} onSelectConcept={() => {}} />
      </Card>

      {/* My Map 0 / 1 / 12 islands */}
      <Card tone="surface" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-[18px] text-ink">
            My Map canvas ({islandCountMode} worlds)
          </h3>
          <div className="flex gap-2">
            {([0, 1, 12] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setIslandCountMode(cnt)}
                className={`min-h-[44px] px-3 rounded-[var(--radius-sm)] border font-body text-[13px] font-bold cursor-pointer ui-focus-ring ${
                  islandCountMode === cnt
                    ? "bg-primary-soft border-primary text-primary-deep"
                    : "bg-surface border-line text-muted"
                }`}
              >
                {cnt} worlds
              </button>
            ))}
          </div>
        </div>

        <MapCanvas worlds={displayedIslands} bridgeLinks={sampleBridges} onOpenWorld={() => {}} />
      </Card>
    </section>
  );
}
