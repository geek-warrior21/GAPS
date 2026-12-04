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
import type { ComponentId } from "@gaps/contracts/intel";
import { getComponentEntry } from "@gaps/registry";
import { Screen } from "../screen/Screen";
import type { ScreenActionCallbacks } from "../screen/types";
import { SCREEN_REGISTRY_MAP } from "../screen/registry-map";
import messages from "@/messages/en.json";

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

/** Draws one registry component through the single Screen renderer. */
function screenHtml(
  c: ComponentId,
  props: Record<string, unknown>,
  content?: unknown,
  callbacks?: ScreenActionCallbacks,
): string {
  return renderToStaticMarkup(
    React.createElement(Screen, {
      screen: { mood: "calm", components: [{ c, v: 1, props, content }] },
      callbacks,
    }),
  );
}

const noop = () => {};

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

    // An empty unit list is a plain number (§A20.14): no unit, exact value only.
    const plain = { kind: "quantity" as const, units: [] as string[] };
    expect(isAnswerParseable(plain, JSON.stringify({ value: "12", unit: "" }))).toBe(true);
    expect(isAnswerParseable(plain, JSON.stringify({ value: "3/4", unit: "" }))).toBe(true);
    expect(isAnswerParseable(plain, "2 1/2")).toBe(true);
    expect(isAnswerParseable(plain, JSON.stringify({ value: "12", unit: "cm" }))).toBe(false);
    expect(isAnswerParseable(plain, JSON.stringify({ value: "abc", unit: "" }))).toBe(false);
    expect(isAnswerParseable(plain, "")).toBe(false);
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

  it("gives every answer control a stable id from its option id (F5)", () => {
    const pad = (inputSpec: ItemViewDto["input"], value = "") =>
      renderToStaticMarkup(
        React.createElement(AnswerPad, {
          inputSpec,
          value,
          onChange: () => {},
          onSubmit: () => {},
          itemPrompt: [],
        }),
      );
    const label = (v: string) => [{ t: "text" as const, v }];
    const choice = pad({
      kind: "choice",
      choices: [
        { id: "c1", label: label("Metal") },
        { id: "c2", label: label("Wood") },
      ],
    });
    expect(choice).toContain('data-testid="answer-option-c1"');
    expect(choice).toContain('data-option-id="c2"');
    const multi = pad({ kind: "multi_select", choices: [{ id: "m1", label: label("A") }] });
    expect(multi).toContain('data-testid="answer-option-m1"');
    const match = pad({
      kind: "match",
      leftItems: [{ id: "L1", label: "Cell" }],
      rightOptions: [{ id: "R1", label: "Energy" }],
    });
    expect(match).toContain('data-testid="answer-match-L1"');
    expect(match).toContain('value="R1"');
    const cloze = pad({ kind: "cloze", blankCount: 2, wordBank: ["switch", "wire"] });
    expect(cloze).toContain('data-testid="answer-blank-0"');
    expect(cloze).toContain('data-testid="answer-blank-1"');
    expect(cloze).toContain('data-testid="answer-word-1"');
    expect(cloze).toContain('data-option-id="wire"');
    const quantity = pad({ kind: "quantity", units: ["V", "mV"] });
    expect(quantity).toContain('data-testid="answer-quantity-value"');
    expect(quantity).toContain('data-testid="answer-quantity-unit"');
    const plainNumber = pad({ kind: "quantity", units: [] });
    expect(plainNumber).toContain('data-testid="answer-quantity-value"');
    expect(plainNumber).not.toContain('data-testid="answer-quantity-unit"');
    const order = pad({
      kind: "order",
      choices: [
        { id: "o2", label: label("Step 2") },
        { id: "o1", label: label("Step 1") },
      ],
    });
    expect(order).toContain('data-testid="answer-order-o2"');
    expect(order).toContain('data-testid="answer-order-down-o2"');
    expect(order).toContain('data-testid="answer-order-up-o1"');
    const compare = pad({ kind: "comparison" });
    for (const id of ["lt", "eq", "gt"])
      expect(compare).toContain(`data-testid="answer-compare-${id}"`);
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

  it("draws every former session element through a registered component (one registry, §A20.5)", () => {
    // Ported from "registers all 10 feedback, help, celebration, comeback, and summary elements":
    // each element the item, feedback and play registries rendered is now a registry component.
    const PORTED: Record<string, ComponentId> = {
      "item.top_bar": "progress.dots",
      "item.question_card": "item.card",
      "item.help_row": "help.row",
      "item.answer_pad": "input.fraction",
      "feedback.not_yet": "feedback.panel",
      "feedback.not_simplified": "feedback.panel",
      "feedback.clarify": "feedback.panel",
      "feedback.correct": "feedback.panel",
      "feedback.escalate": "feedback.panel",
      "feedback.boss_result": "feedback.panel",
      "help.explanation": "explain.card",
      "help.worked_example": "worked_example.stepper",
      "celebrate.lit_up": "celebrate.moment",
      "card.comeback": "celebrate.moment",
      "summary.session": "summary.card",
      "summary.boss": "summary.card",
      "card.quest": "game.quest_slot",
      "card.boss": "game.boss",
    };
    for (const id of Object.values(PORTED)) {
      expect(SCREEN_REGISTRY_MAP[id], id).toBeTypeOf("function");
      expect(getComponentEntry(id), id).not.toBeNull();
    }

    const notYetNoMcHtml = screenHtml(
      "feedback.panel",
      { voice: "detailed" },
      {
        variant: "not_yet",
        misconceptionId: null,
        hintSegments: [{ t: "text", v: "Count total equal parts first." }],
        previousAnswer: "3/1",
        hintRungUsed: 0,
        visual: { type: "fraction_bar", bars: [{ parts: 4, shaded: 1 }] },
        caption: "Each strip shows equal parts of one whole.",
      },
      { onTryAgain: noop, onHint: noop, loadingHelp: false },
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

    const notYetMcHtml = screenHtml(
      "feedback.panel",
      { voice: "detailed" },
      {
        variant: "not_yet",
        misconceptionId: "MC-PART-RATIO",
        previousAnswer: "3/2",
        hintRungUsed: 3,
      },
      { onTryAgain: noop, onHint: noop, loadingHelp: false },
    );
    expect(notYetMcHtml).toContain("Not yet. Look again.");
    expect(notYetMcHtml).toContain("Count the shaded parts first.");
    expect(notYetMcHtml).toContain(">Show me an example<");

    const notSimpHtml = screenHtml(
      "feedback.panel",
      { voice: "brief" },
      { variant: "not_simplified" },
    );
    expect(notSimpHtml).toContain("bg-honey-soft");
    expect(notSimpHtml).toContain("Can you write it in simplest form?");

    const clarifyHtml = screenHtml("feedback.panel", { voice: "brief" }, { variant: "clarify" });
    expect(clarifyHtml).toContain("bg-primary-soft");
    expect(clarifyHtml).toContain('aria-label="3 over 4"');
    expect(clarifyHtml).toContain('aria-label="1 over 3"');

    const correctIndHtml = screenHtml(
      "feedback.panel",
      { voice: "brief" },
      { variant: "correct", assisted: false, sparksAwarded: 10 },
      { onContinue: noop },
    );
    expect(correctIndHtml).toContain("Yes! You did that on your own.");
    expect(correctIndHtml).toContain("+10");

    const correctAssistedHtml = screenHtml(
      "feedback.panel",
      { voice: "brief" },
      { variant: "correct", assisted: true, sparksAwarded: 5 },
      { onContinue: noop },
    );
    expect(correctAssistedHtml).toContain("Got it. Now try one without help.");
    expect(correctAssistedHtml).toContain("+5");

    const escalateHtml = screenHtml(
      "feedback.panel",
      { voice: "detailed" },
      // The server picks the copy by context (F3); this is a class learner on a school subject.
      { variant: "escalate", message: messages.screen.escalateWithTeacher },
      { onTryEasier: noop, onTakeBreak: noop },
    );
    expect(escalateHtml).toContain("let your teacher know you might like some help");
    expect(escalateHtml).toContain(">Try an easier one<");
    expect(escalateHtml).toContain(">Take a break<");
    // With no server copy the screen never promises a teacher.
    const escalateNoCopyHtml = screenHtml(
      "feedback.panel",
      { voice: "detailed" },
      { variant: "escalate" },
      { onTryEasier: noop, onTakeBreak: noop },
    );
    expect(escalateNoCopyHtml).toContain(
      messages.screen.escalateNoTeacher.replaceAll("'", "&#x27;"),
    );
    expect(escalateNoCopyHtml.toLowerCase()).not.toContain("teacher");

    const expHtml = screenHtml(
      "explain.card",
      { length: "full" },
      { body: [{ t: "text", v: "Picture one whole split equally." }], ctaLabel: "Try it myself" },
      { onContinue: noop },
    );
    expect(expHtml).toContain(">Another way to see it<");
    expect(expHtml).toContain(">Try it myself<");

    const weHtml = screenHtml(
      "worked_example.stepper",
      { reveal: "all" },
      {
        steps: [[{ t: "text", v: "Count total parts." }]],
        result: [{ t: "text", v: "Answer is 1/2." }],
      },
      { onContinue: noop },
    );
    expect(weHtml).toContain(">Here&#x27;s one worked out<");
    expect(weHtml).toContain("bg-primary-soft");
    expect(weHtml).toContain(">Got it<");

    const litUpHtml = screenHtml(
      "celebrate.moment",
      { intensity: "big", line: "You can do this now!" },
      {
        variant: "lit_up",
        skillTitle: getConceptStudentTitle("MATH-FRAC-ADDUNLIKE"),
        previousStatus: "developing",
        newStatus: "demonstrated",
        sparksAwarded: 22,
        breakdown: formatLitUpSparksBreakdown(22, "demonstrated"),
        comebackCard: DEMO_COMEBACK,
        nextConceptTitle: getConceptStudentTitle("MATH-FRAC-MULT"),
        nextConceptStatus: "not_assessed",
      },
      { onContinue: noop, onTakeBreak: noop },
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

    const summaryHtml = screenHtml(
      "summary.card",
      { line: "Nice work today!" },
      {
        itemsDone: 4,
        changedSkills: [
          {
            conceptId: "MATH-FRAC-PART",
            status: "demonstrated",
            title: getConceptStudentTitle("MATH-FRAC-PART"),
          },
        ],
        sparksEarned: 28,
        note: "Victory! 4/4 score in 3 mins",
        nextConceptTitle: getConceptStudentTitle("MATH-FRAC-NUMLINE"),
        nextConceptStatus: "not_assessed",
      },
      { onBackHome: noop },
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

    const bossHitHtml = screenHtml(
      "feedback.panel",
      { voice: "brief" },
      { variant: "boss_result", hit: true },
      { onContinue: noop },
    );
    expect(bossHitHtml).toContain(">Hit!<");
    expect(bossHitHtml).toContain("bg-green-soft");

    const bossMissHtml = screenHtml(
      "feedback.panel",
      { voice: "brief" },
      { variant: "boss_result", hit: false },
      { onContinue: noop },
    );
    expect(bossMissHtml).toContain(">Not yet<");
    expect(bossMissHtml).toContain("bg-orange");

    const bossDefeatedHtml = screenHtml(
      "summary.card",
      { line: "Boss battle done" },
      {
        sparksEarned: 50,
        boss: { chapterId: "A", bossName: "The Equal Splitter", defeated: true, weakConcepts: [] },
      },
      { onBackToPlay: noop, onPractiseConcept: noop },
    );
    expect(bossDefeatedHtml).toContain("You beat The Equal Splitter!");
    expect(bossDefeatedHtml).toContain("+50 Sparks");
    expect(bossDefeatedHtml).toContain(">Back to Play<");

    const bossRetreatedHtml = screenHtml(
      "summary.card",
      { line: "Boss battle done" },
      {
        sparksEarned: 10,
        boss: {
          chapterId: "A",
          bossName: "The Equal Splitter",
          defeated: false,
          weakConcepts: [
            {
              conceptId: "MATH-FRAC-COMPARE",
              status: "needs_support",
              title: getConceptStudentTitle("MATH-FRAC-COMPARE"),
            },
            {
              conceptId: "MATH-FRAC-MIXED",
              status: "developing",
              title: getConceptStudentTitle("MATH-FRAC-MIXED"),
            },
          ],
        },
      },
      { onBackToPlay: noop, onPractiseConcept: noop },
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

    const dots = getProgressDots("quest", 3, 3);
    const topBarHtml = screenHtml(
      "progress.dots",
      { mode: "dots" },
      {
        current: dots.activeIndex + 1,
        total: dots.total,
        title: getConceptStudentTitle("MATH-FRAC-COMPARE"),
      },
      { onExit: noop },
    );
    expect(topBarHtml).toContain('aria-label="Exit"');
    expect(topBarHtml).toContain('aria-label="Step 3 of 5"');

    const files = [
      path.resolve(__dirname, "./SessionPlayer.tsx"),
      path.resolve(__dirname, "../screen/components/InjectedScreens.tsx"),
      path.resolve(__dirname, "../screen/components/ItemCardScreen.tsx"),
      path.resolve(__dirname, "../screen/components/HelpRowScreen.tsx"),
      path.resolve(__dirname, "../screen/components/ReflectMetaScreens.tsx"),
      path.resolve(__dirname, "../screen/components/TeachScaffoldScreens.tsx"),
      path.resolve(__dirname, "../screen/components/InputScreens.tsx"),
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
