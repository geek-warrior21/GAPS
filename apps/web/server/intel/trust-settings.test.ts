import { describe, expect, it } from "vitest";
import {
  graduationBlockers,
  TRUST_RULE_VERSION,
  TRUST_RULES,
  trustRuleVersionFor,
  type ItemTrustStats,
} from "@gaps/intelligence";
import { GRADUATION_SETTINGS, resolveTrustRules } from "./trust-settings";

const STATS: ItemTrustStats = {
  ruleVersion: "trust-1.0",
  n: 35,
  distinctLearners: 20,
  p: 0.6,
  discrimination: 0.35,
  discriminationN: 35,
  suspectedWrongKey: false,
  wrongKey: { topGroupSize: 12, keyCount: 10, topWrongCount: 1 },
};

/** Session 9 (D-I5): each graduation threshold is a setting, defaulting to rule trust-1.0. */
describe("graduation thresholds are settings", () => {
  it("defaults to trust-1.0, and a changed setting changes graduation and its recorded version", () => {
    const defaults = resolveTrustRules({});
    expect(defaults.graduation).toEqual(TRUST_RULES.graduation);
    expect(trustRuleVersionFor(defaults)).toBe(TRUST_RULE_VERSION);
    expect(graduationBlockers(STATS, { upheldDispute: false }, defaults)).toEqual([]);

    const stricter = resolveTrustRules({
      [GRADUATION_SETTINGS.minAnswers]: "40",
      [GRADUATION_SETTINGS.minDistinctLearners]: "25",
      [GRADUATION_SETTINGS.minDiscrimination]: "0.4",
      [GRADUATION_SETTINGS.minP]: "0.7",
      [GRADUATION_SETTINGS.maxP]: "0.9",
    });
    expect(graduationBlockers(STATS, { upheldDispute: false }, stricter)).toEqual([
      "too_few_answers",
      "too_few_learners",
      "discrimination_low",
      "too_hard",
    ]);
    expect(trustRuleVersionFor(stricter)).toBe("trust-1.0+grad:n40,l25,d0.4,p0.7-0.9");

    expect(() => resolveTrustRules({ [GRADUATION_SETTINGS.minAnswers]: "ten" })).toThrow(
      GRADUATION_SETTINGS.minAnswers,
    );
    expect(() =>
      resolveTrustRules({ [GRADUATION_SETTINGS.minP]: "0.9", [GRADUATION_SETTINGS.maxP]: "0.5" }),
    ).toThrow("p range");
  });
});
