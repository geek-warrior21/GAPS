import { describe, expect, it } from "vitest";
import { correctAnswerText, decimalText } from "./answer-text";
import { rational } from "./rational";
import { verify } from "./verify";
import type { AnswerSpec } from "./types";

describe("correctAnswerText", () => {
  const cases: ReadonlyArray<[AnswerSpec, string]> = [
    [{ kind: "rational", value: rational(3n, 4n), form: "simplest" }, "3/4"],
    [{ kind: "rational", value: rational(7n, 4n), form: "mixed" }, "1 3/4"],
    [{ kind: "integer", value: 12n }, "12"],
    [{ kind: "decimal", value: rational(3n, 4n) }, "0.75"],
    [{ kind: "decimal", value: rational(-5n, 2n) }, "-2.5"],
    [{ kind: "decimal", value: rational(6n, 3n) }, "2.0"],
    [{ kind: "comparison", value: "<" }, "<"],
    [{ kind: "choice", value: "c_loop", options: [] }, "c_loop"],
    [{ kind: "order", value: [rational(1n, 2n), rational(3n, 4n)] }, "1/2, 3/4"],
  ];

  it.each(cases.map(([s, t]) => [s.kind, s, t] as const))(
    "formats a %s answer",
    (_kind, spec, text) => {
      expect(correctAnswerText(spec)).toBe(text);
    },
  );

  it("the verifier accepts the text it produces", () => {
    for (const [spec] of cases) {
      if (spec.kind === "choice") continue;
      expect(verify(spec, correctAnswerText(spec)).outcome).toBe("correct");
    }
  });

  it("cuts a non-terminating decimal at 12 places", () => {
    expect(decimalText(rational(1n, 3n))).toBe("0.333333333333");
  });
});
