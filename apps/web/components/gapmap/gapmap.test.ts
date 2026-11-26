import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GapMapResponse } from "@gaps/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  buildGapMapBlocks,
  computeConceptGraphLayout,
  formatRecentTries,
  resolveWhyStatusCopy,
} from "./gapmap-helpers";
import { ConceptGraphElement, GAPMAP_ELEMENT_REGISTRY, WhyStatusElement } from "./gapmap-registry";

const SAMPLE_GAPMAP: GapMapResponse = {
  chapters: [
    { id: "A", strand: "fractions", title: "Meet the fractions", ord: 1 },
    { id: "B", strand: "fractions", title: "Fraction operations", ord: 2 },
  ],
  concepts: [
    {
      id: "MATH-FRAC-PART",
      chapterId: "A",
      title: "Parts of a Whole",
      studentTitle: "Parts of a whole",
      description: "Parts of a whole",
      topoOrder: 1,
      status: "demonstrated",
      reliability: "high",
      independentN: 3,
      independentCorrectN: 3,
      prereqIds: [],
    },
    {
      id: "MATH-FRAC-ADDUNLIKE",
      chapterId: "B",
      title: "Adding Unlike Fractions",
      studentTitle: "Adding and subtracting unlike fractions",
      description: "Convert unlike fractions",
      topoOrder: 10,
      status: "developing",
      reliability: "medium",
      independentN: 4,
      independentCorrectN: 2,
      prereqIds: ["MATH-FRAC-PART"],
    },
    {
      id: "MATH-FRAC-WORD",
      chapterId: "B",
      title: "Fraction Word Problems",
      studentTitle: "Fraction word problems",
      description: "Solve word problems",
      topoOrder: 14,
      status: "not_assessed",
      reliability: "missing",
      independentN: 0,
      independentCorrectN: 0,
      prereqIds: ["MATH-FRAC-ADDUNLIKE"],
    },
  ],
  summary: {
    totalConcepts: 3,
    demonstratedCount: 1,
    retainedCount: 0,
    needsSupportCount: 0,
    developingCount: 1,
    notAssessedCount: 1,
  },
};

describe("GapMap registry, layout, and Why-status copy", () => {
  it("registers map.concept_graph, map.why_status, and status.chip and wraps any subject graph", () => {
    expect(Object.keys(GAPMAP_ELEMENT_REGISTRY).sort()).toEqual([
      "map.concept_graph",
      "map.why_status",
      "status.chip",
    ]);

    const blocks = buildGapMapBlocks(SAMPLE_GAPMAP);
    expect(blocks[0].type).toBe("map.concept_graph");

    const layout = computeConceptGraphLayout(SAMPLE_GAPMAP);
    expect(layout.columns).toHaveLength(2);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(2);
  });

  it("maps every status + reliability combination to exact student-safe copy without forbidden words", () => {
    expect(resolveWhyStatusCopy({ status: "not_assessed", reliability: "missing" })).toMatchObject({
      heading: 'Why "Not explored yet"?',
      reasonLine: "You haven't tried this one yet.",
      glossaryLine: "We need a few more answers to be sure.",
    });

    expect(
      resolveWhyStatusCopy({
        status: "needs_support",
        reliability: "supported",
        ruleMet: "two_misses",
      }).reasonLine,
    ).toBe("Your last two tries on your own were 'not yet'. Let's practise it together.");

    expect(
      resolveWhyStatusCopy({
        status: "needs_support",
        reliability: "conflicting",
        attempts: [
          {
            id: "a1",
            at: "2026-11-22T10:00:00Z",
            outcome: "incorrect",
            assistanceLevel: 0,
            tryNo: 1,
            rawAnswer: "2/5",
            misconceptionId: "MC-ADD-ACROSS",
          },
          {
            id: "a2",
            at: "2026-11-22T10:05:00Z",
            outcome: "incorrect",
            assistanceLevel: 0,
            tryNo: 1,
            rawAnswer: "2/6",
            misconceptionId: "MC-ADD-ACROSS",
          },
        ],
      }),
    ).toMatchObject({
      reasonLine: "The same tricky idea came up a few times. A little practice will sort it out.",
      glossaryLine: "Your answers have been up and down. A couple more will settle it.",
    });

    expect(resolveWhyStatusCopy({ status: "developing", reliability: "stale" })).toMatchObject({
      reasonLine:
        "You've started this. A few more right answers on your own, on different questions, will light it up.",
      glossaryLine: "It's been a while. A quick check will refresh this.",
    });

    expect(
      resolveWhyStatusCopy({ status: "demonstrated", reliability: "supported" }),
    ).toMatchObject({
      reasonLine: "You got 3 of your last 4 right on your own, on different questions.",
      glossaryLine: null,
    });

    expect(resolveWhyStatusCopy({ status: "retained", reliability: "supported" }).reasonLine).toBe(
      "You still knew it a week later. That's locked in!",
    );
  });

  it("formats up to 4 recent tries newest-first with IST dates, help marker, and misconception title", () => {
    const formatted = formatRecentTries([
      {
        id: "old",
        at: "2026-11-01T10:00:00.000Z",
        outcome: "incorrect",
        assistanceLevel: 0,
        tryNo: 1,
        rawAnswer: "1/5",
      },
      {
        id: "n1",
        at: "2026-11-22T06:00:00.000Z",
        outcome: "correct",
        assistanceLevel: 0,
        tryNo: 1,
        rawAnswer: "1/2",
      },
      {
        id: "n2",
        at: "2026-11-22T06:05:00.000Z",
        outcome: "incorrect",
        assistanceLevel: 1,
        tryNo: 1,
        rawAnswer: "2/6",
        misconceptionId: "MC-ADD-ACROSS",
      },
      {
        id: "n3",
        at: "2026-11-23T06:05:00.000Z",
        outcome: "correct",
        assistanceLevel: 0,
        tryNo: 1,
        rawAnswer: "3/4",
      },
      {
        id: "n4",
        at: "2026-11-24T06:05:00.000Z",
        outcome: "correct",
        assistanceLevel: 0,
        tryNo: 1,
        rawAnswer: "5/6",
      },
    ]);

    expect(formatted).toHaveLength(4);
    expect(formatted[0]?.id).toBe("n4");
    expect(formatted[2]).toMatchObject({
      dateLabel: "22 Nov",
      badgeText: "Not yet",
      assisted: true,
      misconceptionTitle: "Adding numerators and denominators across",
    });
    expect(formatted[3]?.badgeText).toBe("Got it");
  });

  it("highlights selected node, prerequisite borders, dashed/solid edges, and dims others", () => {
    const html = renderToStaticMarkup(
      React.createElement(ConceptGraphElement, {
        data: SAMPLE_GAPMAP,
        selectedConceptId: "MATH-FRAC-ADDUNLIKE",
        onSelectConcept: vi.fn(),
        setNodeButtonRef: vi.fn(),
      }),
    );

    expect(html).toContain("border-[3px] border-ink shadow-[0_0_0_5px_var(--honey-soft)]");
    expect(html).toContain("border-primary");
    expect(html).toContain("opacity-50");
    expect(html).toContain('stroke="var(--primary)"');
  });

  it("contains zero raw hex literals and zero forbidden internal or negative words in GapMap sources", () => {
    const whyHtml = renderToStaticMarkup(
      React.createElement(WhyStatusElement, {
        concept: SAMPLE_GAPMAP.concepts[1]!,
        allConcepts: SAMPLE_GAPMAP.concepts,
        evidence: {
          conceptId: "MATH-FRAC-ADDUNLIKE",
          status: "developing",
          reliability: "supported",
          independentN: 4,
          independentCorrectN: 2,
          attempts: [],
        },
        isLoadingEvidence: false,
        onSelectConceptId: vi.fn(),
      }),
    );
    expect(whyHtml).not.toMatch(/\b(reliability|evidence|rule|wrong|failed|incorrect)\b/i);

    const files = [
      path.resolve(import.meta.dirname, "./gapmap-helpers.ts"),
      path.resolve(import.meta.dirname, "./gapmap-registry.tsx"),
      path.resolve(import.meta.dirname, "./GapMap.tsx"),
      path.resolve(import.meta.dirname, "../../app/gapmap/page.tsx"),
    ];
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    for (const file of files) {
      expect(hexRe.test(fs.readFileSync(file, "utf8")), `${file} contains raw hex`).toBe(false);
    }
  });
});
