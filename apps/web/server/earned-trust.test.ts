import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MockProvider, type AuthorTrustFixtureName } from "@gaps/ai";
import { TRUST_RULE_VERSION, type TrustStatus } from "@gaps/intelligence";
import {
  and,
  asc,
  attempts,
  categories,
  chapters,
  closeSqlClients,
  comebackCards,
  conceptBeliefs,
  conceptEdges,
  concepts,
  consentRecords,
  contentPacks,
  courses,
  createOrUnarchiveWorld,
  decisionTraces,
  disputes,
  eq,
  events,
  featureFlags,
  flags,
  getDb,
  getItemInstance,
  inArray,
  itemInstances,
  jobs,
  learningSessions,
  packItems,
  packItemTrustEvents,
  practiceStatus,
  quests,
  reviewSchedule,
  seedDatabase,
  sparksLedger,
  studentState,
  syncContent,
  users,
  worlds,
} from "@gaps/db";
import { POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { createAuthSession } from "./auth/session";
import { authorCourseTopic } from "./intel/author";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { changePackItemTrust } from "./intel/trust-store";
import {
  advanceLearningSessionStep,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import { getWorldDetail, whenCourseGenerationSettled } from "./worlds/service";

/**
 * Earned trust for AI-made items (INTELLIGENCE §A20.14, task E1), against real PostgreSQL with
 * the mock provider only.
 */

const STAFF_ID = "usr_01J00000000000000000000002";
const tag = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function makeReq(path: string, options: { method?: string; cookie?: string; body?: unknown }) {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function rightAnswer(answerKey: Record<string, unknown>): string {
  if (answerKey.kind === "choice") return String(answerKey.key);
  if (answerKey.kind === "quantity") {
    return JSON.stringify({
      value: String(answerKey.value),
      unit: ((answerKey.acceptedUnits as string[]) ?? [""])[0] ?? "",
    });
  }
  if (answerKey.kind === "cloze") {
    return JSON.stringify((answerKey.blanks as string[][]).map((b) => b[0]!));
  }
  return JSON.stringify(answerKey.key);
}

/** Source files (non-test TypeScript) under `dir`, skipping build output and dependencies. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "dist" || name === "e2e") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

describe("E1: earned trust for AI-made items (§A20.14)", () => {
  const db = getDb();
  const createdUserIds: string[] = [];
  const createdCourseIds: string[] = [];
  let origEnv: NodeJS.ProcessEnv;
  let origIndividualFlag: unknown;
  let origKillFlag: unknown;

  beforeAll(async () => {
    origEnv = { ...process.env };
    await syncContent(db);
    await seedDatabase(db);
    const rows = await db
      .select()
      .from(featureFlags)
      .where(inArray(featureFlags.key, ["individual_ai_enabled", "llm_kill_switch"]));
    origIndividualFlag = rows.find((f) => f.key === "individual_ai_enabled")?.value;
    origKillFlag = rows.find((f) => f.key === "llm_kill_switch")?.value;
  });

  beforeEach(() => {
    process.env = { ...origEnv };
  });

  afterAll(async () => {
    process.env = { ...origEnv };
    for (const [key, value] of [
      ["individual_ai_enabled", origIndividualFlag],
      ["llm_kill_switch", origKillFlag],
    ] as const) {
      if (value !== undefined) {
        await db.update(featureFlags).set({ value }).where(eq(featureFlags.key, key));
      }
    }

    if (createdUserIds.length > 0) {
      const sessionRows = await db
        .select({ id: learningSessions.id })
        .from(learningSessions)
        .where(inArray(learningSessions.studentId, createdUserIds));
      const sessionIds = sessionRows.map((s) => s.id);
      if (sessionIds.length > 0) {
        await db.delete(decisionTraces).where(inArray(decisionTraces.sessionId, sessionIds));
      }
      await db.delete(flags).where(inArray(flags.studentId, createdUserIds));
      await db.delete(disputes).where(inArray(disputes.studentId, createdUserIds));
      await db.delete(comebackCards).where(inArray(comebackCards.studentId, createdUserIds));
      await db.delete(quests).where(inArray(quests.studentId, createdUserIds));
      await db.delete(reviewSchedule).where(inArray(reviewSchedule.studentId, createdUserIds));
      await db.delete(attempts).where(inArray(attempts.studentId, createdUserIds));
      await db.delete(events).where(inArray(events.studentId, createdUserIds));
      await db.delete(practiceStatus).where(inArray(practiceStatus.studentId, createdUserIds));
      await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.studentId, createdUserIds));
      await db.delete(sparksLedger).where(inArray(sparksLedger.studentId, createdUserIds));
      await db.delete(learningSessions).where(inArray(learningSessions.studentId, createdUserIds));
      await db.delete(worlds).where(inArray(worlds.studentId, createdUserIds));
      await db.delete(consentRecords).where(inArray(consentRecords.studentId, createdUserIds));
      await db.delete(studentState).where(inArray(studentState.studentId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    if (createdCourseIds.length > 0) {
      await db.delete(jobs).where(
        inArray(
          jobs.dedupeKey,
          createdCourseIds.map((cid) => `author:${cid}`),
        ),
      );
      const chRows = await db
        .select({ id: chapters.id })
        .from(chapters)
        .where(inArray(chapters.courseId, createdCourseIds));
      const chIds = chRows.map((c) => c.id);
      if (chIds.length > 0) {
        const cRows = await db
          .select({ id: concepts.id })
          .from(concepts)
          .where(inArray(concepts.chapterId, chIds));
        const cIds = cRows.map((c) => c.id);
        if (cIds.length > 0) {
          await db.delete(attempts).where(inArray(attempts.conceptId, cIds));
          await db.delete(itemInstances).where(inArray(itemInstances.conceptId, cIds));
          await db.delete(practiceStatus).where(inArray(practiceStatus.conceptId, cIds));
          await db.delete(conceptBeliefs).where(inArray(conceptBeliefs.conceptId, cIds));
          await db.delete(conceptEdges).where(inArray(conceptEdges.conceptId, cIds));
        }
        await db.delete(concepts).where(inArray(concepts.chapterId, chIds));
        await db.delete(chapters).where(inArray(chapters.courseId, createdCourseIds));
      }
      await db.delete(courses).where(inArray(courses.id, createdCourseIds));
    }

    await seedDatabase(db);
    await closeSqlClients();
  });

  async function enableMockAi() {
    process.env.LLM_PROVIDER = "mock";
    process.env.AI_ZDR_CONFIRMED = "true";
    for (const [key, enabled] of [
      ["individual_ai_enabled", true],
      ["llm_kill_switch", false],
    ] as const) {
      await db
        .insert(featureFlags)
        .values({ key, value: { enabled }, updatedBy: STAFF_ID })
        .onConflictDoUpdate({
          target: featureFlags.key,
          set: { value: { enabled }, updatedBy: STAFF_ID },
        });
    }
  }

  async function createLearner() {
    const idTag = tag();
    const studentId = `stu_e1_${idTag}`;
    createdUserIds.push(studentId);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: null,
      cohortId: null,
      displayName: `Learner ${idTag}`,
      email: `e1_${idTag}@example.test`,
      username: null,
      passwordHash: "unused",
      pinHash: null,
      status: "active",
      avatar: { color: "teal", icon: "star" },
      settings: {},
    });
    await db.insert(studentState).values({
      studentId,
      stateVersion: 1,
      learnerLevel: "7",
      onboardedAt: new Date(),
      sparksTotal: 0,
    });
    for (const scope of ["core_learning", "ai_free_text"] as const) {
      await db.insert(consentRecords).values({
        id: `con_e1_${scope}_${idTag}`,
        studentId,
        scope,
        method: "self_online",
        evidenceRef: "E1-TEST",
        recordedBy: studentId,
        grantedAt: new Date(),
      });
    }
    const auth = await createAuthSession(studentId, "personal", db);
    return { studentId, cookie: `gaps_session=${auth.token}` };
  }

  /** A learner with a freshly authored (mock) world; returns its first concept and pack items. */
  async function learnerWithGeneratedConcept(topic: string) {
    await enableMockAi();
    const learner = await createLearner();
    const res = await createWorldHandler(
      makeReq("/api/v1/worlds", {
        method: "POST",
        cookie: learner.cookie,
        body: { topicText: `${topic} ${tag()}`, origin: "typed" },
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { world: { id: string; courseId: string } };
    createdCourseIds.push(body.world.courseId);
    await whenCourseGenerationSettled(body.world.courseId);
    const detail = await getWorldDetail(learner.studentId, body.world.id, db);
    const conceptId = detail.units[0]!.concepts[0]!.id;
    const items = await db
      .select({ id: packItems.id })
      .from(packItems)
      .innerJoin(contentPacks, eq(packItems.packId, contentPacks.id))
      .where(eq(contentPacks.conceptId, conceptId));
    expect(items.length).toBeGreaterThan(0);
    return { ...learner, worldId: body.world.id, conceptId, itemIds: items.map((i) => i.id) };
  }

  /** Answers `count` items of the concept correctly in Explore; returns the stored grades. */
  async function answerItems(params: {
    studentId: string;
    worldId: string;
    conceptId: string;
    count: number;
  }): Promise<string[]> {
    const attemptIds: string[] = [];
    const ses = await startLearningSession(
      params.studentId,
      { mode: "explore", worldId: params.worldId, focusConceptId: params.conceptId, budgetS: 900 },
      db,
    );
    let screen: unknown = ses.initialStep;
    for (let guard = 0; guard < 24 && attemptIds.length < params.count; guard++) {
      const view = extractItemViewFromStep(screen);
      if (view) {
        const inst = await getItemInstance(db, view.id);
        const res = await processSessionAttempt(
          params.studentId,
          ses.session.id,
          {
            clientAttemptId: `e1_${guard}_${tag()}`,
            itemInstanceId: view.id,
            rawAnswer: rightAnswer(inst!.answer as Record<string, unknown>),
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 400,
          },
          db,
        );
        attemptIds.push(res.attemptId);
        screen = res.nextStep;
        if (res.sessionCompleted) break;
        continue;
      }
      const adv = await advanceLearningSessionStep(params.studentId, ses.session.id, db);
      screen = adv.step;
      if (adv.sessionCompleted) break;
    }
    expect(attemptIds.length).toBeGreaterThan(0);
    const rows = await db
      .select({ grade: attempts.evidenceGrade })
      .from(attempts)
      .where(inArray(attempts.id, attemptIds));
    return rows.map((r) => r.grade);
  }

  it("I21: an attempt's grade follows its item's trust status (practice E2; computed, graduated, promoted E1)", async () => {
    const s = await learnerWithGeneratedConcept("Tides");

    // Freshly authored items start in practice, with a first history row.
    const authored = await db.select().from(packItems).where(inArray(packItems.id, s.itemIds));
    for (const item of authored) {
      expect(item.trustStatus).toBe("practice");
      expect(item.trustRuleVersion).toBe(TRUST_RULE_VERSION);
    }
    const firstRows = await db
      .select()
      .from(packItemTrustEvents)
      .where(inArray(packItemTrustEvents.packItemId, s.itemIds));
    expect(new Set(firstRows.map((r) => r.packItemId))).toEqual(new Set(s.itemIds));
    for (const row of firstRows) {
      expect(row.fromStatus).toBeNull();
      expect(row.toStatus).toBe("practice");
      expect(row.reason).toBe("authored");
      expect(row.ruleVersion).toBe(TRUST_RULE_VERSION);
    }

    const practiceGrades = await answerItems({ ...s, count: 2 });
    expect(practiceGrades.every((g) => g === "E2")).toBe(true);

    // Promoted last: promotion also marks the item T1, which no other status undoes.
    const lanes: Array<[TrustStatus, "computed_lane" | "graduated" | "staff_promoted"]> = [
      ["computed", "computed_lane"],
      ["graduated", "graduated"],
      ["promoted", "staff_promoted"],
    ];
    for (const [to, reason] of lanes) {
      await db.transaction(async (tx) => {
        for (const packItemId of s.itemIds) {
          await changePackItemTrust(tx, { packItemId, to, reason, stats: { lane: to } });
        }
      });
      const grades = await answerItems({ ...s, count: 2 });
      expect(
        grades.every((g) => g === "E1"),
        `${to}: ${grades.join(",")}`,
      ).toBe(true);
    }
  });

  it("I21: every trust change is logged with its rule version and statistics, and a no-op change logs nothing", async () => {
    const s = await learnerWithGeneratedConcept("Lichens");
    const packItemId = s.itemIds[0]!;
    const stats = { n: 31, distinctLearners: 17, p: 0.61, discrimination: 0.34 };

    const first = await db.transaction((tx) =>
      changePackItemTrust(tx, { packItemId, to: "graduated", reason: "graduated", stats }),
    );
    expect(first).toEqual({ packItemId, from: "practice", to: "graduated", changed: true });
    const again = await db.transaction((tx) =>
      changePackItemTrust(tx, { packItemId, to: "graduated", reason: "graduated", stats }),
    );
    expect(again.changed).toBe(false);
    await db.transaction((tx) =>
      changePackItemTrust(tx, {
        packItemId,
        to: "quarantined",
        reason: "suspected_wrong_key",
        stats: { n: 12 },
      }),
    );

    const [item] = await db.select().from(packItems).where(eq(packItems.id, packItemId));
    expect(item!.trustStatus).toBe("quarantined");
    expect(item!.status).toBe("quarantined");
    expect(item!.trustRuleVersion).toBe(TRUST_RULE_VERSION);
    expect(item!.trustStats).toEqual({ n: 12 });
    expect(item!.trustChangedAt).toBeInstanceOf(Date);

    const history = await db
      .select()
      .from(packItemTrustEvents)
      .where(eq(packItemTrustEvents.packItemId, packItemId))
      .orderBy(asc(packItemTrustEvents.createdAt), asc(packItemTrustEvents.id));
    expect(history.map((h) => [h.fromStatus, h.toStatus, h.reason])).toEqual([
      [null, "practice", "authored"],
      ["practice", "graduated", "graduated"],
      ["graduated", "quarantined", "suspected_wrong_key"],
    ]);
    for (const h of history) expect(h.ruleVersion).toBe(TRUST_RULE_VERSION);
    expect(history[1]!.stats).toEqual(stats);
    expect(history[2]!.stats).toEqual({ n: 12 });
  });

  it("I21: only the trust store writes an item's trust status", () => {
    const repoRoot = resolve(__dirname, "../../..");
    const roots = ["apps/web/server", "apps/web/app", "packages"].map((r) => join(repoRoot, r));
    const writes = [
      /\.set\(\s*\{[\s\S]{0,600}?\btrustStatus\s*:/,
      /\btrust_status\s*=/i,
      /\binsert\(packItems\)[\s\S]{0,1200}?\btrustStatus\s*:/,
    ];
    const allowed = new Set(["apps/web/server/intel/trust-store.ts"]);
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of sourceFiles(root)) {
        const rel = relative(repoRoot, file);
        if (allowed.has(rel)) continue;
        const text = readFileSync(file, "utf8");
        if (writes.some((re) => re.test(text))) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  /** Authors a catalog course with a computed-lane mock fixture; returns its pack items. */
  async function authorWithFixture(fixture: AuthorTrustFixtureName) {
    const idTag = tag();
    // Letters only: a long digit run in an id would trip the snapshot's phone-number guard.
    const courseId = `GEN-E1-${Array.from({ length: 10 }, () => "ABCDEFGHJKMNPQRSTVWXYZ"[Math.floor(Math.random() * 22)]).join("")}`;
    createdCourseIds.push(courseId);
    const [category] = await db.select().from(categories).limit(1);
    await db.insert(courses).values({
      id: courseId,
      kind: "generated",
      categoryId: category!.id,
      subjectId: null,
      title: `Tiles ${fixture}`,
      studentTitle: `Tiles ${fixture}`,
      description: "Computed lane test course",
      icon: "flame",
      gradeMin: 7,
      gradeMax: 7,
      status: "preparing",
      generatedTopicRef: `tiles-${fixture}-${idTag}`,
      contentVersion: 1,
    });
    const res = await authorCourseTopic(db, {
      courseId,
      canonicalTitle: `Tiles ${fixture}`,
      slug: `tiles-${fixture}-${idTag}`,
      gradeBand: 7,
      createdFrom: "catalog",
      fallbackCategoryId: "earth-space",
      fallbackIcon: "flame",
      runner: new MockProvider({ fault: fixture }),
    });
    expect(res.status).toBe("ready");
    const packs = await db.select().from(contentPacks).where(eq(contentPacks.courseId, courseId));
    const items = await db
      .select()
      .from(packItems)
      .where(
        inArray(
          packItems.packId,
          packs.map((p) => p.id),
        ),
      );
    return { courseId, packs, items };
  }

  it("E1.2 computed lane: a plain-number item and a unit item with expressions are born computed, logged, expression kept server-side", async () => {
    const { items } = await authorWithFixture("computed_quantity");
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      const expected =
        item.itemRefId === "itm2" || item.itemRefId === "itm7" ? "computed" : "practice";
      expect(item.trustStatus, `${item.itemRefId}`).toBe(expected);
      // The expression never reaches what a learner's device receives.
      expect(JSON.stringify(item.prompt)).not.toContain("expression");
      expect(JSON.stringify(item.key)).not.toContain("expression");
    }
    const plain = items.find((i) => i.itemRefId === "itm2")!;
    expect((plain.key as { acceptedUnits: string[] }).acceptedUnits).toEqual([]);
    expect((plain.prompt as { input: { units: string[] } }).input.units).toEqual([]);

    const born = await db
      .select()
      .from(packItemTrustEvents)
      .where(
        and(
          inArray(
            packItemTrustEvents.packItemId,
            items.filter((i) => i.trustStatus === "computed").map((i) => i.id),
          ),
          eq(packItemTrustEvents.reason, "computed_lane"),
        ),
      );
    expect(born.length).toBe(items.filter((i) => i.trustStatus === "computed").length);
    for (const row of born) {
      expect(row.fromStatus).toBeNull();
      expect(row.toStatus).toBe("computed");
      expect(row.ruleVersion).toBe(TRUST_RULE_VERSION);
      expect(row.stats).toMatchObject({ lane: "quantity", solversAgreed: 2 });
      expect(["4 * 3", "15 + 10"]).toContain((row.stats as { expression: string }).expression);
    }
  });

  it("E1.2 computed lane: a numeric choice whose expression equals its key is born computed", async () => {
    const { items } = await authorWithFixture("computed_choice_numeric");
    const choice = items.filter((i) => i.itemRefId === "itm1");
    expect(choice.length).toBeGreaterThan(0);
    for (const item of choice) expect(item.trustStatus).toBe("computed");
    for (const item of items.filter((i) => i.itemRefId !== "itm1")) {
      expect(item.trustStatus).toBe("practice");
    }
  });

  it("E1.2 computed lane: a mismatch drops the item and logs it", async () => {
    const { items, packs } = await authorWithFixture("computed_choice_mismatch");
    expect(items.some((i) => i.itemRefId === "itm1")).toBe(false);
    expect(items.every((i) => i.trustStatus === "practice")).toBe(true);
    const ready = packs.filter((p) => p.tier === "T3");
    expect(ready.length).toBeGreaterThan(0);
    for (const pack of ready) {
      const traces = (
        pack.critic as {
          traces: Array<{ dropped: Array<{ refId: string; stage: string; reasons: string[] }> }>;
        }
      ).traces;
      expect(
        traces.some((t) =>
          t.dropped.some(
            (d) =>
              d.refId === "itm1" &&
              d.stage === "code" &&
              d.reasons.includes("choice_expression_mismatch"),
          ),
        ),
      ).toBe(true);
    }
  });

  it("E1.2 computed lane: a plain-number answer is checked exactly, a unit is not yet, and the attempt is E1", async () => {
    const { courseId, items } = await authorWithFixture("computed_quantity");
    const plain = items.find((i) => i.itemRefId === "itm2")!;
    // Serve only the plain-number item for its concept.
    await db.transaction(async (tx) => {
      for (const other of items.filter(
        (i) => i.conceptId === plain.conceptId && i.id !== plain.id,
      )) {
        await changePackItemTrust(tx, {
          packItemId: other.id,
          to: "quarantined",
          reason: "staff_quarantined",
        });
      }
    });
    const learner = await createLearner();
    const { world } = await createOrUnarchiveWorld(db, {
      id: `wld_e1_${tag()}`,
      studentId: learner.studentId,
      courseId,
      origin: "browsed",
    });
    const ses = await startLearningSession(
      learner.studentId,
      { mode: "explore", worldId: world.id, focusConceptId: plain.conceptId, budgetS: 900 },
      db,
    );
    let screen: unknown = ses.initialStep;
    const outcomes: Array<{ outcome: string; grade: string }> = [];
    const answers = [
      JSON.stringify({ value: "12", unit: "cm" }),
      JSON.stringify({ value: "24/2", unit: "" }),
    ];
    for (let guard = 0; guard < 24 && outcomes.length < answers.length; guard++) {
      const view = extractItemViewFromStep(screen);
      if (view) {
        const inst = await getItemInstance(db, view.id);
        expect(inst!.packItemId).toBe(plain.id);
        const res = await processSessionAttempt(
          learner.studentId,
          ses.session.id,
          {
            clientAttemptId: `e1q_${guard}_${tag()}`,
            itemInstanceId: view.id,
            rawAnswer: answers[outcomes.length]!,
            assistanceLevel: 0,
            tryNo: outcomes.length === 0 ? 1 : 2,
            latencyMs: 400,
          },
          db,
        );
        const [row] = await db.select().from(attempts).where(eq(attempts.id, res.attemptId));
        outcomes.push({ outcome: row!.outcome, grade: row!.evidenceGrade });
        screen = res.nextStep;
        if (res.sessionCompleted) break;
        continue;
      }
      const adv = await advanceLearningSessionStep(learner.studentId, ses.session.id, db);
      screen = adv.step;
      if (adv.sessionCompleted) break;
    }
    expect(outcomes).toEqual([
      { outcome: "incorrect", grade: "E1" },
      { outcome: "correct", grade: "E1" },
    ]);
  });
});
