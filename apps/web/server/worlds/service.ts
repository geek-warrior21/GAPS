import {
  buildTopicMapPrompt,
  normalizeTopicMapOutput,
  TopicMapOutputSchema,
  type LLMProvider,
} from "@gaps/ai";
import {
  CATEGORIES,
  CATEGORIES_BY_ID,
  CONCEPTS,
  EXPLORE_CATEGORY_SLUGS,
  ICON_SET,
  resolveCategorySlugFromGate,
} from "@gaps/content";
import type {
  BridgeLinkDto,
  CreateWorldRequest,
  CreateWorldResponse,
  MyMapResponse,
  MyMapWorldDto,
  PatchWorldRequest,
  WorldDetailResponse,
  WorldMapResponse,
  WorldsResponse,
  WorldSummaryDto,
} from "@gaps/contracts";
import {
  and,
  bossBattles,
  chapters,
  conceptEdges,
  concepts,
  courses,
  createOrUnarchiveWorld,
  createStudentRepo,
  eq,
  getCourseById,
  getDb,
  getStudentWorld,
  inArray,
  listStudentWorlds,
  not,
  updateStudentWorld,
  worlds,
  type DbClient,
  type WorldWithCourse,
} from "@gaps/db";
import { computeWorldProgress, entryConcept, focusConcept, makeId } from "@gaps/domain";
import { checkStudentAiPermission, createModelCaller, type ModelCaller } from "../ai/gateway";
import { cryptoRng } from "../auth/learner";
import { log } from "../log";
import { runTopicSafetyGate } from "../open-topic/topic-gate";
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

const EXPLORE_CATEGORY_SET = new Set<string>(EXPLORE_CATEGORY_SLUGS);
const ICON_ID_SET = new Set<string>(ICON_SET);

// Tracks in-flight background topic-map generation so tests can await deterministically.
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
export function buildWorldSummaryDto(
  row: WorldWithCourse,
  graph: LoadedCourseGraph,
  beliefRows: Awaited<ReturnType<ReturnType<typeof createStudentRepo>["getConceptBeliefs"]>>,
  dueReviewConceptIds: ReadonlySet<string>,
  studentLevel: string,
): WorldSummaryDto {
  const domainConcepts = toDomainConcepts(graph);
  const beliefMap = dbBeliefsToDomainMap(beliefRows);
  const progress = computeWorldProgress(beliefMap, domainConcepts);

  let next: WorldSummaryDto["next"] = null;
  if (row.course.status === "ready" && graph.ownConcepts.length > 0) {
    const focusId = focusConcept(
      { level: studentLevel, startConceptId: row.world.startConceptId },
      beliefMap,
      domainConcepts,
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

  return {
    worlds: worldRows.map((row) =>
      buildWorldSummaryDto(
        row,
        graphByCourse.get(row.course.id)!,
        beliefRows,
        dueConceptSet,
        studentLevel,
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
  const [graph, beliefRows, dueReviews, studentLevel, battles] = await Promise.all([
    loadCourseGraph(row.course.id, db),
    studentRepo.getConceptBeliefs(),
    studentRepo.getDueReviews(),
    deriveStudentLevel(db, studentId),
    studentRepo.listBossBattles(worldId),
  ]);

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
  );

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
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
  const [graph, beliefRows, studentWorlds] = await Promise.all([
    loadCourseGraph(row.course.id, db),
    studentRepo.getConceptBeliefs(),
    listStudentWorlds(db, studentId),
  ]);

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const worldByCourse = new Map(studentWorlds.map((w) => [w.course.id, w]));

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
  const [worldRows, beliefRows] = await Promise.all([
    listStudentWorlds(db, studentId),
    studentRepo.getConceptBeliefs(),
  ]);

  const beliefByConcept = new Map(beliefRows.map((b) => [b.conceptId, b]));
  const worldByCourse = new Map(worldRows.map((w) => [w.course.id, w]));
  const graphs = await Promise.all(
    worldRows.map(async (w) => [w.world.id, await loadCourseGraph(w.course.id, db)] as const),
  );
  const graphByWorld = new Map(graphs);

  const worldsSummary: MyMapWorldDto[] = worldRows.map((row) => {
    const graph = graphByWorld.get(row.world.id)!;
    let retained = 0;
    let demonstrated = 0;
    let developing = 0;
    let needsSupport = 0;
    let notAssessed = 0;

    for (const c of graph.ownConcepts) {
      const s = beliefByConcept.get(c.id)?.status ?? "not_assessed";
      if (s === "retained") retained++;
      else if (s === "demonstrated") demonstrated++;
      else if (s === "developing") developing++;
      else if (s === "needs_support") needsSupport++;
      else notAssessed++;
    }

    return {
      id: row.world.id,
      courseId: row.course.id,
      title: row.course.studentTitle,
      icon: row.course.icon,
      colour: row.category.colour,
      status: row.world.status as "active" | "paused" | "archived",
      courseStatus: row.course.status as "ready" | "preparing" | "unavailable",
      counts: {
        retained,
        demonstrated,
        developing,
        needsSupport,
        notAssessed,
        total: graph.ownConcepts.length,
      },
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

async function generateTopicMapForCourse(params: {
  readonly courseId: string;
  readonly worldId: string;
  readonly canonicalTitle: string;
  readonly studentId: string;
  readonly gradeBand: string;
  readonly fallbackCategoryId: string;
  readonly fallbackIcon: string;
  readonly db: DbClient;
  readonly caller: ModelCaller;
  readonly refSlug: string;
}): Promise<void> {
  const {
    courseId,
    worldId,
    canonicalTitle,
    gradeBand,
    fallbackCategoryId,
    fallbackIcon,
    db,
    caller,
    refSlug,
  } = params;

  const markUnavailable = async (reason: string) => {
    log.warn("worlds.topic_map_unavailable", { courseId, worldId, reason });
    await db.update(courses).set({ status: "unavailable" }).where(eq(courses.id, courseId));
    await db.update(worlds).set({ status: "archived" }).where(eq(worlds.id, worldId));
  };

  try {
    const prompt = buildTopicMapPrompt({
      gradeBand,
      canonicalTitle,
      curatedConceptIds: CONCEPTS.map((c) => c.id),
      exploreCategoryIds: EXPLORE_CATEGORY_SLUGS,
      iconIds: ICON_SET,
    });

    const genResult = await caller.generate({
      purpose: "topic_map",
      system: prompt.system,
      input: prompt.input,
      schema: TopicMapOutputSchema,
      maxOutputTokens: 1200,
      timeoutMs: 15000,
    });

    if (!genResult.ok) {
      await markUnavailable(genResult.reason);
      return;
    }

    const knownCuratedIds = new Set(CONCEPTS.map((c) => c.id));
    const normalized = normalizeTopicMapOutput(genResult.value, {
      exploreCategoryIds: EXPLORE_CATEGORY_SET,
      iconIds: ICON_ID_SET,
      fallbackCategoryId,
      fallbackIcon,
      knownCuratedConceptIds: knownCuratedIds,
    });

    if (!normalized.ok) {
      await markUnavailable(normalized.reason);
      return;
    }

    if (normalized.value.metadataFallbackUsed) {
      log.warn("worlds.topic_map_metadata_fallback", {
        courseId,
        issues: normalized.value.metadataIssues,
      });
    }

    const numericGrade = /^\d+$/.test(gradeBand) ? Number.parseInt(gradeBand, 10) : null;
    const gMin = numericGrade ?? 6;
    const gMax = numericGrade !== null ? Math.min(12, Math.max(gMin, numericGrade + 2)) : 12;

    const unitId = `${courseId}-U1`;
    const keyToConceptId = new Map<string, string>();
    normalized.value.concepts.forEach((c) => {
      keyToConceptId.set(c.key, `${courseId}-${c.key.toUpperCase()}`);
    });

    const conceptRowsToInsert = normalized.value.concepts.map((c, idx) => ({
      id: keyToConceptId.get(c.key)!,
      chapterId: unitId,
      source: "generated",
      verifiability: "rubric",
      objective: c.objective,
      title: c.title,
      studentTitle: c.studentTitle,
      description: c.objective,
      gradeMin: gMin,
      gradeMax: gMax,
      topoOrder: idx + 1,
    }));

    // Verify any referenced curated prerequisite IDs actually exist in the DB before inserting edges
    const curatedPrereqs = Array.from(
      new Set(
        normalized.value.concepts.flatMap((c) =>
          c.prerequisites.filter((p) => !keyToConceptId.has(p) && knownCuratedIds.has(p)),
        ),
      ),
    );
    const existingCuratedPrereqs =
      curatedPrereqs.length > 0
        ? new Set(
            (
              await db
                .select({ id: concepts.id })
                .from(concepts)
                .where(inArray(concepts.id, curatedPrereqs))
            ).map((r) => r.id),
          )
        : new Set<string>();

    const edgeRowsToInsert: Array<{ prereqId: string; conceptId: string }> = [];
    for (const c of normalized.value.concepts) {
      const targetId = keyToConceptId.get(c.key)!;
      for (const prereq of c.prerequisites) {
        const mapped = keyToConceptId.get(prereq);
        if (mapped) {
          edgeRowsToInsert.push({ prereqId: mapped, conceptId: targetId });
        } else if (existingCuratedPrereqs.has(prereq)) {
          edgeRowsToInsert.push({ prereqId: prereq, conceptId: targetId });
        }
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(chapters)
        .values({
          id: unitId,
          courseId,
          strand: refSlug,
          title: normalized.value.topic,
          ord: 1,
        })
        .onConflictDoNothing();

      await tx.insert(concepts).values(conceptRowsToInsert).onConflictDoNothing();

      if (edgeRowsToInsert.length > 0) {
        await tx.insert(conceptEdges).values(edgeRowsToInsert).onConflictDoNothing();
      }

      await tx
        .update(courses)
        .set({
          categoryId: normalized.value.categoryId,
          icon: normalized.value.icon,
          title: normalized.value.topic,
          studentTitle: normalized.value.topic,
          status: "ready",
        })
        .where(eq(courses.id, courseId));
    });

    const firstConceptId = conceptRowsToInsert[0]?.id ?? null;
    if (firstConceptId) {
      await db
        .update(worlds)
        .set({ focusConceptId: firstConceptId })
        .where(eq(worlds.courseId, courseId));
    }
  } catch (err) {
    log.error("worlds.topic_map_error", {
      courseId,
      error: err instanceof Error ? err.message : String(err),
    });
    await markUnavailable("unexpected_error").catch(() => undefined);
  }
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

  if ("courseId" in input) {
    const course = await getCourseById(db, input.courseId);
    if (!course) {
      throw new WorldServiceError("Course not found", 404, "COURSE_NOT_FOUND");
    }
    if (course.status === "unavailable") {
      throw new WorldServiceError("Course is not available", 409, "COURSE_UNAVAILABLE");
    }

    const graph = await loadCourseGraph(course.id, db);
    const domainConcepts = toDomainConcepts(graph);
    const initialFocus =
      course.status === "ready" ? entryConcept(domainConcepts, studentLevel) : null;

    const { world, created } = await createOrUnarchiveWorld(db, {
      id: newDomainId("world"),
      studentId,
      courseId: course.id,
      origin: input.origin,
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
      ),
    };
  }

  // Typed topic flow: reuse C3 topic safety gate (returns 403 when AI is disabled for student)
  const gateRes = await runTopicSafetyGate(studentId, input.topicText, studentLevel, db, {
    caller: deps.caller,
    provider: deps.provider,
    env,
    now: () => now,
  });

  if (gateRes.kind === "denied") {
    throw new WorldServiceError(
      "Typing your own topic requires AI help to be turned on.",
      403,
      "AI_NOT_AVAILABLE",
    );
  }
  if (gateRes.kind === "provider_error") {
    throw new WorldServiceError(
      "AI topic check is temporarily unavailable. Try picking a suggested world instead.",
      503,
      "AI_UNAVAILABLE",
    );
  }
  if (gateRes.outcome !== "allowed") {
    return {
      gated: true,
      checkId: gateRes.checkId,
      outcome: gateRes.outcome,
      message: gateRes.message ?? "Let's try a different topic.",
      offerSolveWithMe: gateRes.offerSolveWithMe,
    };
  }

  const canonicalTitle = (gateRes.canonicalTitle ?? input.topicText).trim().slice(0, 120);
  const refSlug = slugifyTopicRef(canonicalTitle);

  // Content is shared per canonical topic: reuse existing ready or preparing course if present.
  const [existingCourse] = await db
    .select()
    .from(courses)
    .where(and(eq(courses.generatedTopicRef, refSlug), not(eq(courses.status, "unavailable"))))
    .limit(1);

  if (existingCourse) {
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
      ),
    };
  }

  // Otherwise create preparing course + world immediately and start background map generation.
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

  const parsedGrade = /^\d+$/.test(studentLevel) ? Number.parseInt(studentLevel, 10) : null;

  await db.insert(courses).values({
    id: courseId,
    kind: "generated",
    categoryId: fallbackCategory.id,
    subjectId: null,
    title: canonicalTitle,
    studentTitle: canonicalTitle,
    description: `Explore ${canonicalTitle} one step at a time.`.slice(0, 140),
    icon: fallbackIcon,
    gradeMin: parsedGrade,
    gradeMax: parsedGrade !== null ? Math.min(12, Math.max(parsedGrade, parsedGrade + 2)) : null,
    status: "preparing",
    generatedTopicRef: refSlug,
    contentVersion: 1,
  });

  const { world, created } = await createOrUnarchiveWorld(db, {
    id: newDomainId("world"),
    studentId,
    courseId,
    origin: input.origin,
    lastOpenedAt: now,
  });

  const caller = deps.caller ?? createModelCaller({ db, studentId, provider: deps.provider, env });

  // Double check caller exists; checkStudentAiPermission already succeeded inside runTopicSafetyGate
  const permission = await checkStudentAiPermission(studentId, db, env);
  if (!permission.allowed && !deps.caller) {
    throw new WorldServiceError(
      "AI help is not available for this learner.",
      403,
      "AI_NOT_AVAILABLE",
    );
  }

  const loaded = await getStudentWorld(db, studentId, world.id);
  if (!loaded) {
    throw new WorldServiceError("Failed to load preparing world", 500, "WORLD_LOAD_FAILED");
  }

  const genPromise = generateTopicMapForCourse({
    courseId,
    worldId: world.id,
    canonicalTitle,
    studentId,
    gradeBand: studentLevel,
    fallbackCategoryId: fallbackCategory.id,
    fallbackIcon,
    db,
    caller,
    refSlug,
  }).finally(() => {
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
