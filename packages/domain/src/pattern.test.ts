import { describe, expect, it } from "vitest";
import {
  checkPattern,
  formatPatternNumber,
  instantiatePattern,
  patternOptionOrder,
  type PatternSpec,
} from "./pattern";
import { rational } from "./rational";

const BASE: PatternSpec = {
  stem: "A shelf has {rows} rows of {per} jars. How many jars are there?",
  variables: { rows: { min: "2", max: "9" }, per: { min: "3", max: "12" } },
  answer: { expression: "rows * per", form: "integer", min: "1", max: "200" },
  distractors: [
    { expression: "rows + per", misconception: "m1" },
    { expression: "rows * per + per", misconception: "m2" },
  ],
  hints: [
    "Each row holds the same number of jars.",
    "Equal groups: multiply the groups by the size of each group.",
    "Count one row first, then take that many rows.",
  ],
  workedExample: {
    prompt: "A tray has {rows} rows of {per} cups.",
    steps: ["Equal rows mean multiplying.", "{rows} × {per} = {=rows * per}"],
    result: "{=rows * per} cups",
  },
};

describe("number patterns (content standard §6)", () => {
  it("the same seed gives the same instance; the answer is computed exactly", () => {
    const a = instantiatePattern(BASE, 7);
    const b = instantiatePattern(BASE, 7);
    expect(a).toEqual(b);
    if (!a.ok) throw new Error(a.problem);
    const rows = Number(a.instance.values.rows);
    const per = Number(a.instance.values.per);
    expect(a.instance.answerText).toBe(String(rows * per));
    expect(a.instance.stem).toBe(
      `A shelf has ${rows} rows of ${per} jars. How many jars are there?`,
    );
    expect(a.instance.expression).toBe(`(${rows}) * (${per})`);
    expect(a.instance.distractors.map((d) => d.misconception)).toEqual(["m1", "m2"]);
    // The worked example comes from another draw and shows its own result.
    expect(a.instance.workedExample.result).toMatch(/^\d+ cups$/);
    expect(patternOptionOrder(a.instance)).toHaveLength(3);
  });

  it("passes the 50-instance check with enough different questions", () => {
    const check = checkPattern(BASE);
    expect(check.problems).toEqual([]);
    expect(check.instances).toHaveLength(50);
    expect(check.distinct).toBeGreaterThanOrEqual(30);
  });

  it("rejects a pattern that divides by zero", () => {
    const check = checkPattern({
      ...BASE,
      variables: { rows: { min: "0", max: "5" }, per: { min: "1", max: "40" } },
      answer: { expression: "per / rows", form: "any" },
      distractors: [],
    });
    expect(check.problems[0]).toMatch(
      /^the answer divides by zero \(or cannot be worked out\) for /,
    );
  });

  it("rejects answers in the wrong form or range, and distractors equal to the answer", () => {
    expect(
      checkPattern({ ...BASE, answer: { expression: "rows / per", form: "integer" } }).problems[0],
    ).toMatch(/is not a whole number for/);
    expect(
      checkPattern({ ...BASE, answer: { expression: "rows * per", form: "integer", max: "10" } })
        .problems[0],
    ).toMatch(/is outside … to 10 for/);
    expect(
      checkPattern({
        ...BASE,
        distractors: [{ expression: "per * rows", misconception: "m1" }],
      }).problems[0],
    ).toMatch(/^distractor 1 equals the answer for/);
    expect(
      checkPattern({
        ...BASE,
        distractors: [
          { expression: "rows + per", misconception: "m1" },
          { expression: "per + rows", misconception: "m2" },
        ],
      }).problems[0],
    ).toMatch(/^two distractors are both \d+ for/);
  });

  it("needs at least 30 different questions in 50", () => {
    const check = checkPattern({
      ...BASE,
      variables: { rows: { values: ["2", "3"] }, per: { values: ["4", "5"] } },
    });
    expect(check.problems).toEqual([
      "only 4 different questions in 50 (needs at least 30): allow more values",
    ]);
  });

  it("explains bad placeholders, variables and constraints in plain words", () => {
    expect(checkPattern({ ...BASE, stem: "How many {cups}?" }).problems[0]).toBe(
      "{cups} is not a variable",
    );
    expect(
      checkPattern({ ...BASE, variables: { Rows: { min: "1", max: "2" } } }).problems[0],
    ).toMatch(/^variable "Rows": use lowercase/);
    expect(
      checkPattern({
        ...BASE,
        variables: { rows: { min: "5", max: "2" }, per: { min: "1", max: "2" } },
      }).problems[0],
    ).toBe("variable rows: min is more than max");
    expect(
      checkPattern({ ...BASE, constraints: [{ expression: "rows - per", min: "500" }] })
        .problems[0],
    ).toBe("the constraints are never met: widen the allowed values");
    expect(
      checkPattern({ ...BASE, answer: { expression: "rows * k", form: "any" } }).problems[0],
    ).toBe('the answer "rows * k" uses a name that is not a variable');
  });

  it("steps, exclusions, decimals and fractions stay exact", () => {
    const spec: PatternSpec = {
      ...BASE,
      stem: "Share {total} m of ribbon into {parts} equal parts.",
      variables: {
        total: { min: "0.5", max: "5", step: "0.5", exclude: ["2.5"] },
        parts: { values: ["2", "4"] },
      },
      answer: { expression: "total / parts", form: "decimal" },
      distractors: [],
      constraints: [{ expression: "total * 2", integer: true }],
      workedExample: {
        prompt: "Share {total} kg of rice into {parts} bags.",
        steps: ["Equal shares mean dividing.", "{total} ÷ {parts} = {=total / parts}"],
        result: "{=total / parts} kg",
      },
    };
    for (let seed = 1; seed <= 30; seed += 1) {
      const out = instantiatePattern(spec, seed);
      if (!out.ok) throw new Error(out.problem);
      expect(out.instance.values.total).not.toBe("2.5");
      expect(Number(out.instance.answerText)).toBeCloseTo(
        Number(out.instance.values.total) / Number(out.instance.values.parts),
      );
    }
    expect(formatPatternNumber(rational(3n, 4n))).toBe("0.75");
    expect(formatPatternNumber(rational(1n, 3n))).toBe("1/3");
    expect(formatPatternNumber(rational(-5n, 2n))).toBe("-2.5");
    expect(formatPatternNumber(rational(12n, 1n))).toBe("12");
    const thirds = checkPattern({
      ...BASE,
      answer: { expression: "rows / 3", form: "fraction" },
      distractors: [],
      variables: { rows: { min: "1", max: "40" }, per: { min: "1", max: "40" } },
    });
    expect(thirds.problems).toEqual([]);
  });
});
