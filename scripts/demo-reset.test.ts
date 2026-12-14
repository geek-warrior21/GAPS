import { describe, expect, it } from "vitest";
import { assertDemoResetAllowed } from "./demo-reset";

describe("demo:reset safety guard", () => {
  it("refuses to run unless SEED_DEMO=true", () => {
    expect(() => assertDemoResetAllowed({})).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "false" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "1" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "true" })).not.toThrow();
  });
});
