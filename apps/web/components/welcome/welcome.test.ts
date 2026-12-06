import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clampOpenTopicLevel } from "@gaps/contracts";
import {
  WELCOME_COPY,
  describeProfileAiUnavailable,
  formatAiDailyLimitLine,
  pickInitialLevel,
} from "./welcome-helpers";

describe("welcome onboarding helpers", () => {
  it("picks initial level from learnerLevel or cohort grade", () => {
    expect(pickInitialLevel("10", 7)).toBe("10");
    expect(pickInitialLevel(null, 6)).toBe("6");
    expect(pickInitialLevel(null, 8)).toBe("8");
    expect(pickInitialLevel(null, 12)).toBe("12");
    expect(pickInitialLevel(null, 3)).toBeNull();
    expect(pickInitialLevel(null, null)).toBeNull();
  });

  it("clamps learner level into 6..8 open-topic range", () => {
    expect(clampOpenTopicLevel("6")).toBe(6);
    expect(clampOpenTopicLevel("7")).toBe(7);
    expect(clampOpenTopicLevel("8")).toBe(8);
    expect(clampOpenTopicLevel("9")).toBe(8);
    expect(clampOpenTopicLevel("12")).toBe(8);
    expect(clampOpenTopicLevel("college")).toBe(8);
    expect(clampOpenTopicLevel("other")).toBe(7);
  });

  it("formats 12-year-old-friendly daily limit and unavailable notices", () => {
    const line = formatAiDailyLimitLine(30);
    expect(line).toContain("30");
    expect(line).toContain("Profile");
    expect(describeProfileAiUnavailable("minor_policy")).toContain("under 18");
    expect(describeProfileAiUnavailable("kill_switch")).toContain("paused");
    expect(describeProfileAiUnavailable("individual_not_enabled")).toContain("individual accounts");
  });

  it("keeps welcome, profile, and open-topic files free of raw hex colours and forbidden words", () => {
    const files = [
      path.resolve(import.meta.dirname, "./welcome-helpers.ts"),
      path.resolve(import.meta.dirname, "./welcome-copy.ts"),
      path.resolve(import.meta.dirname, "./welcome-topic-copy.ts"),
      path.resolve(import.meta.dirname, "./welcome-ai-copy.ts"),
      path.resolve(import.meta.dirname, "./WelcomeTopicStep.tsx"),
      path.resolve(import.meta.dirname, "./WelcomeAiStep.tsx"),
      path.resolve(import.meta.dirname, "../../app/welcome/page.tsx"),
      path.resolve(import.meta.dirname, "../../app/profile/page.tsx"),
    ];
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(/#[0-9a-fA-F]{3,8}\b/.test(content), `${filePath} contains raw hex`).toBe(false);
    }
    const copy = Object.values(WELCOME_COPY).join(" ");
    expect(/\b(wrong|failed|incorrect)\b/i.test(copy)).toBe(false);
  });
});
