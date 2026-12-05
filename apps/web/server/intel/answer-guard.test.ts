import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ItemViewDto } from "@gaps/contracts";
import type { LearnerSnapshot, Screen } from "@gaps/contracts/intel";
import { validateFrameText, type NextStepOutput } from "@gaps/intelligence";
import { SCREEN_COPY } from "../copy";
import { buildAnswerGuard, textRevealsAnswer } from "./answer-guard";
import { buildResolvedItemPayload } from "./runtime-helper";
import { resolveScreenStep } from "./screen-resolver";

const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../../fixtures/intel/snapshot.json"), "utf8"),
) as LearnerSnapshot;

function screenWith(
  components: Screen["components"],
  item: ReturnType<typeof buildResolvedItemPayload>,
) {
  const decision = {
    params: {},
    screen: { components },
    then: undefined,
  } as unknown as NextStepOutput;
  return resolveScreenStep({
    decision,
    abstractScreen: { components },
    snapshot,
    stepSeq: 3,
    mode: "learn",
    planSource: "plan",
    studentGoal: "Try writing 42 here.",
    mood: "calm",
    item,
  });
}

function itemRow(answer: unknown, input: ItemViewDto["input"], misconceptionAnswers: unknown = {}) {
  return buildResolvedItemPayload(
    {
      id: "itm_01JT0000000000000000000000",
      templateId: "test/guard",
      conceptId: snapshot.focus.conceptId,
      prompt: [{ t: "text", v: "Find the missing number." }],
      hints: [],
      workedExample: { steps: [], result: [] },
      visual: null,
      answer,
      misconceptionAnswers,
    },
    input,
    false,
  );
}

describe("on-screen answer guard (finding F1, I9)", () => {
  it("replaces the mock 'Try writing 42 here.' next to an item whose answer is 42", () => {
    const item = itemRow({ kind: "integer", value: "42" }, { kind: "number" });
    const res = screenWith(
      [
        { c: "goal.banner" },
        { c: "text.frame", props: { kind: "hook", text: "Try writing forty-two here." } },
        { c: "item.card", ref: "$item" },
      ],
      item,
    );
    const json = JSON.stringify(res.step.screen);
    expect(json).not.toContain("42");
    expect(json).not.toMatch(/forty/i);
    const banner = res.step.screen.components.find((c) => c.c === "goal.banner");
    expect((banner?.content as { studentGoal: string }).studentGoal).toBe(
      SCREEN_COPY.leakGuardGoal,
    );
    const frame = res.step.screen.components.find((c) => c.c === "text.frame");
    expect((frame?.props as { text: string }).text).toBe(SCREEN_COPY.leakGuardLine);
    expect(res.leaksBlocked).toEqual(["goal.banner", "text.frame"]);
  });

  it("replaces a keyed answer's word (choice label, normalised as keyed-1.0)", () => {
    const item = itemRow(
      { kind: "choice", key: "opt_b", distractorMap: { opt_a: "MC-X" } },
      {
        kind: "choice",
        choices: [
          { id: "opt_a", label: [{ t: "text", v: "Series circuit" }] },
          { id: "opt_b", label: [{ t: "text", v: "Parallel circuit" }] },
        ],
      },
    );
    const res = screenWith(
      [
        { c: "text.frame", props: { kind: "hook", text: "Think about a PARALLEL  circuit." } },
        { c: "item.card", ref: "$item" },
      ],
      item,
    );
    expect(JSON.stringify(res.step.screen.components[0])).not.toMatch(/parallel/i);
    expect(res.leaksBlocked).toEqual(["text.frame"]);
    // The distractor (a misconception answer) is guarded too.
    expect(textRevealsAnswer("Is it a series circuit?", item.answerGuard!)).toBe(true);
  });

  it("leaves text that does not state the answer untouched", () => {
    const item = itemRow(
      { kind: "rational", value: { n: "3", d: "4" }, form: "any" },
      {
        kind: "fraction",
      },
    );
    const line = "Look at how the parts fit together.";
    const res = screenWith(
      [
        { c: "text.frame", props: { kind: "hook", text: line } },
        { c: "item.card", ref: "$item" },
      ],
      { ...item },
    );
    expect((res.step.screen.components[0]?.props as { text: string }).text).toBe(line);
    expect(res.leaksBlocked).toEqual([]);
    // Exact Rational matching: "three quarters" is 3/4, "a half" is not.
    expect(textRevealsAnswer("three quarters of the way", item.answerGuard!)).toBe(true);
    expect(textRevealsAnswer("about a half", item.answerGuard!)).toBe(false);
    // Curated misconception answers (misconception id -> value) are guarded.
    const guard = buildAnswerGuard({ kind: "integer", value: "5" }, { "MC-ADD-ACROSS": "7" });
    expect(textRevealsAnswer("seven", guard)).toBe(true);
  });

  it("V11 rejects any digit in plan-written text", () => {
    const errs = validateFrameText("Try writing 4 here.", { path: "studentGoal", maxWords: 15 });
    expect(errs.map((e) => e.code)).toContain("V11");
    expect(
      validateFrameText("Try it in your own words.", { path: "studentGoal", maxWords: 15 }),
    ).toEqual([]);
  });
});
