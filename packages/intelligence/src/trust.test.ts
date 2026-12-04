import { createHash } from "node:crypto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TRUST_RULE_VERSION, TRUST_RULES } from "./trust-config";
import {
  E1_TRUST_STATUSES,
  TRUST_STATUSES,
  evidenceGradeForPackItem,
  trustSourceFor,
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
