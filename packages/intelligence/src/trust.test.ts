import { createHash } from "node:crypto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TRUST_RULE_VERSION, TRUST_RULES } from "./trust-config";
import {
  E1_TRUST_STATUSES,
  TRUST_STATUSES,
  automaticPull,
  computeItemTrustStats,
  disputesTriggerRecheck,
  evidenceGradeForPackItem,
  graduationBlockers,
  isEvaluationPoint,
  pointBiserial,
  trustSourceFor,
  type ItemTrustStats,
  type RestScore,
  type TrustAnswer,
  type TrustStatus,
} from "./trust";

/** Fingerprint of every rule number, pinned per version: change a number, bump the version. */
const RULE_FINGERPRINTS: Readonly<Record<string, string>> = {
  "trust-1.0": "e2e5bad768188abb",
};

function fingerprint(rules: unknown): string {
  return createHash("sha256").update(JSON.stringify(rules)).digest("hex").slice(0, 16);
}

describe("I21: an AI-made item produces E1 only through the computed lane, graduation, promotion or class approval", () => {
  it("grades every trust status, with and without class approval (rule table)", () => {
    const table: Array<[TrustStatus, boolean, "E1" | "E2"]> = [
      ["practice", false, "E2"],
      ["practice", true, "E1"],
      ["computed", false, "E1"],
      ["computed", true, "E1"],
      ["graduated", false, "E1"],
      ["graduated", true, "E1"],
      ["promoted", false, "E1"],
      ["promoted", true, "E1"],
      ["quarantined", false, "E2"],
      ["quarantined", true, "E2"],
      ["retired", false, "E2"],
      ["retired", true, "E2"],
    ];
    expect(table).toHaveLength(TRUST_STATUSES.length * 2);
    for (const [trustStatus, classApproved, grade] of table) {
      expect(
        evidenceGradeForPackItem({ trustStatus, classApproved }),
        `${trustStatus}/${classApproved}`,
      ).toBe(grade);
    }
  });

  it("property: E1 iff computed, graduated, promoted, or class-approved while in practice", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TRUST_STATUSES),
        fc.boolean(),
        (trustStatus, classApproved) => {
          const grade = evidenceGradeForPackItem({ trustStatus, classApproved });
          const viaLane = E1_TRUST_STATUSES.has(trustStatus);
          const viaClass = classApproved && trustStatus === "practice";
          expect(grade === "E1").toBe(viaLane || viaClass);
          // Every E1 has exactly one named source; every E2 has none.
          expect(trustSourceFor({ trustStatus, classApproved }) !== null).toBe(grade === "E1");
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("names the source of trust for the teacher timeline", () => {
    expect(trustSourceFor({ trustStatus: "computed", classApproved: true })).toBe("computed");
    expect(trustSourceFor({ trustStatus: "graduated", classApproved: false })).toBe("graduated");
    expect(trustSourceFor({ trustStatus: "promoted", classApproved: false })).toBe("promoted");
    expect(trustSourceFor({ trustStatus: "practice", classApproved: true })).toBe("class_approved");
    expect(trustSourceFor({ trustStatus: "quarantined", classApproved: true })).toBeNull();
  });

  it("pins every rule number to the rule version (changing a number must bump the version)", () => {
    expect(TRUST_RULE_VERSION).toBe("trust-1.0");
    expect(fingerprint(TRUST_RULES)).toBe(RULE_FINGERPRINTS[TRUST_RULE_VERSION]);
  });
});

// ---------------------------------------------------------------------------------------------
// E1.3 statistics and rule trust-1.0
// ---------------------------------------------------------------------------------------------

function stats(over: Partial<ItemTrustStats> = {}): ItemTrustStats {
  return {
    ruleVersion: "trust-1.0",
    n: 40,
    distinctLearners: 40,
    p: 0.6,
    discrimination: 0.35,
    discriminationN: 40,
    suspectedWrongKey: false,
    wrongKey: { topGroupSize: 14, keyCount: 12, topWrongCount: 1 },
    ...over,
  };
}

describe("rule trust-1.0 thresholds (rule tables)", () => {
  it("graduation: every threshold, at, just inside and just outside", () => {
    const table: Array<[string, Partial<ItemTrustStats>, boolean, readonly string[]]> = [
      ["all clear", {}, false, []],
      ["n = 30 is enough", { n: 30, distinctLearners: 30 }, false, []],
      ["n = 29 is too few", { n: 29, distinctLearners: 29 }, false, ["too_few_answers"]],
      ["15 learners is enough", { n: 30, distinctLearners: 15 }, false, []],
      ["14 learners is too few", { n: 30, distinctLearners: 14 }, false, ["too_few_learners"]],
      ["discrimination 0.20 passes", { discrimination: 0.2 }, false, []],
      ["discrimination 0.1999 blocks", { discrimination: 0.1999 }, false, ["discrimination_low"]],
      [
        "discrimination unknown blocks",
        { discrimination: null },
        false,
        ["discrimination_unknown"],
      ],
      ["p = 0.15 passes", { p: 0.15 }, false, []],
      ["p = 0.1499 is too hard", { p: 0.1499 }, false, ["too_hard"]],
      ["p = 0.97 passes", { p: 0.97 }, false, []],
      ["p = 0.9701 is too easy", { p: 0.9701 }, false, ["too_easy"]],
      ["suspected wrong key blocks", { suspectedWrongKey: true }, false, ["suspected_wrong_key"]],
      ["an upheld dispute blocks", {}, true, ["upheld_dispute"]],
    ];
    for (const [name, over, upheldDispute, blockers] of table) {
      expect(graduationBlockers(stats(over), { upheldDispute }), name).toEqual(blockers);
    }
  });

  it("automatic pulls: suspected wrong key at n >= 10, discrimination <= 0 at n >= 30", () => {
    const table: Array<[string, Partial<ItemTrustStats>, string | null]> = [
      ["wrong key at n = 10", { n: 10, suspectedWrongKey: true }, "suspected_wrong_key"],
      ["wrong key at n = 9 waits", { n: 9, suspectedWrongKey: true }, null],
      ["discrimination 0 at n = 30", { n: 30, discrimination: 0 }, "non_discriminating"],
      ["discrimination -0.3 at n = 30", { n: 30, discrimination: -0.3 }, "non_discriminating"],
      ["discrimination 0.0001 stays", { n: 30, discrimination: 0.0001 }, null],
      ["discrimination 0 at n = 29 waits", { n: 29, discrimination: 0 }, null],
      ["discrimination unknown stays", { n: 60, discrimination: null }, null],
      ["healthy item stays", {}, null],
    ];
    for (const [name, over, reason] of table) {
      expect(automaticPull(stats(over))?.reason ?? null, name).toBe(reason);
    }
    expect(automaticPull(stats({ n: 10, suspectedWrongKey: true }))?.recheck).toBe(true);
    expect(automaticPull(stats({ n: 30, discrimination: 0 }))?.recheck).toBe(false);
  });

  it("disputes: 2 learners, or 1 teacher or staff report, trigger the re-check", () => {
    expect(disputesTriggerRecheck({ distinctLearners: 1, teacherOrStaffReports: 0 })).toBe(false);
    expect(disputesTriggerRecheck({ distinctLearners: 2, teacherOrStaffReports: 0 })).toBe(true);
    expect(disputesTriggerRecheck({ distinctLearners: 0, teacherOrStaffReports: 1 })).toBe(true);
    expect(disputesTriggerRecheck({ distinctLearners: 0, teacherOrStaffReports: 0 })).toBe(false);
  });

  it("re-evaluates on every 10th qualifying answer", () => {
    expect([0, 1, 9, 10, 11, 19, 20, 30].map((n) => isEvaluationPoint(n))).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      true,
      true,
    ]);
  });

  it("suspected wrong key: the top third picks one wrong answer more than the key, or >= 40% of them", () => {
    // 9 learners with rest-scores; the top third (3) is l1..l3.
    const rest: RestScore[] = Array.from({ length: 9 }, (_, i) => ({
      learnerId: `l${i + 1}`,
      correct: 9 - i,
      total: 9,
    }));
    const answers = (top: string[]): TrustAnswer[] =>
      rest.map((r, i) => {
        const response = i < 3 ? top[i]! : "K";
        return { learnerId: r.learnerId, correct: response === "K", response };
      });
    // 2 of 3 pick W: more than the key (1) -> suspected.
    expect(computeItemTrustStats(answers(["W", "W", "K"]), rest).suspectedWrongKey).toBe(true);
    // 1 of 3 = 33% < 40%, and the key has 2 -> not suspected.
    expect(computeItemTrustStats(answers(["W", "K", "K"]), rest).suspectedWrongKey).toBe(false);
    // Two different wrong answers, one each: neither beats the key's 1, each 33% -> not suspected.
    expect(computeItemTrustStats(answers(["W", "X", "K"]), rest).suspectedWrongKey).toBe(false);
    // Top group below the minimum of 3 learners (6 learners -> 2): no verdict either way.
    const few = computeItemTrustStats(answers(["W", "W", "W"]).slice(0, 6), rest.slice(0, 6));
    expect(few.wrongKey).toBeNull();
    expect(few.suspectedWrongKey).toBe(false);
  });

  it("counts one answer per learner (their first) and uses rest-scores only with >= 3 other items", () => {
    const s = computeItemTrustStats(
      [
        { learnerId: "a", correct: true, response: "K" },
        { learnerId: "a", correct: false, response: "W" },
        { learnerId: "b", correct: false, response: "W" },
      ],
      [
        { learnerId: "a", correct: 3, total: 3 },
        { learnerId: "b", correct: 0, total: 2 },
      ],
    );
    expect(s.n).toBe(2);
    expect(s.distinctLearners).toBe(2);
    expect(s.p).toBe(0.5);
    expect(s.discriminationN).toBe(1);
    expect(s.discrimination).toBeNull();
  });

  it("point-biserial matches a hand-computed value", () => {
    // x = [1,1,0,0], y = [1, 0.5, 0.5, 0]: means 0.75 vs 0.25, sd = sqrt(0.125), p = 0.5.
    expect(pointBiserial([1, 1, 0, 0], [1, 0.5, 0.5, 0])).toBeCloseTo(
      (0.5 / Math.sqrt(0.125)) * 0.5,
      10,
    );
    expect(pointBiserial([1, 1], [1, 0])).toBeNull();
    expect(pointBiserial([1, 0], [0.5, 0.5])).toBeNull();
  });
});

/** Deterministic PRNG (mulberry32) so every generated population is reproducible from its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Population {
  readonly learners: number;
  readonly knowShare: number;
  readonly otherItems: number;
  readonly slip: number;
  /** Extra pull of learners who do not know the concept toward one misconception option. */
  readonly attraction: number;
  readonly keyIsRight: boolean;
  readonly seed: number;
}

/**
 * A class answering one 4-option item plus `otherItems` other items of the concept. Learners who
 * know the concept answer correctly except for slips; the rest guess, drawn toward the
 * misconception option. A wrong key is the misconception option (the realistic wrong key).
 */
function simulate(pop: Population): { answers: TrustAnswer[]; rest: RestScore[] } {
  const r = rng(pop.seed);
  const knowers = Math.ceil(pop.knowShare * pop.learners);
  const truth = "T";
  const misconception = "M";
  const key = pop.keyIsRight ? truth : misconception;
  const others = ["A", "B"];
  const answers: TrustAnswer[] = [];
  const rest: RestScore[] = [];
  for (let i = 0; i < pop.learners; i += 1) {
    const learnerId = `s${String(i).padStart(4, "0")}`;
    const knows = i < knowers;
    let correct = 0;
    for (let k = 0; k < pop.otherItems; k += 1) {
      if (knows ? r() >= pop.slip : r() < 0.25) correct += 1;
    }
    rest.push({ learnerId, correct, total: pop.otherItems });
    let response: string;
    if (knows && r() >= pop.slip) response = truth;
    else if (r() < pop.attraction) response = misconception;
    else response = [truth, misconception, ...others][Math.floor(r() * 4)]!;
    answers.push({ learnerId, correct: response === key, response });
  }
  return { answers, rest };
}

describe("rule trust-1.0 properties over generated populations", () => {
  it("property: a wrong key never graduates whenever at least 20% of learners know the concept", () => {
    fc.assert(
      fc.property(
        fc.record({
          learners: fc.integer({ min: 1, max: 300 }),
          knowShare: fc.double({ min: 0.2, max: 1, noNaN: true }),
          otherItems: fc.integer({ min: 3, max: 8 }),
          slip: fc.double({ min: 0, max: 0.1, noNaN: true }),
          attraction: fc.double({ min: 0, max: 0.6, noNaN: true }),
          keyIsRight: fc.constant(false),
          seed: fc.integer(),
        }),
        (pop) => {
          const { answers, rest } = simulate(pop);
          const s = computeItemTrustStats(answers, rest);
          expect(graduationBlockers(s, { upheldDispute: false }).length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 10_000 },
    );
  });

  it("property: a right key graduates once enough realistic answers arrive", () => {
    fc.assert(
      fc.property(
        fc.record({
          learners: fc.integer({ min: 80, max: 300 }),
          knowShare: fc.double({ min: 0.3, max: 0.8, noNaN: true }),
          otherItems: fc.integer({ min: 3, max: 8 }),
          slip: fc.double({ min: 0, max: 0.05, noNaN: true }),
          attraction: fc.double({ min: 0, max: 0.4, noNaN: true }),
          keyIsRight: fc.constant(true),
          seed: fc.integer(),
        }),
        (pop) => {
          const { answers, rest } = simulate(pop);
          const s = computeItemTrustStats(answers, rest);
          expect(graduationBlockers(s, { upheldDispute: false })).toEqual([]);
          expect(automaticPull(s)).toBeNull();
        },
      ),
      { numRuns: 10_000 },
    );
  });
});
