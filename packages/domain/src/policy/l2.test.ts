import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { TEST_FRACTION_CONCEPTS } from "../test-fixtures";
import type { BeliefStatus, ConceptId, ConceptNode } from "../types";
import {
  canStartBossToday,
  canUnlockChapterBoss,
  composeBossBattle,
  composeDailyQuest,
  composeMultiWorldDailyQuest,
  evaluateBossBattle,
  planLearnSessionOpen,
  selectTemplate,
  targetDifficulty,
  type WorldQuestSource,
} from "./l2";

describe("L2 session composition", () => {
  it("plans at most one due review first on another concept in a learn session", () => {
    const plan = planLearnSessionOpen("MATH-FRAC-EQUIV", [
      { conceptId: "MATH-FRAC-EQUIV", dueAt: "2026-11-12T08:00:00.000Z" },
      { conceptId: "MATH-FRAC-PART", dueAt: "2026-11-12T09:00:00.000Z" },
    ]);
    expect(plan).toEqual({
      budgetSeconds: 900,
      firstAction: "RETRIEVAL_REVIEW",
      reviewConceptId: "MATH-FRAC-PART",
    });

    expect(planLearnSessionOpen("MATH-FRAC-EQUIV", [])).toEqual({
      budgetSeconds: 900,
      firstAction: "LEARN_FOCUS",
      reviewConceptId: null,
    });
  });

  it("computes target difficulty and prefers unused templates", () => {
    expect(targetDifficulty("not_assessed", 0)).toBe(1);
    expect(targetDifficulty("needs_support", 2)).toBe(1);
    expect(targetDifficulty("developing", 0)).toBe(2);
    expect(targetDifficulty("developing", 1)).toBe(2);
    expect(targetDifficulty("developing", 2)).toBe(3);

    const picked = selectTemplate(
      [
        { id: "T1", difficulty: 2, reviewed: true },
        { id: "T2", difficulty: 2, reviewed: true },
        { id: "T3", difficulty: 2, reviewed: false },
      ],
      ["T1"],
      2,
      createRng(42),
      true,
    );
    expect(picked?.id).toBe("T2");

    // Nearest difficulty fallback & empty reviewed pool
    expect(
      selectTemplate([{ id: "T1", difficulty: 1, reviewed: false }], [], 2, createRng(1)),
    ).toBeNull();
    expect(
      selectTemplate(
        [
          { id: "T1", difficulty: 1, reviewed: true },
          { id: "T2", difficulty: 3, reviewed: true },
        ],
        ["T1"],
        2,
        createRng(1),
      )?.id,
    ).toBe("T2");
  });

  it("draws fresh deterministic seeds while excluding seeds seen in the last 7 days", async () => {
    const { drawFreshSeed } = await import("./l2");
    const rngA = createRng(100);
    const first = drawFreshSeed("T1", new Set(), (s) => ({ s }), rngA);
    expect(first).not.toBeNull();

    const seen = new Set([`T1#${first?.seed ?? 0}`]);
    const second = drawFreshSeed(
      "T1",
      seen,
      (s) => (s === first?.seed ? null : { s }),
      createRng(100),
    );
    expect(second).not.toBeNull();
    expect(second?.seed).not.toBe(first?.seed);

    const exhausted = drawFreshSeed("T1", new Set(), () => null, createRng(100), 3);
    expect(exhausted).toBeNull();
  });

  it("composes cold-start Daily Quest with 3 grade-entry items", () => {
    const quest = composeDailyQuest({
      studentId: "stu_01J00000000000000000000001",
      istDate: "2026-11-12",
      grade: 7,
      startConceptId: null,
      beliefs: {},
      dueReviewConceptIds: [],
      concepts: TEST_FRACTION_CONCEPTS,
    });
    expect(quest.slots).toHaveLength(3);
    expect(quest.slots.every((s) => s.conceptId === "MATH-FRAC-EQUIV" && s.kind === "focus")).toBe(
      true,
    );
  });

  it("composes deterministic 4-5 slot Daily Quests with due reviews, focus, and stretch", () => {
    const beliefs: Partial<Record<ConceptId, { status: BeliefStatus }>> = {
      "MATH-FRAC-PART": { status: "demonstrated" },
      "MATH-FRAC-NUMLINE": { status: "developing" },
      "MATH-NUM-HCF": { status: "not_assessed" },
      "MATH-FRAC-EQUIV": { status: "developing" },
    };

    const qNoReview = composeDailyQuest({
      studentId: "stu_01J00000000000000000000001",
      istDate: "2026-11-12",
      grade: 7,
      startConceptId: null,
      beliefs,
      dueReviewConceptIds: [],
      concepts: TEST_FRACTION_CONCEPTS,
    });
    expect(qNoReview.slots.map((s) => s.kind)).toEqual(["focus", "focus", "focus", "stretch"]);
    expect(qNoReview.slots[3]?.conceptId).toBe("MATH-FRAC-COMPARE");

    const qTwoReviews = composeDailyQuest({
      studentId: "stu_01J00000000000000000000001",
      istDate: "2026-11-12",
      grade: 7,
      startConceptId: null,
      beliefs,
      dueReviewConceptIds: ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE", "MATH-NUM-HCF"],
      concepts: TEST_FRACTION_CONCEPTS,
    });
    expect(qTwoReviews.slots.map((s) => s.kind)).toEqual([
      "review",
      "review",
      "focus",
      "focus",
      "stretch",
    ]);
    expect(qTwoReviews).toEqual(
      composeDailyQuest({
        studentId: "stu_01J00000000000000000000001",
        istDate: "2026-11-12",
        grade: 7,
        startConceptId: null,
        beliefs,
        dueReviewConceptIds: ["MATH-FRAC-PART", "MATH-FRAC-NUMLINE", "MATH-NUM-HCF"],
        concepts: TEST_FRACTION_CONCEPTS,
      }),
    );
  });

  it("composes multi-world Daily Quest for 0, 1, 2, and 4 active worlds excluding paused/archived", () => {
    const makeCourseConcepts = (prefix: string): ConceptNode[] => [
      {
        id: `${prefix}-1`,
        studentTitle: `${prefix} 1`,
        chapter: `${prefix}-U1`,
        topoOrder: 1,
        prerequisites: [],
      },
      {
        id: `${prefix}-2`,
        studentTitle: `${prefix} 2`,
        chapter: `${prefix}-U1`,
        topoOrder: 2,
        prerequisites: [`${prefix}-1`],
      },
    ];
    const w = (
      worldId: string,
      status: WorldQuestSource["status"],
      lastOpenedAtMs: number | null,
    ): WorldQuestSource => ({
      worldId,
      courseId: `CRS-${worldId}`,
      status,
      level: 7,
      startConceptId: null,
      lastOpenedAtMs,
      createdAtMs: 1000,
      concepts: makeCourseConcepts(`CON-${worldId}`),
    });

    // 0 active worlds (only paused and archived) -> 0 slots
    const empty = composeMultiWorldDailyQuest({
      studentId: "stu_1",
      istDate: "2026-11-30",
      worlds: [w("wld_paused", "paused", 5000), w("wld_archived", "archived", 6000)],
      beliefs: {},
      dueReviews: [{ conceptId: "CON-wld_paused-1", dueAt: "2026-11-29T00:00:00Z" }],
    });
    expect(empty.slots).toEqual([]);

    // 1 active world -> 2 focus + 1 stretch (3 slots), + 1 review -> 4 slots
    const oneWorldNoRev = composeMultiWorldDailyQuest({
      studentId: "stu_1",
      istDate: "2026-11-30",
      worlds: [w("w1", "active", 5000)],
      beliefs: { "CON-w1-1": { status: "developing" } },
      dueReviews: [],
    });
    expect(oneWorldNoRev.slots).toHaveLength(3);
    expect(oneWorldNoRev.slots.every((s) => s.worldId === "w1")).toBe(true);
    expect(oneWorldNoRev.slots.map((s) => s.kind)).toEqual(["focus", "focus", "stretch"]);

    // 2 active worlds with 3 due reviews -> 2 reviews (oldest first) + w1 focus + w2 focus + stretch = 5
    const twoWorldsWithReviews = composeMultiWorldDailyQuest({
      studentId: "stu_1",
      istDate: "2026-11-30",
      worlds: [
        w("w_older", "active", 2000),
        w("w_newer", "active", 9000),
        w("w_paused", "paused", 10_000),
      ],
      beliefs: {
        "CON-w_newer-1": { status: "demonstrated" },
        "CON-w_older-1": { status: "developing" },
      },
      dueReviews: [
        { conceptId: "CON-w_paused-1", dueAt: "2026-11-01T00:00:00Z" }, // paused: excluded!
        { conceptId: "CON-w_newer-1", dueAt: "2026-11-25T00:00:00Z" },
        { conceptId: "CON-w_older-1", dueAt: "2026-11-20T00:00:00Z" }, // oldest active
      ],
    });
    expect(twoWorldsWithReviews.slots).toHaveLength(5);
    expect(twoWorldsWithReviews.slots.map((s) => s.kind)).toEqual([
      "review",
      "review",
      "focus",
      "focus",
      "focus", // w_newer has CON-w_newer-2 as focus already, no distinct stretch -> 2nd world focus
    ]);
    expect(twoWorldsWithReviews.slots[0]?.conceptId).toBe("CON-w_older-1");
    expect(twoWorldsWithReviews.slots[1]?.conceptId).toBe("CON-w_newer-1");
    expect(twoWorldsWithReviews.slots.some((s) => s.worldId === "w_paused")).toBe(false);

    // 4 active worlds -> picks top 2 most recently opened active worlds deterministically
    const fourWorlds = composeMultiWorldDailyQuest({
      studentId: "stu_1",
      istDate: "2026-11-30",
      worlds: [
        w("w_old1", "active", 100),
        w("w_old2", "active", 200),
        w("w_top2", "active", 8000),
        w("w_top1", "active", 9000),
      ],
      beliefs: { "CON-w_top1-1": { status: "developing" } },
      dueReviews: [],
    });
    expect(fourWorlds.slots).toHaveLength(3);
    expect(fourWorlds.slots.every((s) => s.worldId === "w_top1" || s.worldId === "w_top2")).toBe(
      true,
    );
    expect(fourWorlds.slots[0]?.worldId).toBe("w_top1");
    expect(fourWorlds.slots[1]?.worldId).toBe("w_top2");
    expect(fourWorlds.slots[2]?.kind).toBe("stretch");
    expect(fourWorlds.slots[2]?.worldId).toBe("w_top1");

    // E5: an assigned (higher-priority) world comes first even when opened least recently, and its
    // teacher focus concept replaces the computed focus.
    const assigned = composeMultiWorldDailyQuest({
      studentId: "stu_1",
      istDate: "2026-11-30",
      worlds: [
        w("w_recent", "active", 9000),
        { ...w("w_assigned", "active", 100), priority: 1, focusConceptId: "CON-w_assigned-2" },
      ],
      beliefs: {},
      dueReviews: [],
    });
    expect(assigned.slots[0]).toMatchObject({
      worldId: "w_assigned",
      kind: "focus",
      conceptId: "CON-w_assigned-2",
    });
    expect(assigned.slots[1]?.worldId).toBe("w_recent");
  });

  it("handles Boss Battle unlock (>= ceil(n/2)), 8-item weighted spread, daily gate, and >= 6/8 win", () => {
    // Chapter B has 5 concepts -> needs 3 developing+ to unlock
    expect(
      canUnlockChapterBoss(
        "B",
        {
          "MATH-NUM-LCM": { status: "developing" },
          "MATH-FRAC-ADDLIKE": { status: "demonstrated" },
        },
        TEST_FRACTION_CONCEPTS,
      ),
    ).toBe(false);

    const beliefsB: Partial<Record<ConceptId, { status: BeliefStatus }>> = {
      "MATH-NUM-LCM": { status: "developing" },
      "MATH-FRAC-ADDLIKE": { status: "demonstrated" },
      "MATH-FRAC-ADDUNLIKE": { status: "developing" },
    };
    expect(canUnlockChapterBoss("B", beliefsB, TEST_FRACTION_CONCEPTS)).toBe(true);

    const battle = composeBossBattle({
      studentId: "stu_01J00000000000000000000001",
      istDate: "2026-11-12",
      chapter: "B",
      beliefs: beliefsB,
      concepts: TEST_FRACTION_CONCEPTS,
    });
    expect(battle.items).toHaveLength(8);
    expect(battle.items.every((i) => i.difficulty === 2 && !i.helpAllowed)).toBe(true);
    const devCount = battle.items.filter(
      (i) => i.conceptId === "MATH-NUM-LCM" || i.conceptId === "MATH-FRAC-ADDUNLIKE",
    ).length;
    expect(devCount).toBeGreaterThanOrEqual(4);

    expect(canStartBossToday(null, "2026-11-12")).toBe(true);
    expect(canStartBossToday("2026-11-12", "2026-11-12")).toBe(false);
    expect(canStartBossToday("2026-11-11", "2026-11-12")).toBe(true);

    expect(
      evaluateBossBattle(Array(6).fill("correct").concat(["incorrect", "incorrect"])).defeated,
    ).toBe(true);
    expect(
      evaluateBossBattle(Array(5).fill("correct").concat(["incorrect", "incorrect", "incorrect"]))
        .defeated,
    ).toBe(false);

    // Incomplete battle (< 8 items) must never declare victory
    const incomplete = evaluateBossBattle(Array(6).fill("correct"));
    expect(incomplete.total).toBe(6);
    expect(incomplete.completed).toBe(false);
    expect(incomplete.defeated).toBe(false);
    expect(() => evaluateBossBattle(Array(6).fill("correct"), { requireComplete: true })).toThrow();

    // Over-long battle (> 8 items) is rejected
    expect(() => evaluateBossBattle(Array(9).fill("correct"))).toThrow();
  });
});
