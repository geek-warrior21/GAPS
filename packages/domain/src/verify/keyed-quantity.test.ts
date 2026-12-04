import { describe, expect, it } from "vitest";
import {
  KEYED_VERIFIER_VERSION,
  QUANTITY_VERIFIER_VERSION,
  evaluateArithmeticExpression,
  verifyKeyed,
  verifyQuantity,
  type KeyedAnswerSpec,
  type QuantityAnswerSpec,
} from "./index";

describe("evaluateArithmeticExpression", () => {
  it("evaluates exact arithmetic without floating point or eval", () => {
    expect(evaluateArithmeticExpression("2 + 3 * 4")).toEqual({ n: 14n, d: 1n });
    expect(evaluateArithmeticExpression("(10 - 4) / 8")).toEqual({ n: 3n, d: 4n });
    expect(evaluateArithmeticExpression("0.1 + 0.2")).toEqual({ n: 3n, d: 10n });
    expect(evaluateArithmeticExpression("-5 + (2 * 3)")).toEqual({ n: 1n, d: 1n });
    expect(evaluateArithmeticExpression("5 / (3 - 3)")).toBeNull();
    expect(evaluateArithmeticExpression("process.exit()")).toBeNull();
  });
});

describe("keyed-1.0 verifier (≥ 60 cases)", () => {
  const choiceSpec: KeyedAnswerSpec = {
    kind: "choice",
    key: "opt_b",
    distractorMap: { opt_a: "GMC-1", opt_c: "careless", opt_d: "GMC-2" },
  };
  const multiSpec: KeyedAnswerSpec = {
    kind: "multi_select",
    key: ["opt_1", "opt_3"],
    distractorMap: { opt_2: "GMC-1", opt_4: "careless" },
  };
  const orderSpec: KeyedAnswerSpec = {
    kind: "order",
    key: ["step_a", "step_b", "step_c"],
  };
  const matchSpec: KeyedAnswerSpec = {
    kind: "match",
    key: { crust: "outer", mantle: "middle", core: "center" },
  };
  const singleClozeSpec: KeyedAnswerSpec = {
    kind: "cloze",
    blanks: [["evaporation", "vaporization"]],
  };
  const multiClozeSpec: KeyedAnswerSpec = {
    kind: "cloze",
    blanks: [["3/4", "0.75"], ["photosynthesis", "photo synthesis"], ["12"]],
  };

  const KEYED_CASES: ReadonlyArray<{
    readonly name: string;
    readonly spec: KeyedAnswerSpec;
    readonly raw: unknown;
    readonly outcome: "correct" | "incorrect" | "unparseable";
    readonly misconceptionId?: string;
  }> = [
    // choice (12 cases)
    { name: "choice exact match", spec: choiceSpec, raw: "opt_b", outcome: "correct" },
    { name: "choice trimmed match", spec: choiceSpec, raw: "  opt_b  ", outcome: "correct" },
    {
      name: "choice mapped misconception A",
      spec: choiceSpec,
      raw: "opt_a",
      outcome: "incorrect",
      misconceptionId: "GMC-1",
    },
    { name: "choice careless distractor", spec: choiceSpec, raw: "opt_c", outcome: "incorrect" },
    {
      name: "choice mapped misconception D",
      spec: choiceSpec,
      raw: "opt_d",
      outcome: "incorrect",
      misconceptionId: "GMC-2",
    },
    { name: "choice unknown option", spec: choiceSpec, raw: "opt_z", outcome: "incorrect" },
    { name: "choice case mismatch", spec: choiceSpec, raw: "OPT_B", outcome: "incorrect" },
    { name: "choice empty string", spec: choiceSpec, raw: "", outcome: "unparseable" },
    { name: "choice whitespace only", spec: choiceSpec, raw: "   ", outcome: "unparseable" },
    { name: "choice null", spec: choiceSpec, raw: null, outcome: "unparseable" },
    { name: "choice number", spec: choiceSpec, raw: 123, outcome: "unparseable" },
    { name: "choice array", spec: choiceSpec, raw: ["opt_b"], outcome: "unparseable" },

    // multi_select (12 cases)
    {
      name: "multi exact array order",
      spec: multiSpec,
      raw: ["opt_1", "opt_3"],
      outcome: "correct",
    },
    {
      name: "multi reversed array order",
      spec: multiSpec,
      raw: ["opt_3", "opt_1"],
      outcome: "correct",
    },
    {
      name: "multi duplicate selected",
      spec: multiSpec,
      raw: ["opt_1", "opt_3", "opt_1"],
      outcome: "correct",
    },
    { name: "multi JSON string", spec: multiSpec, raw: '["opt_3","opt_1"]', outcome: "correct" },
    { name: "multi comma string", spec: multiSpec, raw: "opt_1, opt_3", outcome: "correct" },
    { name: "multi missing one key", spec: multiSpec, raw: ["opt_1"], outcome: "incorrect" },
    {
      name: "multi includes misconception distractor",
      spec: multiSpec,
      raw: ["opt_1", "opt_2"],
      outcome: "incorrect",
      misconceptionId: "GMC-1",
    },
    {
      name: "multi includes careless distractor",
      spec: multiSpec,
      raw: ["opt_1", "opt_3", "opt_4"],
      outcome: "incorrect",
    },
    {
      name: "multi extra unknown choice",
      spec: multiSpec,
      raw: ["opt_1", "opt_3", "opt_9"],
      outcome: "incorrect",
    },
    { name: "multi empty array", spec: multiSpec, raw: [], outcome: "unparseable" },
    { name: "multi bad JSON string", spec: multiSpec, raw: "[opt_1", outcome: "unparseable" },
    { name: "multi empty string", spec: multiSpec, raw: "", outcome: "unparseable" },

    // order (12 cases)
    {
      name: "order exact sequence",
      spec: orderSpec,
      raw: ["step_a", "step_b", "step_c"],
      outcome: "correct",
    },
    {
      name: "order JSON sequence",
      spec: orderSpec,
      raw: '["step_a","step_b","step_c"]',
      outcome: "correct",
    },
    {
      name: "order CSV sequence",
      spec: orderSpec,
      raw: "step_a, step_b, step_c",
      outcome: "correct",
    },
    {
      name: "order trimmed items",
      spec: orderSpec,
      raw: [" step_a ", "step_b", "step_c "],
      outcome: "correct",
    },
    {
      name: "order swapped last two",
      spec: orderSpec,
      raw: ["step_a", "step_c", "step_b"],
      outcome: "incorrect",
    },
    {
      name: "order reversed",
      spec: orderSpec,
      raw: ["step_c", "step_b", "step_a"],
      outcome: "incorrect",
    },
    {
      name: "order missing element",
      spec: orderSpec,
      raw: ["step_a", "step_b"],
      outcome: "incorrect",
    },
    {
      name: "order extra element",
      spec: orderSpec,
      raw: ["step_a", "step_b", "step_c", "step_d"],
      outcome: "incorrect",
    },
    {
      name: "order duplicate element",
      spec: orderSpec,
      raw: ["step_a", "step_a", "step_c"],
      outcome: "incorrect",
    },
    { name: "order empty array", spec: orderSpec, raw: [], outcome: "unparseable" },
    { name: "order null", spec: orderSpec, raw: null, outcome: "unparseable" },
    { name: "order object", spec: orderSpec, raw: { a: "1" }, outcome: "unparseable" },

    // match (12 cases)
    {
      name: "match object exact",
      spec: matchSpec,
      raw: { crust: "outer", mantle: "middle", core: "center" },
      outcome: "correct",
    },
    {
      name: "match object different key order",
      spec: matchSpec,
      raw: { core: "center", crust: "outer", mantle: "middle" },
      outcome: "correct",
    },
    {
      name: "match JSON object string",
      spec: matchSpec,
      raw: '{"crust":"outer","mantle":"middle","core":"center"}',
      outcome: "correct",
    },
    {
      name: "match pair-list array",
      spec: matchSpec,
      raw: [
        ["crust", "outer"],
        ["mantle", "middle"],
        ["core", "center"],
      ],
      outcome: "correct",
    },
    {
      name: "match JSON pair-list string",
      spec: matchSpec,
      raw: '[["crust","outer"],["mantle","middle"],["core","center"]]',
      outcome: "correct",
    },
    {
      name: "match trimmed pairs",
      spec: matchSpec,
      raw: { " crust ": " outer ", mantle: "middle", core: "center" },
      outcome: "correct",
    },
    {
      name: "match swapped two values",
      spec: matchSpec,
      raw: { crust: "middle", mantle: "outer", core: "center" },
      outcome: "incorrect",
    },
    {
      name: "match missing pair",
      spec: matchSpec,
      raw: { crust: "outer", mantle: "middle" },
      outcome: "incorrect",
    },
    {
      name: "match extra pair",
      spec: matchSpec,
      raw: { crust: "outer", mantle: "middle", core: "center", air: "top" },
      outcome: "incorrect",
    },
    {
      name: "match wrong value",
      spec: matchSpec,
      raw: { crust: "wrong", mantle: "middle", core: "center" },
      outcome: "incorrect",
    },
    { name: "match empty object", spec: matchSpec, raw: {}, outcome: "unparseable" },
    { name: "match malformed string", spec: matchSpec, raw: "crust=outer", outcome: "unparseable" },

    // cloze (14 cases -> total 62 keyed cases!)
    {
      name: "cloze single canonical match",
      spec: singleClozeSpec,
      raw: "evaporation",
      outcome: "correct",
    },
    {
      name: "cloze single alternate match",
      spec: singleClozeSpec,
      raw: "vaporization",
      outcome: "correct",
    },
    {
      name: "cloze case and trailing punctuation",
      spec: singleClozeSpec,
      raw: "  EVAPORATION! ",
      outcome: "correct",
    },
    {
      name: "cloze NFC normalization",
      spec: { kind: "cloze", blanks: [["cafe\u0301".normalize("NFC")]] },
      raw: "cafe\u0301",
      outcome: "correct",
    },
    { name: "cloze wrong word", spec: singleClozeSpec, raw: "condensation", outcome: "incorrect" },
    {
      name: "cloze multi array match",
      spec: multiClozeSpec,
      raw: ["3/4", "Photosynthesis", "12"],
      outcome: "correct",
    },
    {
      name: "cloze multi numeric rational equiv",
      spec: multiClozeSpec,
      raw: ["6/8", "photo   synthesis.", "12.0"],
      outcome: "correct",
    },
    {
      name: "cloze multi numeric unicode fraction slash",
      spec: multiClozeSpec,
      raw: ["3\u20444", "photosynthesis", "12"],
      outcome: "correct",
    },
    {
      name: "cloze multi one blank wrong",
      spec: multiClozeSpec,
      raw: ["1/2", "photosynthesis", "12"],
      outcome: "incorrect",
    },
    {
      name: "cloze multi wrong length",
      spec: multiClozeSpec,
      raw: ["3/4", "photosynthesis"],
      outcome: "unparseable",
    },
    { name: "cloze single empty string", spec: singleClozeSpec, raw: " ", outcome: "unparseable" },
    {
      name: "cloze multi plain string for 3 blanks",
      spec: multiClozeSpec,
      raw: "3/4",
      outcome: "unparseable",
    },
    {
      name: "cloze trailing commas/question mark stripped",
      spec: singleClozeSpec,
      raw: "vaporization?!",
      outcome: "correct",
    },
    {
      name: "cloze CSV fallback ignored when punctuation matches array",
      spec: multiClozeSpec,
      raw: '["0.75", "photosynthesis", "12"]',
      outcome: "correct",
    },
  ];

  expect(KEYED_CASES.length).toBeGreaterThanOrEqual(60);

  for (const tc of KEYED_CASES) {
    it(tc.name, () => {
      const res = verifyKeyed(tc.spec, tc.raw);
      expect(res.verifierVersion).toBe(KEYED_VERIFIER_VERSION);
      expect(res.outcome).toBe(tc.outcome);
      if (tc.misconceptionId) {
        expect(res.misconceptionId).toBe(tc.misconceptionId);
      } else {
        expect(res.misconceptionId).toBeUndefined();
      }
    });
  }
});

describe("quantity-1.0 verifier (≥ 60 cases)", () => {
  const lengthSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "2.5",
    acceptedUnits: ["m", "meter", "meters"],
  };
  const massFracSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "3/4",
    acceptedUnits: ["kg", "kilogram"],
  };
  const tempNegativeSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "-12",
    acceptedUnits: ["C", "degC", "°C"],
  };
  const intervalSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "9.8",
    acceptedUnits: ["m/s^2", "m/s2"],
    interval: { min: "9.7", max: "9.9" },
  };
  const percentSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "25",
    acceptedUnits: ["%"],
  };
  const zeroSpec: QuantityAnswerSpec = {
    kind: "quantity",
    value: "0",
    acceptedUnits: ["N", "newton"],
  };

  const QUANTITY_CASES: ReadonlyArray<{
    readonly name: string;
    readonly spec: QuantityAnswerSpec;
    readonly raw: string | { readonly value: string | number; readonly unit: string };
    readonly outcome: "correct" | "incorrect" | "unparseable";
  }> = [
    // Exact decimal / fraction / mixed equivalence (20 cases)
    { name: "decimal exact match", spec: lengthSpec, raw: "2.5 m", outcome: "correct" },
    { name: "decimal without space", spec: lengthSpec, raw: "2.5m", outcome: "correct" },
    {
      name: "decimal trailing zero match",
      spec: lengthSpec,
      raw: "2.50 meter",
      outcome: "correct",
    },
    { name: "fraction equals decimal", spec: lengthSpec, raw: "5/2 m", outcome: "correct" },
    {
      name: "unreduced fraction equals decimal",
      spec: lengthSpec,
      raw: "10/4 meters",
      outcome: "correct",
    },
    { name: "mixed equals decimal", spec: lengthSpec, raw: "2 1/2 m", outcome: "correct" },
    {
      name: "unicode fraction slash mixed",
      spec: lengthSpec,
      raw: "2 1\u20442 m",
      outcome: "correct",
    },
    { name: "plus sign prefix", spec: lengthSpec, raw: "+2.5 m", outcome: "correct" },
    {
      name: "object input valid",
      spec: lengthSpec,
      raw: { value: "5/2", unit: "m" },
      outcome: "correct",
    },
    {
      name: "object numeric input valid",
      spec: lengthSpec,
      raw: { value: 2.5, unit: "meters" },
      outcome: "correct",
    },
    {
      name: "JSON string input valid",
      spec: lengthSpec,
      raw: '{"value":"2.5","unit":"m"}',
      outcome: "correct",
    },
    {
      name: "wrong numeric slight offset no tolerance",
      spec: lengthSpec,
      raw: "2.51 m",
      outcome: "incorrect",
    },
    { name: "wrong unit cm vs m", spec: lengthSpec, raw: "2.5 cm", outcome: "incorrect" },
    { name: "wrong case unit M vs m", spec: lengthSpec, raw: "2.5 M", outcome: "incorrect" },
    { name: "both value and unit wrong", spec: lengthSpec, raw: "250 cm", outcome: "incorrect" },
    { name: "fraction spec with decimal", spec: massFracSpec, raw: "0.75 kg", outcome: "correct" },
    {
      name: "fraction spec leading dot decimal",
      spec: massFracSpec,
      raw: ".75 kg",
      outcome: "correct",
    },
    {
      name: "fraction spec unreduced",
      spec: massFracSpec,
      raw: "6/8 kilogram",
      outcome: "correct",
    },
    {
      name: "fraction spec unicode slash",
      spec: massFracSpec,
      raw: "3\u20444 kg",
      outcome: "correct",
    },
    {
      name: "fraction spec wrong fraction",
      spec: massFracSpec,
      raw: "2/3 kg",
      outcome: "incorrect",
    },

    // Negative / zero / percentage / complex units (20 cases)
    { name: "negative exact degC", spec: tempNegativeSpec, raw: "-12 degC", outcome: "correct" },
    {
      name: "negative with degree symbol",
      spec: tempNegativeSpec,
      raw: "-12 °C",
      outcome: "correct",
    },
    { name: "unicode minus sign", spec: tempNegativeSpec, raw: "\u221212 C", outcome: "correct" },
    {
      name: "negative decimal equiv",
      spec: tempNegativeSpec,
      raw: "-12.00 °C",
      outcome: "correct",
    },
    { name: "negative fraction equiv", spec: tempNegativeSpec, raw: "-24/2 C", outcome: "correct" },
    { name: "negative wrong sign", spec: tempNegativeSpec, raw: "12 C", outcome: "incorrect" },
    { name: "negative wrong unit F", spec: tempNegativeSpec, raw: "-12 F", outcome: "incorrect" },
    { name: "percent no space", spec: percentSpec, raw: "25%", outcome: "correct" },
    { name: "percent with space", spec: percentSpec, raw: "25 %", outcome: "correct" },
    { name: "percent fraction", spec: percentSpec, raw: "50/2 %", outcome: "correct" },
    { name: "percent wrong val", spec: percentSpec, raw: "0.25 %", outcome: "incorrect" },
    { name: "zero exact", spec: zeroSpec, raw: "0 N", outcome: "correct" },
    { name: "negative zero exact", spec: zeroSpec, raw: "-0 N", outcome: "correct" },
    { name: "zero fraction exact", spec: zeroSpec, raw: "0/5 newton", outcome: "correct" },
    { name: "zero wrong unit", spec: zeroSpec, raw: "0 J", outcome: "incorrect" },
    {
      name: "unit whitespace collapsed",
      spec: { kind: "quantity", value: "5", acceptedUnits: ["m / s"] },
      raw: "5 m   /   s",
      outcome: "correct",
    },
    {
      name: "mixed negative fraction",
      spec: { kind: "quantity", value: "-3/2", acceptedUnits: ["V"] },
      raw: "-1 1/2 V",
      outcome: "correct",
    },
    {
      name: "repeating non-matching approximation fails",
      spec: { kind: "quantity", value: "1/3", acceptedUnits: ["s"] },
      raw: "0.33 s",
      outcome: "incorrect",
    },
    {
      name: "high precision fraction exact match",
      spec: { kind: "quantity", value: "1/3", acceptedUnits: ["s"] },
      raw: "2/6 s",
      outcome: "correct",
    },
    {
      name: "extra whitespace around token",
      spec: lengthSpec,
      raw: "   2.5    m   ",
      outcome: "correct",
    },

    // Exact intervals (12 cases)
    {
      name: "interval lower bound inclusive",
      spec: intervalSpec,
      raw: "9.7 m/s^2",
      outcome: "correct",
    },
    { name: "interval midpoint", spec: intervalSpec, raw: "9.8 m/s2", outcome: "correct" },
    {
      name: "interval upper bound inclusive",
      spec: intervalSpec,
      raw: "9.9 m/s^2",
      outcome: "correct",
    },
    {
      name: "interval rational equiv inside",
      spec: intervalSpec,
      raw: "98/10 m/s^2",
      outcome: "correct",
    },
    {
      name: "interval edge 9.75 inside",
      spec: intervalSpec,
      raw: "9.75 m/s^2",
      outcome: "correct",
    },
    {
      name: "interval just below min",
      spec: intervalSpec,
      raw: "9.699 m/s^2",
      outcome: "incorrect",
    },
    {
      name: "interval just above max",
      spec: intervalSpec,
      raw: "9.901 m/s^2",
      outcome: "incorrect",
    },
    {
      name: "interval inside value but wrong unit",
      spec: intervalSpec,
      raw: "9.8 m/s",
      outcome: "incorrect",
    },
    {
      name: "interval inside mixed number",
      spec: {
        kind: "quantity",
        value: "5/2",
        acceptedUnits: ["L"],
        interval: { min: "2 1/4", max: "2 3/4" },
      },
      raw: "2.6 L",
      outcome: "correct",
    },
    {
      name: "interval upper bound frac",
      spec: {
        kind: "quantity",
        value: "5/2",
        acceptedUnits: ["L"],
        interval: { min: "2 1/4", max: "2 3/4" },
      },
      raw: "11/4 L",
      outcome: "correct",
    },
    {
      name: "interval lower bound wrong",
      spec: {
        kind: "quantity",
        value: "5/2",
        acceptedUnits: ["L"],
        interval: { min: "2 1/4", max: "2 3/4" },
      },
      raw: "2.2 L",
      outcome: "incorrect",
    },
    { name: "interval missing unit fails", spec: intervalSpec, raw: "9.8", outcome: "unparseable" },

    // Unparseable & malformed inputs (10 cases -> total 62 quantity cases!)
    {
      name: "unparseable number without unit",
      spec: lengthSpec,
      raw: "2.5",
      outcome: "unparseable",
    },
    { name: "unparseable unit without number", spec: lengthSpec, raw: "m", outcome: "unparseable" },
    { name: "unparseable empty string", spec: lengthSpec, raw: "", outcome: "unparseable" },
    { name: "unparseable whitespace", spec: lengthSpec, raw: "   ", outcome: "unparseable" },
    {
      name: "unparseable divide by zero fraction",
      spec: lengthSpec,
      raw: "5/0 m",
      outcome: "unparseable",
    },
    {
      name: "unparseable non-numeric text",
      spec: lengthSpec,
      raw: "two point five m",
      outcome: "unparseable",
    },
    {
      name: "unparseable invalid json",
      spec: lengthSpec,
      raw: "{bad json",
      outcome: "unparseable",
    },
    {
      name: "unparseable empty object unit",
      spec: lengthSpec,
      raw: { value: "2.5", unit: "  " },
      outcome: "unparseable",
    },
    { name: "unparseable NaN string", spec: lengthSpec, raw: "NaN m", outcome: "unparseable" },
    { name: "unparseable Infinity", spec: lengthSpec, raw: "Infinity m", outcome: "unparseable" },
  ];

  expect(QUANTITY_CASES.length).toBeGreaterThanOrEqual(60);

  for (const tc of QUANTITY_CASES) {
    it(tc.name, () => {
      const res = verifyQuantity(tc.spec, tc.raw);
      expect(res.verifierVersion).toBe(QUANTITY_VERIFIER_VERSION);
      expect(res.outcome).toBe(tc.outcome);
    });
  }
});

describe("quantity-1.0 with an empty accepted-unit list (no unit expected, §A20.14)", () => {
  const plain: QuantityAnswerSpec = { kind: "quantity", value: "12", acceptedUnits: [] };
  const fraction: QuantityAnswerSpec = { kind: "quantity", value: "3/4", acceptedUnits: [] };
  const negative: QuantityAnswerSpec = { kind: "quantity", value: "-2 1/2", acceptedUnits: [] };
  const ranged: QuantityAnswerSpec = {
    kind: "quantity",
    value: "1/2",
    acceptedUnits: [],
    interval: { min: "0.4", max: "0.6" },
  };

  const UNITLESS_CASES: ReadonlyArray<{
    readonly name: string;
    readonly spec: QuantityAnswerSpec;
    readonly raw: string | { readonly value: string | number; readonly unit: string };
    readonly outcome: "correct" | "incorrect" | "unparseable";
  }> = [
    { name: "plain integer string", spec: plain, raw: "12", outcome: "correct" },
    { name: "plain integer padded", spec: plain, raw: "  12 ", outcome: "correct" },
    { name: "equal decimal", spec: plain, raw: "12.0", outcome: "correct" },
    { name: "equal fraction", spec: plain, raw: "24/2", outcome: "correct" },
    { name: "wrong value", spec: plain, raw: "13", outcome: "incorrect" },
    {
      name: "JSON with empty unit",
      spec: plain,
      raw: '{"value":"12","unit":""}',
      outcome: "correct",
    },
    {
      name: "object with empty unit",
      spec: plain,
      raw: { value: "12", unit: "" },
      outcome: "correct",
    },
    {
      name: "object with numeric value",
      spec: plain,
      raw: { value: 12, unit: "" },
      outcome: "correct",
    },
    {
      name: "object with blank unit",
      spec: plain,
      raw: { value: "12", unit: "  " },
      outcome: "correct",
    },
    { name: "string with a unit is not yet", spec: plain, raw: "12 cm", outcome: "incorrect" },
    { name: "glued unit is not yet", spec: plain, raw: "12cm", outcome: "incorrect" },
    {
      name: "object with a unit is not yet",
      spec: plain,
      raw: { value: "12", unit: "notes" },
      outcome: "incorrect",
    },
    {
      name: "JSON with a unit is not yet",
      spec: plain,
      raw: '{"value":"12","unit":"m"}',
      outcome: "incorrect",
    },
    { name: "fraction exact", spec: fraction, raw: "3/4", outcome: "correct" },
    { name: "fraction as decimal", spec: fraction, raw: "0.75", outcome: "correct" },
    { name: "fraction unreduced", spec: fraction, raw: "6/8", outcome: "correct" },
    {
      name: "fraction near miss is not yet",
      spec: fraction,
      raw: "0.76",
      outcome: "incorrect",
    },
    { name: "negative mixed exact", spec: negative, raw: "-2 1/2", outcome: "correct" },
    { name: "negative as decimal", spec: negative, raw: "-2.5", outcome: "correct" },
    { name: "negative unicode minus", spec: negative, raw: "−2.5", outcome: "correct" },
    { name: "sign dropped is not yet", spec: negative, raw: "2.5", outcome: "incorrect" },
    { name: "interval inside", spec: ranged, raw: "0.55", outcome: "correct" },
    { name: "interval edge", spec: ranged, raw: "3/5", outcome: "correct" },
    { name: "interval outside", spec: ranged, raw: "0.61", outcome: "incorrect" },
    { name: "empty string", spec: plain, raw: "", outcome: "unparseable" },
    { name: "words only", spec: plain, raw: "twelve", outcome: "unparseable" },
    { name: "bad JSON", spec: plain, raw: "{bad", outcome: "unparseable" },
    {
      name: "an expression instead of a number is not yet",
      spec: plain,
      raw: "4 * 3",
      outcome: "incorrect",
    },
    {
      name: "object without a value",
      spec: plain,
      raw: { value: "", unit: "" },
      outcome: "unparseable",
    },
  ];

  for (const tc of UNITLESS_CASES) {
    it(tc.name, () => {
      const res = verifyQuantity(tc.spec, tc.raw);
      expect(res.verifierVersion).toBe(QUANTITY_VERIFIER_VERSION);
      expect(res.outcome).toBe(tc.outcome);
    });
  }

  it("leaves verification with units unchanged (a unit is still required when units are listed)", () => {
    const withUnits: QuantityAnswerSpec = { kind: "quantity", value: "12", acceptedUnits: ["cm"] };
    expect(verifyQuantity(withUnits, "12").outcome).toBe("unparseable");
    expect(verifyQuantity(withUnits, "12 cm").outcome).toBe("correct");
  });
});
