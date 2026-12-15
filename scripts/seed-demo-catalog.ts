/**
 * Demo catalog seed (14 Dec 2026): loads committed premade library topics from
 * `content/catalog/topics/` via `syncCatalog`, then idempotently seeds Ravi and Meera's demo
 * worlds and attempts through the real session engine (never writing concept_beliefs directly).
 *
 * - ravi: Heat in progress (first concept demonstrated, second concept in progress)
 * - meera: Physical and Chemical Changes done (all 3 concepts demonstrated) + Our Solar System
 *   world (beyond school, invisible to teacher)
 * - asha: untouched (empty cold start)
 * - kabir: untouched (pending consent)
 */
import { pathToFileURL } from "node:url";
import {
  assertDemoSeedAllowed,
  chapters,
  classItemApprovals,
  closeSqlClients,
  concepts,
  contentPacks,
  createStudentRepo,
  deterministicWorldId,
  eq,
  getDb,
  getItemInstance,
  inArray,
  loadRootEnv,
  packItems,
  users,
  worlds,
  type DbClient,
} from "../packages/db/src/index";
import { correctAnswerText, type ConceptId } from "../packages/domain/src/index";
import {
  catalogDir,
  committedCatalogTopicsDir,
  readCatalogTopicFiles,
} from "../apps/web/server/catalog/files";
import { catalogCourseId, syncCatalog } from "../apps/web/server/catalog/store";
import { areDraftsServable } from "../apps/web/server/runtime-policy";
import { extractItemViewFromStep } from "../apps/web/server/intel/runtime-helper";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  processSessionAttempt,
  startLearningSession,
} from "../apps/web/server/session/engine";

const COHORT_7A_ID = "coh_01J00000000000000000000001";
const MEERA_ID = "stu_01J00000000000000000000001";
const RAVI_ID = "stu_01J00000000000000000000008";

const HEAT_SLUG = "class-7-heat";
const PCC_SLUG = "class-7-physical-and-chemical-changes";
const SOLAR_SLUG = "class-7-our-solar-system";

async function ensureWorld(db: DbClient, studentId: string, courseId: string): Promise<string> {
  const worldId = deterministicWorldId(`${studentId}:${courseId}`);
  await db
    .insert(worlds)
    .values({
      id: worldId,
      studentId,
      courseId,
      status: "active",
      origin: "browsed",
      pinned: false,
      lastOpenedAt: new Date(),
    })
    .onConflictDoNothing();
  return worldId;
}

async function courseConceptIds(db: DbClient, courseId: string): Promise<string[]> {
  const rows = await db
    .select({ id: concepts.id })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
    .where(eq(chapters.courseId, courseId));
  return rows.map((r) => r.id);
}

/** Approves a concept's pack items for DEMO7A so class learners' attempts count as E1. */
async function approveConceptForDemoClass(
  db: DbClient,
  conceptId: string,
  teacherId: string,
): Promise<void> {
  const packs = await db
    .select({ id: contentPacks.id })
    .from(contentPacks)
    .where(eq(contentPacks.conceptId, conceptId));
  if (packs.length === 0) return;
  const items = await db
    .select({ id: packItems.id })
    .from(packItems)
    .where(
      inArray(
        packItems.packId,
        packs.map((p) => p.id),
      ),
    );
  for (const item of items) {
    await db
      .insert(classItemApprovals)
      .values({
        cohortId: COHORT_7A_ID,
        packItemId: item.id,
        approvedBy: teacherId,
      })
      .onConflictDoNothing();
  }
}

function correctAnswerForInstance(answer: unknown): string {
  if (answer && typeof answer === "object") {
    const a = answer as Record<string, unknown>;
    if (a.kind === "choice" && typeof a.key === "string") return a.key;
    if (a.kind === "multi_select" && Array.isArray(a.key)) return JSON.stringify(a.key);
    if (a.kind === "order" && Array.isArray(a.key)) return JSON.stringify(a.key);
    if (a.kind === "match" && a.key && typeof a.key === "object") return JSON.stringify(a.key);
    if (a.kind === "cloze" && Array.isArray(a.blanks)) {
      const firsts = (a.blanks as string[][]).map((b) => b[0] ?? "");
      return firsts.length === 1 ? (firsts[0] ?? "") : JSON.stringify(firsts);
    }
    if (a.kind === "quantity" && typeof a.value === "string") {
      const units = Array.isArray(a.acceptedUnits) ? (a.acceptedUnits as string[]) : [];
      return units.length > 0 ? `${a.value} ${units[0]}` : a.value;
    }
  }
  return correctAnswerText(deserializeAnswerSpec(answer));
}

async function answerConceptItems(
  db: DbClient,
  studentId: string,
  worldId: string,
  conceptId: string,
  targetCorrectCount: number,
  seedTag: string,
): Promise<void> {
  let answered = 0;
  let seq = 0;
  while (answered < targetCorrectCount) {
    const started = await startLearningSession(
      studentId,
      {
        mode: "learn",
        worldId,
        focusConceptId: conceptId as ConceptId,
        budgetS: 900,
      },
      db,
    );
    let step = started.initialStep;
    let guard = 0;
    while (step && answered < targetCorrectCount && guard < 30) {
      guard += 1;
      const view = extractItemViewFromStep(step);
      if (!view) {
        const adv = await advanceLearningSessionStep(studentId, started.session.id, db);
        step = adv.step!;
        if (adv.sessionCompleted || !step) break;
        continue;
      }
      const instance = await getItemInstance(db, view.id);
      if (!instance) break;
      const rawAnswer = correctAnswerForInstance(instance.answer);
      seq += 1;
      const tail = String(seq).padStart(12, "0");
      const res = await processSessionAttempt(
        studentId,
        started.session.id,
        {
          clientAttemptId: `de000000-${seedTag}-4000-8000-${tail}`,
          itemInstanceId: view.id,
          rawAnswer,
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1800,
        },
        db,
      );
      answered += 1;
      if (res.sessionCompleted || !res.nextStep) break;
      step = res.nextStep;
    }
    // End the session cleanly so no open session or pending tries linger.
    const repo = createStudentRepo(studentId, db);
    await repo.abandonActiveSessions();
  }
}

export async function seedDemoCatalog(db: DbClient = getDb()): Promise<void> {
  assertDemoSeedAllowed();
  // Never call a model during seeding.
  const prevProvider = process.env.LLM_PROVIDER;
  process.env.LLM_PROVIDER = "disabled";
  try {
    const dir = catalogDir();
    const files = readCatalogTopicFiles(committedCatalogTopicsDir(dir));
    const synced = await syncCatalog(db, dir, files);
    process.stdout.write(
      `demo-catalog: synced ${synced.planned} planned rows (${synced.loaded} loaded, ${synced.replaced} replaced, ${synced.unchanged} unchanged).\n`,
    );

    if (process.env.NODE_ENV === "production" && !areDraftsServable()) {
      process.stdout.write(
        "demo-catalog: skipping demo topic attempts in production (topics are draft until founders review).\n",
      );
      return;
    }

    const [teacher] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "teacher@demo.gaps"))
      .limit(1);
    const teacherId = teacher?.id;
    if (!teacherId) throw new Error("Demo teacher teacher@demo.gaps not found");

    const heatCourseId = catalogCourseId(HEAT_SLUG);
    const pccCourseId = catalogCourseId(PCC_SLUG);
    const solarCourseId = catalogCourseId(SOLAR_SLUG);

    const [heatConcepts, pccConcepts, solarConcepts] = await Promise.all([
      courseConceptIds(db, heatCourseId),
      courseConceptIds(db, pccCourseId),
      courseConceptIds(db, solarCourseId),
    ]);

    // 1. Ravi: Heat transfer in progress (1st concept demonstrated, 2nd concept in progress)
    if (heatConcepts.length >= 2) {
      const raviWorldId = await ensureWorld(db, RAVI_ID, heatCourseId);
      const raviRepo = createStudentRepo(RAVI_ID, db);
      const existing = await raviRepo.getConceptBelief(heatConcepts[0]!);
      if (existing?.status !== "demonstrated") {
        await approveConceptForDemoClass(db, heatConcepts[0]!, teacherId);
        await approveConceptForDemoClass(db, heatConcepts[1]!, teacherId);
        await answerConceptItems(db, RAVI_ID, raviWorldId, heatConcepts[0]!, 3, "a001");
        await answerConceptItems(db, RAVI_ID, raviWorldId, heatConcepts[1]!, 2, "a002");
      }
    }

    // 2. Meera: Physical and Chemical Changes done (all 3 concepts demonstrated)
    if (pccConcepts.length >= 3) {
      const meeraPccWorldId = await ensureWorld(db, MEERA_ID, pccCourseId);
      const meeraRepo = createStudentRepo(MEERA_ID, db);
      const lastBelief = await meeraRepo.getConceptBelief(pccConcepts[2]!);
      if (lastBelief?.status !== "demonstrated") {
        for (let i = 0; i < pccConcepts.length; i += 1) {
          const cid = pccConcepts[i]!;
          await approveConceptForDemoClass(db, cid, teacherId);
          await answerConceptItems(db, MEERA_ID, meeraPccWorldId, cid, 3, `b00${i + 1}`);
        }
      }
    }

    // 3. Meera: Our Solar System world (beyond school — E2 practice only, invisible to teacher)
    if (solarConcepts.length >= 1) {
      const meeraSolarWorldId = await ensureWorld(db, MEERA_ID, solarCourseId);
      const meeraRepo = createStudentRepo(MEERA_ID, db);
      const existingPractice = await meeraRepo.getPracticeStatus(solarConcepts[0]!);
      if (!existingPractice) {
        await answerConceptItems(db, MEERA_ID, meeraSolarWorldId, solarConcepts[0]!, 2, "c001");
      }
    }

    process.stdout.write("demo-catalog: seeded Ravi (Heat) and Meera (PCC + Solar System).\n");
  } finally {
    if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = prevProvider;
  }
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  loadRootEnv();
  seedDemoCatalog()
    .then(async () => {
      await closeSqlClients();
    })
    .catch(async (err) => {
      process.stderr.write(
        `demo-catalog FAILED: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      await closeSqlClients();
      process.exit(1);
    });
}
