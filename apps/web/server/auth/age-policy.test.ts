import { afterEach, describe, expect, it, vi } from "vitest";
import { log } from "../log";
import { getLearnerAgePolicy, resetLearnerAgePolicyWarnings } from "./age-policy";

describe("getLearnerAgePolicy", () => {
  const original = process.env.LEARNER_AGE_POLICY;

  afterEach(() => {
    vi.restoreAllMocks();
    resetLearnerAgePolicyWarnings();
    if (original === undefined) {
      delete process.env.LEARNER_AGE_POLICY;
    } else {
      process.env.LEARNER_AGE_POLICY = original;
    }
  });

  it("defaults to open when unset or blank", () => {
    delete process.env.LEARNER_AGE_POLICY;
    expect(getLearnerAgePolicy()).toBe("open");

    process.env.LEARNER_AGE_POLICY = "   ";
    expect(getLearnerAgePolicy()).toBe("open");
  });

  it("returns open and adult_only when configured cleanly", () => {
    process.env.LEARNER_AGE_POLICY = "open";
    expect(getLearnerAgePolicy()).toBe("open");

    process.env.LEARNER_AGE_POLICY = "adult_only";
    expect(getLearnerAgePolicy()).toBe("adult_only");
  });

  it("fails closed to adult_only for unknown values and logs only one warning per value", () => {
    const warnSpy = vi.spyOn(log, "warn").mockImplementation(() => {});
    process.env.LEARNER_AGE_POLICY = "mostly_open";

    expect(getLearnerAgePolicy()).toBe("adult_only");
    expect(getLearnerAgePolicy()).toBe("adult_only");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "auth.learner_age_policy.invalid",
      expect.objectContaining({
        value: "mostly_open",
        fallback: "adult_only",
      }),
    );
  });
});
