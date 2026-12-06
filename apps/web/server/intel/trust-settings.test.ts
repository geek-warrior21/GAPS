import { describe, expect, it } from "vitest";
import {
  graduationBlockers,
  TRUST_RULE_VERSION,
  TRUST_RULES,
  trustRuleVersionFor,
  type ItemTrustStats,
} from "@gaps/intelligence";
import { GRADUATION_SETTINGS, describeTrustSettings, resolveTrustRules } from "./trust-settings";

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

/** Session 10: the Pilot Console shows the thresholds and rule version, read-only. */
describe("describeTrustSettings (console readout)", () => {
  it("shows the defaults and trust-1.0 when nothing is set", () => {
    const view = describeTrustSettings({});
    expect(view.ruleVersion).toBe(TRUST_RULE_VERSION);
    expect(view.invalid).toBeNull();
    expect(view.graduation.map((g) => g.setting)).toEqual(Object.values(GRADUATION_SETTINGS));
    for (const g of view.graduation) {
      expect(g.value).toBe(TRUST_RULES.graduation[g.key]);
      expect(g.defaultValue).toBe(TRUST_RULES.graduation[g.key]);
    }
  });

  it("shows a changed setting and the rule version it records", () => {
    const view = describeTrustSettings({ [GRADUATION_SETTINGS.minAnswers]: "40" });
    expect(view.graduation.find((g) => g.key === "minAnswers")).toMatchObject({
      value: 40,
      defaultValue: TRUST_RULES.graduation.minAnswers,
    });
    expect(view.ruleVersion).toBe(
      trustRuleVersionFor(resolveTrustRules({ [GRADUATION_SETTINGS.minAnswers]: "40" })),
    );
    expect(view.ruleVersion).not.toBe(TRUST_RULE_VERSION);
  });

  it("an invalid setting is shown as invalid, with no values, instead of failing the console", () => {
    const view = describeTrustSettings({ [GRADUATION_SETTINGS.minP]: "2" });
    expect(view.ruleVersion).toBeNull();
    expect(view.invalid).toContain(GRADUATION_SETTINGS.minP);
    expect(view.graduation.every((g) => g.value === null)).toBe(true);
  });
});
