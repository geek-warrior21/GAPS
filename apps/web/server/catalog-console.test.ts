import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@gaps/ai";
import { AdminCatalogCoverageResponseSchema, AdminCatalogTopicReviewSchema } from "@gaps/contracts";
import {
  and,
  auditLog,
  authSessions,
  catalogTopics,
  contentReviews,
  eq,
  getDb,
  inArray,
  typedTopicOutcomes,
} from "@gaps/db";
import { GET as coverageGet } from "@/app/api/v1/admin/catalog/status/route";
import { GET as topicGet, POST as topicPost } from "@/app/api/v1/admin/catalog/topics/[slug]/route";
import { deleteCatalogRows } from "../test/catalog";
import { createAuthSession } from "./auth/session";
import { catalogCoverage } from "./catalog/console";
import { makeCatalogTopicFile } from "./catalog/files";
import { matchTypedTopic } from "./catalog/match";
import { catalogCourseId, loadCatalogTopicFile } from "./catalog/store";
import { resolveFallbackExploreCategory, runAuthorTopic } from "./intel/author";

/** Session 15: /console/catalog coverage and the under-13 review of a catalog topic. */

const db = getDb();
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const BUILT = "class-8-vexmoral-plinth-ratios";
const PLANNED = "class-8-vexmoral-plinth-angles";
const FAILED = "class-8-vexmoral-plinth-loops";
const SLUGS = [BUILT, PLANNED, FAILED];
const COURSE = catalogCourseId(BUILT);
const sessionIds: string[] = [];
const outcomeIds: string[] = [];
let contentHash = "";

const cookieFor = async (userId: string) => {
  const { token } = await createAuthSession(userId, "personal", db);
  sessionIds.push(createHash("sha256").update(token).digest("hex"));
  return `gaps_session=${token}`;
};

const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  new Request(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost",
      ...(init.cookie ? { cookie: init.cookie } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
const topicPath = `/api/v1/admin/catalog/topics/${BUILT}`;
const params = { params: Promise.resolve({ slug: BUILT }) };

beforeAll(async () => {
  const fallback = resolveFallbackExploreCategory(null);
  const result = await runAuthorTopic({
    canonicalTitle: "Vexmoral Plinth Ratios",
    gradeBand: 8,
    locale: "en-IN",
    fallbackCategoryId: fallback.id,
    fallbackIcon: fallback.icon,
    runner: new MockProvider(),
  });
  const file = makeCatalogTopicFile({
    topic: {
      slug: BUILT,
      level: "8",
      subject: "school-maths",
      title: "Vexmoral Plinth Ratios",
      aliases: [],
      syllabusRef: "test ref",
      priority: 1,
      status: "draft",
    },
    result,
    provider: "mock",
    models: { writer: "mock", checker: "mock" },
    promptVersions: {},
    builtAt: new Date(),
    costInr: 0,
  });
  await loadCatalogTopicFile(db, file, { buildCostMicroInr: 4_250_000 });
  contentHash = file.contentHash;
  await db.insert(catalogTopics).values([
    { slug: PLANNED, level: "8", subjectId: "school-maths", title: "Vexmoral Plinth Angles" },
    {
      slug: FAILED,
      level: "8",
      subjectId: "school-maths",
      title: "Vexmoral Plinth Loops",
      buildStatus: "failed",
      buildError: "all_packs_rejected",
      buildCostMicroInr: 1_500_000,
    },
  ]);
});

afterAll(async () => {
  if (sessionIds.length > 0) {
    await db.delete(authSessions).where(inArray(authSessions.id, sessionIds));
  }
  if (outcomeIds.length > 0) {
    await db.delete(typedTopicOutcomes).where(inArray(typedTopicOutcomes.id, outcomeIds));
  }
  await db
    .delete(auditLog)
    .where(and(eq(auditLog.targetType, "catalog_topic"), eq(auditLog.targetId, BUILT)));
  await db
    .delete(contentReviews)
    .where(and(eq(contentReviews.kind, "catalog_topic"), eq(contentReviews.contentId, BUILT)));
  await deleteCatalogRows(db, SLUGS, [COURSE]);
});

describe("console: catalog coverage (Session 15)", () => {
  it("is staff-only: 401 anonymous, 403 learner and teacher, staff allowed", async () => {
    const student = await cookieFor(SEED_STUDENT_ID);
    const teacher = await cookieFor(SEED_TEACHER_ID);
    const staff = await cookieFor(SEED_STAFF_ID);
    const decision = { decision: "approve", contentHash: "f".repeat(64) };
    const calls: Array<[string, (cookie?: string) => Promise<Response>, number]> = [
      ["GET coverage", (c) => coverageGet(req("/api/v1/admin/catalog/status", { cookie: c })), 200],
      ["GET topic", (c) => topicGet(req(topicPath, { cookie: c }), params), 200],
      // Staff with a stale hash: 409, never a decision.
      [
        "POST topic",
        (c) => topicPost(req(topicPath, { method: "POST", cookie: c, body: decision }), params),
        409,
      ],
    ];
    for (const [label, call, staffStatus] of calls) {
      expect((await call()).status, `${label} anonymous`).toBe(401);
      expect((await call(student)).status, `${label} learner`).toBe(403);
      expect((await call(teacher)).status, `${label} teacher`).toBe(403);
      expect((await call(staff)).status, `${label} staff`).toBe(staffStatus);
    }
  });

  it("shows planned, built and failed topics, cost, questions per concept and the counting share", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const res = await coverageGet(req("/api/v1/admin/catalog/status", { cookie: staff }));
    const body = AdminCatalogCoverageResponseSchema.parse(await res.json());
    const mine = body.topics.filter((t) => SLUGS.includes(t.slug));
    expect(mine.map((t) => [t.slug, t.buildStatus])).toEqual(
      expect.arrayContaining([
        [BUILT, "built"],
        [PLANNED, "planned"],
        [FAILED, "failed"],
      ]),
    );
    const built = mine.find((t) => t.slug === BUILT)!;
    expect(built.title).toBe("Vexmoral Plinth Ratios (Class 8)");
    expect(built.costInr).toBe(4.25);
    expect(built.concepts.length).toBeGreaterThan(0);
    for (const c of built.concepts) {
      expect(c.questions).toBeGreaterThan(0);
      expect(c.counting).toBeLessThanOrEqual(c.questions);
    }
    const questions = built.concepts.reduce((a, c) => a + c.questions, 0);
    const counting = built.concepts.reduce((a, c) => a + c.counting, 0);
    expect(built.countingShare).toBe(Number((counting / questions).toFixed(4)));
    expect(built.reviewedForUnder13).toBe(false);
    expect(mine.find((t) => t.slug === FAILED)?.buildError).toBe("all_packs_rejected");
    expect(body.budgetInr).toBe(1500);
    expect(body.spentInr).toBeGreaterThanOrEqual(5.75);
  });

  it("the share of typed topics served from the catalog", async () => {
    // A fake window far from real time: only these rows are in it.
    const now = new Date("2032-02-20T06:00:00Z");
    const at = new Date("2032-02-10T06:00:00Z");
    const rows = (["catalog", "catalog", "catalog", "existing", "generated", "gated"] as const).map(
      (outcome, i) => ({ id: `tto_TEST${String(i).padStart(22, "0")}`, outcome, createdAt: at }),
    );
    outcomeIds.push(...rows.map((r) => r.id));
    await db.insert(typedTopicOutcomes).values(rows);
    const { typed } = await catalogCoverage(db, {}, now);
    expect(typed).toEqual({
      days: 30,
      catalog: 3,
      existing: 1,
      generated: 1,
      gated: 1,
      catalogShare: 0.6,
    });
  });

  it("staff review a topic for under-13 use on its exact content; it then reaches under-13s", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const read = AdminCatalogTopicReviewSchema.parse(
      await (await topicGet(req(topicPath, { cookie: staff }), params)).json(),
    );
    expect(read.state).toBe("draft");
    expect(read.contentHash).toBe(contentHash);
    expect(read.concepts[0]!.questions[0]!.answer).toBeTruthy();
    const under13 = () =>
      matchTypedTopic(db, {
        text: "class 8 vexmoral plinth ratios",
        learnerLevel: null,
        tier: "under_18",
        reviewedOnly: true,
      });
    expect(await under13()).toEqual([]);

    // Needs a note to ask for changes.
    const noNote = await topicPost(
      req(topicPath, {
        method: "POST",
        cookie: staff,
        body: { decision: "needs_changes", contentHash },
      }),
      params,
    );
    expect(noNote.status).toBe(400);

    const approved = await topicPost(
      req(topicPath, { method: "POST", cookie: staff, body: { decision: "approve", contentHash } }),
      params,
    );
    expect(approved.status).toBe(200);
    expect(AdminCatalogTopicReviewSchema.parse(await approved.json()).state).toBe("reviewed");
    const [audit] = await db
      .select({ action: auditLog.action, metadata: auditLog.metadata })
      .from(auditLog)
      .where(and(eq(auditLog.targetType, "catalog_topic"), eq(auditLog.targetId, BUILT)));
    expect(audit).toMatchObject({
      action: "staff.content.review",
      metadata: { contentHash, decision: "approved", use: "under_13" },
    });
    expect((await under13())[0]).toMatchObject({ courseId: COURSE, exact: true });
    const { topics } = await catalogCoverage(db);
    expect(topics.find((t) => t.slug === BUILT)?.reviewedForUnder13).toBe(true);
  });
});
