import { afterEach, describe, expect, it, vi } from "vitest";
import { contentReviews, eq, getDb, getItemInstance } from "@gaps/db";
import { loadContentApprovals, resetContentApprovalsCache } from "./content-review/approvals";
import { lessonContentHash } from "./content-review/catalog";
import { ContentReviewSchema, type ContentReview } from "@gaps/contracts";
import { LESSON_REGISTRY, TEMPLATES } from "@gaps/content";
import { ITEM_REVIEW_RECORDS, getBankItems, getItemReview } from "@gaps/content/item-bank";
import { createStepFromItem } from "./session/engine";
import {
  areDevToolsEnabled,
  areDraftsServable,
  isContentServable,
  isLocalBrowserTestHarness,
  isReviewed,
  type RuntimeEnv,
} from "./runtime-policy";

/**
 * Production content boundary and runtime policy. The lesson services, Learn entry points and
 * /api/v1/dev/* routes this file also covered before I7 are deleted (I7 rev 2 Part 1, D-I2); see
 * docs/I7_PORT_TABLE.md. What remains: the policy functions, review metadata of shipped content,
 * and that production practice serves reviewed content only.
 */

const PRODUCTION: RuntimeEnv = { NODE_ENV: "production", APP_BASE_URL: "https://gaps.example" };
const DEVELOPMENT: RuntimeEnv = { NODE_ENV: "development" };

// Synthetic records used only to exercise the gate. No shipped content uses them.
const reviewed: ContentReview = {
  status: "reviewed",
  version: 1,
  authoredBy: "test-fixture",
  reviewedBy: "Test Fixture Reviewer",
  reviewedAt: "2026-01-01T00:00:00.000Z",
};
const draft: ContentReview = { status: "draft", version: 1, authoredBy: "test-fixture" };

const BANK_CONCEPTS = ["MATH-FRAC-PART", "SCI-ELEC-CIRCUITS"] as const;

describe("Runtime policy: review status and environment", () => {
  it("serves reviewed content everywhere and never serves retired content", () => {
    for (const env of [PRODUCTION, DEVELOPMENT, { NODE_ENV: "test" }]) {
      expect(isContentServable(reviewed, env)).toBe(true);
      expect(isContentServable({ ...reviewed, status: "retired" }, env)).toBe(false);
    }
  });

  it("production refuses drafts and missing or incomplete review records, whatever the flag says", () => {
    for (const flag of [undefined, "true", "false"]) {
      const env = { ...PRODUCTION, CONTENT_SERVE_DRAFTS: flag };
      expect(areDraftsServable(env)).toBe(false);
      expect(isContentServable(draft, env)).toBe(false);
      expect(isContentServable(undefined, env)).toBe(false);
      // "reviewed" without a named reviewer and time is not a review.
      expect(isContentServable({ status: "reviewed", version: 1, authoredBy: "x" }, env)).toBe(
        false,
      );
    }
    // The test flag alone does not unlock drafts on a non-loopback deployment.
    expect(
      areDraftsServable({ ...PRODUCTION, PLAYWRIGHT_TEST: "1", CONTENT_SERVE_DRAFTS: "true" }),
    ).toBe(false);
  });

  it("drafts are served only in the explicit local configurations", () => {
    expect(areDraftsServable(DEVELOPMENT)).toBe(true);
    expect(areDraftsServable({ ...DEVELOPMENT, CONTENT_SERVE_DRAFTS: "true" })).toBe(true);
    expect(areDraftsServable({ ...DEVELOPMENT, CONTENT_SERVE_DRAFTS: "false" })).toBe(false);

    const harness = {
      NODE_ENV: "production",
      PLAYWRIGHT_TEST: "1",
      APP_BASE_URL: "http://localhost:3000",
    };
    expect(isLocalBrowserTestHarness(harness)).toBe(true);
    expect(areDraftsServable({ ...harness, CONTENT_SERVE_DRAFTS: "true" })).toBe(true);
    expect(areDraftsServable(harness)).toBe(false); // needs the explicit flag as well
    expect(areDraftsServable({ ...harness, CONTENT_SERVE_DRAFTS: "false" })).toBe(false);
  });

  it("review records must be well formed", () => {
    expect(ContentReviewSchema.safeParse(reviewed).success).toBe(true);
    expect(ContentReviewSchema.safeParse(draft).success).toBe(true);
    expect(
      ContentReviewSchema.safeParse({ status: "reviewed", version: 1, authoredBy: "x" }).success,
    ).toBe(false);
    expect(ContentReviewSchema.safeParse({ ...draft, reviewedBy: "Someone" }).success).toBe(false);
    expect(ContentReviewSchema.safeParse({ status: "draft", authoredBy: "x" }).success).toBe(false);
    expect(isReviewed(reviewed)).toBe(true);
    expect(isReviewed(draft)).toBe(false);
    expect(isReviewed(undefined)).toBe(false);
  });

  it("developer tools are off in production and need explicit enablement elsewhere", () => {
    expect(areDevToolsEnabled(PRODUCTION)).toBe(false);
    expect(areDevToolsEnabled({ ...PRODUCTION, DEV_TOOLS_ENABLED: "true" })).toBe(false);
    expect(
      areDevToolsEnabled({ ...PRODUCTION, DEV_TOOLS_ENABLED: "true", PLAYWRIGHT_TEST: "1" }),
    ).toBe(false);
    expect(areDevToolsEnabled(DEVELOPMENT)).toBe(false);
    expect(areDevToolsEnabled({ ...DEVELOPMENT, DEV_TOOLS_ENABLED: "1" })).toBe(false);
    expect(areDevToolsEnabled({ ...DEVELOPMENT, DEV_TOOLS_ENABLED: "true" })).toBe(true);
  });
});

describe("Shipped content review metadata", () => {
  it("every shipped lesson and bank item carries a valid review record", () => {
    for (const lesson of Object.values(LESSON_REGISTRY)) {
      expect(ContentReviewSchema.safeParse(lesson.review).success).toBe(true);
    }
    for (const conceptId of BANK_CONCEPTS) {
      expect(getBankItems(conceptId).length).toBeGreaterThan(0);
      for (const item of getBankItems(conceptId)) {
        expect(ContentReviewSchema.safeParse(getItemReview(item.itemId)).success).toBe(true);
      }
    }
  });

  it("no shipped content claims an educator review it has not had", () => {
    // A tripwire: marking anything reviewed must be a deliberate change that also updates this
    // test with the real reviewer.
    const claimed: string[] = [];
    for (const lesson of Object.values(LESSON_REGISTRY)) {
      if (lesson.review?.status === "reviewed") claimed.push(lesson.lessonId);
    }
    claimed.push(...Object.keys(ITEM_REVIEW_RECORDS));
    expect(claimed).toEqual([]);
  });
});

describe("Practice under a production environment", () => {
  const db = getDb();

  const asProduction = () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://gaps.example");
    vi.stubEnv("PLAYWRIGHT_TEST", "");
    vi.stubEnv("CONTENT_SERVE_DRAFTS", "true"); // must make no difference
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("practice questions come only from reviewed templates in production", async () => {
    // All practice templates are drafts today, so production serves none.
    expect(TEMPLATES.every((t) => t.review.status === "draft")).toBe(true);
    const local = await createStepFromItem(db, "MATH-FRAC-PART", 1);
    expect(local.step).toBeDefined();

    asProduction();
    expect(areDraftsServable()).toBe(false);
    await expect(createStepFromItem(db, "MATH-FRAC-PART", 1)).rejects.toMatchObject({
      message: "Practice for this topic is not available yet.",
    });
  });

  it("unreviewed bank items are never served in production (Fallback 1)", async () => {
    asProduction();
    await expect(createStepFromItem(db, "SCI-ELEC-CIRCUITS", 1)).rejects.toBeDefined();
  });

  // Ported from the deleted lesson-service tests ("refuses to start any unreviewed lesson … in
  // production"): curated lesson content reaches learners only through Fallback 2, and there it is
  // served in production only with a review. Session 13: the review record is a content_reviews
  // approval for the lesson's current hash (made in /console/review); a "reviewed" status written in
  // the content file no longer counts.
  it("curated lesson content is served in production only when its lesson is reviewed (Fallback 2)", async () => {
    const lesson = LESSON_REGISTRY["lesson-sci-circuits-1"]!;
    const original = lesson.review;
    expect(original?.status).toBe("draft");
    asProduction();
    try {
      await expect(createStepFromItem(db, "SCI-ELEC-CIRCUITS", 1)).rejects.toBeDefined();

      // A review written in the content file alone is not a review record.
      lesson.review = reviewed;
      await expect(createStepFromItem(db, "SCI-ELEC-CIRCUITS", 1)).rejects.toBeDefined();

      // An approval in content_reviews for the lesson's current content is.
      await db.insert(contentReviews).values({
        kind: "lesson",
        contentId: lesson.lessonId,
        contentHash: lessonContentHash(lesson),
        status: "approved",
        reviewedBy: "usr_01J00000000000000000000002",
        reviewedAt: new Date(),
      });
      await loadContentApprovals(db);
      const served = await createStepFromItem(db, "SCI-ELEC-CIRCUITS", 1);
      const inst = await getItemInstance(db, served.itemInstanceId);
      expect(inst?.templateId).toMatch(/^tpl_lesson_(check|predict)_SCI-ELEC-CIRCUITS$/);

      // Retired in the files: never served, approval or not.
      lesson.review = { ...reviewed, status: "retired" };
      await expect(createStepFromItem(db, "SCI-ELEC-CIRCUITS", 1)).rejects.toBeDefined();
    } finally {
      lesson.review = original;
      await db.delete(contentReviews).where(eq(contentReviews.contentId, lesson.lessonId));
      resetContentApprovalsCache();
    }
  });
});
