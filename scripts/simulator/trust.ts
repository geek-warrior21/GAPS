import {
  attempts,
  categories,
  contentPacks,
  courses,
  eq,
  inArray,
  itemInstances,
  learningSessions,
  packItems,
  users,
  studentState,
  sql,
  type DbClient,
} from "../../packages/db/src/index";
import { MockProvider } from "../../packages/ai/src/index";
import { evidenceGradeForPackItem, isTrustStatus } from "../../packages/intelligence/src/index";
import { createRng } from "../../packages/domain/src/index";
import { authorCourseTopic } from "../../apps/web/server/intel/author";
import { replayStudentConceptsTx } from "../../apps/web/server/intel/promotion";
import { evaluatePackItemTrust, recheckPackItemKey } from "../../apps/web/server/intel/trust-eval";
import { countAuthoredTopic, inContext } from "./instrument";
import { letterTag } from "./learners";
import type { TrustObservation } from "./violations";

/**
 * Earned trust under simulation (§A20.14, I21). A mock-authored pack; some choice items get a
 * wrong stored key. Synthetic learners of varied ability answer every item: a learner who knows
 * the idea picks the true answer, which the wrong key marks "not yet". Then the trust rule runs.
 * Wrong-key items must be pulled and never graduate; right-key items graduate once enough answers
 * arrive.
 *
 * Attempts are written at the store layer, as earned-trust.test.ts does: sessions do not target
 * one item, and the rule reads only stored attempts.
 */

export interface TrustResult {
  readonly courseId: string | null;
  readonly rightKeyItems: number;
  readonly choiceItems?: number;
  readonly wrongKeyItems: number;
  readonly learners: number;
  readonly graduated: number;
  readonly pulled: number;
  readonly wronglyGraduated: number;
  readonly rightKeyNotGraduated: number;
  readonly outcomes: Record<string, number>;
  readonly observations: TrustObservation[];
  readonly note: string | null;
}

interface TrustItem {
  readonly id: string;
  readonly choice: ChoiceItem | null;
}

interface ChoiceItem {
  readonly id: string;
  readonly conceptId: string;
  readonly trueKey: string;
  readonly options: readonly string[];
  readonly rawKey: unknown;
}

function readChoice(row: typeof packItems.$inferSelect): ChoiceItem | null {
  if (row.kind !== "choice") return null;
  const key = row.key as unknown;
  const trueKey =
    typeof key === "string"
      ? key
      : key && typeof key === "object" && typeof (key as { key?: unknown }).key === "string"
        ? (key as { key: string }).key
        : null;
  const prompt = row.prompt as {
    input?: { choices?: Array<{ id?: unknown }> };
    options?: Array<{ id?: unknown }>;
  } | null;
  const opts = (prompt?.input?.choices ?? prompt?.options ?? [])
    .map((o) => (typeof o?.id === "string" ? o.id : null))
    .filter((v): v is string => v !== null);
  if (!trueKey || opts.length < 2) return null;
  return { id: row.id, conceptId: row.conceptId, trueKey, options: opts, rawKey: key };
}

function withKey(rawKey: unknown, newKey: string): unknown {
  if (typeof rawKey === "string") return newKey;
  return { ...(rawKey as Record<string, unknown>), key: newKey };
}

/**
 * Removes a simulator course and what authoring and sessions made under it (after its learners are
 * gone): item instances, edges, beliefs and practice rows on its concepts, then concepts, chapters,
 * the course. Mirrors the earned-trust test's cleanup.
 */
export async function deleteSimCourse(db: DbClient, courseId: string): Promise<void> {
  const conceptIds = sql`(SELECT c.id FROM concepts c JOIN chapters ch ON ch.id = c.chapter_id WHERE ch.course_id = ${courseId})`;
  await db.execute(sql`DELETE FROM attempts WHERE concept_id IN ${conceptIds}`);
  await db.execute(sql`DELETE FROM item_instances WHERE concept_id IN ${conceptIds}`);
  await db.execute(sql`DELETE FROM practice_status WHERE concept_id IN ${conceptIds}`);
  await db.execute(sql`DELETE FROM concept_beliefs WHERE concept_id IN ${conceptIds}`);
  await db.execute(
    sql`DELETE FROM concept_edges WHERE concept_id IN ${conceptIds} OR prereq_id IN ${conceptIds}`,
  );
  await db.execute(sql`DELETE FROM jobs WHERE dedupe_key = ${`author:${courseId}`}`);
  await db.execute(
    sql`DELETE FROM concepts WHERE chapter_id IN (SELECT id FROM chapters WHERE course_id = ${courseId})`,
  );
  await db.execute(sql`DELETE FROM chapters WHERE course_id = ${courseId}`);
  await db.delete(courses).where(eq(courses.id, courseId));
}

/**
 * A mock-authored generated course (topic map, author, solver, critic all mocked). Author-side calls
 * run with no learner in context; the learner-data check reads their inputs.
 */
export async function authorSimCourse(
  db: DbClient,
  courseId: string,
  title: string,
): Promise<string> {
  const [category] = await db.select().from(categories).limit(1);
  if (!category) return "no_category";
  const slug = title.toLowerCase().replace(/[^a-z]+/g, "-");
  await db.insert(courses).values({
    id: courseId,
    kind: "generated",
    categoryId: category.id,
    subjectId: null,
    title,
    studentTitle: title,
    description: "Simulator course",
    icon: "flame",
    gradeMin: 7,
    gradeMax: 7,
    status: "preparing",
    generatedTopicRef: slug,
    contentVersion: 1,
  });
  countAuthoredTopic();
  const res = await inContext(
    { studentId: null, learnerKind: null, path: "other", topicAuthoring: true },
    () =>
      authorCourseTopic(db, {
        courseId,
        canonicalTitle: title,
        slug,
        gradeBand: 7,
        createdFrom: "catalog",
        fallbackCategoryId: "earth-space",
        fallbackIcon: "flame",
        runner: new MockProvider(),
      }),
  );
  return res.status;
}

export async function runTrustPhase(
  db: DbClient,
  params: { readonly runTag: string; readonly seed: number; readonly learners: number },
): Promise<TrustResult & { readonly cleanup: () => Promise<void> }> {
  const rng = createRng((params.seed ^ 0x5eed) >>> 0);
  const courseId = `GEN-SIM-${params.runTag}`;
  const userIds: string[] = [];
  const cleanup = async () => {
    for (let i = 0; i < userIds.length; i += 200) {
      await db.delete(users).where(inArray(users.id, userIds.slice(i, i + 200)));
    }
    await deleteSimCourse(db, courseId);
  };
  const empty = (note: string): TrustResult & { cleanup: () => Promise<void> } => ({
    courseId: null,
    rightKeyItems: 0,
    wrongKeyItems: 0,
    learners: 0,
    graduated: 0,
    pulled: 0,
    wronglyGraduated: 0,
    rightKeyNotGraduated: 0,
    outcomes: {},
    observations: [],
    note,
    cleanup,
  });

  const authoredStatus = await authorSimCourse(db, courseId, `Simulator tiles ${params.runTag}`);
  if (authoredStatus !== "ready") return empty(`authoring ended ${authoredStatus}`);
  const packs = await db.select().from(contentPacks).where(eq(contentPacks.courseId, courseId));
  const rows = await db
    .select()
    .from(packItems)
    .where(
      inArray(
        packItems.packId,
        packs.map((p) => p.id),
      ),
    );
  // The concept with the most choice items carries the experiment. Every item of that concept is
  // answered (the rest-score needs the others); wrong keys go only into choice items, where a
  // learner who knows the idea picks a definite other option.
  const choiceCount = new Map<string, number>();
  for (const r of rows) {
    if (readChoice(r)) choiceCount.set(r.conceptId, (choiceCount.get(r.conceptId) ?? 0) + 1);
  }
  const conceptId = [...choiceCount.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  if (!conceptId) return empty("no choice items in the authored pack");
  const conceptItems: TrustItem[] = rows
    .filter((r) => r.conceptId === conceptId)
    .map((r) => ({ id: r.id, choice: readChoice(r) }));
  if (conceptItems.length < 4) return empty(`only ${conceptItems.length} items in one concept`);
  const choiceItems = conceptItems.filter((i) => i.choice !== null);

  // Inject: all but one choice item (at least 1) get a distractor as their stored key.
  const wrongCount = Math.max(1, choiceItems.length - 1);
  const wrongIds = new Set(choiceItems.slice(0, wrongCount).map((i) => i.id));
  const storedKey = new Map<string, string>();
  for (const it of choiceItems) {
    const c = it.choice!;
    if (wrongIds.has(it.id)) {
      const distractor = c.options.find((o) => o !== c.trueKey)!;
      storedKey.set(it.id, distractor);
      await db
        .update(packItems)
        .set({ key: withKey(c.rawKey, distractor) as object })
        .where(eq(packItems.id, it.id));
    } else {
      storedKey.set(it.id, c.trueKey);
    }
  }
  const instanceByItem = new Map<string, string>();
  for (const it of conceptItems) {
    const id = `itm_sim_${params.runTag}_${it.id.slice(-10)}`;
    const [row] = await db.select().from(packItems).where(eq(packItems.id, it.id));
    await db.insert(itemInstances).values({
      id,
      templateId: `pack:${it.id}`,
      templateVersion: 1,
      seed: 0,
      conceptId,
      source: "pack",
      packItemId: it.id,
      prompt: row!.prompt as object,
      answer: row!.key as object,
      hints: [],
      workedExample: {},
    });
    instanceByItem.set(it.id, id);
  }
  const grades = new Map<string, "E1" | "E2">();
  for (const it of conceptItems) {
    const [row] = await db
      .select({ trustStatus: packItems.trustStatus })
      .from(packItems)
      .where(eq(packItems.id, it.id));
    grades.set(
      it.id,
      evidenceGradeForPackItem({
        trustStatus: isTrustStatus(row!.trustStatus) ? row!.trustStatus : "practice",
        classApproved: false,
      }),
    );
  }

  let clock = Date.now() - 3 * 24 * 3600 * 1000;
  const year = new Date().getUTCFullYear();
  for (let l = 0; l < params.learners; l++) {
    const t = `${params.runTag}T${letterTag(l)}`;
    const studentId = `stu_sim_${t}`;
    userIds.push(studentId);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      displayName: `Sim ${t}`,
      email: `sim.${t.toLowerCase()}@example.test`,
      passwordHash: "unused",
      status: "active",
      birthYear: year - 25,
      birthMonth: 1,
    });
    await db.insert(studentState).values({
      studentId,
      stateVersion: 1,
      learnerLevel: "7",
      sparksTotal: 0,
      onboardedAt: new Date(),
    });
    const sessionId = `ses_sim_${t}`;
    await db.insert(learningSessions).values({
      id: sessionId,
      studentId,
      mode: "explore",
      focusConceptId: conceptId,
      status: "completed",
    });
    // Ability spread: knows each idea with probability 0.15 .. 0.95.
    const ability = 0.15 + 0.8 * (l / Math.max(1, params.learners - 1));
    let seq = 0;
    const rowsForLearner: Array<typeof attempts.$inferInsert> = [];
    for (const it of rng.shuffle(conceptItems)) {
      const knows = rng.next() < ability;
      const c = it.choice;
      const response = c
        ? knows
          ? c.trueKey
          : rng.pick(c.options.filter((o) => o !== c.trueKey))
        : knows
          ? "right"
          : "wrong";
      const correct = c ? response === storedKey.get(it.id) : knows;
      clock += 1000;
      rowsForLearner.push({
        id: `att_sim_${t}_${seq}`,
        sessionId,
        studentId,
        worldId: null,
        clientAttemptId: `sim_${t}_${seq}`,
        stepSeq: seq++,
        itemInstanceId: instanceByItem.get(it.id)!,
        conceptId,
        rawAnswer: response,
        outcome: correct ? "correct" : "incorrect",
        assistanceLevel: 0,
        evidenceGrade: grades.get(it.id)!,
        contentTier: "T3",
        tryNo: 1,
        mode: "explore",
        createdAt: new Date(clock),
      });
    }
    await db.insert(attempts).values(rowsForLearner);
  }
  await db.transaction((tx) =>
    replayStudentConceptsTx(
      tx,
      userIds.map((studentId) => ({ studentId, conceptId })),
    ),
  );

  const outcomes: Record<string, number> = {};
  const observations: TrustObservation[] = [];
  let graduated = 0;
  let pulled = 0;
  let wronglyGraduated = 0;
  let rightKeyNotGraduated = 0;
  for (const it of conceptItems) {
    const res = await inContext({ studentId: null, learnerKind: null, path: "other" }, () =>
      evaluatePackItemTrust(db, it.id, { runner: new MockProvider() }),
    );
    const label = `${wrongIds.has(it.id) ? "wrong_key" : "right_key"}:${res.outcome}`;
    outcomes[label] = (outcomes[label] ?? 0) + 1;
    if (res.outcome === "pulled") {
      // The re-check job the pull queues; its verdict must not put a wrong key back in service.
      await inContext({ studentId: null, learnerKind: null, path: "other" }, () =>
        recheckPackItemKey(db, it.id, { runner: new MockProvider(), cause: "simulator" }),
      );
    }
    const [row] = await db
      .select({ trustStatus: packItems.trustStatus })
      .from(packItems)
      .where(eq(packItems.id, it.id));
    const finalStatus = row?.trustStatus ?? "missing";
    observations.push({ packItemId: it.id, keyIsWrong: wrongIds.has(it.id), finalStatus });
    if (res.outcome === "graduated") graduated += 1;
    if (res.outcome === "pulled") pulled += 1;
    if (wrongIds.has(it.id) && ["graduated", "promoted", "computed"].includes(finalStatus)) {
      wronglyGraduated += 1;
    }
    if (!wrongIds.has(it.id) && !["graduated", "computed", "promoted"].includes(finalStatus)) {
      rightKeyNotGraduated += 1;
    }
  }
  return {
    courseId,
    rightKeyItems: conceptItems.length - wrongIds.size,
    choiceItems: choiceItems.length,
    wrongKeyItems: wrongIds.size,
    learners: params.learners,
    graduated,
    pulled,
    wronglyGraduated,
    rightKeyNotGraduated,
    outcomes,
    observations,
    note: null,
    cleanup,
  };
}
