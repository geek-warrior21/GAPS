import { describe, expect, it } from "vitest";
import { catalogDir, committedCatalogTopicsDir, readCatalogTopicFiles } from "./files";
import { readCatalogPlan } from "./store";

describe("committed catalog topic files (Session 15)", () => {
  it("parse, match a plan row, and none was built with the mock provider", () => {
    const dir = catalogDir();
    const plan = new Map(readCatalogPlan(dir).map((t) => [t.slug, t]));
    for (const file of readCatalogTopicFiles(committedCatalogTopicsDir(dir))) {
      const row = plan.get(file.slug);
      expect(row, `${file.slug} is not in plan.csv`).toBeDefined();
      expect([file.level, file.subject, file.title]).toEqual([
        row!.level,
        row!.subject,
        row!.title,
      ]);
      expect(file.provider, `${file.slug} was built with the mock provider`).not.toBe("mock");
    }
  });
});
