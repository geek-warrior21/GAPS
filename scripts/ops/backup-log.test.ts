import { describe, expect, it } from "vitest";
import { loggedContentReviews } from "./backup";

describe("backup.log content_reviews count (Session 13)", () => {
  const log = [
    "2026-12-06T10:00:00.000Z\tgaps-20261206-100000-pg17.dump.enc\t1000\tsecond=none\tpruned=0",
    "2026-12-07T10:00:00.000Z\tgaps-20261207-100000-pg17.dump.enc\t1200\tsecond=none\tpruned=0\tcontent_reviews=42",
  ].join("\n");

  it("reads the count logged for a backup", () => {
    expect(loggedContentReviews(log, "gaps-20261207-100000-pg17.dump.enc")).toBe(42);
  });

  it("is null for a backup logged before the count existed, or not logged at all", () => {
    expect(loggedContentReviews(log, "gaps-20261206-100000-pg17.dump.enc")).toBeNull();
    expect(loggedContentReviews(log, "gaps-20261208-100000-pg17.dump.enc")).toBeNull();
  });
});
