import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@gaps/ai";
import { parseCatalogPlan } from "@gaps/content/catalog-plan";
import {
  and,
  auditLog,
  authSessions,
  catalogTopics,
  contentReviews,
  eq,
  getDb,
  inArray,
  jobs,
} from "@gaps/db";
import { POST as topicPost } from "@/app/api/v1/admin/catalog/topics/[slug]/route";
import { catalogDryRun } from "../../../scripts/catalog/build";
import { CATALOG_PLAN_HEADER, deleteCatalogRows, makeCatalogDir } from "../test/catalog";
import { createAuthSession } from "./auth/session";
import { courseContentHash } from "./catalog/curated";
import { matchTypedTopic } from "./catalog/match";
import { syncCatalogPlan } from "./catalog/store";
import {
  createStaffCatalogCourses,
  persistAuthoredTopic,
  resolveFallbackExploreCategory,
  runAuthorTopic,
  runPendingAuthorTopicJobForCourse,
} from "./intel/author";

/**
 * Session 16 (A2): a catalog course staff made in the Pilot Console gets a plan row with
 * source=curated. Once staff review it for under-13 use, under-13s are offered it like any
 * reviewed catalog topic; re-authoring it changes its hash, so the review starts again.
 */

const db = getDb();
const STAFF_ID = "usr_01J00000000000000000000002";
// Made-up words, so nothing else in the test database matches them.
const TITLE = "Plorvent Grith Shadows";
const SLUG = "class-7-plorvent-grith-shadows";
const PLAN = `${CATALOG_PLAN_HEADER},source\n7,school-science,${TITLE},,staff-made,2,draft,curated\n`;
const sessionIds: string[] = [];
let courseId = "";

const under13 = () =>
  matchTypedTopic(db, {
    text: "class 7 plorvent grith shadows",
    learnerLevel: null,
    tier: "under_18",
    reviewedOnly: true,
  });

beforeAll(async () => {
  const made = await createStaffCatalogCourses(db, { titles: [TITLE], gradeBand: 7 });
  courseId = made.jobs[0]!.courseId;
  expect(await runPendingAuthorTopicJobForCourse(db, courseId, new MockProvider())).toBe(true);
});

afterAll(async () => {
  if (sessionIds.length > 0) {
    await db.delete(authSessions).where(inArray(authSessions.id, sessionIds));
  }
  await db.delete(jobs).where(eq(jobs.dedupeKey, `author:${courseId}`));
  await db
    .delete(auditLog)
    .where(and(eq(auditLog.targetType, "catalog_topic"), eq(auditLog.targetId, SLUG)));
  await db
    .delete(contentReviews)
    .where(and(eq(contentReviews.kind, "catalog_topic"), eq(contentReviews.contentId, SLUG)));
  await deleteCatalogRows(db, [SLUG], [courseId]);
});

describe("Session 16 (A2): staff-made catalog courses in the plan", () => {
  it("the plan's source column: optional, plan by default, curated allowed, nothing else", () => {
    const [plain] = parseCatalogPlan(`${CATALOG_PLAN_HEADER}\n7,school-maths,Sets,,ref,1,draft\n`);
    expect(plain?.source).toBe("plan");
    const [curated] = parseCatalogPlan(PLAN);
    expect(curated).toMatchObject({ slug: SLUG, source: "curated" });
    expect(() =>
      parseCatalogPlan(`${CATALOG_PLAN_HEADER},source\n7,school-maths,Sets,,ref,1,draft,agent\n`),
    ).toThrow(/line 2: unknown source "agent" \(plan or curated\)/);
  });

  it("the builder never builds a curated row", async () => {
    const dir = makeCatalogDir(
      `${CATALOG_PLAN_HEADER},source\n7,school-science,${TITLE},,x,2,draft,curated\n7,school-maths,Plorvent Sums,,x,2,draft,plan\n`,
    );
    const { rows } = await catalogDryRun({
      dir,
      topicsDir: `${dir}/topics`,
      env: {},
      print: () => {},
      estimate: async () => 1,
    });
    expect(rows.map((r) => r.slug)).toEqual(["class-7-plorvent-sums"]);
  });

  it("a curated row links the staff-made course, reviewed like any catalog topic, and re-authoring resets the review", async () => {
    await syncCatalogPlan(db, parseCatalogPlan(PLAN));
    const [row] = await db.select().from(catalogTopics).where(eq(catalogTopics.slug, SLUG));
    const hash = await courseContentHash(db, courseId);
    expect(row).toMatchObject({
      source: "curated",
      courseId,
      buildStatus: "built",
      buildError: null,
      contentHash: hash,
    });

    // Not reviewed yet: never offered to under-13s.
    expect(await under13()).toEqual([]);

    const { token } = await createAuthSession(STAFF_ID, "personal", db);
    sessionIds.push(createHash("sha256").update(token).digest("hex"));
    const approve = (contentHash: string) =>
      topicPost(
        new Request(`http://localhost/api/v1/admin/catalog/topics/${SLUG}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: "http://localhost",
            cookie: `gaps_session=${token}`,
          },
          body: JSON.stringify({ decision: "approve", contentHash }),
        }),
        { params: Promise.resolve({ slug: SLUG }) },
      );
    expect((await approve(hash)).status).toBe(200);
    expect((await under13())[0]).toMatchObject({ courseId, exact: true });

    // Staff re-author the course: new content, new hash, so the approval no longer counts.
    const fallback = resolveFallbackExploreCategory(null);
    const rewritten = await runAuthorTopic({
      canonicalTitle: TITLE,
      gradeBand: 7,
      locale: "en-IN",
      fallbackCategoryId: fallback.id,
      fallbackIcon: fallback.icon,
      runner: new MockProvider({ fault: "computed_quantity" }),
    });
    const stored = await persistAuthoredTopic(
      db,
      {
        courseId,
        slug: row!.slug,
        gradeBand: 7,
        locale: "en-IN",
        createdFrom: "catalog",
      },
      rewritten,
    );
    expect(stored.status).toBe("ready");
    const [after] = await db
      .select({ contentHash: catalogTopics.contentHash })
      .from(catalogTopics)
      .where(eq(catalogTopics.slug, SLUG));
    expect(after?.contentHash).toBe(await courseContentHash(db, courseId));
    expect(after?.contentHash).not.toBe(hash);
    expect(await under13()).toEqual([]);
  });

  it("a curated row whose course does not exist stays planned with a reason", async () => {
    const missing = parseCatalogPlan(
      `${CATALOG_PLAN_HEADER},source\n8,school-maths,Plorvent Nowhere Course,,x,2,draft,curated\n`,
    );
    try {
      await syncCatalogPlan(db, missing);
      const [row] = await db
        .select()
        .from(catalogTopics)
        .where(eq(catalogTopics.slug, missing[0]!.slug));
      expect(row).toMatchObject({
        source: "curated",
        courseId: null,
        buildStatus: "planned",
        buildError: "curated_course_not_found",
      });
    } finally {
      await deleteCatalogRows(db, [missing[0]!.slug], []);
    }
  });
});
