import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MockProvider,
  providerTermsEnv,
  type GenerateRequest,
  type GenerateResult,
  type LLMProvider,
} from "@gaps/ai";
import { CatalogMatchResponseSchema, todayInKolkata } from "@gaps/contracts";
import {
  and,
  authSessions,
  catalogTopics,
  consentRecords,
  contentReviews,
  courseTopics,
  courses,
  eq,
  events,
  featureFlags,
  getDb,
  gte,
  inArray,
  jobs,
  llmCalls,
  studentState,
  topicChecks,
  typedTopicOutcomes,
  users,
  worlds,
} from "@gaps/db";
import { GET as matchGet } from "@/app/api/v1/catalog/match/route";
import { deleteCatalogRows } from "../test/catalog";
import { createAuthSession } from "./auth/session";
import { makeCatalogTopicFile } from "./catalog/files";
import { matchTypedTopic } from "./catalog/match";
import { catalogOffersFor } from "./catalog/offers";
import { catalogCourseId, loadCatalogTopicFile } from "./catalog/store";
import { pendingTopics } from "./explore/regate";
import { searchCatalog } from "./explore/search";
import { resolveFallbackExploreCategory, runAuthorTopic } from "./intel/author";
import { getCatalogCourses } from "./worlds/catalog";
import { createWorldForStudent, whenCourseGenerationSettled } from "./worlds/service";

/** Session 15: catalog first — a typed topic is matched against the premade catalog first. */

const STAFF_ID = "usr_01J00000000000000000000002";
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";

/** Counts every model call (gate, topic map, author, solvers, critic). */
class CountingProvider implements LLMProvider {
  readonly name = "mock" as const;
  readonly purposes: string[] = [];
  private readonly inner = new MockProvider();
  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.purposes.push(req.purpose);
    return this.inner.generate(req);
  }
  moderate(text: string) {
    return this.inner.moderate(text);
  }
}

describe("explore: catalog first (Session 15)", () => {
  const db = getDb();
  const startedAt = new Date();
  const stamp = `${Date.now()}`;
  const env = {
    LLM_PROVIDER: "mock",
    LEARNER_AGE_POLICY: "open",
    // B4's Gaps-wide daily cap derives from the month's spend and today's learner topics, which
    // earlier test files also write: a large budget keeps this file independent of them.
    AI_MONTHLY_BUDGET_INR: "1000000",
    ...providerTermsEnv("mock"),
  } as Record<string, string | undefined>;
  // Made-up words, so nothing else in the test database matches them.
  const TITLE = "Zorbic Quillion Sums";
  const SLUG = "class-7-zorbic-quillion-sums";
  const COURSE = catalogCourseId(SLUG);
  const students: string[] = [];
  const generatedCourses: string[] = [];
  // The learner topic generated from "Volcanoes of Venus" (the reuse test matches it).
  let venusCourse = "";
  const sessionIds: string[] = [];
  let contentHash = "";

  async function learner(age: number, tag: string): Promise<string> {
    const id = `stu_cf_${stamp}_${tag}`;
    students.push(id);
    const today = todayInKolkata();
    const month = today.month > 2 ? today.month - 2 : today.month + 10;
    const birthYear = today.month > 2 ? today.year - age : today.year - age - 1;
    await db.insert(users).values({
      id,
      role: "student",
      displayName: `Catalog ${tag}`,
      username: `cf_${stamp}_${tag}`,
      pinHash: "hash",
      status: "active",
      birthYear,
      birthMonth: month,
    });
    await db.insert(studentState).values({ studentId: id, stateVersion: 0 });
    for (const scope of ["core_learning", "ai_free_text"] as const) {
      await db.insert(consentRecords).values({
        id: `con_cf_${stamp}_${tag}_${scope}`,
        studentId: id,
        scope,
        method: "self_online",
        evidenceRef: "CATALOG-TEST",
        recordedBy: id,
        grantedAt: new Date(),
      });
    }
    return id;
  }

  const create = (studentId: string, provider: CountingProvider, body: object) =>
    createWorldForStudent(studentId, body as never, db, { provider, env });

  beforeAll(async () => {
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
    // A built catalog topic (mock content), loaded the way ops:migrate loads a file.
    const fallback = resolveFallbackExploreCategory(null);
    const result = await runAuthorTopic({
      canonicalTitle: TITLE,
      gradeBand: 7,
      locale: "en-IN",
      fallbackCategoryId: fallback.id,
      fallbackIcon: fallback.icon,
      runner: new MockProvider(),
    });
    const topic = {
      slug: SLUG,
      level: "7" as const,
      subject: "school-maths",
      title: TITLE,
      aliases: ["zorbic adding"],
      syllabusRef: "test",
      priority: 1 as const,
      status: "draft" as const,
    };
    const file = makeCatalogTopicFile({
      topic,
      result,
      provider: "mock",
      models: { writer: "mock", checker: "mock" },
      promptVersions: {},
      builtAt: new Date(),
      costInr: 0,
    });
    expect(await loadCatalogTopicFile(db, file)).toBe("loaded");
    await db
      .update(catalogTopics)
      .set({ aliases: ["zorbic adding"] })
      .where(eq(catalogTopics.slug, SLUG));
    contentHash = file.contentHash;
  });

  afterAll(async () => {
    if (sessionIds.length > 0) {
      await db.delete(authSessions).where(inArray(authSessions.id, sessionIds));
    }
    await db
      .delete(contentReviews)
      .where(and(eq(contentReviews.kind, "catalog_topic"), eq(contentReviews.contentId, SLUG)));
    if (students.length > 0) {
      await db.delete(worlds).where(inArray(worlds.studentId, students));
      await db.delete(events).where(inArray(events.studentId, students));
    }
    if (generatedCourses.length > 0) {
      await db.delete(jobs).where(
        inArray(
          jobs.dedupeKey,
          generatedCourses.map((c) => `author:${c}`),
        ),
      );
    }
    await deleteCatalogRows(db, [SLUG], [COURSE, ...generatedCourses]);
    // Rows this file's calls wrote (test files run one at a time).
    await db.delete(topicChecks).where(gte(topicChecks.createdAt, startedAt));
    await db.delete(llmCalls).where(gte(llmCalls.createdAt, startedAt));
    await db.delete(typedTopicOutcomes).where(gte(typedTopicOutcomes.createdAt, startedAt));
    if (students.length > 0) await db.delete(users).where(inArray(users.id, students));
  });

  it("normalises before matching: an exact name at the named class is exact; a typo is close", async () => {
    const match = (text: string, learnerLevel: number | null = null) =>
      matchTypedTopic(db, { text, learnerLevel, tier: "under_18", reviewedOnly: false });
    for (const text of [
      "class 7 zorbic quillion sums",
      "Zorbic Quillion Sums (Class 7)",
      "I want to learn zorbic quillion sums",
      "7th std maths zorbic adding",
    ]) {
      const [m] = await match(text);
      expect(m, text).toMatchObject({ courseId: COURSE, source: "catalog", exact: true });
    }
    // A typo or a plural is close, not exact.
    const [typo] = await match("zorbic quilion sum");
    expect(typo).toMatchObject({ courseId: COURSE, exact: false });
    expect(typo!.score).toBeGreaterThanOrEqual(0.6);
    // Another class named: still offered, never exact.
    const [other] = await match("class 9 zorbic quillion sums");
    expect(other).toMatchObject({ courseId: COURSE, exact: false });
    // Unrelated text: nothing.
    expect(await match("volcanoes of venus")).toEqual([]);
  });

  it("a close typed match is offered and opens the catalog world with zero model calls", async () => {
    const student = await learner(15, "close");
    const offers = await catalogOffersFor(db, student, "zorbic quilion sum");
    expect(offers[0]).toMatchObject({ courseId: COURSE, source: "catalog", exact: false });
    const provider = new CountingProvider();
    const res = await create(student, provider, { courseId: COURSE, origin: "typed" });
    expect(res.gated).toBe(false);
    if (!res.gated) expect(res.world.courseId).toBe(COURSE);
    expect(provider.purposes).toEqual([]);
    const outcomes = await db
      .select({ outcome: typedTopicOutcomes.outcome })
      .from(typedTopicOutcomes)
      .where(gte(typedTopicOutcomes.createdAt, startedAt));
    expect(outcomes.map((o) => o.outcome)).toContain("catalog");
  });

  it("an exact typed catalog match skips the topic gate: zero model calls", async () => {
    const student = await learner(15, "exact");
    const provider = new CountingProvider();
    const res = await create(student, provider, {
      topicText: "Class 7 Zorbic Quillion Sums",
      origin: "typed",
    });
    expect(res.gated).toBe(false);
    if (!res.gated) expect(res.world.courseId).toBe(COURSE);
    expect(provider.purposes).toEqual([]);
  });

  it("with no match (or after 'something else') it gates and generates as today", async () => {
    const student = await learner(15, "gen");
    const provider = new CountingProvider();
    expect(await catalogOffersFor(db, student, "Volcanoes of Venus")).toEqual([]);
    const res = await create(student, provider, {
      topicText: "Volcanoes of Venus",
      origin: "typed",
    });
    expect(provider.purposes[0]).toBe("topic_gate");
    expect(res.gated).toBe(false);
    if (!res.gated) {
      generatedCourses.push(res.world.courseId);
      venusCourse = res.world.courseId;
      expect(res.world.courseId).toMatch(/^GEN-/);
      await whenCourseGenerationSettled(res.world.courseId);
      const [topic] = await db
        .select({ createdFrom: courseTopics.createdFrom })
        .from(courseTopics)
        .where(eq(courseTopics.courseId, res.world.courseId));
      expect(topic?.createdFrom).toBe("student");
    }

    // skipCatalog: the exact catalog name goes through the gate too.
    const other = await learner(15, "skip");
    const skipProvider = new CountingProvider();
    const skipped = await create(other, skipProvider, {
      topicText: "class 7 zorbic quillion sums",
      origin: "typed",
      skipCatalog: true,
    });
    expect(skipProvider.purposes[0]).toBe("topic_gate");
    if (!skipped.gated) {
      if (skipped.world.courseId !== COURSE) generatedCourses.push(skipped.world.courseId);
      await whenCourseGenerationSettled(skipped.world.courseId);
    }
  });

  it("GET /api/v1/catalog/match: 401 anonymous, 403 teacher and staff, learners only", async () => {
    const cookieFor = async (userId: string) => {
      const { token } = await createAuthSession(userId, "personal", db);
      sessionIds.push(createHash("sha256").update(token).digest("hex"));
      return `gaps_session=${token}`;
    };
    const call = (cookie?: string) =>
      matchGet(
        new Request(
          "http://localhost/api/v1/catalog/match?q=class%207%20zorbic%20quillion%20sums",
          {
            headers: cookie ? { cookie } : {},
          },
        ),
      );
    expect((await call()).status).toBe(401);
    expect((await call(await cookieFor(SEED_TEACHER_ID))).status).toBe(403);
    expect((await call(await cookieFor(STAFF_ID))).status).toBe(403);
    // A 15-year-old: the seeded learner has no birth date, so is catalog-only since Session 16 (A1).
    const res = await call(await cookieFor(await learner(15, "route")));
    expect(res.status).toBe(200);
    const body = CatalogMatchResponseSchema.parse(await res.json());
    expect(body.matches[0]).toMatchObject({ courseId: COURSE, exact: true });
  });

  it("catalog topics are never re-gated (syllabus titles, no model call)", async () => {
    expect(await pendingTopics(db, 10, [COURSE])).toEqual([]);
  });

  it("learners' topics are reused for matching but never listed in browse", async () => {
    const [learnerTopic] = await db
      .select({ courseId: courseTopics.courseId })
      .from(courseTopics)
      .innerJoin(courses, eq(courses.id, courseTopics.courseId))
      .where(and(eq(courseTopics.courseId, venusCourse), eq(courses.status, "ready")));
    expect(learnerTopic, "the generated topic is ready (mock authoring)").toBeDefined();
    const student = await learner(15, "reuse");
    const offers = await catalogOffersFor(db, student, "volcanoes of venus");
    expect(offers.map((o) => [o.courseId, o.source])).toContainEqual([
      learnerTopic!.courseId,
      "learner",
    ]);
    const browse = (await getCatalogCourses({ viewerTier: "under_18" }, db)).courses.map(
      (c) => c.id,
    );
    expect(browse).not.toContain(learnerTopic!.courseId);
    expect(browse).toContain(COURSE);
  });

  it("under 13: never generates and never shows an unreviewed catalog topic", async () => {
    const child = await learner(10, "child");
    const provider = new CountingProvider();
    // Unreviewed: not offered, not searched, not browsed, not opened.
    expect(await catalogOffersFor(db, child, "class 7 zorbic quillion sums")).toEqual([]);
    expect(
      await searchCatalog(db, { query: "zorbic quillion", tier: "under_18", reviewedOnly: true }),
    ).toEqual([]);
    expect(
      (await getCatalogCourses({ viewerTier: "under_18", reviewedOnly: true }, db)).courses.map(
        (c) => c.id,
      ),
    ).not.toContain(COURSE);
    await expect(create(child, provider, { courseId: COURSE, origin: "typed" })).rejects.toThrow(
      /not found/i,
    );
    // A typed topic, exact or not, never generates: the gate refuses before any model call.
    for (const topicText of ["class 7 zorbic quillion sums", "Volcanoes of Venus"]) {
      await expect(create(child, provider, { topicText, origin: "typed" })).rejects.toMatchObject({
        statusCode: 403,
      });
    }
    expect(provider.purposes).toEqual([]);
    const childWorlds = await db.select().from(worlds).where(eq(worlds.studentId, child));
    expect(childWorlds).toEqual([]);

    // Staff review it for under-13 use (this content hash): now offered and opened, no model call.
    await db.insert(contentReviews).values({
      kind: "catalog_topic",
      contentId: SLUG,
      contentHash,
      status: "approved",
      reviewedBy: STAFF_ID,
      reviewedAt: new Date(),
    });
    expect((await catalogOffersFor(db, child, "class 7 zorbic quillion sums"))[0]).toMatchObject({
      courseId: COURSE,
      exact: true,
    });
    expect(
      (
        await searchCatalog(db, { query: "zorbic quillion", tier: "under_18", reviewedOnly: true })
      ).map((h) => h.courseId),
    ).toContain(COURSE);
    const res = await create(child, provider, {
      topicText: "class 7 zorbic quillion sums",
      origin: "typed",
    });
    if (!res.gated) expect(res.world.courseId).toBe(COURSE);
    expect(provider.purposes).toEqual([]);

    // A review holds for its hash only: new content (a new hash) is unreviewed again.
    await db
      .update(catalogTopics)
      .set({ contentHash: "0".repeat(64) })
      .where(eq(catalogTopics.slug, SLUG));
    expect(await catalogOffersFor(db, child, "class 7 zorbic quillion sums")).toEqual([]);
    await db.update(catalogTopics).set({ contentHash }).where(eq(catalogTopics.slug, SLUG));
  });
});
