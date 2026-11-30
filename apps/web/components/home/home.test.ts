import fs from "node:fs";
import path from "node:path";
import type { GapMapResponse, HomeDashboardResponse } from "@gaps/contracts";
import { describe, expect, it } from "vitest";
import { buildContinueBlockData, buildHomeBlocks, summarizeGapMapCounts } from "./home-helpers";

const BASE_GAPMAP: GapMapResponse = {
  chapters: [
    { id: "A", strand: "fractions", title: "Meet the fractions", ord: 1 },
    { id: "B", strand: "fractions", title: "Fraction operations", ord: 2 },
    { id: "C", strand: "fractions", title: "Fractions in the world", ord: 3 },
  ],
  concepts: [
    {
      id: "MATH-FRAC-PART",
      chapterId: "A",
      title: "Parts of a Whole",
      studentTitle: "Parts of a whole",
      description: "Identify equal parts.",
      topoOrder: 1,
      status: "not_assessed",
      reliability: "missing",
      independentN: 0,
      independentCorrectN: 0,
      prereqIds: [],
    },
    {
      id: "MATH-FRAC-ADDUNLIKE",
      chapterId: "B",
      title: "Adding Unlike Fractions",
      studentTitle: "Adding and subtracting unlike fractions",
      description: "Convert to common denominators.",
      topoOrder: 10,
      status: "not_assessed",
      reliability: "missing",
      independentN: 0,
      independentCorrectN: 0,
      prereqIds: [],
    },
    {
      id: "MATH-FRAC-WORD",
      chapterId: "C",
      title: "Fraction Word Problems",
      studentTitle: "Fraction word problems",
      description: "Solve word problems.",
      topoOrder: 14,
      status: "not_assessed",
      reliability: "missing",
      independentN: 0,
      independentCorrectN: 0,
      prereqIds: [],
    },
  ],
  summary: {
    totalConcepts: 3,
    demonstratedCount: 0,
    retainedCount: 0,
    needsSupportCount: 0,
    developingCount: 0,
    notAssessedCount: 3,
  },
};

function makeHome(overrides: Partial<HomeDashboardResponse> = {}): HomeDashboardResponse {
  return {
    student: {
      id: "stu_1",
      displayName: "Asha",
      sparksTotal: 0,
    },
    focusConcept: {
      id: "MATH-FRAC-PART",
      title: "Parts of a Whole",
      studentTitle: "Parts of a whole",
      status: "not_assessed",
    },
    dailyQuest: {
      id: "qst_1",
      questDate: "2026-11-26",
      status: "in_progress",
      slots: [
        { slotId: "s1", title: "Warmup", kind: "review", completed: false },
        { slotId: "s2", title: "Practice", kind: "learn", completed: false },
        { slotId: "s3", title: "Challenge", kind: "challenge", completed: false },
      ],
    },
    dueReviews: [],
    recentComebackCard: null,
    activeSession: null,
    ...overrides,
  };
}

describe("Home dashboard block helpers", () => {
  it("computes first-visit data for Asha with Quick check (3 min) as primary CTA", () => {
    const home = makeHome();
    const blocks = buildHomeBlocks(home, BASE_GAPMAP);
    expect(blocks.map((b) => b.type)).toEqual([
      "card.continue",
      "card.quest",
      "card.gapmap_preview",
    ]);

    const continueData = buildContinueBlockData(home, BASE_GAPMAP);
    expect(continueData.variant).toBe("first_visit");
    expect(continueData.subtitleCopy).toBe(
      "Take a short check, or jump right into Parts of a whole.",
    );
    expect(continueData.primaryLabel).toBe("Quick check (3 min)");
    expect(continueData.secondaryLabel).toBe("Just start");
  });

  it("renders developing state for Ravi and unseen comeback card when unlocked", () => {
    const raviHome = makeHome({
      student: { id: "stu_ravi", displayName: "Ravi", sparksTotal: 15 },
      focusConcept: {
        id: "MATH-FRAC-ADDUNLIKE",
        title: "Adding Unlike Fractions",
        studentTitle: "Adding and subtracting unlike fractions",
        status: "developing",
      },
    });
    const continueData = buildContinueBlockData(raviHome, BASE_GAPMAP);
    expect(continueData.variant).toBe("continue");
    expect(continueData.subtitleCopy).toBe("You're getting there. Keep going.");
    expect(continueData.primaryLabel).toBe("Continue learning");

    const withUnseenComeback = makeHome({
      ...raviHome,
      recentComebackCard: {
        id: "cmk_1",
        conceptId: "MATH-FRAC-ADDUNLIKE",
        message: {
          headline: "Your hard work paid off!",
          story: "You answered 3 questions cleanly today. That's a comeback!",
          pastPrompt: "Initial practice on 2026-11-23",
          presentPrompt: "Demonstrated today!",
        },
        pastAttemptIds: ["att_1"],
        presentAttemptIds: ["att_2", "att_3", "att_4"],
        seenAt: null,
        createdAt: new Date().toISOString(),
      },
    });
    const blocksWithComeback = buildHomeBlocks(withUnseenComeback, BASE_GAPMAP);
    expect(blocksWithComeback.some((b) => b.type === "card.comeback")).toBe(true);

    const withSeenComeback = makeHome({
      ...withUnseenComeback,
      recentComebackCard: {
        ...withUnseenComeback.recentComebackCard!,
        seenAt: new Date().toISOString(),
      },
    });
    expect(
      buildHomeBlocks(withSeenComeback, BASE_GAPMAP).some((b) => b.type === "card.comeback"),
    ).toBe(false);
  });

  it("prioritizes due review prompt for Meera and aggregates retained + demonstrated into canDo", () => {
    const meeraHome = makeHome({
      student: { id: "stu_meera", displayName: "Meera", sparksTotal: 40 },
      focusConcept: {
        id: "MATH-FRAC-EQUIV",
        title: "Equivalent Fractions",
        studentTitle: "Equivalent fractions",
        status: "demonstrated",
      },
      dueReviews: [
        {
          id: "rev_1",
          conceptId: "MATH-FRAC-EQUIV",
          conceptTitle: "Equivalent fractions",
          kind: "retention",
          dueAt: "2026-11-25T00:00:00.000Z",
        },
      ],
    });
    const continueData = buildContinueBlockData(meeraHome, BASE_GAPMAP);
    expect(continueData.subtitleCopy).toBe(
      "We'll start with a quick check on Equivalent fractions.",
    );
    expect(continueData.primaryHref).toContain("mode=review");

    expect(
      summarizeGapMapCounts({
        ...BASE_GAPMAP,
        summary: {
          totalConcepts: 14,
          demonstratedCount: 2,
          retainedCount: 3,
          developingCount: 1,
          needsSupportCount: 4,
          notAssessedCount: 4,
        },
      }),
    ).toEqual({
      canDo: 5,
      gettingThere: 1,
      toWorkOn: 4,
      toExplore: 4,
    });
  });

  it("contains zero raw hex literals or forbidden copy across Home UI sources", () => {
    const files = [
      path.resolve(import.meta.dirname, "./home-helpers.ts"),
      path.resolve(import.meta.dirname, "../../app/home/page.tsx"),
    ];
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    const forbiddenCopyRe = /\b(wrong|failed|incorrect)\b/i;

    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      expect(hexRe.test(src), `${file} contains raw hex literal`).toBe(false);
      expect(forbiddenCopyRe.test(src), `${file} contains forbidden word`).toBe(false);
    }
  });
});
