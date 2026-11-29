import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChapterWithConceptsDto, CurriculumTopic } from "@gaps/contracts";
import { SANDBOX_ELEMENT_REGISTRY, SandboxElementRenderer } from "../lesson/sandbox-registry";
import {
  HOW_A_LESSON_WORKS_STEPS,
  LEARN_VISITED_STORAGE_KEY,
  countChapterYouCanDo,
  formatStudentNextActionTitle,
  getConceptRowCtaLabel,
  getNextActionBadgeCopy,
  hasMultipleSubjects,
} from "./learn-helpers";
import {
  HowLessonWorksStrip,
  LEARN_ELEMENT_REGISTRY,
  LearnElementRenderer,
} from "./learn-registry";

const SAMPLE_CHAPTER: ChapterWithConceptsDto = {
  id: "A",
  strand: "Fractions",
  title: "Meet the fractions",
  ord: 1,
  concepts: [
    {
      id: "MATH-FRAC-PART",
      chapterId: "A",
      title: "Unit and proper fractions",
      studentTitle: "Parts of a whole",
      description: "Recognise and write parts of a whole.",
      topoOrder: 1,
      status: "demonstrated",
    },
    {
      id: "MATH-FRAC-EQUIV",
      chapterId: "A",
      title: "Fraction equivalence",
      studentTitle: "Equal pieces & equivalence",
      description: "Spot equivalent fractions.",
      topoOrder: 2,
      status: "needs_support",
    },
    {
      id: "MATH-FRAC-COMPARE",
      chapterId: "A",
      title: "Comparing like and unlike denominators",
      studentTitle: "Comparing fractions",
      description: "Compare two fractions.",
      topoOrder: 3,
      status: "not_assessed",
    },
  ],
};

function makeTopic(id: string, subject: "maths" | "science"): CurriculumTopic {
  return {
    id,
    subject,
    level: 6,
    title: id,
    studentTitle: id,
    description: `Explore ${id}`,
    defaultLessonId: `lesson-${id}`,
    entryLessonId: `lesson-${id}`,
  };
}

describe("Learn helpers, registered Learn elements, and Sandbox registry", () => {
  it("computes chapter progress, CTA labels, subject toggle visibility, and student next-action copy", () => {
    expect(HOW_A_LESSON_WORKS_STEPS.map((s) => `${s.number} ${s.label}`)).toEqual([
      "1 Explore",
      "2 Answer",
      "3 Get help if you need it",
      "4 Show what you know",
    ]);
    expect(LEARN_VISITED_STORAGE_KEY).toBeTruthy();

    expect(countChapterYouCanDo(SAMPLE_CHAPTER)).toEqual({ ready: 1, total: 3 });
    expect(getConceptRowCtaLabel("not_assessed")).toBe("Try this");
    expect(getConceptRowCtaLabel("needs_support")).toBe("Practise");
    expect(getConceptRowCtaLabel("developing")).toBe("Practise");
    expect(getConceptRowCtaLabel("demonstrated")).toBe("Review");
    expect(getConceptRowCtaLabel("retained")).toBe("Review");

    expect(hasMultipleSubjects([makeTopic("m1", "maths")])).toBe(false);
    expect(hasMultipleSubjects([makeTopic("m1", "maths"), makeTopic("s1", "science")])).toBe(true);

    expect(getNextActionBadgeCopy("revisit_unresolved")).toBe("Pick up where you left off");
    expect(getNextActionBadgeCopy("fresh_check")).toBe("Quick check");
    expect(getNextActionBadgeCopy("continue_next_objective")).toBe("Up next");
    expect(formatStudentNextActionTitle("Fresh Check: Parts of a whole")).toBe("Parts of a whole");
    expect(formatStudentNextActionTitle("Next Objective: Conductors and insulators")).toBe(
      "Up next: Conductors and insulators",
    );
  });

  it("renders card.chapter, card.concept_row, and HowLessonWorksStrip cleanly", () => {
    expect(Object.keys(LEARN_ELEMENT_REGISTRY).sort()).toEqual([
      "card.chapter",
      "card.concept_row",
    ]);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(LearnElementRenderer, {
        block: {
          id: "chapter-A",
          type: "card.chapter",
          props: {
            chapter: SAMPLE_CHAPTER,
            expanded: true,
            onToggle: () => {},
            onStartConcept: () => {},
          },
        },
      }),
    );

    expect(expandedHtml).toContain("Meet the fractions");
    expect(expandedHtml).toContain("1 of 3 you can do");
    expect(expandedHtml).toContain("Parts of a whole");
    expect(expandedHtml).toContain(">Review<");
    expect(expandedHtml).toContain(">Practise<");
    expect(expandedHtml).toContain(">Try this<");
    expect(expandedHtml).not.toContain("Locked");

    const collapsedHtml = renderToStaticMarkup(
      React.createElement(LearnElementRenderer, {
        block: {
          id: "chapter-A",
          type: "card.chapter",
          props: {
            chapter: SAMPLE_CHAPTER,
            expanded: false,
            onToggle: () => {},
            onStartConcept: () => {},
          },
        },
      }),
    );
    expect(collapsedHtml).toContain("Meet the fractions");
    expect(collapsedHtml).not.toContain('data-testid="concept-row-MATH-FRAC-PART"');

    const stripOpenHtml = renderToStaticMarkup(
      React.createElement(HowLessonWorksStrip, { open: true, onToggle: () => {} }),
    );
    expect(stripOpenHtml).toContain("How a lesson works");
    expect(stripOpenHtml).toContain("Explore");
    expect(stripOpenHtml).toContain("Show what you know");
  });

  it("renders registered sandbox widgets with glossary and circuit labels", () => {
    expect(Object.keys(SANDBOX_ELEMENT_REGISTRY).sort()).toEqual([
      "sandbox.circuit_loop",
      "sandbox.fraction_strip",
      "sandbox.number_line",
      "sandbox.sorting",
    ]);

    const stripHtml = renderToStaticMarkup(
      React.createElement(SandboxElementRenderer, {
        block: {
          id: "strip-1",
          type: "sandbox.fraction_strip",
          props: {
            config: {
              simulationKind: "fraction_strip",
              initialParts: 4,
              initialShaded: 2,
              minParts: 1,
              maxParts: 8,
              allowChangeParts: true,
              allowChangeShaded: true,
              targetFraction: { n: 2, d: 4 },
              instruction: "Shade 2 out of 4 equal parts.",
            },
            currentParts: 4,
            currentShaded: 2,
          },
        },
      }),
    );
    expect(stripHtml).toContain("Goal:");
    expect(stripHtml).toContain("2/4");

    const openCircuitHtml = renderToStaticMarkup(
      React.createElement(SandboxElementRenderer, {
        block: {
          id: "circuit-open",
          type: "sandbox.circuit_loop",
          props: {
            config: {
              simulationKind: "circuit_loop",
              initialSwitchState: "open",
              initialWireConnected: true,
              hasBattery: true,
              hasBulb: true,
              conductiveObject: "none",
              instruction: "Test opening and closing the switch.",
            },
            switchState: "open",
            wireConnected: true,
          },
        },
      }),
    );
    expect(openCircuitHtml).toContain("Circuit open");

    const closedCircuitHtml = renderToStaticMarkup(
      React.createElement(SandboxElementRenderer, {
        block: {
          id: "circuit-closed",
          type: "sandbox.circuit_loop",
          props: {
            config: {
              simulationKind: "circuit_loop",
              initialSwitchState: "closed",
              initialWireConnected: true,
              hasBattery: true,
              hasBulb: true,
              conductiveObject: "none",
              instruction: "Test opening and closing the switch.",
            },
            switchState: "closed",
            wireConnected: true,
          },
        },
      }),
    );
    expect(closedCircuitHtml).toContain("Circuit closed");
  });

  it("enforces Part B student copy, token, CSS uppercase, arrow, and emoji invariants", () => {
    const webRoot = path.resolve(__dirname, "../..");
    const files: string[] = [
      path.join(webRoot, "app/page.tsx"),
      path.join(webRoot, "messages/en.json"),
    ];

    const collect = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (full.includes("/components/teacher") || full.includes("/components/admin")) continue;
          collect(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
          files.push(full);
        }
      }
    };

    for (const sub of [
      "app/home",
      "app/learn",
      "app/play",
      "app/gapmap",
      "app/session",
      "app/login",
      "app/profile",
      "app/solve",
      "app/lesson",
      "components",
    ]) {
      collect(path.join(webRoot, sub));
    }

    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const arrowRe = /[→←↑↓]/;
    const hexRe = /#[0-9a-fA-F]{3,8}\b/;
    const oldPaletteRe =
      /\b(slate|gray|zinc|neutral|stone|red|rose|pink|purple|violet|indigo|teal|cyan|emerald|amber|yellow)-[0-9]{2,3}\b/;
    const bannedCopyRe = /\b(reasonCode|rules-1\.0|Target skill|Measurement|timer|streak|rank)\b/i;

    for (const file of files) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]!;
        if (line.trim().startsWith("//") || line.trim().startsWith("*")) continue;
        expect(line, `no uppercase CSS in ${file}:${i + 1}`).not.toMatch(
          /className=.*\buppercase\b/,
        );
        expect(line, `no arrow characters in ${file}:${i + 1}`).not.toMatch(arrowRe);
        expect(line, `no emoji in ${file}:${i + 1}`).not.toMatch(emojiRe);
        if (path.basename(file) !== "GoogleMark.tsx") {
          expect(line, `no raw hex in ${file}:${i + 1}`).not.toMatch(hexRe);
        }
        expect(line, `no old palette class in ${file}:${i + 1}`).not.toMatch(oldPaletteRe);
        if (file.endsWith("en.json")) {
          expect(line, `clean en.json copy line ${i + 1}`).not.toMatch(bannedCopyRe);
          expect(line, `no ALL_CAPS enum in en.json line ${i + 1}`).not.toMatch(
            /\b[A-Z]{2,}_[A-Z0-9_]+\b/,
          );
        }
      }
    }
  });
});
