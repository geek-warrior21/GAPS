import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QuestDto, UnitBossInfoDto } from "@gaps/contracts";
import { BossCharacter, resolveBossCharacterKind } from "./BossCharacter";
import {
  buildPlayBlocks,
  formatBossUnlockCopy,
  getSparksMilestoneProgress,
  wasBossPlayedTodayIst,
} from "./play-helpers";
import { PLAY_ELEMENT_REGISTRY, PlayElementRenderer, SparksMilestoneCard } from "./play-registry";

const SAMPLE_QUEST: QuestDto = {
  id: "qst_01TEST",
  questDate: "2026-11-26",
  status: "in_progress",
  slots: [
    {
      slotId: "s1",
      title: "Review core skill",
      kind: "review",
      conceptId: "ALPHA-01",
      completed: true,
      worldId: "wld_01A",
      worldTitle: "Foundations World",
      worldIcon: "compass",
      worldColour: "primary",
    },
    {
      slotId: "s2",
      title: "Practice next step",
      kind: "learn",
      conceptId: "BETA-01",
      completed: false,
      worldId: "wld_01B",
      worldTitle: "Discovery World",
      worldIcon: "globe",
      worldColour: "green",
    },
    {
      slotId: "s3",
      title: "Stretch challenge",
      kind: "challenge",
      conceptId: "ALPHA-02",
      completed: false,
      worldId: "wld_01A",
      worldTitle: "Foundations World",
      worldIcon: "compass",
      worldColour: "primary",
    },
  ],
};

const READY_BOSS: UnitBossInfoDto = {
  unitId: "unit_A",
  unitTitle: "Unit One",
  worldId: "wld_01A",
  name: "The Gatekeeper",
  title: "Unit One Boss: The Gatekeeper",
  unlocked: true,
  unlockRule: "Demonstrate or develop at least 4 of 7 Unit One concepts",
  status: "ready",
  totalConcepts: 7,
  developingOrMasteredCount: 4,
  lastResult: null,
};

const LOCKED_BOSS: UnitBossInfoDto = {
  unitId: "unit_B",
  unitTitle: "Unit Two",
  worldId: "wld_01A",
  name: "The Catalyst",
  title: "Unit Two Boss: The Catalyst",
  unlocked: false,
  unlockRule: "Demonstrate or develop at least 3 of 5 Unit Two concepts",
  status: "locked",
  totalConcepts: 5,
  developingOrMasteredCount: 2,
  lastResult: null,
};

const DEFEATED_BOSS_PAST: UnitBossInfoDto = {
  unitId: "unit_C",
  unitTitle: "Unit Three",
  worldId: "wld_01A",
  name: "The Final Riddle",
  title: "Unit Three Boss: The Final Riddle",
  unlocked: true,
  unlockRule: "Demonstrate or develop at least 1 of 2 Unit Three concepts",
  status: "defeated",
  totalConcepts: 2,
  developingOrMasteredCount: 1,
  lastResult: {
    correctN: 7,
    totalN: 8,
    status: "defeated",
    at: "2026-11-20T10:00:00.000Z",
  },
};

describe("Play helpers, BossCharacter art, and registered Play elements", () => {
  it("resolves boss character art cleanly with generic fallback", () => {
    expect(resolveBossCharacterKind("A")).toBe("splitter");
    expect(resolveBossCharacterKind("B")).toBe("multiplier");
    expect(resolveBossCharacterKind("C")).toBe("riddle");
    expect(resolveBossCharacterKind("Z")).toBe("generic");

    const splitterHtml = renderToStaticMarkup(
      React.createElement(BossCharacter, { character: "A", size: 62 }),
    );
    expect(splitterHtml).toContain('aria-hidden="true"');
    expect(splitterHtml).toContain("var(--tangerine-soft)");

    const defeatedHtml = renderToStaticMarkup(
      React.createElement(BossCharacter, { character: "C", size: 62, defeated: true }),
    );
    expect(defeatedHtml).toContain("var(--honey)");

    const lockedHtml = renderToStaticMarkup(
      React.createElement(BossCharacter, { character: "B", size: 62, locked: true }),
    );
    expect(lockedHtml).toContain("var(--grey-dot)");
  });

  it("formats plain unlock rule from API fields and computes Sparks milestones", () => {
    expect(formatBossUnlockCopy(LOCKED_BOSS)).toBe(
      "Wakes up when 3 skills in Unit Two are Getting there or better. You have 2.",
    );

    const p = getSparksMilestoneProgress(380);
    expect(p.targetMilestone).toBe(500);
    expect(p.remaining).toBe(120);
    expect(p.percent).toBe(76);

    const cardHtml = renderToStaticMarkup(
      React.createElement(SparksMilestoneCard, { sparksTotal: 380 }),
    );
    expect(cardHtml).toContain('aria-label="380 of 500 Sparks"');
    expect(cardHtml).toContain("120 more Sparks to unlock the");
  });

  it("renders card.quest with WorldChips and card.boss across ready, locked, and defeated/today states", () => {
    expect(Object.keys(PLAY_ELEMENT_REGISTRY).sort()).toEqual(["card.boss", "card.quest"]);

    const nowSameIstDay = new Date("2026-11-20T14:00:00.000Z");
    const blocksSameDay = buildPlayBlocks(
      SAMPLE_QUEST,
      [READY_BOSS, LOCKED_BOSS, DEFEATED_BOSS_PAST],
      nowSameIstDay,
      {
        wld_01A: {
          id: "wld_01A",
          title: "Foundations World",
          icon: "compass",
          colour: "primary",
        },
      },
    );
    expect(blocksSameDay).toHaveLength(4);
    expect(wasBossPlayedTodayIst(DEFEATED_BOSS_PAST, nowSameIstDay)).toBe(true);

    const questHtml = renderToStaticMarkup(
      React.createElement(PlayElementRenderer, {
        block: blocksSameDay[0]!,
        onStartQuest: () => {},
        onStartBoss: () => {},
      }),
    );
    expect(questHtml).toContain("Today&#x27;s quest");
    expect(questHtml).toContain("3 questions, about 5 minutes. Hints are fine.");
    expect(questHtml).toContain("Keep going");
    expect(questHtml).toContain("+20 Sparks");
    expect(questHtml).toContain("Foundations World");
    expect(questHtml).toContain("Discovery World");

    const readyHtml = renderToStaticMarkup(
      React.createElement(PlayElementRenderer, {
        block: blocksSameDay[1]!,
        onStartQuest: () => {},
        onStartBoss: () => {},
      }),
    );
    expect(readyHtml).toContain("The Gatekeeper");
    expect(readyHtml).toContain("Foundations World");
    expect(readyHtml).toContain(">Battle<");

    const lockedHtml = renderToStaticMarkup(
      React.createElement(PlayElementRenderer, {
        block: blocksSameDay[2]!,
        onStartQuest: () => {},
        onStartBoss: () => {},
      }),
    );
    expect(lockedHtml).toContain('aria-label="Locked"');
    expect(lockedHtml).toContain("border-dashed");
    expect(lockedHtml).toContain("You have 2.");

    const defeatedSameDayHtml = renderToStaticMarkup(
      React.createElement(PlayElementRenderer, {
        block: blocksSameDay[3]!,
        onStartQuest: () => {},
        onStartBoss: () => {},
      }),
    );
    expect(defeatedSameDayHtml).toContain("Beaten 7 of 8");
    expect(defeatedSameDayHtml).toContain("Back tomorrow");

    const laterDayBlocks = buildPlayBlocks(
      SAMPLE_QUEST,
      [DEFEATED_BOSS_PAST],
      new Date("2026-11-22T10:00:00.000Z"),
    );
    const defeatedReplayHtml = renderToStaticMarkup(
      React.createElement(PlayElementRenderer, {
        block: laterDayBlocks[1]!,
        onStartQuest: () => {},
        onStartBoss: () => {},
      }),
    );
    expect(defeatedReplayHtml).toContain("Beaten 7 of 8");
    expect(defeatedReplayHtml).toContain("Play again");
  });

  it("contains zero hardcoded hex literals across Play modules", () => {
    const files = [
      path.resolve(__dirname, "./BossCharacter.tsx"),
      path.resolve(__dirname, "./play-helpers.ts"),
      path.resolve(__dirname, "./play-registry.tsx"),
      path.resolve(__dirname, "../../app/play/page.tsx"),
    ];
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });
});
