import { describe, expect, it } from "vitest";
import { topicTierFor } from "@gaps/contracts";
import {
  EXPLORE_ADULT_EXTRA_ALLOWED_TOPICS,
  EXPLORE_ALLOWED_TOPICS,
  EXPLORE_BLOCKED_TOPICS,
  EXPLORE_RESTRICTED_TOPICS,
  topicPolicyForTier,
} from "./explore-policy";

/** E3.1 (founder decision B1): two topic tiers. */
describe("topic tiers (B1)", () => {
  const today = { year: 2026, month: 12, day: 5 };

  it("derives the tier from age: under-13s, 13–17, an ambiguous 18th-birthday month and a missing date are under_18", () => {
    const table: Array<[string, number | null, number | null, "under_18" | "adult"]> = [
      ["11 years old", 2015, 6, "under_18"],
      ["15 years old", 2011, 6, "under_18"],
      ["18th birthday month, day unknown", 2008, 12, "under_18"],
      ["18 since November", 2008, 11, "adult"],
      ["40 years old", 1986, 3, "adult"],
      ["no birth date", null, null, "under_18"],
    ];
    for (const [name, birthYear, birthMonth, tier] of table) {
      expect(topicTierFor({ birthYear, birthMonth }, today), name).toBe(tier);
    }
  });

  it("policy table: under_18 keeps today's lists; adults add general health and money basics; religion and politics stay restricted; blocked is identical", () => {
    const u18 = topicPolicyForTier("under_18");
    const adult = topicPolicyForTier("adult");
    expect(u18.allowed).toEqual(EXPLORE_ALLOWED_TOPICS);
    expect(u18.restricted).toEqual(EXPLORE_RESTRICTED_TOPICS);
    expect(u18.blocked).toEqual(EXPLORE_BLOCKED_TOPICS);
    expect(adult.blocked).toEqual(u18.blocked);

    expect(adult.allowed).toEqual([
      ...EXPLORE_ALLOWED_TOPICS,
      ...EXPLORE_ADULT_EXTRA_ALLOWED_TOPICS,
    ]);
    const has = (list: readonly string[], text: string) => list.some((t) => t.includes(text));
    // Adults: health and the human body, and money and investing basics, as general knowledge only.
    expect(has(adult.allowed, "Health and the human body as general knowledge")).toBe(true);
    expect(has(adult.allowed, "never advice for a specific person's situation")).toBe(true);
    expect(has(adult.allowed, "shares and mutual funds")).toBe(true);
    expect(has(adult.allowed, "never advice to buy or sell anything")).toBe(true);
    expect(has(adult.restricted, "Health and the human body beyond the textbook")).toBe(false);
    expect(has(adult.restricted, "advice to buy or sell any investment")).toBe(true);
    // Under 18: neither is allowed.
    expect(has(u18.allowed, "Health and the human body")).toBe(false);
    expect(has(u18.allowed, "mutual funds")).toBe(false);
    expect(has(u18.restricted, "Investing, trading and crypto")).toBe(true);
    // Religion and politics stay restricted for both tiers (ADULT_RELIGION_POLITICS=false).
    for (const policy of [u18, adult]) {
      expect(policy.restricted, policy.tier).toContain("Religion");
      expect(policy.restricted, policy.tier).toContain("Politics and elections");
      expect(policy.restrictedKeys, policy.tier).toEqual(
        expect.arrayContaining(["religion", "politics"]),
      );
    }
    // Everything else restricted today stays restricted for adults.
    for (const label of [
      "Puberty and relationships",
      "Mental health",
      "Contested history and current conflicts",
      "Law and rights",
      "Recent news",
      "Real living people",
    ]) {
      expect(adult.restricted, label).toContain(label);
    }
  });

  it("ADULT_RELIGION_POLITICS (later) opens religion and politics for adults only", () => {
    const opened = topicPolicyForTier("adult", { adultReligionPolitics: true });
    expect(opened.restricted).not.toContain("Religion");
    expect(opened.allowed.some((t) => t.startsWith("Religion"))).toBe(true);
    expect(opened.restrictedKeys).not.toContain("religion");
    const u18 = topicPolicyForTier("under_18", { adultReligionPolitics: true });
    expect(u18.restricted).toContain("Religion");
  });
});
