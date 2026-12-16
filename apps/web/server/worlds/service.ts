import { SERVER_TEXT, fillText } from "../server-text";
import { TOPIC_GATE_REFS } from "../copy";
import { refText } from "../message-ref";
import { SERVER_ERRORS } from "../server-errors";
import enMessages from "@/messages/en.json" with { type: "json" };
import messages from "../../messages/en.json" with { type: "json" };
import { metPracticeOnlyConcepts } from "./item-supply";
import { assignedFocusFor } from "./assigned-focus";
import { TOPIC_GATE_PROMPT_VERSION, type LLMProvider } from "@gaps/ai";
import { CATEGORIES, CATEGORIES_BY_ID, resolveCategorySlugFromGate } from "@gaps/content";
import {
  AUTHOR_PROMPT_VERSION,
  normalizeGradeBand,
  type BridgeLinkDto,
  type CreateWorldRequest,
  type CreateWorldResponse,
  type MyMapResponse,
  type MyMapWorldDto,
  type PatchWorldRequest,
  type PracticeStatus,
  type WorldDetailResponse,
  type WorldMapResponse,
  type WorldsResponse,
  type WorldSummaryDto,
} from "@gaps/contracts";
import {
  bossBattles,
  cohorts,
  courses,
  courseTopics,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  getCourseById,
  getDb,
  getStudentWorld,
  isMethodV2FixtureWorldEnabled,
  listStudentWorlds,
  updateStudentWorld,
  type DbClient,
  type WorldWithCourse,
} from "@gaps/db";
import { refreshConceptIds } from "./refresh";
import {
  computeWorldProgress,
  entryConcept,
  focusConcept,
  makeId,
  type ConceptId,
} from "@gaps/domain";
import {
  checkExploreRequestPermissionAndBudget,
  createModelCaller,
  recordStudentExploreGeneration,
  type ModelCaller,
} from "../ai/gateway";
import { cryptoRng } from "../auth/learner";
import {
  ensureGeneratedCourseAuthoredOnOpen,
  findCanonicalTopicCourse,
  runPendingAuthorTopicJobForCourse,
} from "../intel/author";
import { enqueueJob } from "../intel/jobs";
import { runTopicSafetyGate } from "../open-topic/topic-gate";
import {
  courseAllowedForTier,
  getLearnerTopicTier,
  isCatalogSearchOnlyLearner,
} from "../explore/tier";
import { matchTypedTopic } from "../catalog/match";
import {
  courseOpenableCatalogOnly,
  recordTypedTopicOutcome,
  servedOutcomeForCourse,
} from "../catalog/outcomes";
import { resolveLearnerSchool } from "../classes/school";
import { slugifyTopicRef } from "./catalog";
import {
  computeWorldBossInfos,
  dbBeliefsToDomainMap,
  deriveStudentLevel,
  loadCourseGraph,
  toDomainConcepts,
  type LoadedCourseGraph,
} from "./course-graph";

export class WorldServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = "WORLD_ERROR") {
    super(message);
    this.name = "WorldServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CreateWorldDeps {
  readonly provider?: LLMProvider;
  readonly caller?: ModelCaller;
  readonly env?: Record<string, string | undefined>;
  readonly now?: () => Date;
}

// Tracks in-flight background topic authoring so tests can await deterministically.
const inflightCourseGenerations = new Map<string, Promise<void>>();

export async function whenCourseGenerationSettled(courseId: string): Promise<void> {
  const pending = inflightCourseGenerations.get(courseId);
  if (pending) {
    await pending;
  }
}

function newDomainId(entity: Parameters<typeof makeId>[0]): string {
  return makeId(entity, Date.now(), cryptoRng);
}

/** Maps a world+course DB row together with loaded graph & beliefs to WorldSummaryDto. */
/** The met practice-only concepts across these course graphs, for buildWorldSummaryDto. */
export async function metPracticeOnlyFor(
  db: DbClient,
  studentId: string,
  graphs: ReadonlyArray<{ readonly ownConcepts: ReadonlyArray<{ readonly id: string }> }>,
): Promise<Set<string>> {
  return metPracticeOnlyConcepts(
    db,
    studentId,
    graphs.flatMap((g) => g.ownConcepts.map((c) => c.id)),
  );
}

export function buildWorldSummaryDto(
  row: WorldWithCourse,
  graph: LoadedCourseGraph,
  beliefRows: Awaited<ReturnType<ReturnType<typeof createStudentRepo>["getConceptBeliefs"]>>,
  dueReviewConceptIds: ReadonlySet<string>,
  studentLevel: string,
  /** Practice-only concepts whose items the learner has met (item-supply.ts): never the next step. */
  metPracticeOnly: ReadonlySet<string> = new Set(),
  lastStudiedAt: Date | null = null,
): WorldSummaryDto {
  const domainConcepts = toDomainConcepts(graph);
  const beliefMap = dbBeliefsToDomainMap(beliefRows);
  const baseProgress = computeWorldProgress(beliefMap, domainConcepts);
  let inProgress = 0;
  for (const c of graph.ownConcepts) {
    const status = beliefMap[c.id as ConceptId]?.status ?? "not_assessed";
    const isDone = status === "demonstrated" || status === "retained" || metPracticeOnly.has(c.id);
    if (!isDone && (status === "developing" || status === "needs_support")) {
      inProgress++;
    }
  }
  const notStarted = Math.max(0, baseProgress.total - baseProgress.done - inProgress);
  const progress = {
    ...baseProgress,
    inProgress,
    notStarted,
  };

  let next: WorldSummaryDto["next"] = null;
  if (row.course.status === "ready" && graph.ownConcepts.length > 0) {
    // E5: a teacher's focus concept leads until the learner demonstrates it.
    const assignedFocus = assignedFocusFor(
      row.world,
      (id) => beliefMap[id as ConceptId]?.status,
      new Set(graph.ownConcepts.map((c) => c.id).filter((id) => !metPracticeOnly.has(id))),
    );
    const focusId =
      (assignedFocus as ConceptId | null) ??
      focusConcept(
        { level: studentLevel, startConceptId: row.world.startConceptId },
        beliefMap,
        domainConcepts.filter((c) => !metPracticeOnly.has(c.id)),
      );
    if (focusId !== "COURSE_COMPLETE") {
      const meta = graph.ownConcepts.find((c) => c.id === focusId);
      next = {
        conceptId: focusId,
        studentTitle: meta?.studentTitle ?? focusId,
        status: beliefMap[focusId]?.status ?? "not_assessed",
      };
    }
  }

  let reviewsDue = 0;
  for (const c of graph.ownConcepts) {
    if (dueReviewConceptIds.has(c.id)) {
      reviewsDue++;
    }
  }

  return {
    id: row.world.id,
    courseId: row.course.id,
    title: row.course.studentTitle,
    icon: row.course.icon,
    colour: row.category.colour,
    category: {
      id: row.category.id,
      title: row.category.title,
      group: row.category.group as "school" | "explore",
      colour: row.category.colour,
      icon: row.category.icon,
    },
    status: row.world.status as "active" | "paused" | "archived",
    origin: row.world.origin as WorldSummaryDto["origin"],
    pinned: row.world.pinned,
    courseStatus: row.course.status as "ready" | "preparing" | "unavailable",
    kind: row.course.kind as "curated" | "generated",
    progress,
    next,
    reviewsDue,
    quickCheckDoneAt: row.world.quickCheckDoneAt ? row.world.quickCheckDoneAt.toISOString() : null,
    lastOpenedAt: row.world.lastOpenedAt ? row.world.lastOpenedAt.toISOString() : null,
    lastStudiedAt: lastStudiedAt ? lastStudiedAt.toISOString() : null,
    assigned: row.world.assignmentId !== null,
  };
}

/** Returns worlds owned by the student (active and paused by default; archived when includeArchived is set). */
export async function listMyWorlds(
  studentId: string,
  db: DbClient = getDb(),
  options: { readonly includeArchived?: boolean } = {},
): Promise<WorldsResponse> {
  const studentRepo = createStudentRepo(studentId, db);
  const [worldRows, beliefRows, dueReviews, studentLevel] = await Promise.all([
    listStudentWorlds(db, studentId, { includeArchived: options.includeArchived }),
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
  ]);

  const dueConceptSet = new Set(dueReviews.map((r) => r.conceptId));
  const uniqueCourseIds = Array.from(new Set(worldRows.map((w) => w.course.id)));
  const graphs = await Promise.all(
    uniqueCourseIds.map(async (cid) => [cid, await loadCourseGraph(cid, db)] as const),
  );
  const graphByCourse = new Map(graphs);
  const metAll = await metPracticeOnlyFor(
    db,
    studentId,
    graphs.map(([, g]) => g),
  );

  return {
    worlds: worldRows.map((row) =>
      buildWorldSummaryDto(
        row,
        graphByCourse.get(row.course.id)!,
        beliefRows,
        dueConceptSet,
        studentLevel,
        metAll,
      ),
    ),
  };
}

/** Sets lastOpenedAt when a student opens a world or starts a session in it. */
export async function markWorldOpened(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  await updateStudentWorld(db, studentId, worldId, { lastOpenedAt: now });
}

/** Returns full world header, units, concepts with status, eligible unit bosses, and continue step. */
export async function getWorldDetail(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<WorldDetailResponse> {
  const row = await getStudentWorld(db, studentId, worldId);
  if (!row) {
    throw new WorldServiceError("World not found", 404, "WORLD_NOT_FOUND");
  }

  await markWorldOpened(studentId, worldId, db);
  const refreshedRow: WorldWithCourse = {
    ...row,
    world: { ...row.world, lastOpenedAt: new Date() },
  };

  const studentRepo = createStudentRepo(studentId, db);
  const [beliefRows, practiceRows, dueReviews, studentLevel, battles] = await Promise.all([
    studentRepo.getConceptBeliefs(),
    studentRepo.getPracticeStatuses(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
    studentRepo.listBossBattles(worldId),
  ]);

  // §A20.6: Re-author pre-I6 generated courses on open when packs lack §A12 minimums.
  await ensureGeneratedCourseAuthoredOnOpen(db, {
    courseId: row.course.id,
    courseKind: row.course.kind,
    courseStatus: row.course.status,
    gradeBand: studentLevel,
  });

  const graph = await loadCourseGraph(row.course.id, db);

  // Also include legacy null-worldId battles when world matches so migrated students preserve boss trophies.
  const allBattles =
    battles.length > 0
      ? battles
      : await db.select().from(bossBattles).where(eq(bossBattles.studentId, studentId));

  const dueConceptSet = new Set(dueReviews.map((r) => r.conceptId));
  const summary = buildWorldSummaryDto(
    refreshedRow,
    graph,
    beliefRows,
    dueConceptSet,
    studentLevel,
    await metPracticeOnlyFor(db, studentId, [graph]),
  );

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const practiceByConcept = new Map(
    practiceRows.map((p) => [p.conceptId, p.status as PracticeStatus]),
  );
  const refreshing = await refreshConceptIds(db, studentId, beliefRows);
  const units = graph.units.map((u) => {
    const unitConcepts = graph.ownConcepts
      .filter((c) => c.unitId === u.id)
      .map((c) => {
        const b = beliefByConcept.get(c.id);
        return {
          id: c.id,
          unitId: u.id,
          title: c.title,
          studentTitle: c.studentTitle,
          description: c.description,
          topoOrder: c.topoOrder,
          status: (b?.status ?? "not_assessed") as WorldSummaryDto["next"] extends null
            ? never
            : "not_assessed" | "needs_support" | "developing" | "demonstrated" | "retained",
          reliability: (b?.reliability ?? "missing") as
            "missing" | "stale" | "conflicting" | "supported",
          practiceStatus: (practiceByConcept.get(c.id) ?? "unexplored") as PracticeStatus,
          conceptSource: c.source,
          ...(refreshing.has(c.id) ? { refresh: true } : {}),
        };
      });
    return {
      id: u.id,
      title: u.title,
      ord: u.ord,
      concepts: unitConcepts,
    };
  });

  const bosses = computeWorldBossInfos(worldId, graph, beliefRows, allBattles);

  return {
    world: summary,
    description: row.course.description,
    units,
    bosses,
    continueStep: summary.next,
    isCourseComplete:
      row.course.status === "ready" && graph.ownConcepts.length > 0 && summary.next === null,
  };
}

/** Updates a student's world status (active | paused | archived) or pin state. Archiving never deletes evidence. */
export async function patchWorld(
  studentId: string,
  worldId: string,
  input: PatchWorldRequest,
  db: DbClient = getDb(),
): Promise<WorldSummaryDto> {
  const existing = await getStudentWorld(db, studentId, worldId);
  if (!existing) {
    throw new WorldServiceError("World not found", 404, "WORLD_NOT_FOUND");
  }
  // E5: while a world is assigned the learner can take a break from it but not put it away.
  if (input.status === "archived" && existing.world.assignmentId !== null) {
    throw new WorldServiceError(messages.worlds.assignedStays, 409, "WORLD_ASSIGNED");
  }

  const updated = await updateStudentWorld(db, studentId, worldId, {
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
  });
  if (!updated) {
    throw new WorldServiceError("World not found", 404, "WORLD_NOT_FOUND");
  }

  const studentRepo = createStudentRepo(studentId, db);
  const [graph, beliefRows, dueReviews, studentLevel] = await Promise.all([
    loadCourseGraph(existing.course.id, db),
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
  ]);

  return buildWorldSummaryDto(
    { ...existing, world: updated },
    graph,
    beliefRows,
    new Set(dueReviews.map((r) => r.conceptId)),
    studentLevel,
    await metPracticeOnlyFor(db, studentId, [graph]),
  );
}

/** Returns per-world concept map nodes (including external bridge prerequisites), edges, and units. */
export async function getWorldMap(
  studentId: string,
  worldId: string,
  db: DbClient = getDb(),
): Promise<WorldMapResponse> {
  const row = await getStudentWorld(db, studentId, worldId);
  if (!row) {
    throw new WorldServiceError("World not found", 404, "WORLD_NOT_FOUND");
  }

  const studentRepo = createStudentRepo(studentId, db);
  const [graph, beliefRows, practiceRows, studentWorlds] = await Promise.all([
    loadCourseGraph(row.course.id, db),
    studentRepo.getConceptBeliefs(),
    studentRepo.getPracticeStatuses(),
    listStudentWorlds(db, studentId),
  ]);

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const practiceByConcept = new Map(
    practiceRows.map((p) => [p.conceptId, p.status as PracticeStatus]),
  );
  const worldByCourse = new Map(studentWorlds.map((w) => [w.course.id, w]));
  const refreshing = await refreshConceptIds(db, studentId, beliefRows);

  const nodes = graph.allConcepts.map((c) => {
    const b = beliefByConcept.get(c.id);
    const bridgeWorld = c.bridgeCourseId ? worldByCourse.get(c.bridgeCourseId) : undefined;
    return {
      id: c.id,
      unitId: c.unitId,
      title: c.title,
      studentTitle: c.studentTitle,
      description: c.description,
      topoOrder: c.topoOrder,
      status: (b?.status ?? "not_assessed") as WorldMapResponse["nodes"][number]["status"],
      reliability: (b?.reliability ??
        "missing") as WorldMapResponse["nodes"][number]["reliability"],
      practiceStatus: (practiceByConcept.get(c.id) ?? "unexplored") as PracticeStatus,
      conceptSource: c.source,
      ...(refreshing.has(c.id) ? { refresh: true } : {}),
      independentN: b?.independentN ?? 0,
      independentCorrectN: b?.independentCorrectN ?? 0,
      prereqIds: [...c.prereqIds],
      isBridge: c.isBridge,
      ...(c.isBridge
        ? {
            bridgeCourseId: c.bridgeCourseId,
            bridgeWorldId: bridgeWorld?.world.id ?? null,
            bridgeWorldTitle: bridgeWorld?.course.studentTitle ?? c.bridgeCourseTitle ?? null,
          }
        : {}),
    };
  });

  return {
    worldId: row.world.id,
    courseId: row.course.id,
    title: row.course.studentTitle,
    colour: row.category.colour,
    icon: row.course.icon,
    units: graph.units.map((u) => ({ id: u.id, title: u.title, ord: u.ord })),
    nodes,
    edges: [...graph.edges],
  };
}

/** Returns My Map: per-world state counts and cross-world bridge links between the student's worlds. */
export async function getMyMap(studentId: string, db: DbClient = getDb()): Promise<MyMapResponse> {
  const studentRepo = createStudentRepo(studentId, db);
  const [worldRows, beliefRows, practiceRows] = await Promise.all([
    listStudentWorlds(db, studentId),
    studentRepo.getConceptBeliefs(),
    studentRepo.getPracticeStatuses(),
  ]);

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const practiceByConcept = new Map(
    practiceRows.map((p) => [p.conceptId, p.status as PracticeStatus]),
  );
  const worldByCourse = new Map(worldRows.map((w) => [w.course.id, w]));
  const graphs = await Promise.all(
    worldRows.map(async (w) => [w.world.id, await loadCourseGraph(w.course.id, db)] as const),
  );
  const graphByWorld = new Map(graphs);
  const refreshing = await refreshConceptIds(db, studentId, beliefRows);

  const worldsSummary: MyMapWorldDto[] = worldRows.map((row) => {
    const graph = graphByWorld.get(row.world.id)!;
    let retained = 0;
    let demonstrated = 0;
    let developing = 0;
    let needsSupport = 0;
    let notAssessed = 0;
    let pUnexplored = 0;
    let pExplored = 0;
    let pPractising = 0;
    let pConfident = 0;
    let refreshCount = 0;

    for (const c of graph.ownConcepts) {
      if (refreshing.has(c.id)) refreshCount++;
      const s = beliefByConcept.get(c.id)?.status ?? "not_assessed";
      if (s === "retained") retained++;
      else if (s === "demonstrated") demonstrated++;
      else if (s === "developing") developing++;
      else if (s === "needs_support") needsSupport++;
      else notAssessed++;

      // Practice states only while a concept has no mastery evidence: once E1 exists (a trusted
      // AI-made item, or curated work) the concept shows its normal state (§A20.14, E1.5).
      const ps =
        s === "not_assessed" ? (practiceByConcept.get(c.id) ?? "unexplored") : "unexplored";
      if (ps === "confident") pConfident++;
      else if (ps === "practising") pPractising++;
      else if (ps === "explored") pExplored++;
      else pUnexplored++;
    }

    return {
      id: row.world.id,
      courseId: row.course.id,
      title: row.course.studentTitle,
      icon: row.course.icon,
      colour: row.category.colour,
      status: row.world.status as "active" | "paused" | "archived",
      courseStatus: row.course.status as "ready" | "preparing" | "unavailable",
      kind: (row.course.kind === "generated" ? "generated" : "curated") as "curated" | "generated",
      counts: {
        retained,
        demonstrated,
        developing,
        needsSupport,
        notAssessed,
        total: graph.ownConcepts.length,
      },
      practiceCounts: {
        unexplored: pUnexplored,
        explored: pExplored,
        practising: pPractising,
        confident: pConfident,
        total: graph.ownConcepts.length,
      },
      refreshCount,
      lastOpenedAt: row.world.lastOpenedAt ? row.world.lastOpenedAt.toISOString() : null,
    };
  });

  const bridgeLinks: BridgeLinkDto[] = [];
  for (const row of worldRows) {
    const graph = graphByWorld.get(row.world.id)!;
    for (const edge of graph.edges) {
      const bridgeConcept = graph.bridgeConcepts.find((b) => b.id === edge.prereqId);
      if (!bridgeConcept?.bridgeCourseId) continue;
      const sourceWorld = worldByCourse.get(bridgeConcept.bridgeCourseId);
      if (!sourceWorld || sourceWorld.world.id === row.world.id) continue;
      bridgeLinks.push({
        fromWorldId: sourceWorld.world.id,
        toWorldId: row.world.id,
        conceptId: edge.prereqId,
        targetConceptId: edge.conceptId,
      });
    }
  }

  return { worlds: worldsSummary, bridgeLinks };
}

/** Creates or restores a student's world from a curated/existing courseId or an open topicText. */
export async function createWorldForStudent(
  studentId: string,
  input: CreateWorldRequest,
  db: DbClient = getDb(),
  deps: CreateWorldDeps = {},
): Promise<CreateWorldResponse> {
  const now = (deps.now ?? (() => new Date()))();
  const env = deps.env ?? process.env;
  const studentRepo = createStudentRepo(studentId, db);
  await studentRepo.ensureStudentState();
  const studentLevel = await deriveStudentLevel(db, studentId);

  /** Opens (or restores) the learner's world for a course; no model call. */
  const openCourse = async (
    courseId: string,
    origin: CreateWorldRequest["origin"],
  ): Promise<CreateWorldResponse> => {
    const course = await getCourseById(db, courseId);
    // B1: an adult-tier generated topic does not exist for an under-18 learner.
    if (
      !course ||
      (course.id.startsWith("FIXTURE-") &&
        !isMethodV2FixtureWorldEnabled(env as NodeJS.ProcessEnv)) ||
      !(await courseAllowedForTier(course.id, await getLearnerTopicTier(studentId, db), db))
    ) {
      throw new WorldServiceError("Course not found", 404, "COURSE_NOT_FOUND");
    }
    if (course.status === "unavailable") {
      throw new WorldServiceError("Course is not available", 409, "COURSE_UNAVAILABLE");
    }
    // A3 (Session 15): a catalog-only learner opens curated courses and catalog topics reviewed
    // for under-13 use, never another generated topic.
    if (
      course.kind !== "curated" &&
      !(
        course.id.startsWith("FIXTURE-") && isMethodV2FixtureWorldEnabled(env as NodeJS.ProcessEnv)
      ) &&
      (await isCatalogSearchOnlyLearner(studentId, db)) &&
      !(await courseOpenableCatalogOnly(db, course.id))
    ) {
      throw new WorldServiceError("Course not found", 404, "COURSE_NOT_FOUND");
    }

    const graph = await loadCourseGraph(course.id, db);
    const domainConcepts = toDomainConcepts(graph);
    const initialFocus =
      course.status === "ready" ? entryConcept(domainConcepts, studentLevel) : null;

    const { world, created } = await createOrUnarchiveWorld(db, {
      id: newDomainId("world"),
      studentId,
      courseId: course.id,
      origin,
      focusConceptId: initialFocus,
      lastOpenedAt: now,
      reactivatePaused: true,
    });

    const loaded = await getStudentWorld(db, studentId, world.id);
    if (!loaded) {
      throw new WorldServiceError("Failed to load created world", 500, "WORLD_LOAD_FAILED");
    }
    const [beliefRows, dueReviews] = await Promise.all([
      studentRepo.getConceptBeliefs(),
      studentRepo.getDueReviews(),
    ]);

    return {
      gated: false,
      created,
      world: buildWorldSummaryDto(
        loaded,
        graph,
        beliefRows,
        new Set(dueReviews.map((r) => r.conceptId)),
        studentLevel,
        await metPracticeOnlyFor(db, studentId, [graph]),
      ),
    };
  };

  if ("courseId" in input) {
    const response = await openCourse(input.courseId, input.origin);
    // Session 15: a topic picked from "Ready now" for a typed topic is served from the catalog
    // (or reuses another learner's topic).
    if (input.origin === "typed") {
      await recordTypedTopicOutcome(db, await servedOutcomeForCourse(db, input.courseId), now);
    }
    return response;
  }

  // Class learners require cohort explore_requests_enabled before typing a new topic (§A13).
  const studentRow = await resolveLearnerSchool(studentId, db);
  if (studentRow.cohortId) {
    const [cohortRow] = await db
      .select({
        exploreEnabled: cohorts.exploreEnabled,
        exploreRequestsEnabled: cohorts.exploreRequestsEnabled,
      })
      .from(cohorts)
      .where(eq(cohorts.id, studentRow.cohortId))
      .limit(1);
    if (!cohortRow?.exploreEnabled || !cohortRow?.exploreRequestsEnabled) {
      throw new WorldServiceError(
        SERVER_ERRORS.exploreRequestsOff,
        403,
        "EXPLORE_REQUESTS_DISABLED",
      );
    }
  }

  // Session 15: catalog first. A typed topic that names a catalog topic exactly opens it with no
  // model call (the topic gate is skipped: catalog titles are syllabus names). Close matches are
  // offered by GET /api/v1/catalog/match before the screen posts here; skipCatalog means the
  // learner saw them and asked for something else.
  const catalogSearchOnly = await isCatalogSearchOnlyLearner(studentId, db);
  if (!input.skipCatalog) {
    const band = normalizeGradeBand(studentLevel);
    const [exact] = (
      await matchTypedTopic(db, {
        text: input.topicText,
        learnerLevel: typeof band === "number" ? band : null,
        tier: await getLearnerTopicTier(studentId, db),
        reviewedOnly: catalogSearchOnly,
      })
    ).filter((m) => m.exact);
    if (exact) {
      const response = await openCourse(exact.courseId, input.origin);
      await recordTypedTopicOutcome(db, "catalog", now);
      return response;
    }
  }

  // A3 and Session 16 (A1): a catalog-only learner (under 13 without a class, under 13 in a class
  // whose teacher has not allowed typed topics, or a catalog_only class) never generates: no gate,
  // no model call. Their screens search the catalog instead.
  if (catalogSearchOnly) {
    throw new WorldServiceError(SERVER_ERRORS.typedTopicNeedsAi, 403, "AI_NOT_AVAILABLE");
  }

  // Typed topic flow: reuse C3 topic safety gate (returns 403 when AI is disabled for student)
  const gateRes = await runTopicSafetyGate(studentId, input.topicText, studentLevel, db, {
    caller: deps.caller,
    provider: deps.provider,
    env,
    now: () => now,
  });

  if (gateRes.kind === "denied") {
    throw new WorldServiceError(SERVER_ERRORS.typedTopicNeedsAi, 403, "AI_NOT_AVAILABLE");
  }
  if (gateRes.kind === "provider_error") {
    throw new WorldServiceError(SERVER_ERRORS.aiTopicCheckUnavailable, 503, "AI_UNAVAILABLE");
  }
  if (gateRes.outcome !== "allowed") {
    await recordTypedTopicOutcome(db, "gated", now);
    return {
      gated: true,
      checkId: gateRes.checkId,
      outcome: gateRes.outcome,
      // A gate with no line of its own gets the blocked line.
      message: refText(gateRes.messageRef ?? TOPIC_GATE_REFS.blocked),
      messageRef: gateRes.messageRef ?? TOPIC_GATE_REFS.blocked,
      offerSolveWithMe: gateRes.offerSolveWithMe,
      recommendations: [...gateRes.recommendations],
    };
  }

  const canonicalTitle = (gateRes.canonicalTitle ?? input.topicText).trim().slice(0, 120);
  const refSlug = slugifyTopicRef(canonicalTitle);
  const gradeBand = normalizeGradeBand(studentLevel);
  const locale = "en-IN";

  // Canonical caching (§A12 / §A19 / §A20.2): reuse course keyed on (slug, gradeBand, locale, version).
  const existingCourse = await findCanonicalTopicCourse(db, {
    slug: refSlug,
    gradeBand,
    locale,
  });

  if (existingCourse) {
    await recordTypedTopicOutcome(db, "existing", now);
    // B1: the gate just allowed this topic at the learner's tier; an adult-tier topic allowed for an
    // under-18 learner becomes under-18 (the strictest tier that allowed it).
    if (gateRes.tier === "under_18") {
      await db
        .update(courseTopics)
        .set({ policyTier: "under_18" })
        .where(eq(courseTopics.courseId, existingCourse.id));
    }
    const graph = await loadCourseGraph(existingCourse.id, db);
    const domainConcepts = toDomainConcepts(graph);
    const initialFocus =
      existingCourse.status === "ready" ? entryConcept(domainConcepts, studentLevel) : null;

    const { world, created } = await createOrUnarchiveWorld(db, {
      id: newDomainId("world"),
      studentId,
      courseId: existingCourse.id,
      origin: input.origin,
      focusConceptId: initialFocus,
      lastOpenedAt: now,
      reactivatePaused: true,
    });

    const loaded = await getStudentWorld(db, studentId, world.id);
    if (!loaded) {
      throw new WorldServiceError("Failed to load reused world", 500, "WORLD_LOAD_FAILED");
    }
    const [beliefRows, dueReviews] = await Promise.all([
      studentRepo.getConceptBeliefs(),
      studentRepo.getDueReviews(),
    ]);

    return {
      gated: false,
      created,
      world: buildWorldSummaryDto(
        loaded,
        graph,
        beliefRows,
        new Set(dueReviews.map((r) => r.conceptId)),
        studentLevel,
        await metPracticeOnlyFor(db, studentId, [graph]),
      ),
    };
  }

  // Enforce student & global Explore generation budgets before creating a new course (§A13).
  const budgetCheck = await checkExploreRequestPermissionAndBudget(studentId, db, env, now);
  if (!budgetCheck.allowed) {
    if (
      budgetCheck.reason === "student_explore_budget" ||
      budgetCheck.reason === "global_explore_budget"
    ) {
      throw new WorldServiceError(enMessages.worlds.budgetExceeded, 429, "EXPLORE_BUDGET_EXCEEDED");
    }
    if (budgetCheck.reason === "explore_requests_disabled") {
      throw new WorldServiceError(
        SERVER_ERRORS.exploreRequestsOff,
        403,
        "EXPLORE_REQUESTS_DISABLED",
      );
    }
    throw new WorldServiceError(SERVER_ERRORS.aiNotForLearner, 403, "AI_NOT_AVAILABLE");
  }

  // Otherwise create preparing course + course_topics + world immediately and run author_topic job.
  const fallbackCategoryId = resolveCategorySlugFromGate(gateRes.category);
  const fallbackCategory =
    CATEGORIES_BY_ID[fallbackCategoryId] ??
    CATEGORIES.find((c) => c.group === "explore") ??
    CATEGORIES[0]!;
  const fallbackIcon = fallbackCategory.icon;
  const suffix = newDomainId("world").slice(-6).toUpperCase();
  const shortCourseSlug =
    refSlug
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32)
      .replace(/-+$/g, "") || "TOPIC";
  const courseId = `GEN-${shortCourseSlug}-${suffix}`;

  const numericGrade = typeof gradeBand === "number" ? gradeBand : null;

  await db.transaction(async (tx) => {
    await tx.insert(courses).values({
      id: courseId,
      kind: "generated",
      categoryId: fallbackCategory.id,
      subjectId: null,
      title: canonicalTitle,
      studentTitle: canonicalTitle,
      description: fillText(SERVER_TEXT.typedTopicDescription, { title: canonicalTitle }).slice(
        0,
        140,
      ),
      icon: fallbackIcon,
      gradeMin: numericGrade,
      gradeMax: numericGrade,
      status: "preparing",
      generatedTopicRef: refSlug,
      contentVersion: 1,
    });

    await tx.insert(courseTopics).values({
      courseId,
      canonicalTitle,
      slug: refSlug,
      gradeBand: String(gradeBand),
      locale,
      createdFrom: "student",
      authorPromptVersion: AUTHOR_PROMPT_VERSION,
      policyTier: gateRes.tier,
      gatedPromptVersion: TOPIC_GATE_PROMPT_VERSION,
    });
  });

  const { world, created } = await createOrUnarchiveWorld(db, {
    id: newDomainId("world"),
    studentId,
    courseId,
    origin: input.origin,
    lastOpenedAt: now,
  });

  await recordStudentExploreGeneration(db, studentId, courseId, now);
  await recordTypedTopicOutcome(db, "generated", now);

  await enqueueJob(db, {
    kind: "author_topic",
    dedupeKey: `author:${courseId}`,
    payload: {
      courseId,
      worldId: world.id,
      canonicalTitle,
      slug: refSlug,
      gradeBand,
      locale,
      createdFrom: "student",
      fallbackCategoryId: fallbackCategory.id,
      fallbackIcon,
    },
  });

  const loaded = await getStudentWorld(db, studentId, world.id);
  if (!loaded) {
    throw new WorldServiceError("Failed to load preparing world", 500, "WORLD_LOAD_FAILED");
  }

  // Invariant I14: C4-C7 author caller carries NO learner ID or context.
  const authorRunner = deps.provider
    ? createModelCaller({ db, provider: deps.provider, env })
    : (deps.caller ?? createModelCaller({ db, env }));

  const genPromise = runPendingAuthorTopicJobForCourse(db, courseId, authorRunner, env)
    .then(() => undefined)
    .finally(() => {
      inflightCourseGenerations.delete(courseId);
    });
  inflightCourseGenerations.set(courseId, genPromise);

  const emptyGraph = await loadCourseGraph(courseId, db);
  const [beliefRows, dueReviews] = await Promise.all([
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
  ]);

  return {
    gated: false,
    created,
    world: buildWorldSummaryDto(
      loaded,
      emptyGraph,
      beliefRows,
      new Set(dueReviews.map((r) => r.conceptId)),
      studentLevel,
    ),
  };
}
