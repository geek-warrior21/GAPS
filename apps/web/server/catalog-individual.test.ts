import { describe, expect, it } from "vitest";
import { getDb, sql } from "@gaps/db";
import { searchCatalog } from "./explore/search";
import { getCatalogCourses } from "./worlds/catalog";

describe("Individual catalog: reviewed-only in production, class+subject search", () => {
  it("never lists unreviewed (draft) catalog chapters in production (CONTENT_SERVE_DRAFTS=false)", async () => {
    const db = getDb();
    const prodEnv = { NODE_ENV: "production", CONTENT_SERVE_DRAFTS: "false" };

    const unreviewedRes = await db.execute(sql`
      SELECT ct.course_id
      FROM catalog_topics ct
      WHERE ct.course_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM content_reviews r
          WHERE r.kind = 'catalog_topic' AND r.content_id = ct.slug
            AND r.content_hash = ct.content_hash AND r.status = 'approved'
        )
    `);
    const unreviewedIds = new Set(
      (Array.isArray(unreviewedRes)
        ? unreviewedRes
        : ((unreviewedRes as { rows?: Array<{ course_id: string }> }).rows ?? [])
      ).map((r) => r.course_id),
    );

    const { courses } = await getCatalogCourses({ viewerTier: "under_18" }, db, prodEnv);
    for (const c of courses) {
      expect(unreviewedIds.has(c.id), `production leaked unreviewed course ${c.id}`).toBe(false);
      expect(c.conceptCount).toBeGreaterThan(0);
    }

    const searchHits = await searchCatalog(db, {
      query: "heat transfer",
      tier: "under_18",
      env: prodEnv,
    });
    for (const h of searchHits) {
      expect(
        unreviewedIds.has(h.courseId),
        `production search leaked unreviewed ${h.courseId}`,
      ).toBe(false);
    }
  });

  it("finds Maths chapters by class and subject query ('class 8 maths')", async () => {
    const db = getDb();
    const devEnv = { NODE_ENV: "development", CONTENT_SERVE_DRAFTS: "true" };

    const { courses } = await getCatalogCourses(
      { q: "class 8 maths", viewerTier: "under_18" },
      db,
      devEnv,
    );
    expect(courses.some((c) => c.id === "MATH-FRACTIONS")).toBe(true);

    const searchHits = await searchCatalog(db, {
      query: "class 8 maths",
      tier: "under_18",
      env: devEnv,
    });
    expect(searchHits.some((h) => h.courseId === "MATH-FRACTIONS")).toBe(true);
  });
});
