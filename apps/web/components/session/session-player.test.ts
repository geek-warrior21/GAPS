import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ComebackCardDto, ItemViewDto, StepDto } from "@gaps/contracts";
import { AnswerPad } from "@/components/math/AnswerPad";
import { VisualViewer } from "@/components/visuals/VisualViewer";
import { SessionPlayer } from "./SessionPlayer";
import {
  didBeliefLightUp,
  formatLitUpSparksBreakdown,
  formatSummaryEncouragement,
  getAnotherWayOptions,
  getConceptStudentTitle,
  getFormatHint,
  getHintButtonLabel,
  getInitialOrderValue,
  getProgressDots,
  isAnswerParseable,
  parseFractionDisplayParts,
} from "./item-helpers";
import { ItemElementRenderer } from "./item-registry";
import { SESSION_ELEMENT_REGISTRY, SessionElementRenderer } from "./feedback-registry";

const FRACTION_ITEM: ItemViewDto = {
  id: "itm_01TEST00000000000000000001",
  conceptId: "MATH-FRAC-PART",
  prompt: [
    {
      t: "text",
      v: "A strip is divided into 4 equal parts. Exactly 3 parts are shaded. What fraction is shaded?",
    },
  ],
  visual: {
    type: "fraction_bar",
    bars: [{ parts: 4, shaded: 3 }],
  },
  input: { kind: "fraction" },
};

const COMPARISON_ITEM: ItemViewDto = {
  id: "itm_01TEST00000000000000000002",
  conceptId: "MATH-FRAC-COMPARE",
  prompt: [
    { t: "text", v: "Compare the fractions: " },
    { t: "frac", n: 2, d: 3 },
    { t: "text", v: " ☐ " },
    { t: "frac", n: 3, d: 5 },
  ],
  visual: {
    type: "fraction_bar",
    bars: [
      { parts: 3, shaded: 2 },
      { parts: 5, shaded: 3 },
    ],
  },
  input: { kind: "comparison" },
};

const DEMO_COMEBACK: ComebackCardDto = {
  id: "cmk_01TEST",
  conceptId: "MATH-FRAC-ADDUNLIKE",
  message: {
    headline: "Your hard work paid off!",
    story: "Adding and subtracting unlike fractions took extra tries earlier, and now it clicks.",
    pastPrompt: "Initial practice on 22 Nov",
    presentPrompt: "Demonstrated today!",
  },
  pastAttemptIds: ["att_1", "att_2"],
  presentAttemptIds: ["att_3", "att_4", "att_5"],
  seenAt: null,
  createdAt: "2026-11-25T10:00:00.000Z",
};

describe("Lesson player helpers & ElementRenderer slots", () => {
  it("validates answer parseability across all input specs", () => {
    expect(isAnswerParseable({ kind: "fraction" }, "")).toBe(false);
    expect(isAnswerParseable({ kind: "fraction" }, "3/")).toBe(false);
    expect(isAnswerParseable({ kind: "fraction" }, "3/0")).toBe(false);
    expect(isAnswerParseable({ kind: "fraction" }, "3/4")).toBe(true);

    expect(isAnswerParseable({ kind: "mixed" }, "2 /")).toBe(false);
    expect(isAnswerParseable({ kind: "mixed" }, "2 5/3")).toBe(false);
    expect(isAnswerParseable({ kind: "mixed" }, "2 1/3")).toBe(true);

    expect(isAnswerParseable({ kind: "number" }, "6")).toBe(true);
    expect(isAnswerParseable({ kind: "decimal" }, "0.75")).toBe(true);
    expect(isAnswerParseable({ kind: "comparison" }, "<")).toBe(true);
    expect(isAnswerParseable({ kind: "comparison" }, "1/2")).toBe(false);
    expect(isAnswerParseable({ kind: "order" }, "1/4, 1/2, 3/4")).toBe(true);

    expect(
      isAnswerParseable(
        {
          kind: "multi_select",
          choices: [
            { id: "a", label: [{ t: "text", v: "Alpha" }] },
            { id: "b", label: [{ t: "text", v: "Beta" }] },
          ],
        },
        JSON.stringify(["a", "b"]),
      ),
    ).toBe(true);
    expect(
      isAnswerParseable(
        {
          kind: "multi_select",
          choices: [{ id: "a", label: [{ t: "text", v: "Alpha" }] }],
        },
        "[]",
      ),
    ).toBe(false);

    const keyedOrderInput: ItemViewDto["input"] = {
      kind: "order",
      choices: [
        { id: "s1", label: [{ t: "text", v: "First step" }] },
        { id: "s2", label: [{ t: "text", v: "Second step" }] },
      ],
    };
    const initOrderVal = getInitialOrderValue({ prompt: [], input: keyedOrderInput });
    expect(initOrderVal).toBe(JSON.stringify(["s1", "s2"]));
    expect(isAnswerParseable(keyedOrderInput, initOrderVal)).toBe(true);
    expect(isAnswerParseable(keyedOrderInput, JSON.stringify(["s1"]))).toBe(false);

    const matchInput: ItemViewDto["input"] = {
      kind: "match",
      leftItems: [
        { id: "L1", label: "Battery" },
        { id: "L2", label: "Bulb" },
      ],
      rightOptions: [
        { id: "R1", label: "Power source" },
        { id: "R2", label: "Light emitter" },
      ],
    };
    expect(isAnswerParseable(matchInput, JSON.stringify({ L1: "R1" }))).toBe(false);
    expect(isAnswerParseable(matchInput, JSON.stringify({ L1: "R1", L2: "R2" }))).toBe(true);

    expect(isAnswerParseable({ kind: "cloze", blankCount: 1 }, "circuit")).toBe(true);
    expect(
      isAnswerParseable({ kind: "cloze", blankCount: 2 }, JSON.stringify(["series", ""])),
    ).toBe(false);
    expect(
      isAnswerParseable({ kind: "cloze", blankCount: 2 }, JSON.stringify(["series", "parallel"])),
    ).toBe(true);

    expect(
      isAnswerParseable(
        { kind: "quantity", units: ["m", "cm"] },
        JSON.stringify({ value: "12.5", unit: "cm" }),
      ),
    ).toBe(true);
    expect(
      isAnswerParseable(
        { kind: "quantity", units: ["m", "cm"] },
        JSON.stringify({ value: "abc", unit: "cm" }),
      ),
    ).toBe(false);
    expect(
      isAnswerParseable(
        { kind: "quantity", units: ["m", "cm"] },
        JSON.stringify({ value: "5", unit: "kg" }),
      ),
    ).toBe(false);
  });

  it("renders all Explore AnswerPad kinds and dispute + goal disclosures on screen steps", () => {
    const clozeHtml = renderToStaticMarkup(
      React.createElement(AnswerPad, {
        inputSpec: { kind: "cloze", blankCount: 1, wordBank: ["switch", "wire"] },
        value: "",
        onChange: () => {},
        onSubmit: () => {},
      }),
    );
    expect(clozeHtml).toContain("Fill in the blank");
    expect(clozeHtml).toContain("switch");

    const quantityHtml = renderToStaticMarkup(
      React.createElement(AnswerPad, {
        inputSpec: { kind: "quantity", units: ["V", "mV"] },
        value: "",
        onChange: () => {},
        onSubmit: () => {},
      }),
    );
    expect(quantityHtml).toContain("Quantity value");
    expect(quantityHtml).toContain("Quantity unit");

    const matchHtml = renderToStaticMarkup(
      React.createElement(AnswerPad, {
        inputSpec: {
          kind: "match",
          leftItems: [{ id: "L1", label: "Cell" }],
          rightOptions: [{ id: "R1", label: "Energy" }],
        },
        value: "",
        onChange: () => {},
        onSubmit: () => {},
      }),
    );
    expect(matchHtml).toContain("Match for Cell");
  });

  it("computes progress dots, format hints, sparks breakdown, and belief lit-up gates", () => {
    expect(getConceptStudentTitle("MATH-FRAC-PART")).toBe("Parts of a whole");
    expect(getFormatHint(FRACTION_ITEM)).toBe("Write your answer as a fraction.");
    expect(getFormatHint(COMPARISON_ITEM)).toBe("Tap <, =, or > to compare.");

    expect(getProgressDots("learn", 2, 2)).toEqual({ total: 5, activeIndex: 1 });
    expect(getProgressDots("boss", 4, 4)).toEqual({ total: 8, activeIndex: 3 });

    expect(getAnotherWayOptions({ allowAiRephrase: false }).map((o) => o.route)).toEqual([
      "picture",
      "everyday",
      "steps",
    ]);
    expect(getAnotherWayOptions({ allowAiRephrase: true }).map((o) => o.route)).toEqual([
      "picture",
      "everyday",
      "steps",
      "rephrase",
    ]);

    expect(parseFractionDisplayParts("3/4")).toEqual({ n: "3", d: "4" });
    expect(parseFractionDisplayParts("2 1/3")).toEqual({ whole: "2", n: "1", d: "3" });
    expect(parseFractionDisplayParts("7")).toBeNull();

    expect(didBeliefLightUp("developing", { status: "demonstrated" })).toBe("demonstrated");
    expect(didBeliefLightUp("demonstrated", { status: "demonstrated" })).toBeNull();
    expect(didBeliefLightUp("demonstrated", { status: "retained" })).toBe("retained");
    expect(didBeliefLightUp("retained", { status: "retained" })).toBeNull();

    expect(formatLitUpSparksBreakdown(22, "demonstrated")).toBe(
      "2 for a right answer, 20 for a new skill",
    );
    expect(formatSummaryEncouragement("Victory! You got 6/8 correct!")).toBe(
      "You put in steady practice today.",
    );

    expect(getHintButtonLabel(0)).toBe("Show me a hint (1 of 3)");
    expect(getHintButtonLabel(1)).toBe("Show me a hint (2 of 3)");
    expect(getHintButtonLabel(2)).toBe("Show me a hint (3 of 3)");
    expect(getHintButtonLabel(3)).toBe("Show me an example");
  });

  it("renders fraction AnswerPad with stacked aria-live preview, Mixed toggle, and disabled Check", () => {
    const html = renderToStaticMarkup(
      React.createElement(AnswerPad, {
        inputSpec: { kind: "fraction" },
        value: "",
        onChange: () => {},
        onSubmit: () => {},
      }),
    );
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(">Fraction<");
    expect(html).toContain(">Mixed number<");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Move to bottom box"');
    expect(html).toContain('aria-label="Move to top box"');
    expect(html).toContain('aria-label="Delete"');
    expect(html).toContain('disabled=""');
    expect(html).toContain(">Check<");
    expect(html).not.toContain("Check Answer");
  });

  it("registers all 10 feedback, help, celebration, comeback, and summary elements", () => {
    expect(Object.keys(SESSION_ELEMENT_REGISTRY).sort()).toEqual([
      "card.comeback",
      "celebrate.lit_up",
      "feedback.boss_result",
      "feedback.clarify",
      "feedback.correct",
      "feedback.escalate",
      "feedback.not_simplified",
      "feedback.not_yet",
      "help.explanation",
      "help.worked_example",
      "summary.boss",
      "summary.session",
    ]);

    const notYetNoMcHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "ny-1",
          type: "feedback.not_yet",
          props: {
            misconceptionId: null,
            hintSegments: [{ t: "text", v: "Count total equal parts first." }],
            previousAnswer: "3/1",
            hintRungUsed: 0,
            loadingHelp: false,
            pictureExplanation: {
              visual: { type: "fraction_bar", bars: [{ parts: 4, shaded: 1 }] },
              caption: "Each strip shows equal parts of one whole.",
            },
            onTryAgain: () => {},
            onHintOrExample: () => {},
          },
        },
      }),
    );
    expect(notYetNoMcHtml).toContain("Not yet. Here&#x27;s a hint.");
    expect(notYetNoMcHtml).toContain("Count total equal parts first.");
    expect(notYetNoMcHtml).toContain("h-[18px]");
    expect(notYetNoMcHtml).toContain("Your answer");
    expect(notYetNoMcHtml).toContain("It stays here so you can change it.");
    expect(notYetNoMcHtml).toContain('aria-label="3 over 1"');
    expect(notYetNoMcHtml).toContain(">Try again<");
    expect(notYetNoMcHtml).toContain(">Show me a hint (1 of 3)<");
    expect(notYetNoMcHtml).not.toMatch(/wrong|failed|incorrect/i);

    const notYetMcHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "ny-2",
          type: "feedback.not_yet",
          props: {
            misconceptionId: "MC-PART-RATIO",
            previousAnswer: "3/2",
            hintRungUsed: 3,
            loadingHelp: false,
            onTryAgain: () => {},
            onHintOrExample: () => {},
          },
        },
      }),
    );
    expect(notYetMcHtml).toContain("Not yet. Look again.");
    expect(notYetMcHtml).toContain("Count the shaded parts first.");
    expect(notYetMcHtml).toContain(">Show me an example<");

    const notSimpHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: { id: "ns", type: "feedback.not_simplified", props: {} },
      }),
    );
    expect(notSimpHtml).toContain("bg-honey-soft");
    expect(notSimpHtml).toContain("Can you write it in simplest form?");

    const clarifyHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: { id: "cl", type: "feedback.clarify", props: {} },
      }),
    );
    expect(clarifyHtml).toContain("bg-primary-soft");
    expect(clarifyHtml).toContain('aria-label="3 over 4"');
    expect(clarifyHtml).toContain('aria-label="1 over 3"');

    const correctIndHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "c1",
          type: "feedback.correct",
          props: { assisted: false, sparksAwarded: 10, onNext: () => {} },
        },
      }),
    );
    expect(correctIndHtml).toContain("Yes! You did that on your own.");
    expect(correctIndHtml).toContain("+10");

    const correctAssistedHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "c2",
          type: "feedback.correct",
          props: { assisted: true, sparksAwarded: 5, onNext: () => {} },
        },
      }),
    );
    expect(correctAssistedHtml).toContain("Got it. Now try one without help.");
    expect(correctAssistedHtml).toContain("+5");

    const escalateHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "esc",
          type: "feedback.escalate",
          props: { onTryEasier: () => {}, onTakeBreak: () => {} },
        },
      }),
    );
    expect(escalateHtml).toContain("let your teacher know you might like some help");
    expect(escalateHtml).toContain(">Try an easier one<");
    expect(escalateHtml).toContain(">Take a break<");

    const expHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "exp",
          type: "help.explanation",
          props: {
            body: [{ t: "text", v: "Picture one whole split equally." }],
            onAction: () => {},
          },
        },
      }),
    );
    expect(expHtml).toContain(">Another way to see it<");
    expect(expHtml).toContain(">Try it myself<");

    const weHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "we",
          type: "help.worked_example",
          props: {
            steps: [[{ t: "text", v: "Count total parts." }]],
            result: [{ t: "text", v: "Answer is 1/2." }],
            onAction: () => {},
          },
        },
      }),
    );
    expect(weHtml).toContain(">Here&#x27;s one worked out<");
    expect(weHtml).toContain("bg-primary-soft");
    expect(weHtml).toContain(">Got it<");

    const litUpHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "lit",
          type: "celebrate.lit_up",
          props: {
            conceptId: "MATH-FRAC-ADDUNLIKE",
            previousStatus: "developing",
            newStatus: "demonstrated",
            sparksAwarded: 22,
            comebackCard: DEMO_COMEBACK,
            nextConceptId: "MATH-FRAC-MULT",
            nextConceptStatus: "not_assessed",
            onKeepGoing: () => {},
            onTakeBreak: () => {},
          },
        },
      }),
    );
    expect(litUpHtml).toContain("rounded-b-[40px]");
    expect(litUpHtml).toContain("bg-ring-outer");
    expect(litUpHtml).toContain("bg-ring-inner");
    expect(litUpHtml).toContain("You can do this now!");
    expect(litUpHtml).toContain("Adding and subtracting unlike fractions lit up on your GapMap.");
    expect(litUpHtml).toContain("That&#x27;s a comeback!");
    expect(litUpHtml).toContain('aria-label="2 earlier tries, then 3 solved on your own"');
    expect(litUpHtml).toContain(">Keep going<");
    expect(litUpHtml).toContain(">Take a break<");

    const summaryHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "sum",
          type: "summary.session",
          props: {
            itemsDone: 4,
            changedSkills: [{ conceptId: "MATH-FRAC-PART", status: "demonstrated" }],
            sparksEarned: 28,
            nextConceptId: "MATH-FRAC-NUMLINE",
            nextConceptStatus: "not_assessed",
            note: "Victory! 4/4 score in 3 mins",
            onBackHome: () => {},
          },
        },
      }),
    );
    expect(summaryHtml).toContain(">Nice work today!<");
    expect(summaryHtml).toContain(">Questions done<");
    expect(summaryHtml).toContain(">Skills moved<");
    expect(summaryHtml).toContain(">Sparks earned<");
    expect(summaryHtml).toContain(">Back to Home<");
    expect(summaryHtml).not.toContain("4/4");
    expect(summaryHtml).not.toContain("3 mins");
  });

  it("renders learn vs boss SessionPlayer cleanly without <header> or tutor chrome", () => {
    const learnStep: StepDto = {
      kind: "screen",
      stepSeq: 1,
      context: "learn",
      source: "rules",
      awaits: "answer",
      screen: {
        mood: "calm",
        components: [
          {
            c: "progress.dots",
            v: 1,
            props: { mode: "dots" },
            content: { current: 1, total: 5 },
          },
          {
            c: "item.card",
            v: 1,
            props: {},
            content: { item: FRACTION_ITEM, context: "learn" },
          },
        ],
      },
    };

    const learnHtml = renderToStaticMarkup(
      React.createElement(SessionPlayer, {
        session: {
          id: "ses_01TEST00000000000000000001",
          studentId: "stu_01TEST00000000000000000001",
          mode: "learn",
          focusConceptId: "MATH-FRAC-PART",
          status: "active",
          budgetS: 900,
          stepSeq: 1,
          startedAt: "2026-11-25T10:00:00.000Z",
        },
        initialStep: learnStep,
      }),
    );

    expect(learnHtml).not.toContain("<header");
    expect(learnHtml).not.toContain("Sparks");
    expect(learnHtml).not.toContain("Gaps AI Maths Tutor");
    expect(learnHtml).toContain("Parts of a whole");
    expect(learnHtml).toContain("paper-on-white");
    expect(learnHtml).toContain('data-testid="help-row"');
    expect(learnHtml).toContain('aria-label="Step 1 of 5"');

    const bossHtml = renderToStaticMarkup(
      React.createElement(SessionPlayer, {
        session: {
          id: "ses_01TEST00000000000000000002",
          studentId: "stu_01TEST00000000000000000001",
          mode: "boss",
          focusConceptId: "MATH-FRAC-COMPARE",
          status: "active",
          budgetS: 1200,
          stepSeq: 1,
          startedAt: "2026-11-25T10:00:00.000Z",
        },
        initialStep: {
          kind: "screen",
          stepSeq: 1,
          context: "boss",
          source: "rules",
          awaits: "answer",
          screen: {
            mood: "playful",
            components: [
              {
                c: "progress.dots",
                v: 1,
                props: { mode: "boss_hp" },
                content: { current: 1, total: 8, bossHp: 8 },
              },
              {
                c: "item.card",
                v: 1,
                props: {},
                content: { item: COMPARISON_ITEM, context: "boss" },
              },
            ],
          },
        },
      }),
    );

    expect(bossHtml).not.toContain("<header");
    expect(bossHtml).not.toContain('data-testid="help-row"');
    expect(bossHtml).toContain('aria-label="Boss HP: 6 of 6 left"');
    expect(bossHtml).toContain("The Equal Splitter");
    expect(bossHtml).toContain("Boss battle");

    const bossHitHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "bh",
          type: "feedback.boss_result",
          props: { hit: true, onNext: () => {} },
        },
      }),
    );
    expect(bossHitHtml).toContain(">Hit!<");
    expect(bossHitHtml).toContain("bg-green-soft");

    const bossMissHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "bm",
          type: "feedback.boss_result",
          props: { hit: false, onNext: () => {} },
        },
      }),
    );
    expect(bossMissHtml).toContain(">Not yet<");
    expect(bossMissHtml).toContain("bg-orange");

    const bossDefeatedHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "bd",
          type: "summary.boss",
          props: {
            chapterId: "A",
            bossName: "The Equal Splitter",
            defeated: true,
            sparksEarned: 50,
            weakConcepts: [],
            onBackToPlay: () => {},
            onPractiseConcept: () => {},
          },
        },
      }),
    );
    expect(bossDefeatedHtml).toContain("You beat The Equal Splitter!");
    expect(bossDefeatedHtml).toContain("+50 Sparks");
    expect(bossDefeatedHtml).toContain(">Back to Play<");

    const bossRetreatedHtml = renderToStaticMarkup(
      React.createElement(SessionElementRenderer, {
        block: {
          id: "br",
          type: "summary.boss",
          props: {
            chapterId: "A",
            bossName: "The Equal Splitter",
            defeated: false,
            sparksEarned: 10,
            weakConcepts: [
              { conceptId: "MATH-FRAC-COMPARE", status: "needs_support" },
              { conceptId: "MATH-FRAC-MIXED", status: "developing" },
            ],
            onBackToPlay: () => {},
            onPractiseConcept: () => {},
          },
        },
      }),
    );
    expect(bossRetreatedHtml).toContain("Good try! Practise these two, then come back:");
    expect(bossRetreatedHtml).toContain("Practise Comparing fractions");
    expect(bossRetreatedHtml).toContain("Mixed numbers");
    expect(bossRetreatedHtml).not.toMatch(/\b(lost|failed|wrong)\b/i);
  });

  it("restyles VisualViewer and contains zero hardcoded hex literals in session modules", () => {
    const barHtml = renderToStaticMarkup(
      React.createElement(VisualViewer, { visual: COMPARISON_ITEM.visual }),
    );
    expect(barHtml).toContain("bg-honey");
    expect(barHtml).toContain("bg-primary-light");
    expect(barHtml).toContain("bg-empty");

    const topBarHtml = renderToStaticMarkup(
      React.createElement(ItemElementRenderer, {
        block: {
          id: "t",
          type: "item.top_bar",
          props: {
            conceptId: "MATH-FRAC-COMPARE",
            mode: "quest",
            seenItemCount: 3,
            stepSeq: 3,
            onExit: () => {},
          },
        },
      }),
    );
    expect(topBarHtml).toContain('aria-label="Exit"');
    expect(topBarHtml).toContain('aria-label="Step 3 of 5"');

    const files = [
      path.resolve(__dirname, "./SessionPlayer.tsx"),
      path.resolve(__dirname, "./item-registry.tsx"),
      path.resolve(__dirname, "./feedback-registry.tsx"),
      path.resolve(__dirname, "./item-helpers.ts"),
      path.resolve(__dirname, "../math/AnswerPad.tsx"),
      path.resolve(__dirname, "../visuals/VisualViewer.tsx"),
      path.resolve(__dirname, "../ui/Sprinkles.tsx"),
      path.resolve(__dirname, "../../app/session/page.tsx"),
    ];
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });
});
