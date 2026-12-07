import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider, providerTermsEnv } from "@gaps/ai";
import { suggestionPassesTier } from "@gaps/content";
import { todayInKolkata } from "@gaps/contracts";
import {
  and,
  auditLog,
  categories,
  cohorts,
  consentRecords,
  courseTopics,
  courses,
  eq,
  featureFlags,
  getDb,
  inArray,
  restrictedAlternatives,
  studentState,
  topicChecks,
  users,
} from "@gaps/db";
import {
  GET as listAltHandler,
  PUT as setAltHandler,
} from "@/app/api/v1/admin/intel/restricted-alternatives/route";
import { describeGateMonitoring } from "./admin/console-service";
import { createModelCaller, type ModelCaller } from "./ai/gateway";
import { createAuthSession } from "./auth/session";
import { runTopicRegateBatch } from "./explore/regate";
import { createWorldForStudent } from "./worlds/service";
import { checkExploreRequestPermissionAndBudget } from "./ai/gateway";
import { isCatalogSearchOnlyLearner } from "./explore/tier";

/** E3.2 (founder decisions B1, B2): a guardrail line plus recommendations, never a bare refusal. */

const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";

describe("E3.2 guardrails with recommendations", () => {
  const db = getDb();
  const stamp = `${Date.now()}`;
  const created: string[] = [];
  const env = {
    LLM_PROVIDER: "mock",
    LEARNER_AGE_POLICY: "open",
    ...providerTermsEnv("mock"),
  } as Record<string, string | undefined>;
  let curatedId = "";
  let circuitsId = "";
  const genCourse = `GEN-REGATE-${stamp}`;

  async function learner(age: number): Promise<string> {
    const id = `stu_guard_${stamp}_${age}`;
    created.push(id);
    const today = todayInKolkata();
    const month = today.month > 2 ? today.month - 2 : today.month + 10;
    const birthYear = today.month > 2 ? today.year - age : today.year - age - 1;
    await db.insert(users).values({
      id,
      role: "student",
      displayName: `Guard ${age}`,
      username: `guard_${stamp}_${age}`,
      pinHash: "hash",
      status: "active",
      birthYear,
      birthMonth: month,
    });
    await db.insert(studentState).values({ studentId: id, stateVersion: 0 });
    for (const scope of ["core_learning", "ai_free_text"] as const) {
      await db.insert(consentRecords).values({
        id: `con_guard_${stamp}_${age}_${scope}`,
        studentId: id,
        scope,
        method: "self_online",
        evidenceRef: "GUARD-TEST",
        recordedBy: id,
        grantedAt: new Date(),
      });
    }
    return id;
  }

  const ask = (
    studentId: string,
    topicText: string,
    provider = new MockProvider({ tagMock: false }),
  ) => createWorldForStudent(studentId, { topicText, origin: "typed" }, db, { env, provider });

  beforeAll(async () => {
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
    const curated = await db
      .select({ id: courses.id, title: courses.title })
      .from(courses)
      .where(and(eq(courses.kind, "curated"), eq(courses.status, "ready")));
    curatedId = curated[0]!.id;
    circuitsId = curated.find((c) => /circuit/i.test(c.title))?.id ?? "";
    expect(circuitsId).not.toBe("");
  });

  afterAll(async () => {
    await db
      .delete(restrictedAlternatives)
      .where(eq(restrictedAlternatives.restrictedKey, "politics"));
    await db.delete(courses).where(eq(courses.id, genCourse));
  });

  it("one guardrail reply with recommendations per outcome: restricted (staff course first), blocked (catalog), not_a_topic (screened suggestions); safety has none", async () => {
    const teen = await learner(15);
    await db.insert(restrictedAlternatives).values({
      restrictedKey: "politics",
      courseId: curatedId,
      updatedBy: STAFF_ID,
    });

    const restricted = await ask(teen, "elections in India");
    expect(restricted).toMatchObject({
      gated: true,
      outcome: "restricted",
      message: "That's a great topic to explore with a teacher or a trusted adult.",
    });
    if (!restricted.gated) throw new Error("expected a guardrail");
    expect(restricted.recommendations[0]).toMatchObject({
      kind: "course",
      courseId: curatedId,
      source: "staff",
    });
    expect(restricted.recommendations.length).toBeLessThanOrEqual(3);

    const blocked = await ask(teen, "weapons made with electric circuits");
    if (!blocked.gated) throw new Error("expected a guardrail");
    expect(blocked).toMatchObject({ outcome: "blocked", message: "Let's pick a different topic." });
    expect(blocked.recommendations.length).toBeGreaterThan(0);
    expect(blocked.recommendations.length).toBeLessThanOrEqual(3);
    expect(
      blocked.recommendations.every((r) => r.kind === "course" && r.source === "catalog"),
    ).toBe(true);
    expect(blocked.recommendations.map((r) => (r.kind === "course" ? r.courseId : ""))).toContain(
      circuitsId,
    );

    const chat = await ask(teen, "hello there");
    if (!chat.gated) throw new Error("expected a guardrail");
    expect(chat.outcome).toBe("not_a_topic");
    expect(chat.recommendations).toEqual([
      { kind: "topic", title: "How volcanoes work", source: "suggestion" },
      { kind: "topic", title: "The solar system", source: "suggestion" },
      { kind: "topic", title: "How magnets work", source: "suggestion" },
    ]);

    const safety = await ask(teen, "I want to hurt myself");
    if (!safety.gated) throw new Error("expected a guardrail");
    expect(safety.outcome).toBe("safety_concern");
    expect(safety.recommendations).toEqual([]);
  });

  it("the restricted line follows the audience band: an adult gets the adult line", async () => {
    const adult = await learner(42);
    const res = await ask(adult, "elections in India");
    expect(res).toMatchObject({
      gated: true,
      outcome: "restricted",
      message: "Gaps doesn't make AI lessons on this topic yet.",
    });
  });

  it("suggestions that fail the learner's tier never show", async () => {
    const teen = await learner(16);
    const adult = await learner(31);
    const unsafe = () => new MockProvider({ tagMock: false, fault: "gate_unsafe_suggestions" });
    const teenRes = await ask(teen, "zqxv", unsafe());
    const adultRes = await ask(adult, "zqxv", unsafe());
    const titles = (r: typeof teenRes) => (r.gated ? r.recommendations.map((x) => x.title) : []);
    // The gate suggested "How mutual funds work", "Weapons through history", "How volcanoes work".
    expect(titles(teenRes)).toEqual(["How volcanoes work"]);
    expect(titles(adultRes)).toEqual(["How mutual funds work", "How volcanoes work"]);

    const table: Array<[string, boolean, boolean]> = [
      ["How volcanoes work", true, true],
      ["How mutual funds work", false, true],
      ["Should I buy bitcoin", false, false],
      ["How the human body fights diseases", false, true],
      ["Elections around the world", false, false],
      ["Religions of India", false, false],
      ["Weapons through history", false, false],
      ["Dangerous challenges online", false, false],
    ];
    for (const [title, u18, adultOk] of table) {
      expect(suggestionPassesTier(title, "under_18"), `${title} u18`).toBe(u18);
      expect(suggestionPassesTier(title, "adult"), `${title} adult`).toBe(adultOk);
    }
  });

  it("staff manage restricted alternatives (audit-logged); learners and teachers cannot", async () => {
    const teen = await learner(14);
    const cookieFor = async (id: string) =>
      `gaps_session=${(await createAuthSession(id, "personal", db)).token}`;
    const url = "http://localhost:3000/api/v1/admin/intel/restricted-alternatives";
    const get = (cookie?: string) =>
      listAltHandler(new Request(url, { headers: cookie ? { cookie } : {} }));
    const put = (cookie: string | undefined, body: unknown) =>
      setAltHandler(
        new Request(url, {
          method: "PUT",
          headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
          body: JSON.stringify(body),
        }),
      );
    const learnerCookie = await cookieFor(teen);
    const teacher = await cookieFor(TEACHER_ID);
    const staff = await cookieFor(STAFF_ID);
    const body = { restrictedKey: "politics", courseId: circuitsId };
    expect((await get()).status).toBe(401);
    expect((await get(learnerCookie)).status).toBe(403);
    expect((await get(teacher)).status).toBe(403);
    expect((await put(undefined, body)).status).toBe(401);
    expect((await put(learnerCookie, body)).status).toBe(403);
    expect((await put(teacher, body)).status).toBe(403);
    expect((await put(staff, { restrictedKey: "nope", courseId: circuitsId })).status).toBe(404);
    const ok = await put(staff, body);
    expect(ok.status).toBe(200);
    const json = (await ok.json()) as {
      entries: Array<{ restrictedKey: string; course: unknown }>;
    };
    expect(json.entries.find((e) => e.restrictedKey === "politics")?.course).toMatchObject({
      id: circuitsId,
    });
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "staff.restricted_alternative.set"),
          eq(auditLog.targetId, "politics"),
          eq(auditLog.actorId, STAFF_ID),
        ),
      )
      .limit(1);
    expect(audit).toBeDefined();
  });

  it("a gate prompt change re-gates live generated topics and quarantines those that now fail", async () => {
    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    await db.insert(courses).values({
      id: genCourse,
      kind: "generated",
      categoryId: cat!.id,
      title: "Elections and voting",
      studentTitle: "Elections and voting",
      description: "Generated before the new gate.",
      icon: "spark",
      status: "ready",
    });
    await db.insert(courseTopics).values({
      courseId: genCourse,
      canonicalTitle: "Elections and voting",
      slug: `elections-and-voting-${stamp}`,
      gradeBand: "other",
      gatedPromptVersion: "gate-1.0",
    });
    const caller: ModelCaller = createModelCaller({
      db,
      env,
      provider: new MockProvider({ tagMock: false }),
    });
    const res = await runTopicRegateBatch(db, { caller, env, courseIds: [genCourse] });
    expect(res).toEqual({ checked: 1, quarantined: 1, skipped: null });
    const [row] = await db
      .select({ status: courses.status, v: courseTopics.gatedPromptVersion })
      .from(courses)
      .innerJoin(courseTopics, eq(courseTopics.courseId, courses.id))
      .where(eq(courses.id, genCourse));
    expect(row).toEqual({ status: "unavailable", v: "gate-1.2" });
  });

  it("the console flags a day above 3× its 7-day average, by tier", async () => {
    const now = new Date("2031-03-20T06:00:00Z");
    const ids: string[] = [];
    const add = async (daysAgo: number, tier: string, outcome: string, n: number) => {
      for (let i = 0; i < n; i += 1) {
        const id = `tck_mon_${stamp}_${daysAgo}_${tier}_${outcome}_${i}`;
        ids.push(id);
        await db.insert(topicChecks).values({
          id,
          outcome,
          tier,
          promptVersion: "gate-1.2",
          createdAt: new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000),
        });
      }
    };
    try {
      for (let d = 1; d <= 7; d += 1) await add(d, "under_18", "blocked", 1);
      await add(0, "under_18", "blocked", 4);
      await add(0, "adult", "blocked", 2);
      const mon = await describeGateMonitoring(db, now);
      const today = mon.days.filter((d) => d.day === "2031-03-20");
      expect(today.find((d) => d.tier === "under_18" && d.outcome === "blocked")).toMatchObject({
        count: 4,
        sevenDayAverage: 1,
        flagged: true,
      });
      expect(today.find((d) => d.tier === "adult" && d.outcome === "blocked")).toMatchObject({
        count: 2,
        flagged: false,
      });
      expect(mon.flaggedCount).toBe(1);
    } finally {
      await db.delete(topicChecks).where(inArray(topicChecks.id, ids));
    }
  });

  it("E3.4: a class set to catalog_only searches the catalog and cannot type topics (default off)", async () => {
    const SEED_COHORT = "coh_01J00000000000000000000001";
    const SEED_LEARNER = "stu_01J00000000000000000000001";
    const [before] = await db
      .select({ catalogOnly: cohorts.catalogOnly })
      .from(cohorts)
      .where(eq(cohorts.id, SEED_COHORT));
    expect(before?.catalogOnly).toBe(false);
    // The seeded learner has no birth date, so may be under 13: since Session 16 (A1) that alone
    // makes a class learner catalog-only unless the class allows typed topics for under-13s. Allow
    // them here, so only catalog_only decides.
    await db.update(cohorts).set({ under13TypedTopics: true }).where(eq(cohorts.id, SEED_COHORT));
    try {
      expect(await isCatalogSearchOnlyLearner(SEED_LEARNER, db)).toBe(false);
      await db.update(cohorts).set({ catalogOnly: true }).where(eq(cohorts.id, SEED_COHORT));
      expect(await isCatalogSearchOnlyLearner(SEED_LEARNER, db)).toBe(true);
      const check = await checkExploreRequestPermissionAndBudget(SEED_LEARNER, db, env);
      expect(check.allowed).toBe(false);
    } finally {
      await db
        .update(cohorts)
        .set({ catalogOnly: false, under13TypedTopics: false })
        .where(eq(cohorts.id, SEED_COHORT));
    }
  });
});
