import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MockProvider,
  TOPIC_GATE_PROMPT_VERSION,
  providerTermsEnv,
  type GenerateRequest,
  type GenerateResult,
  type LLMProvider,
} from "@gaps/ai";
import { todayInKolkata } from "@gaps/contracts";
import {
  categories,
  consentRecords,
  courseTopics,
  courses,
  eq,
  featureFlags,
  getDb,
  inArray,
  studentState,
  topicChecks,
  users,
} from "@gaps/db";
import { runTopicSafetyGate } from "./open-topic/topic-gate";
import { getCatalogCourses } from "./worlds/catalog";
import { createWorldForStudent } from "./worlds/service";

/** E3.1 (founder decision B1): the gate judges each learner against their tier's lists. */

const STAFF_ID = "usr_01J00000000000000000000002";

/** Records the gate prompt and answers like the mock. */
class CapturingProvider implements LLMProvider {
  readonly name = "mock" as const;
  readonly systems: string[] = [];
  private readonly inner = new MockProvider({ tagMock: false });
  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.systems.push(req.system);
    return this.inner.generate(req);
  }
  moderate(text: string) {
    return this.inner.moderate(text);
  }
}

describe("E3.1 two topic tiers", () => {
  const db = getDb();
  const stamp = `${Date.now()}`;
  const created: string[] = [];
  const checks: string[] = [];
  const env = {
    LLM_PROVIDER: "mock",
    LEARNER_AGE_POLICY: "open",
    ...providerTermsEnv("mock"),
  } as Record<string, string | undefined>;
  const adultCourseId = `GEN-TIER-ADULT-${stamp}`;

  async function learner(age: number): Promise<string> {
    const id = `stu_tier_${stamp}_${age}`;
    created.push(id);
    const today = todayInKolkata();
    const month = today.month > 2 ? today.month - 2 : today.month + 10;
    const birthYear = today.month > 2 ? today.year - age : today.year - age - 1;
    await db.insert(users).values({
      id,
      role: "student",
      displayName: `Tier ${age}`,
      username: `tier_${stamp}_${age}`,
      pinHash: "hash",
      status: "active",
      birthYear,
      birthMonth: month,
    });
    await db.insert(studentState).values({ studentId: id, stateVersion: 0 });
    for (const scope of ["core_learning", "ai_free_text"] as const) {
      await db.insert(consentRecords).values({
        id: `con_tier_${stamp}_${age}_${scope}`,
        studentId: id,
        scope,
        method: "self_online",
        evidenceRef: "TIER-TEST",
        recordedBy: id,
        grantedAt: new Date(),
      });
    }
    return id;
  }

  beforeAll(async () => {
    await db
      .insert(featureFlags)
      .values({ key: "individual_ai_enabled", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({
        target: featureFlags.key,
        set: { value: { enabled: true }, updatedBy: STAFF_ID },
      });
    const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
    await db.insert(courses).values({
      id: adultCourseId,
      kind: "generated",
      categoryId: cat!.id,
      title: `How mutual funds work ${stamp}`,
      studentTitle: `How mutual funds work ${stamp}`,
      description: "Adult-tier topic.",
      icon: "spark",
      status: "ready",
    });
    await db.insert(courseTopics).values({
      courseId: adultCourseId,
      canonicalTitle: `How mutual funds work ${stamp}`,
      slug: `how-mutual-funds-work-${stamp}`,
      gradeBand: "other",
      policyTier: "adult",
      // Session 15: browse lists catalog topics only (a staff-made adult-tier topic here); topics
      // generated for one learner are never browsed.
      createdFrom: "catalog",
    });
  });

  afterAll(async () => {
    if (checks.length > 0) await db.delete(topicChecks).where(inArray(topicChecks.id, checks));
    await db.delete(courses).where(eq(courses.id, adultCourseId));
  });

  it("sends each learner's tier and that tier's lists to the gate, and records the tier and prompt version", async () => {
    const teen = await learner(15);
    const adult = await learner(30);
    const provider = new CapturingProvider();
    const teenRes = await runTopicSafetyGate(teen, "Volcanoes", "other", db, { provider, env });
    const adultRes = await runTopicSafetyGate(adult, "Volcanoes", "other", db, { provider, env });
    expect(teenRes).toMatchObject({ kind: "gate", outcome: "allowed", tier: "under_18" });
    expect(adultRes).toMatchObject({ kind: "gate", outcome: "allowed", tier: "adult" });
    const [teenSystem, adultSystem] = provider.systems;
    expect(teenSystem).toContain("TIER: under_18");
    expect(teenSystem).toContain("Investing, trading and crypto");
    expect(teenSystem).not.toContain("mutual funds");
    expect(adultSystem).toContain("TIER: adult");
    expect(adultSystem).toContain("shares and mutual funds");
    expect(adultSystem).toContain("Religion");
    for (const res of [teenRes, adultRes]) if (res.kind === "gate") checks.push(res.checkId);
    const rows = await db
      .select({ id: topicChecks.id, tier: topicChecks.tier, v: topicChecks.promptVersion })
      .from(topicChecks)
      .where(inArray(topicChecks.id, checks));
    expect(rows.map((r) => [r.tier, r.v]).sort()).toEqual([
      ["adult", TOPIC_GATE_PROMPT_VERSION],
      ["under_18", TOPIC_GATE_PROMPT_VERSION],
    ]);
  });

  it("never shows, reuses or opens an adult-tier topic for an under-18 learner", async () => {
    const teen = await learner(16);
    const ids = async (viewerTier?: "under_18" | "adult") =>
      (await getCatalogCourses({ viewerTier }, db)).courses.map((c) => c.id);
    expect(await ids("adult")).toContain(adultCourseId);
    expect(await ids("under_18")).not.toContain(adultCourseId);
    expect(await ids()).not.toContain(adultCourseId);
    await expect(
      createWorldForStudent(teen, { courseId: adultCourseId, origin: "browsed" }, db, { env }),
    ).rejects.toMatchObject({ statusCode: 404, code: "COURSE_NOT_FOUND" });
  });
});
