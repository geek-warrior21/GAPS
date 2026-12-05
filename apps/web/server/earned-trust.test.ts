import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MockProvider, type AuthorTrustFixtureName, setProviderTermsEnv } from "@gaps/ai";
import {
  TRUST_RULE_VERSION,
  evidenceGradeForPackItem,
  isTrustStatus,
  type TrustStatus,
} from "@gaps/intelligence";
import {
  parseEvidenceGrade,
  replayBeliefs,
  type CheckedAttempt,
  type ConceptId,
} from "@gaps/domain";
import {
  and,
  asc,
  attempts,
  backfillGeneratedEvidenceAndReplay,
  categories,
  chapters,
  classItemApprovals,
  classMemberships,
  cohorts,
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
  sql,
  teacherCohorts,
  users,
  verifyStudentReplay,
  worlds,
} from "@gaps/db";
import { POST as staffReportHandler } from "@/app/api/v1/admin/packs/[id]/items/[itemId]/report/route";
import { POST as approveItemHandler } from "@/app/api/v1/teacher/flags/[id]/approve-item/route";
import { POST as reportItemHandler } from "@/app/api/v1/teacher/flags/[id]/report-item/route";
import { POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { createAuthSession } from "./auth/session";
import { getAdminPackDetail } from "./admin/console-service";
import { authorCourseTopic } from "./intel/author";
import { evidenceGradeForStudentItem } from "./intel/class-approval";
import { getTeacherStudentDetail } from "./teacher/service";
import { submitItemDispute } from "./intel/disputes";
import { replayStudentConceptsTx } from "./intel/promotion";
import {
  evaluatePackItemTrust,
  nextNightlyRun,
  noteQualifyingAnswer,
  recheckPackItemKey,
  regradeItemAttempts,
  runTrustNightly,
} from "./intel/trust-eval";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { changePackItemTrust } from "./intel/trust-store";
import {
  advanceLearningSessionStep,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import {
  getMyMap,
  getWorldDetail,
  getWorldMap,
  whenCourseGenerationSettled,
} from "./worlds/service";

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
    setProviderTermsEnv(process.env, "mock", true);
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
      // An adult (A3: a learner without a class who may be under 13 gets no model call).
      birthYear: 1990,
      birthMonth: 1,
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
      // Inside one `.set({...})` object (one level of nested braces allowed), not past its end.
      /\.set\(\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\btrustStatus\s*:/,
      // A SQL assignment (`SET ..., trust_status = ...`), not a comparison in a WHERE clause.
      /\bSET\s+(?:[a-z_."]+\s*=\s*[^,;]+,\s*)*"?trust_status"?\s*=/i,
      /\binsert\(packItems\)\s*\.values\(\s*[\s\S]{0,1200}?\btrustStatus\s*:/,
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
  async function authorWithFixture(
    fixture: AuthorTrustFixtureName | "default",
    options: { readonly categoryGroup?: "school" | "explore" } = {},
  ) {
    const idTag = tag();
    // Letters only: a long digit run in an id would trip the snapshot's phone-number guard.
    const courseId = `GEN-E1-${Array.from({ length: 10 }, () => "ABCDEFGHJKMNPQRSTVWXYZ"[Math.floor(Math.random() * 22)]).join("")}`;
    createdCourseIds.push(courseId);
    const [category] = await db
      .select()
      .from(categories)
      .where(options.categoryGroup ? eq(categories.group, options.categoryGroup) : undefined)
      .limit(1);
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
      runner: fixture === "default" ? new MockProvider() : new MockProvider({ fault: fixture }),
    });
    expect(res.status).toBe("ready");
    if (options.categoryGroup) {
      // Authoring picks the course's category from the topic map; put it back in the group asked
      // for (school courses are what a class teacher sees).
      await db.update(courses).set({ categoryId: category!.id }).where(eq(courses.id, courseId));
    }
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

  // -------------------------------------------------------------------------------------------
  // E1.3 / E1.4: populations of answers, seeded straight into the database (graded at write time
  // by I21, as the engine does), then the real trust jobs.
  // -------------------------------------------------------------------------------------------

  const createdPackItemIds: string[] = [];
  let attemptClock = Date.now() - 6 * 60 * 60 * 1000;

  afterAll(async () => {
    if (createdPackItemIds.length > 0) {
      await db.execute(sql`
        DELETE FROM jobs
        WHERE kind IN ('trust_eval', 'trust_recheck')
          AND payload->>'packItemId' IN (${sql.join(
            createdPackItemIds.map((id) => sql`${id}`),
            sql`, `,
          )})
      `);
    }
  });

  type Pack = Awaited<ReturnType<typeof authorWithFixture>>;

  /** One concept's items from a freshly authored default mock course, with `itm1` as the target. */
  async function conceptWithTarget(pack: Pack) {
    const target = pack.items.find((i) => i.itemRefId === "itm1")!;
    const others = pack.items.filter((i) => i.conceptId === target.conceptId && i.id !== target.id);
    expect(others.length).toBeGreaterThanOrEqual(3);
    createdPackItemIds.push(...pack.items.map((i) => i.id));
    // One materialised instance per item (distinct template ids, as the engine's are).
    const instanceByItem = new Map<string, string>();
    for (const item of [target, ...others]) {
      const id = `itm_e1_${tag()}`;
      await db.insert(itemInstances).values({
        id,
        templateId: `pack:${item.id}`,
        templateVersion: 1,
        seed: 0,
        conceptId: item.conceptId,
        source: "pack",
        packItemId: item.id,
        prompt: item.prompt as object,
        answer: item.key as object,
        hints: [],
        workedExample: {},
      });
      instanceByItem.set(item.id, id);
    }
    return { courseId: pack.courseId, conceptId: target.conceptId, target, others, instanceByItem };
  }

  async function gradeNow(packItemId: string): Promise<"E1" | "E2"> {
    const [row] = await db
      .select({ trustStatus: packItems.trustStatus })
      .from(packItems)
      .where(eq(packItems.id, packItemId));
    return evidenceGradeForPackItem({
      trustStatus: isTrustStatus(row!.trustStatus) ? row!.trustStatus : "practice",
      classApproved: false,
    });
  }

  interface LearnerPlan {
    /** Outcomes on the other items, in order. */
    readonly others: readonly boolean[];
    /** The answer on the target and whether it matches the key. */
    readonly target: { readonly response: string; readonly correct: boolean };
  }

  /**
   * Seeds learners who answer the concept's other items, then the target (first try, no help,
   * Explore), each attempt graded by the item's trust status at that moment; then replays their
   * beliefs as the engine would have. Returns learner ids in plan order.
   */
  async function seedLearners(
    c: Awaited<ReturnType<typeof conceptWithTarget>>,
    plans: readonly LearnerPlan[],
  ): Promise<string[]> {
    const ids: string[] = [];
    const grades = new Map<string, "E1" | "E2">();
    for (const item of [c.target, ...c.others]) grades.set(item.id, await gradeNow(item.id));
    for (const plan of plans) {
      const learner = await createLearner();
      ids.push(learner.studentId);
      const sessionId = `ses_e1_${tag()}`;
      await db.insert(learningSessions).values({
        id: sessionId,
        studentId: learner.studentId,
        mode: "explore",
        focusConceptId: c.conceptId,
        status: "completed",
      });
      const steps: Array<{ item: (typeof c.others)[number]; response: string; correct: boolean }> =
        [
          ...plan.others.map((correct, j) => ({
            item: c.others[j]!,
            response: correct ? "right" : "wrong",
            correct,
          })),
          { item: c.target, response: plan.target.response, correct: plan.target.correct },
        ];
      let seq = 0;
      for (const step of steps) {
        attemptClock += 1000;
        await db.insert(attempts).values({
          id: `att_e1_${tag()}`,
          sessionId,
          studentId: learner.studentId,
          worldId: null,
          clientAttemptId: `e1p_${tag()}`,
          stepSeq: seq++,
          itemInstanceId: c.instanceByItem.get(step.item.id)!,
          conceptId: c.conceptId,
          rawAnswer: step.response,
          outcome: step.correct ? "correct" : "incorrect",
          assistanceLevel: 0,
          evidenceGrade: grades.get(step.item.id)!,
          contentTier: "T3",
          tryNo: 1,
          mode: "explore",
          createdAt: new Date(attemptClock),
        });
      }
    }
    await db.transaction((tx) =>
      replayStudentConceptsTx(
        tx,
        ids.map((studentId) => ({ studentId, conceptId: c.conceptId })),
      ),
    );
    return ids;
  }

  async function checkedAttemptsFor(studentId: string): Promise<CheckedAttempt[]> {
    const rows = await db
      .select({
        attemptId: attempts.id,
        sessionId: attempts.sessionId,
        clientAttemptId: attempts.clientAttemptId,
        itemInstanceId: attempts.itemInstanceId,
        templateId: itemInstances.templateId,
        conceptId: attempts.conceptId,
        mode: attempts.mode,
        outcome: attempts.outcome,
        assistance: attempts.assistanceLevel,
        evidenceGrade: attempts.evidenceGrade,
        tryNo: attempts.tryNo,
        isReview: attempts.isReview,
        at: attempts.createdAt,
      })
      .from(attempts)
      .innerJoin(itemInstances, eq(attempts.itemInstanceId, itemInstances.id))
      .where(eq(attempts.studentId, studentId))
      .orderBy(asc(attempts.createdAt), asc(attempts.id));
    return rows.map((r) => ({
      attemptId: r.attemptId,
      studentId,
      sessionId: r.sessionId,
      clientAttemptId: r.clientAttemptId,
      itemInstanceId: r.itemInstanceId,
      templateId: r.templateId,
      conceptId: r.conceptId as ConceptId,
      mode: r.mode as CheckedAttempt["mode"],
      outcome: r.outcome as CheckedAttempt["outcome"],
      assistance: r.assistance as 0 | 1 | 2 | 3,
      tryNo: (r.tryNo === 2 ? 2 : 1) as 1 | 2,
      isReview: r.isReview,
      evidenceGrade: parseEvidenceGrade(r.evidenceGrade),
      verifierVersion: "verify-1.0",
      at: r.at.toISOString(),
    }));
  }

  /** Stored belief equals a fresh replay of `attemptsToReplay` (status, counts, estimate, dates). */
  async function expectBeliefEqualsReplay(
    studentId: string,
    conceptId: string,
    attemptsToReplay: readonly CheckedAttempt[],
  ) {
    const fresh = replayBeliefs(conceptId as ConceptId, attemptsToReplay, {
      templatesForConcept: 3,
    });
    const [stored] = await db
      .select()
      .from(conceptBeliefs)
      .where(and(eq(conceptBeliefs.studentId, studentId), eq(conceptBeliefs.conceptId, conceptId)));
    const ind = fresh.history.filter((a) => a.assistance === 0);
    expect(stored?.status ?? "not_assessed", studentId).toBe(fresh.status);
    expect(stored?.independentN ?? 0).toBe(ind.length);
    expect(stored?.independentCorrectN ?? 0).toBe(
      ind.filter((a) => a.outcome === "correct").length,
    );
    expect(
      stored?.estimate === null || stored?.estimate === undefined ? null : Number(stored.estimate),
    ).toBe(fresh.estimate === null ? null : Number(String(fresh.estimate)));
    expect(stored?.demonstratedAt?.toISOString() ?? null).toBe(fresh.demonstratedAt ?? null);
    expect((await verifyStudentReplay(studentId, db)).mismatches).toEqual([]);
  }

  async function sparksRows(studentIds: readonly string[]) {
    return db
      .select()
      .from(sparksLedger)
      .where(inArray(sparksLedger.studentId, [...studentIds]));
  }

  describe("graduation and retirement of one item (E1.3, E1.4)", () => {
    let c: Awaited<ReturnType<typeof conceptWithTarget>>;
    let learnerIds: string[] = [];
    let knowers: string[] = [];
    let sparksAfterGraduation = 0;

    beforeAll(async () => {
      await enableMockAi();
      c = await conceptWithTarget(await authorWithFixture("default"));
      // Two other items earned trust already (computed): their attempts are E1 at write time.
      await db.transaction(async (tx) => {
        for (const item of c.others.slice(0, 2)) {
          await changePackItemTrust(tx, {
            packItemId: item.id,
            to: "computed",
            reason: "computed_lane",
          });
        }
      });
      // 32 learners: 20 know the concept (right on everything), 12 do not (right on the first
      // other item only; on the target, a spread of wrong options and some lucky guesses).
      const plans: LearnerPlan[] = Array.from({ length: 32 }, (_, i) => {
        if (i < 20)
          return { others: [true, true, true], target: { response: "opt_a", correct: true } };
        const wrong = ["opt_b", "opt_c", "opt_d", "opt_a"][i % 4]!;
        return {
          others: [true, false, false],
          target: { response: wrong, correct: wrong === "opt_a" },
        };
      });
      learnerIds = await seedLearners(c, plans);
      knowers = learnerIds.slice(0, 20);
    });

    it("graduation: rule trust-1.0 plus a mock re-check graduates the item, regrades E2 -> E1, and beliefs equal a fresh replay", async () => {
      const before = await db
        .select({ grade: attempts.evidenceGrade })
        .from(attempts)
        .where(eq(attempts.itemInstanceId, c.instanceByItem.get(c.target.id)!));
      expect(before.every((a) => a.grade === "E2")).toBe(true);

      const result = await evaluatePackItemTrust(db, c.target.id, { runner: new MockProvider() });
      expect(result.outcome).toBe("graduated");
      if (result.outcome !== "graduated") return;
      expect(result.stats.n).toBe(32);
      expect(result.stats.discrimination).toBeGreaterThanOrEqual(0.2);
      expect(result.attemptsRegraded).toBe(32);

      const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
      expect(item!.trustStatus).toBe("graduated");
      const [event] = await db
        .select()
        .from(packItemTrustEvents)
        .where(
          and(
            eq(packItemTrustEvents.packItemId, c.target.id),
            eq(packItemTrustEvents.reason, "graduated"),
          ),
        );
      expect(event!.ruleVersion).toBe(TRUST_RULE_VERSION);
      expect(event!.stats).toMatchObject({ n: 32, distinctLearners: 32, recheck: "agrees" });

      const after = await db
        .select({ grade: attempts.evidenceGrade })
        .from(attempts)
        .where(eq(attempts.itemInstanceId, c.instanceByItem.get(c.target.id)!));
      expect(after.every((a) => a.grade === "E1")).toBe(true);

      for (const studentId of learnerIds) {
        await expectBeliefEqualsReplay(studentId, c.conceptId, await checkedAttemptsFor(studentId));
      }
      // The graduated item's answer completes the demonstration for every learner who knows it.
      const beliefs = await db
        .select()
        .from(conceptBeliefs)
        .where(
          and(
            inArray(conceptBeliefs.studentId, knowers),
            eq(conceptBeliefs.conceptId, c.conceptId),
          ),
        );
      expect(beliefs.map((b) => b.status)).toEqual(knowers.map(() => "demonstrated"));
    });

    it("Sparks are never negative and never double-awarded when the regrade and replay run again", async () => {
      const first = await sparksRows(learnerIds);
      sparksAfterGraduation = first.length;
      expect(
        first
          .filter((r) => r.kind === "demonstrated")
          .map((r) => r.studentId)
          .sort(),
      ).toEqual([...knowers].sort());
      const again = await regradeItemAttempts(db, { packItemIds: [c.target.id], to: "E1" });
      expect(again.attemptsRegraded).toBe(0);
      const replayAgain = await db.transaction((tx) =>
        replayStudentConceptsTx(
          tx,
          learnerIds.map((studentId) => ({ studentId, conceptId: c.conceptId })),
        ),
      );
      expect(replayAgain.sparksGranted).toBe(0);
      const second = await sparksRows(learnerIds);
      expect(second.length).toBe(first.length);
      expect(second.every((r) => r.amount > 0)).toBe(true);
      const states = await db
        .select()
        .from(studentState)
        .where(inArray(studentState.studentId, learnerIds));
      expect(states.every((st) => st.sparksTotal >= 0)).toBe(true);
    });

    it("D-I1 still holds: the migration audit leaves a graduated item's E1 attempts alone", async () => {
      await backfillGeneratedEvidenceAndReplay(db, () => undefined);
      const rows = await db
        .select({ grade: attempts.evidenceGrade })
        .from(attempts)
        .where(eq(attempts.itemInstanceId, c.instanceByItem.get(c.target.id)!));
      expect(rows.every((a) => a.grade === "E1")).toBe(true);
      for (const studentId of learnerIds.slice(0, 3)) {
        expect((await verifyStudentReplay(studentId, db)).mismatches).toEqual([]);
      }
    });

    it("retirement: a key re-check that fails retires the item, regrades it out of E1, and beliefs equal a replay without those attempts; Sparks stay", async () => {
      // A pending review from the demonstration (checked by the next test).
      await db.insert(reviewSchedule).values({
        id: `rev_e1_${tag()}`,
        studentId: knowers[0]!,
        conceptId: c.conceptId,
        kind: "retention",
        dueAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
      await db.transaction((tx) =>
        changePackItemTrust(tx, { packItemId: c.target.id, to: "quarantined", reason: "disputes" }),
      );
      // The mock solver disagrees at the second temperature: key judged wrong.
      const res = await recheckPackItemKey(db, c.target.id, {
        runner: new MockProvider({ fault: "solver_disagrees" }),
        cause: "disputes",
      });
      expect(res.outcome).toBe("key_wrong");
      if (res.outcome !== "key_wrong") return;
      expect(res.attemptsRegraded).toBe(32);

      const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
      expect(item!.trustStatus).toBe("retired");
      expect(item!.status).toBe("retired");

      const targetInstance = c.instanceByItem.get(c.target.id)!;
      for (const studentId of learnerIds) {
        const all = await checkedAttemptsFor(studentId);
        expect(
          all
            .filter((a) => a.itemInstanceId === targetInstance)
            .every((a) => a.evidenceGrade === "E2"),
        ).toBe(true);
        // Equal to a replay that never had the retired item's attempts.
        await expectBeliefEqualsReplay(
          studentId,
          c.conceptId,
          all.filter((a) => a.itemInstanceId !== targetInstance),
        );
      }
      const knowerBeliefs = await db
        .select()
        .from(conceptBeliefs)
        .where(
          and(
            inArray(conceptBeliefs.studentId, knowers),
            eq(conceptBeliefs.conceptId, c.conceptId),
          ),
        );
      expect(knowerBeliefs.every((b) => b.status === "developing")).toBe(true);
      // Sparks are never deducted.
      expect((await sparksRows(learnerIds)).length).toBe(sparksAfterGraduation);
    });

    it("a retirement replay that leaves a concept below demonstrated cancels its pending reviews (SPEC §9)", async () => {
      const rows = await db
        .select({ status: reviewSchedule.status })
        .from(reviewSchedule)
        .where(
          and(eq(reviewSchedule.studentId, knowers[0]!), eq(reviewSchedule.conceptId, c.conceptId)),
        );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.status === "cancelled")).toBe(true);
    });

    it('a learner whose concept fell sees "Let\'s refresh this" on the ConceptMap and My Map', async () => {
      const studentId = knowers[0]!;
      const { world } = await createOrUnarchiveWorld(db, {
        id: `wld_e1_${tag()}`,
        studentId,
        courseId: c.courseId,
        origin: "browsed",
      });
      const map = await getWorldMap(studentId, world.id, db);
      const node = map.nodes.find((n) => n.id === c.conceptId)!;
      expect(node.status).toBe("developing");
      expect(node.refresh).toBe(true);
      expect(map.nodes.filter((n) => n.refresh).map((n) => n.id)).toEqual([c.conceptId]);
      const myMap = await getMyMap(studentId, db);
      expect(myMap.worlds.find((w) => w.id === world.id)?.refreshCount).toBe(1);
      // A learner who never held it does not.
      const other = learnerIds[25]!;
      const { world: otherWorld } = await createOrUnarchiveWorld(db, {
        id: `wld_e1_${tag()}`,
        studentId: other,
        courseId: c.courseId,
        origin: "browsed",
      });
      const otherMap = await getWorldMap(other, otherWorld.id, db);
      expect(otherMap.nodes.find((n) => n.id === c.conceptId)?.refresh).toBeUndefined();
    });
  });

  it("E1.4 automatic pull: a suspected wrong key at n >= 10 quarantines the item and queues a key re-check", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(await authorWithFixture("default"));
    // The 4 strongest learners (by rest-score) all pick opt_b; the weaker 8 pick the key.
    const plans: LearnerPlan[] = Array.from({ length: 12 }, (_, i) =>
      i < 4
        ? { others: [true, true, true], target: { response: "opt_b", correct: false } }
        : { others: [false, false, i % 2 === 0], target: { response: "opt_a", correct: true } },
    );
    await seedLearners(c, plans);
    const res = await evaluatePackItemTrust(db, c.target.id, { runner: new MockProvider() });
    expect(res.outcome).toBe("pulled");
    if (res.outcome !== "pulled") return;
    expect(res.reason).toBe("suspected_wrong_key");
    expect(res.stats.suspectedWrongKey).toBe(true);
    const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
    expect(item!.trustStatus).toBe("quarantined");
    expect(item!.status).toBe("quarantined");
    const queued = await db
      .select()
      .from(jobs)
      .where(and(eq(jobs.dedupeKey, `trust_recheck:${c.target.id}`), eq(jobs.status, "pending")));
    expect(queued).toHaveLength(1);
    expect(queued[0]!.payload).toMatchObject({
      packItemId: c.target.id,
      cause: "suspected_wrong_key",
    });
    await db.delete(jobs).where(eq(jobs.id, queued[0]!.id));
  });

  it("E1.4 automatic pull: discrimination <= 0 at n >= 30 quarantines without a re-check", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(await authorWithFixture("default"));
    // Top 10 by rest-score: 4 right, wrong answers spread (no wrong-key signal). Bottom 20: 10 right.
    const top = [
      "opt_a",
      "opt_a",
      "opt_a",
      "opt_a",
      "opt_b",
      "opt_b",
      "opt_c",
      "opt_c",
      "opt_d",
      "opt_d",
    ];
    const plans: LearnerPlan[] = [
      ...top.map((r) => ({
        others: [true, true, true],
        target: { response: r, correct: r === "opt_a" },
      })),
      ...Array.from({ length: 20 }, (_, i) => {
        const r = ["opt_a", "opt_b", "opt_a", "opt_c"][i % 4]!;
        return { others: [false, false, false], target: { response: r, correct: r === "opt_a" } };
      }),
    ];
    await seedLearners(c, plans);
    const res = await evaluatePackItemTrust(db, c.target.id, { runner: new MockProvider() });
    expect(res.outcome).toBe("pulled");
    if (res.outcome !== "pulled") return;
    expect(res.reason).toBe("non_discriminating");
    expect(res.stats.discrimination).toBeLessThanOrEqual(0);
    expect(res.stats.suspectedWrongKey).toBe(false);
    const queued = await db
      .select()
      .from(jobs)
      .where(eq(jobs.dedupeKey, `trust_recheck:${c.target.id}`));
    expect(queued).toHaveLength(0);
  });

  it("E1.3 debounce and nightly: the 10th qualifying learner queues one evaluation; the nightly run queues due items and the next night", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(await authorWithFixture("default"));
    const plan: LearnerPlan = {
      others: [true, true, true],
      target: { response: "opt_a", correct: true },
    };
    const pendingEval = () =>
      db
        .select()
        .from(jobs)
        .where(and(eq(jobs.dedupeKey, `trust_eval:${c.target.id}`), eq(jobs.status, "pending")));
    const targetAttempt = async (studentId: string) => {
      const [row] = await db
        .select({ id: attempts.id })
        .from(attempts)
        .where(
          and(
            eq(attempts.studentId, studentId),
            eq(attempts.itemInstanceId, c.instanceByItem.get(c.target.id)!),
          ),
        );
      return row!.id;
    };

    const nine = await seedLearners(
      c,
      Array.from({ length: 9 }, () => plan),
    );
    await noteQualifyingAnswer(db, {
      packItemId: c.target.id,
      studentId: nine[8]!,
      attemptId: await targetAttempt(nine[8]!),
    });
    expect(await pendingEval()).toHaveLength(0);

    const [tenth] = await seedLearners(c, [plan]);
    await noteQualifyingAnswer(db, {
      packItemId: c.target.id,
      studentId: tenth!,
      attemptId: await targetAttempt(tenth!),
    });
    await noteQualifyingAnswer(db, {
      packItemId: c.target.id,
      studentId: tenth!,
      attemptId: await targetAttempt(tenth!),
    });
    expect(await pendingEval()).toHaveLength(1);
    await db.delete(jobs).where(eq(jobs.dedupeKey, `trust_eval:${c.target.id}`));

    const now = new Date();
    const nightly = await runTrustNightly(db, now);
    expect(nightly.evaluationsQueued).toBeGreaterThanOrEqual(1);
    expect(await pendingEval()).toHaveLength(1);
    const next = nextNightlyRun(now);
    const [scheduled] = await db
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.dedupeKey, `trust_nightly:${next.toISOString().slice(0, 10)}`),
          eq(jobs.status, "pending"),
        ),
      );
    expect(scheduled?.runAfter.toISOString()).toBe(next.toISOString());
    await db.delete(jobs).where(eq(jobs.dedupeKey, `trust_eval:${c.target.id}`));
  });

  it("nextNightlyRun is 02:00 IST (20:30 UTC), always in the future", () => {
    expect(nextNightlyRun(new Date("2026-12-04T10:00:00Z")).toISOString()).toBe(
      "2026-12-04T20:30:00.000Z",
    );
    expect(nextNightlyRun(new Date("2026-12-04T20:30:00Z")).toISOString()).toBe(
      "2026-12-05T20:30:00.000Z",
    );
    expect(nextNightlyRun(new Date("2026-12-31T23:00:00Z")).toISOString()).toBe(
      "2027-01-01T20:30:00.000Z",
    );
  });

  it("E1.4 disputes from 2 learners (any reason) quarantine the item and re-check the key: key right -> back in service, disputes checked; key wrong -> retired, disputes upheld", async () => {
    await enableMockAi();
    for (const [runner, expected] of [
      [new MockProvider(), "key_right"],
      [new MockProvider({ fault: "solver_disagrees" }), "key_wrong"],
    ] as const) {
      const c = await conceptWithTarget(await authorWithFixture("default"));
      const learners = await seedLearners(c, [
        { others: [true, true, true], target: { response: "opt_a", correct: true } },
        { others: [true, true, true], target: { response: "opt_b", correct: false } },
      ]);
      for (const [i, studentId] of learners.entries()) {
        await createOrUnarchiveWorld(db, {
          id: `wld_e1_${tag()}`,
          studentId,
          courseId: c.courseId,
          origin: "browsed",
        });
        const r = await submitItemDispute(db, {
          studentId,
          itemInstanceId: c.instanceByItem.get(c.target.id)!,
          reason: i === 0 ? "answer_looks_wrong" : "not_ok_for_me",
        });
        expect(r.quarantined).toBe(i === 1);
      }
      const queued = await db
        .select()
        .from(jobs)
        .where(and(eq(jobs.dedupeKey, `trust_recheck:${c.target.id}`), eq(jobs.status, "pending")));
      expect(queued).toHaveLength(1);
      await db.delete(jobs).where(eq(jobs.id, queued[0]!.id));

      const res = await recheckPackItemKey(db, c.target.id, { runner, cause: "disputes" });
      expect(res.outcome).toBe(expected);
      const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
      const rows = await db.select().from(disputes).where(eq(disputes.packItemId, c.target.id));
      expect(rows).toHaveLength(2);
      if (expected === "key_right") {
        expect(item!.trustStatus).toBe("practice");
        expect(item!.status).toBe("active");
        expect(rows.every((d) => d.status === "checked" && d.checkedAt !== null)).toBe(true);
      } else {
        expect(item!.trustStatus).toBe("retired");
        expect(rows.every((d) => d.status === "upheld")).toBe(true);
      }
    }
  });

  // -------------------------------------------------------------------------------------------
  // E1.4 class approval and reports
  // -------------------------------------------------------------------------------------------

  const ORG_ID = "org_01J00000000000000000000001";
  const STAFF_ID = "usr_01J00000000000000000000002";
  const createdCohortIds: string[] = [];

  afterAll(async () => {
    if (createdCohortIds.length > 0) {
      await db
        .update(users)
        .set({ cohortId: null })
        .where(inArray(users.cohortId, createdCohortIds));
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }
  });

  async function createClassWithTeacher(label: string) {
    const idTag = tag();
    const cohortId = `coh_e1_${idTag}`;
    createdCohortIds.push(cohortId);
    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG_ID,
      name: `E1 ${label}`,
      grade: 7,
      joinCode: `E1${idTag.slice(-6).toUpperCase()}`,
    });
    const teacherId = `usr_e1_t_${idTag}`;
    createdUserIds.push(teacherId);
    await db.insert(users).values({
      id: teacherId,
      role: "teacher",
      orgId: ORG_ID,
      displayName: `Teacher ${label}`,
      email: `e1_t_${idTag}@example.test`,
      passwordHash: "unused",
      status: "active",
      avatar: {},
      settings: {},
    });
    await db.insert(teacherCohorts).values({ teacherId, cohortId });
    const auth = await createAuthSession(teacherId, "personal", db);
    return { cohortId, teacherId, cookie: `gaps_session=${auth.token}` };
  }

  async function enrol(studentIds: readonly string[], cohortId: string) {
    for (const studentId of studentIds) {
      await db.insert(classMemberships).values({
        id: `cmb_e1_${tag()}`,
        studentId,
        cohortId,
        source: "provisioned",
      });
      await db.update(users).set({ cohortId, orgId: ORG_ID }).where(eq(users.id, studentId));
    }
  }

  async function queueEntry(cohortId: string, studentId: string, packItemId: string) {
    const id = `flg_e1_${tag()}`;
    await db.insert(flags).values({
      id,
      cohortId,
      studentId,
      kind: "content_dispute",
      sourceType: "pack_item",
      sourceId: packItemId,
      summary: "Student flagged answer key for review",
      status: "open",
    });
    return id;
  }

  const post = (path: string, cookie: string | undefined, body: unknown = {}) =>
    makeReq(path, { method: "POST", ...(cookie ? { cookie } : {}), body });

  it("E1.4 class approval: grades only that class's learners E1 (past attempts regraded, beliefs replayed), never changes the item's global trust, and survives the D-I1 audit", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(
      await authorWithFixture("default", { categoryGroup: "school" }),
    );
    const classA = await createClassWithTeacher("A");
    const classB = await createClassWithTeacher("B");
    const plan: LearnerPlan = {
      others: [true, true, true],
      target: { response: "opt_a", correct: true },
    };
    const [a1, a2, b1, b2] = await seedLearners(c, [plan, plan, plan, plan]);
    await enrol([a1!, a2!], classA.cohortId);
    await enrol([b1!, b2!], classB.cohortId);
    const flagId = await queueEntry(classA.cohortId, a1!, c.target.id);
    const targetInstance = c.instanceByItem.get(c.target.id)!;
    const gradesOf = async (ids: readonly string[]) =>
      (
        await db
          .select({ grade: attempts.evidenceGrade })
          .from(attempts)
          .where(
            and(inArray(attempts.studentId, [...ids]), eq(attempts.itemInstanceId, targetInstance)),
          )
      ).map((r) => r.grade);
    const eventsBefore = await db
      .select()
      .from(packItemTrustEvents)
      .where(eq(packItemTrustEvents.packItemId, c.target.id));
    expect(await gradesOf([a1!, a2!, b1!, b2!])).toEqual(["E2", "E2", "E2", "E2"]);

    const res = await approveItemHandler(
      post(`/api/v1/teacher/flags/${flagId}/approve-item`, classA.cookie),
      {
        params: Promise.resolve({ id: flagId }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      cohortId: classA.cohortId,
      packItemId: c.target.id,
      attemptsRegraded: 2,
    });

    expect(await gradesOf([a1!, a2!])).toEqual(["E1", "E1"]);
    expect(await gradesOf([b1!, b2!])).toEqual(["E2", "E2"]);
    for (const studentId of [a1!, a2!, b1!, b2!]) {
      await expectBeliefEqualsReplay(studentId, c.conceptId, await checkedAttemptsFor(studentId));
    }
    // Global trust unchanged: still practice, no new history row.
    const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
    expect(item!.trustStatus).toBe("practice");
    expect(
      await db
        .select()
        .from(packItemTrustEvents)
        .where(eq(packItemTrustEvents.packItemId, c.target.id)),
    ).toHaveLength(eventsBefore.length);
    // The queue entry is resolved; the approval is recorded once (approving again regrades nothing).
    const [flag] = await db.select().from(flags).where(eq(flags.id, flagId));
    expect(flag!.status).toBe("resolved");
    const again = await approveItemHandler(
      post(`/api/v1/teacher/flags/${flagId}/approve-item`, classA.cookie),
      {
        params: Promise.resolve({ id: flagId }),
      },
    );
    expect(await again.json()).toMatchObject({ attemptsRegraded: 0 });
    expect(
      await db
        .select()
        .from(classItemApprovals)
        .where(eq(classItemApprovals.packItemId, c.target.id)),
    ).toHaveLength(1);

    // New attempts: E1 for class A, E2 for class B; never E1 once the item is quarantined.
    expect(await evidenceGradeForStudentItem(db, a1!, c.target.id, "practice")).toBe("E1");
    expect(await evidenceGradeForStudentItem(db, b1!, c.target.id, "practice")).toBe("E2");
    expect(await evidenceGradeForStudentItem(db, a1!, c.target.id, "quarantined")).toBe("E2");

    // D-I1: the migration audit leaves class-approved E1 attempts alone.
    await backfillGeneratedEvidenceAndReplay(db, () => undefined);
    expect(await gradesOf([a1!, a2!])).toEqual(["E1", "E1"]);

    // E1.5: the teacher timeline names the source: "You" for the approving teacher, "Class
    // teacher" for anyone else.
    type Viewer = Parameters<typeof getTeacherStudentDetail>[0];
    const teacherA = { userId: classA.teacherId, role: "teacher", orgId: ORG_ID } as Viewer;
    const staff = { userId: STAFF_ID, role: "staff_admin", orgId: ORG_ID } as Viewer;
    const sourcesFor = async (viewer: Viewer) =>
      (await getTeacherStudentDetail(viewer, classA.cohortId, a1!, db)).sessions.flatMap(
        (sess) => sess.trustSources ?? [],
      );
    expect(await sourcesFor(teacherA)).toEqual(["class_approved_by_you"]);
    expect(await sourcesFor(staff)).toEqual(["class_approved"]);
  });

  it("E1.4 routes: approve-item and report-item are for the class's own teacher; the staff report is staff-only (every role)", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(
      await authorWithFixture("default", { categoryGroup: "school" }),
    );
    const classA = await createClassWithTeacher("A");
    const classB = await createClassWithTeacher("B");
    const [a1] = await seedLearners(c, [
      { others: [true, true, true], target: { response: "opt_a", correct: true } },
    ]);
    await enrol([a1!], classA.cohortId);
    const learner = await createLearner();
    const staffCookie = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;
    const flagId = await queueEntry(classA.cohortId, a1!, c.target.id);
    const approve = (cookie?: string) =>
      approveItemHandler(post(`/api/v1/teacher/flags/${flagId}/approve-item`, cookie), {
        params: Promise.resolve({ id: flagId }),
      });
    const report = (cookie?: string, body: unknown = { reason: "answer_looks_wrong" }) =>
      reportItemHandler(post(`/api/v1/teacher/flags/${flagId}/report-item`, cookie, body), {
        params: Promise.resolve({ id: flagId }),
      });
    const staffReport = (cookie?: string, itemId = c.target.id) =>
      staffReportHandler(
        post(`/api/v1/admin/packs/${c.target.packId}/items/${itemId}/report`, cookie, {
          reason: "question_unclear",
        }),
        { params: Promise.resolve({ id: c.target.packId, itemId }) },
      );

    // approve-item
    expect((await approve()).status).toBe(401);
    expect((await approve(learner.cookie)).status).toBe(403);
    expect((await approve(classB.cookie)).status).toBe(403);
    expect((await approve(staffCookie)).status).toBe(403);
    // report-item
    expect((await report()).status).toBe(401);
    expect((await report(learner.cookie)).status).toBe(403);
    expect((await report(classB.cookie)).status).toBe(403);
    expect((await report(staffCookie)).status).toBe(403);
    expect((await report(classA.cookie, { reason: "nonsense" })).status).toBe(400);
    // staff report
    expect((await staffReport()).status).toBe(401);
    expect((await staffReport(learner.cookie)).status).toBe(403);
    expect((await staffReport(classA.cookie)).status).toBe(403);
    expect((await staffReport(staffCookie, "pki_missing")).status).toBe(404);
    // Nothing above changed the item.
    const [untouched] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
    expect(untouched!.trustStatus).toBe("practice");
    expect(
      await db
        .select()
        .from(classItemApprovals)
        .where(eq(classItemApprovals.packItemId, c.target.id)),
    ).toHaveLength(0);

    // One teacher report quarantines the item and queues the automatic key re-check.
    const reported = await report(classA.cookie);
    expect(reported.status).toBe(200);
    expect(await reported.json()).toMatchObject({
      packItemId: c.target.id,
      recorded: true,
      quarantined: true,
    });
    const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
    expect(item!.trustStatus).toBe("quarantined");
    const [quarantineEvent] = await db
      .select()
      .from(packItemTrustEvents)
      .where(
        and(
          eq(packItemTrustEvents.packItemId, c.target.id),
          eq(packItemTrustEvents.toStatus, "quarantined"),
        ),
      );
    expect(quarantineEvent!.reason).toBe("teacher_report");
    const [teacherDispute] = await db
      .select()
      .from(disputes)
      .where(and(eq(disputes.packItemId, c.target.id), eq(disputes.studentId, classA.teacherId)));
    expect(teacherDispute!.reporterRole).toBe("teacher");
    const queued = await db
      .select()
      .from(jobs)
      .where(and(eq(jobs.dedupeKey, `trust_recheck:${c.target.id}`), eq(jobs.status, "pending")));
    expect(queued).toHaveLength(1);
    await db.delete(jobs).where(eq(jobs.id, queued[0]!.id));

    // Staff report on another item: 200 and the same automatic path.
    const other = c.others[2]!;
    const staffRes = await staffReport(staffCookie, other.id);
    expect(staffRes.status).toBe(200);
    expect(await staffRes.json()).toMatchObject({ packItemId: other.id, quarantined: true });
    const [staffEvent] = await db
      .select()
      .from(packItemTrustEvents)
      .where(
        and(
          eq(packItemTrustEvents.packItemId, other.id),
          eq(packItemTrustEvents.toStatus, "quarantined"),
        ),
      );
    expect(staffEvent!.reason).toBe("staff_report");
    await db.delete(jobs).where(eq(jobs.dedupeKey, `trust_recheck:${other.id}`));
    await db.delete(disputes).where(eq(disputes.studentId, STAFF_ID));
  });

  it("E1.4 /console/packs shows each item's trust status, statistics and history", async () => {
    await enableMockAi();
    const pack = await authorWithFixture("computed_quantity");
    const packId = pack.items.find((i) => i.itemRefId === "itm2")!.packId;
    const computed = pack.items.find((i) => i.itemRefId === "itm2" && i.packId === packId)!;
    await db.transaction((tx) =>
      changePackItemTrust(tx, {
        packItemId: computed.id,
        to: "quarantined",
        reason: "staff_quarantined",
        stats: { note: "console test" },
      }),
    );
    const detail = await getAdminPackDetail(packId, db);
    const row = detail.items.find((i) => i.id === computed.id)!;
    expect(row.trustStatus).toBe("quarantined");
    expect(row.trustRuleVersion).toBe(TRUST_RULE_VERSION);
    expect(row.trustStats).toEqual({ note: "console test" });
    expect(row.classApprovals).toBe(0);
    expect(row.trustHistory.map((h) => [h.from, h.to, h.reason])).toEqual([
      [null, "computed", "computed_lane"],
      ["computed", "quarantined", "staff_quarantined"],
    ]);
    expect(row.trustHistory.every((h) => h.ruleVersion === TRUST_RULE_VERSION)).toBe(true);
    const practiceRow = detail.items.find((i) => i.itemRefId === "itm1")!;
    expect(practiceRow.trustStatus).toBe("practice");
    expect(practiceRow.trustHistory).toHaveLength(1);
  });

  /** A runner whose checker and writer return fixed blind-solver answers (E1 follow-ups). */
  function pairRunner(
    checker: { answer: string; ambiguous?: boolean },
    writer: { answer: string; ambiguous?: boolean },
    calls: string[] = [],
  ) {
    return {
      async moderate() {
        return { ok: true as const, flagged: false };
      },
      async generate<T>(req: { purpose: string }) {
        calls.push(req.purpose);
        const out = req.purpose === "solve_check_writer" ? writer : checker;
        return {
          ok: true as const,
          value: { answer: out.answer, ambiguous: out.ambiguous ?? false, issue: null } as T,
          usage: { inTok: 0, outTok: 0 },
        };
      },
    } as unknown as Parameters<typeof recheckPackItemKey>[2] extends infer O
      ? O extends { runner?: infer R }
        ? R
        : never
      : never;
  }

  it("E1 follow-ups: the key re-check asks the writer and the checker once each; only both returning the key, unambiguous, restores the item", async () => {
    await enableMockAi();
    const cases: Array<
      [string, Parameters<typeof pairRunner>[0], Parameters<typeof pairRunner>[1], string]
    > = [
      ["both return the key", { answer: "opt_a" }, { answer: "opt_a" }, "key_right"],
      ["both agree on another answer", { answer: "opt_b" }, { answer: "opt_b" }, "key_wrong"],
      ["they disagree with each other", { answer: "opt_a" }, { answer: "opt_c" }, "key_wrong"],
      [
        "the checker flags ambiguity",
        { answer: "opt_a", ambiguous: true },
        { answer: "opt_a" },
        "key_wrong",
      ],
      [
        "the writer flags ambiguity",
        { answer: "opt_a" },
        { answer: "opt_a", ambiguous: true },
        "key_wrong",
      ],
    ];
    const items = [
      ...(await authorWithFixture("default")).items,
      ...(await authorWithFixture("default")).items,
    ];
    createdPackItemIds.push(...items.map((i) => i.id));
    const choiceItems = items.filter((i) => i.itemRefId === "itm1");
    expect(choiceItems.length).toBeGreaterThanOrEqual(cases.length);
    for (const [i, [name, checker, writer, expected]] of cases.entries()) {
      const item = choiceItems[i]!;
      await db.transaction((tx) =>
        changePackItemTrust(tx, { packItemId: item.id, to: "quarantined", reason: "disputes" }),
      );
      const calls: string[] = [];
      const res = await recheckPackItemKey(db, item.id, {
        runner: pairRunner(checker, writer, calls),
        cause: "disputes",
      });
      expect(res.outcome, name).toBe(expected);
      expect(calls.sort(), name).toEqual(["solve_check", "solve_check_writer"]);
      const [row] = await db.select().from(packItems).where(eq(packItems.id, item.id));
      expect(row!.trustStatus, name).toBe(expected === "key_right" ? "practice" : "retired");
    }
  });

  it("E1 follow-ups: a promoted item that meets a pull condition stays promoted and raises one staff flag on /console/packs", async () => {
    await enableMockAi();
    const c = await conceptWithTarget(await authorWithFixture("default"));
    await db.transaction((tx) =>
      changePackItemTrust(tx, {
        packItemId: c.target.id,
        to: "promoted",
        reason: "staff_promoted",
      }),
    );
    // Suspected wrong key at n >= 10: the strongest learners all pick opt_b.
    await seedLearners(
      c,
      Array.from({ length: 12 }, (_, i) =>
        i < 4
          ? { others: [true, true, true], target: { response: "opt_b", correct: false } }
          : { others: [false, false, i % 2 === 0], target: { response: "opt_a", correct: true } },
      ),
    );
    for (let run = 0; run < 2; run += 1) {
      const res = await evaluatePackItemTrust(db, c.target.id, { runner: new MockProvider() });
      expect(res.outcome).toBe("flagged");
    }
    const [item] = await db.select().from(packItems).where(eq(packItems.id, c.target.id));
    expect(item!.trustStatus).toBe("promoted");
    expect(item!.status).toBe("active");
    const staffFlags = await db
      .select()
      .from(flags)
      .where(and(eq(flags.sourceType, "pack_item"), eq(flags.sourceId, c.target.id)));
    expect(staffFlags).toHaveLength(1);
    expect(staffFlags[0]).toMatchObject({
      kind: "content_error",
      cohortId: null,
      studentId: null,
      status: "open",
    });
    expect(
      await db
        .select()
        .from(jobs)
        .where(eq(jobs.dedupeKey, `trust_recheck:${c.target.id}`)),
    ).toHaveLength(0);
    const detail = await getAdminPackDetail(c.target.packId, db);
    expect(detail.items.find((i) => i.id === c.target.id)!.staffFlags).toHaveLength(1);
    expect(detail.pack.staffFlagsCount).toBe(1);
    await db.delete(flags).where(eq(flags.id, staffFlags[0]!.id));
  });
});
