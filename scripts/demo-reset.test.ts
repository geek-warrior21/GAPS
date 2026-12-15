import { describe, expect, it } from "vitest";
import {
  assertDemoResetAllowed,
  DEMO_TOPIC_REVIEW_NOTE,
  DEMO_TOPIC_REVIEW_STATUS,
} from "./demo-reset";

describe("demo:reset safety guard", () => {
  it("refuses to run unless SEED_DEMO=true", () => {
    expect(() => assertDemoResetAllowed({})).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "false" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "1" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "true" })).not.toThrow();
  });

  it("keeps the 5 demo catalog topics unapproved until founders review and upgrade to v2", () => {
    expect(DEMO_TOPIC_REVIEW_STATUS).toBe("needs_changes");
    expect(DEMO_TOPIC_REVIEW_NOTE).toBe(
      "agent-check only, 15 Dec demo; needs founder read and v2 upgrade",
    );
  });
});
