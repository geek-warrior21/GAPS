import { describe, expect, it } from "vitest";
import {
  verifyAnswerReasonPair,
  verifyOrderMatch,
  verifySetMatch,
  verifyUnscoredMethodResponse,
} from "./method-v2";

describe("verifySetMatch (table, 12 cases)", () => {
  const cases: ReadonlyArray<{
    name: string;
    raw: string;
    expected: readonly string[];
    want: "correct" | "not_yet";
  }> = [
    { name: "single JSON match", raw: '["m5"]', expected: ["m5"], want: "correct" },
    { name: "multi JSON exact order", raw: '["m4","m5"]', expected: ["m4", "m5"], want: "correct" },
    {
      name: "multi JSON reversed order",
      raw: '["m5","m4"]',
      expected: ["m4", "m5"],
      want: "correct",
    },
    { name: "CSV input trimmed", raw: " m5 , m4 ", expected: ["m4", "m5"], want: "correct" },
    { name: "case-insensitive", raw: '["M4","M5"]', expected: ["m4", "m5"], want: "correct" },
    {
      name: "duplicate pick deduped",
      raw: '["m4","m4","m5"]',
      expected: ["m4", "m5"],
      want: "correct",
    },
    { name: "missing one element", raw: '["m4"]', expected: ["m4", "m5"], want: "not_yet" },
    {
      name: "extra element rejected",
      raw: '["m4","m5","m1"]',
      expected: ["m4", "m5"],
      want: "not_yet",
    },
    { name: "wrong element rejected", raw: '["m1","m2"]', expected: ["m4", "m5"], want: "not_yet" },
    { name: "empty string", raw: "", expected: ["m4"], want: "not_yet" },
    { name: "malformed JSON", raw: '["m4"', expected: ["m4"], want: "not_yet" },
    { name: "non-string array element", raw: "[1, 2]", expected: ["1", "2"], want: "not_yet" },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const res = verifySetMatch(c.raw, c.expected);
      expect(res.outcome).toBe(c.want);
      expect(res.evidenceGradeHint).toBe("scored");
    });
  }
});

describe("verifyOrderMatch (table, 12 cases)", () => {
  const cases: ReadonlyArray<{
    name: string;
    raw: string;
    expected: readonly string[];
    want: "correct" | "not_yet";
  }> = [
    {
      name: "exact 3-item JSON",
      raw: '["s1","s2","s3"]',
      expected: ["s1", "s2", "s3"],
      want: "correct",
    },
    {
      name: "exact 4-item JSON",
      raw: '["o1","o2","o3","o4"]',
      expected: ["o1", "o2", "o3", "o4"],
      want: "correct",
    },
    {
      name: "exact CSV trimmed",
      raw: " s1 , s2 , s3 ",
      expected: ["s1", "s2", "s3"],
      want: "correct",
    },
    {
      name: "case-insensitive",
      raw: '["S1","S2","S3"]',
      expected: ["s1", "s2", "s3"],
      want: "correct",
    },
    {
      name: "swapped first two",
      raw: '["s2","s1","s3"]',
      expected: ["s1", "s2", "s3"],
      want: "not_yet",
    },
    {
      name: "reversed sequence",
      raw: '["s3","s2","s1"]',
      expected: ["s1", "s2", "s3"],
      want: "not_yet",
    },
    {
      name: "missing last item",
      raw: '["s1","s2"]',
      expected: ["s1", "s2", "s3"],
      want: "not_yet",
    },
    {
      name: "extra trailing item",
      raw: '["s1","s2","s3","s4"]',
      expected: ["s1", "s2", "s3"],
      want: "not_yet",
    },
    {
      name: "duplicate item",
      raw: '["s1","s1","s3"]',
      expected: ["s1", "s2", "s3"],
      want: "not_yet",
    },
    { name: "empty string", raw: "   ", expected: ["s1", "s2"], want: "not_yet" },
    { name: "empty JSON array", raw: "[]", expected: ["s1", "s2"], want: "not_yet" },
    { name: "malformed JSON", raw: '["s1","s2"', expected: ["s1", "s2"], want: "not_yet" },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const res = verifyOrderMatch(c.raw, c.expected);
      expect(res.outcome).toBe(c.want);
      expect(res.evidenceGradeHint).toBe("scored");
    });
  }
});

describe("verifyAnswerReasonPair (table, 12 cases)", () => {
  const map = { a2: "quad-sign-flip", r2: "cur-used-up", a3: "careless" };
  const cases: ReadonlyArray<{
    name: string;
    raw: string;
    want: "correct" | "not_yet";
    target?: "answer" | "reason" | "both";
    misc?: string | null;
  }> = [
    { name: "both right", raw: '{"answer":"a1","reason":"r1"}', want: "correct", misc: null },
    {
      name: "both right uppercase + spaces",
      raw: '{"answer":" A1 ","reason":" R1 "}',
      want: "correct",
      misc: null,
    },
    {
      name: "answer right, reason wrong (mapped)",
      raw: '{"answer":"a1","reason":"r2"}',
      want: "not_yet",
      target: "reason",
      misc: "cur-used-up",
    },
    {
      name: "answer right, reason wrong (unmapped)",
      raw: '{"answer":"a1","reason":"r9"}',
      want: "not_yet",
      target: "reason",
      misc: null,
    },
    {
      name: "answer wrong (mapped), reason right",
      raw: '{"answer":"a2","reason":"r1"}',
      want: "not_yet",
      target: "answer",
      misc: "quad-sign-flip",
    },
    {
      name: "answer wrong (careless), reason right",
      raw: '{"answer":"a3","reason":"r1"}',
      want: "not_yet",
      target: "answer",
      misc: null,
    },
    {
      name: "both wrong (answer mapped)",
      raw: '{"answer":"a2","reason":"r2"}',
      want: "not_yet",
      target: "both",
      misc: "quad-sign-flip",
    },
    {
      name: "both wrong (only reason mapped)",
      raw: '{"answer":"a9","reason":"r2"}',
      want: "not_yet",
      target: "both",
      misc: "cur-used-up",
    },
    {
      name: "missing reason field",
      raw: '{"answer":"a1"}',
      want: "not_yet",
      target: "both",
      misc: null,
    },
    {
      name: "empty reason string",
      raw: '{"answer":"a1","reason":"   "}',
      want: "not_yet",
      target: "both",
      misc: null,
    },
    { name: "plain non-JSON string", raw: "a1", want: "not_yet", target: "both", misc: null },
    {
      name: "JSON array rejected",
      raw: '["a1","r1"]',
      want: "not_yet",
      target: "both",
      misc: null,
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const res = verifyAnswerReasonPair(c.raw, "a1", "r1", map);
      expect(res.outcome).toBe(c.want);
      if (c.target) expect(res.feedbackTarget).toBe(c.target);
      if (c.misc !== undefined) expect(res.misconceptionId).toBe(c.misc);
      expect(res.evidenceGradeHint).toBe("scored");
    });
  }
});

describe("verifyUnscoredMethodResponse", () => {
  it("always marks non-empty unscored responses as E3", () => {
    expect(verifyUnscoredMethodResponse('{"status":"did_it"}')).toEqual({
      outcome: "unscored",
      verifierVersion: "method-v2-1.0",
      misconceptionId: null,
      evidenceGradeHint: "E3",
    });
    expect(verifyUnscoredMethodResponse("   ").outcome).toBe("not_yet");
  });
});
