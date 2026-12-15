import {
  type AuthorPipelineRunner,
  buildMockAuthorPackPayload,
  PATTERN_SAMPLE_SEED,
  patternItem,
  runAuthorTopicPipeline,
  runPackAuthorPipeline,
  type RunAuthorTopicPipelineResult,
  type RunPackAuthorPipelineResult,
} from "@gaps/ai";
import {
  CATEGORIES,
  CATEGORIES_BY_ID,
  CONCEPTS,
  EXPLORE_CATEGORY_SLUGS,
  ICON_SET,
} from "@gaps/content";
import {
  AUTHOR_PROMPT_VERSION,
  type AuthorPackInput,
  type AuthorTopicMapInput,
  type ItemViewDto,
  normalizeGradeBand,
  type PackAuthorOutput,
  type PackItem,
  type PackPattern,
  type RichTextDto,
  type SnapshotGradeBand,
  type TopicFileV2,
} from "@gaps/contracts";
import {
  and,
  asc,
  chapters,
  conceptEdges,
  concepts,
  contentPacks,
  courses,
  courseTopics,
  eq,
  inArray,
  isNull,
  jobs,
  not,
  packExplanations,
  packItems,
  packMisconceptions,
  sql,
  syncV2TopicFileToDb,
  worlds,
  type DbClient,
  type SyncedV2Topic,
} from "@gaps/db";
import { checkStaffAiPermission, createModelCaller } from "../ai/gateway";
import { recordAuthoredTrust } from "./trust-store";
import { log } from "../log";
import { slugifyTopicRef } from "../worlds/catalog";
import { refreshCuratedCatalogHash } from "../catalog/curated";
import { makeIntelId, type IntelIdPrefix } from "./ids";
import { enqueueJob, type JobRow } from "./jobs";

const EXPLORE_CATEGORY_SET = new Set<string>(EXPLORE_CATEGORY_SLUGS);
const ICON_ID_SET = new Set<string>(ICON_SET);
const CURATED_CONCEPT_ID_SET = new Set<string>(CONCEPTS.map((c) => c.id));

const inflightReauthor = new Map<string, Promise<boolean>>();

/** Client-safe Input spec for a PackItem (invariant I9: contains zero keys or distractorMap). */
export function buildPackClientInput(item: PackItem): ItemViewDto["input"] {
  switch (item.kind) {
    case "choice":
      return {
        kind: "choice",
        choices: item.options.map((o) => ({ id: o.id, label: [{ t: "text", v: o.label }] })),
      };
    case "multi_select":
      return {
        kind: "multi_select",
        choices: item.options.map((o) => ({ id: o.id, label: [{ t: "text", v: o.label }] })),
      };
    case "order":
      return {
        kind: "order",
        choices: item.options.map((o) => ({ id: o.id, label: [{ t: "text", v: o.label }] })),
      };
    case "match":
      return {
        kind: "match",
        leftItems: item.leftItems,
        rightOptions: item.rightOptions,
      };
    case "cloze":
      return {
        kind: "cloze",
        ...(item.wordBank ? { wordBank: [...item.wordBank] } : {}),
        blankCount: item.blanks.length,
      };
    case "quantity":
      return {
        kind: "quantity",
        units: [...item.acceptedUnits],
      };
  }
}

export function buildPackPromptSegments(item: PackItem): RichTextDto {
  if (item.kind === "cloze") {
    return [
      { t: "text", v: `${item.prompt} ${item.before}` },
      { t: "blank" },
      { t: "text", v: item.after },
    ];
  }
  return [{ t: "text", v: item.prompt }];
}

/** Server-only verification key payload for pack_items and item_instances.answer (never sent to client). */
export function buildPackServerKey(item: PackItem): Record<string, unknown> {
  switch (item.kind) {
    case "choice":
      return {
        kind: "choice",
        key: item.key,
        distractorMap: item.distractorMap,
      };
    case "multi_select":
      return {
        kind: "multi_select",
        key: item.key,
        distractorMap: item.distractorMap,
      };
    case "order":
      return {
        kind: "order",
        key: item.key,
      };
    case "match":
      return {
        kind: "match",
        key: item.key,
      };
    case "cloze":
      return {
        kind: "cloze",
        blanks: item.blanks,
      };
    case "quantity":
      return {
        kind: "quantity",
        value: item.value,
        acceptedUnits: item.acceptedUnits,
        ...(item.interval ? { interval: item.interval } : {}),
      };
  }
}

function serializePlain<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value));
}

function makeCourseIdFromSlug(refSlug: string, suffix: string): string {
  const shortCourseSlug =
    refSlug
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32)
      .replace(/-+$/g, "") || "TOPIC";
  return `GEN-${shortCourseSlug}-${suffix}`;
}

export function resolveFallbackExploreCategory(categoryHint?: string | null): {
  readonly id: string;
  readonly icon: string;
} {
  const normalized = (categoryHint ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (normalized && EXPLORE_CATEGORY_SET.has(normalized)) {
    const found = CATEGORIES_BY_ID[normalized];
    if (found) return { id: found.id, icon: found.icon };
  }
  const exploreCat = CATEGORIES.find((c) => c.group === "explore") ?? CATEGORIES[0]!;
  return { id: exploreCat.id, icon: exploreCat.icon };
}

/** Looks up a servable (ready or preparing) generated course sharing canonical slug + gradeBand + locale (§A12). */
export async function findCanonicalTopicCourse(
  db: DbClient,
  params: {
    readonly slug: string;
    readonly gradeBand: SnapshotGradeBand;
    readonly locale?: string;
  },
): Promise<{ readonly id: string; readonly status: string } | null> {
  const locale = params.locale ?? "en-IN";
  const gradeBandStr = String(params.gradeBand);

  const [exactMatch] = await db
    .select({ id: courses.id, status: courses.status })
    .from(courseTopics)
    .innerJoin(courses, eq(courses.id, courseTopics.courseId))
    .where(
      and(
        eq(courseTopics.slug, params.slug),
        eq(courseTopics.gradeBand, gradeBandStr),
        eq(courseTopics.locale, locale),
        eq(courseTopics.authorPromptVersion, AUTHOR_PROMPT_VERSION),
        not(eq(courses.status, "unavailable")),
      ),
    )
    .limit(1);

  if (exactMatch) {
    return exactMatch;
  }

  // Fallback only for genuine pre-I6 generated courses with NO course_topics metadata row
  const [legacyMatch] = await db
    .select({ id: courses.id, status: courses.status })
    .from(courses)
    .leftJoin(courseTopics, eq(courseTopics.courseId, courses.id))
    .where(
      and(
        eq(courses.generatedTopicRef, params.slug),
        isNull(courseTopics.courseId),
        not(eq(courses.status, "unavailable")),
      ),
    )
    .limit(1);

  return legacyMatch ?? null;
}

/** The rich-text hints and worked example stored with an item (and an item instance). */
export function packHints(item: PackItem): unknown {
  return item.hints.map((h) => [{ t: "text", v: h }]);
}
export function packWorkedExample(item: PackItem): unknown {
  return {
    steps: item.workedExample.steps.map((s) => [{ t: "text", v: s }]),
    result: [{ t: "text", v: item.workedExample.result }],
  };
}

/**
 * Every stored row of a concept kit (content standard v1): fixed questions and number patterns
 * (role question; a pattern is stored as its sample question plus the pattern itself), retrieval
 * items and challenges.
 */
export function packRows(pack: PackAuthorOutput): {
  readonly item: PackItem;
  readonly role: "question" | "retrieval" | "challenge";
  readonly pattern: PackPattern | null;
}[] {
  const patterns = pack.patterns.flatMap((pattern) => {
    const sample = patternItem(pattern, PATTERN_SAMPLE_SEED);
    return sample.ok ? [{ item: sample.item, role: "question" as const, pattern }] : [];
  });
  return [
    ...pack.items.map((item) => ({ item, role: "question" as const, pattern: null })),
    ...patterns,
    ...pack.retrieval.map((item) => ({ item, role: "retrieval" as const, pattern: null })),
    ...pack.challenge.map((item) => ({ item, role: "challenge" as const, pattern: null })),
  ];
}

async function persistConceptPackTx(
  tx: DbClient,
  params: {
    readonly courseId: string;
    readonly conceptId: string;
    readonly gradeBand: SnapshotGradeBand;
    readonly locale: string;
    readonly result: RunPackAuthorPipelineResult;
    /** Session 15: catalog files load with seeded ids (seededIntelIds). */
    readonly newId?: (prefix: IntelIdPrefix) => string;
  },
): Promise<string | null> {
  const { courseId, conceptId, gradeBand, locale, result } = params;
  const newId = params.newId ?? makeIntelId;
  const packId = newId("pck");

  const existingVersions = await tx
    .select({ version: contentPacks.version })
    .from(contentPacks)
    .where(eq(contentPacks.conceptId, conceptId));
  const nextVersion = existingVersions.reduce((acc, r) => Math.max(acc, r.version), 0) + 1;

  if (result.status !== "ready" || !result.pack) {
    await tx.insert(contentPacks).values({
      id: packId,
      courseId,
      conceptId,
      version: nextVersion,
      gradeBand: String(gradeBand),
      locale,
      authorPromptVersion: AUTHOR_PROMPT_VERSION,
      tier: "T4",
      reviewStatus: "retired",
      critic: serializePlain({
        criticOutput: result.criticOutput,
        failureReason: result.failureReason ?? "rejected",
        attempts: result.attempts,
      }) as Record<string, unknown>,
    });
    return null;
  }

  await tx.insert(contentPacks).values({
    id: packId,
    courseId,
    conceptId,
    version: nextVersion,
    gradeBand: String(gradeBand),
    locale,
    authorPromptVersion: AUTHOR_PROMPT_VERSION,
    tier: "T3",
    reviewStatus: "pending",
    critic: serializePlain({
      criticOutput: result.criticOutput,
      attempts: result.attempts,
      traces: result.traces,
    }) as Record<string, unknown>,
    kit: serializePlain({
      keyIdea: result.pack.keyIdea,
      hook: result.pack.hook,
      sequence: result.pack.sequence ?? [],
    }) as Record<string, unknown>,
  });

  const pack = result.pack;
  if (pack.misconceptions.length > 0) {
    await tx.insert(packMisconceptions).values(
      pack.misconceptions.map((mc) => ({
        id: newId("pkm"),
        packId,
        conceptId,
        code: mc.id,
        title: mc.title,
        studentFeedback: mc.studentFeedback,
        teacherNote: mc.teacherNote,
        refutation: mc.refutation,
        diagnosticItemRef: mc.diagnosticItemId,
      })),
    );
  }

  if (pack.explanations.length > 0) {
    await tx.insert(packExplanations).values(
      pack.explanations.map((exp) => ({
        id: newId("pkx"),
        packId,
        conceptId,
        route: exp.route,
        body: serializePlain([{ t: "text", v: exp.body }]) as unknown,
        visual: exp.visual ? (serializePlain(exp.visual) as unknown) : null,
      })),
    );
  }

  const auditByItemId = new Map(result.solverAudit.map((s) => [s.itemId, s]));
  const criticElByRef = new Map((result.criticOutput?.elements ?? []).map((e) => [e.ref, e]));

  const rows = packRows(pack);
  if (rows.length > 0) {
    const itemIds = rows.map(() => newId("pki"));
    await tx.insert(packItems).values(
      rows.map(({ item, role, pattern }, index) => ({
        id: itemIds[index]!,
        packId,
        conceptId,
        itemRefId: item.id,
        kind: item.kind,
        difficulty: item.difficulty,
        prompt: serializePlain({
          segments: buildPackPromptSegments(item),
          input: buildPackClientInput(item),
        }) as unknown,
        key: serializePlain(buildPackServerKey(item)) as unknown,
        distractorMap:
          "distractorMap" in item
            ? (serializePlain(item.distractorMap) as Record<string, unknown>)
            : {},
        hints: serializePlain(packHints(item)) as unknown,
        workedExample: serializePlain(packWorkedExample(item)) as unknown,
        visual: item.visual ? (serializePlain(item.visual) as unknown) : null,
        visualRole: "prompt",
        role,
        skill: item.skill,
        targets: serializePlain(item.targets) as unknown,
        pattern: pattern ? (serializePlain(pattern) as unknown) : null,
        solver: serializePlain(auditByItemId.get(item.id) ?? {}) as Record<string, unknown>,
        critic: serializePlain(criticElByRef.get(`item:${item.id}`) ?? {}) as Record<
          string,
          unknown
        >,
        tier: "T3",
        status: "active",
      })),
    );
    // Every item's trust history starts with the status it is stored with (I21, §A20.14): the
    // computed lane (E1.2; number patterns, content standard §6) or practice.
    const lanes = result.computedLane ?? {};
    await recordAuthoredTrust(
      tx,
      rows.map(({ item, pattern }, index) => {
        const lane = lanes[item.id];
        return lane
          ? {
              packItemId: itemIds[index]!,
              status: "computed" as const,
              reason: "computed_lane" as const,
              // Server-side only: the expression never reaches an item payload.
              stats: {
                lane,
                expression: pattern
                  ? pattern.answer.expression
                  : "expression" in item
                    ? (item.expression ?? null)
                    : null,
                solversAgreed: 2,
              },
            }
          : {
              packItemId: itemIds[index]!,
              status: "practice" as const,
              reason: "authored" as const,
            };
      }),
    );
  }

  // A2 (Session 16): a curated catalog topic's under-13 approval holds for its exact content.
  await refreshCuratedCatalogHash(tx, courseId);
  return packId;
}

export interface AuthorCourseTopicParams {
  readonly courseId: string;
  readonly worldId?: string;
  readonly canonicalTitle: string;
  readonly slug: string;
  readonly gradeBand: SnapshotGradeBand;
  readonly locale?: string;
  readonly createdFrom: "student" | "catalog";
  readonly fallbackCategoryId: string;
  readonly fallbackIcon: string;
  /** Must be created WITHOUT studentId when calling C4-C7 or uses zero-learner inputs (§I14). */
  readonly runner?: AuthorPipelineRunner;
  readonly env?: Record<string, string | undefined>;
}

/**
 * Executes the §A12 topic map (C4) + per-concept pack author (C5-C7) pipeline for a course
 * and persists T3 content packs (or rejects cleanly -> course unavailable / world archived).
 * Never accepts or forwards learner data (invariant I14).
 */
export async function authorCourseTopic(
  db: DbClient,
  params: AuthorCourseTopicParams,
): Promise<{ readonly status: "ready" | "rejected"; readonly failureReason?: string }> {
  const locale = params.locale ?? "en-IN";
  const env = params.env ?? process.env;
  const runner: AuthorPipelineRunner = params.runner ?? createModelCaller({ db, env });

  const markUnavailable = async (reason: string) => {
    log.warn("intel.author_course_unavailable", {
      courseId: params.courseId,
      worldId: params.worldId ?? null,
      reason,
    });
    await db.update(courses).set({ status: "unavailable" }).where(eq(courses.id, params.courseId));
    if (params.worldId) {
      await db.update(worlds).set({ status: "archived" }).where(eq(worlds.id, params.worldId));
    } else {
      await db
        .update(worlds)
        .set({ status: "archived" })
        .where(eq(worlds.courseId, params.courseId));
    }
  };

  try {
    const res = await runAuthorTopic({ ...params, locale, runner });
    const out = await persistAuthoredTopic(db, { ...params, locale }, res);
    if (out.status === "rejected") {
      await markUnavailable(out.failureCode ?? out.failureReason ?? "author_rejected");
    }
    return out.status === "ready"
      ? { status: "ready" }
      : { status: "rejected", failureReason: out.failureReason };
  } catch (err) {
    log.error("intel.author_course_error", {
      courseId: params.courseId,
      error: err instanceof Error ? err.message : String(err),
    });
    await markUnavailable("author_exception");
    return { status: "rejected", failureReason: "author_exception" };
  }
}

/**
 * Runs the §A12 topic map (C4) and the per-concept pack author, blind solvers and critic (C5–C7)
 * without storing anything. Its input is the title and grade band only: zero learner data (I14).
 */
export async function runAuthorTopic(params: {
  readonly canonicalTitle: string;
  readonly gradeBand: SnapshotGradeBand;
  readonly locale: string;
  readonly fallbackCategoryId: string;
  readonly fallbackIcon: string;
  readonly runner: AuthorPipelineRunner;
}): Promise<RunAuthorTopicPipelineResult> {
  // Strictly typed §I14 AuthorTopicMapInput (zero learner fields)
  const mapInput: AuthorTopicMapInput = {
    gradeBand: params.gradeBand,
    canonicalTitle: params.canonicalTitle,
    curatedConceptIds: CONCEPTS.map((c) => c.id),
    exploreCategoryIds: [...EXPLORE_CATEGORY_SLUGS],
    iconIds: [...ICON_SET],
  };
  return runAuthorTopicPipeline({
    mapInput,
    gradeBand: params.gradeBand,
    locale: params.locale,
    fallbackCategoryId: params.fallbackCategoryId,
    fallbackIcon: params.fallbackIcon,
    knownCuratedConceptIds: CURATED_CONCEPT_ID_SET,
    exploreCategoryIds: EXPLORE_CATEGORY_SET,
    iconIds: ICON_ID_SET,
    authorRunner: params.runner,
  });
}

export interface PersistAuthoredTopicOptions {
  /** Session 15: catalog files load with ids seeded from the slug and content hash. */
  readonly newId?: (prefix: IntelIdPrefix) => string;
  /** Session 15: a catalog topic keeps its plan subject instead of the map's category. */
  readonly categoryId?: string;
  /** Session 15: a catalog topic keeps its plan title ("Fractions (Class 7)"). */
  readonly title?: string;
}

/**
 * Stores a topic pipeline result for an existing course (units, concepts, edges, course_topics,
 * T3 packs and their trust history) in one transaction and marks the course ready. Writes nothing
 * and answers rejected when the pipeline rejected or no concept pack passed.
 */
export async function persistAuthoredTopic(
  db: DbClient,
  params: {
    readonly courseId: string;
    readonly slug: string;
    readonly gradeBand: SnapshotGradeBand;
    readonly locale: string;
    readonly createdFrom: "student" | "catalog";
  },
  res: RunAuthorTopicPipelineResult,
  options: PersistAuthoredTopicOptions = {},
): Promise<{
  readonly status: "ready" | "rejected";
  readonly failureReason?: string;
  readonly failureCode?: string;
}> {
  const locale = params.locale;
  if (res.status !== "ready" || !res.map) {
    return {
      status: "rejected",
      ...(res.failureReason ? { failureReason: res.failureReason } : {}),
      ...(res.failureCode ? { failureCode: res.failureCode } : {}),
    };
  }
  const readyConcepts = res.map.concepts.filter((c) => {
    const packRes = res.conceptPacks.find((p) => p.conceptKey === c.key);
    return packRes?.result.status === "ready";
  });
  if (readyConcepts.length === 0) {
    return {
      status: "rejected",
      failureReason: "No concept pack passed checks",
      failureCode: "all_packs_rejected",
    };
  }

  const numericGrade = typeof params.gradeBand === "number" ? params.gradeBand : null;
  const gMin = numericGrade ?? 6;
  const gMax = numericGrade ?? 12;

  const unitId = `${params.courseId}-U1`;
  const readyKeyToId = new Map<string, string>();
  for (const c of readyConcepts) {
    readyKeyToId.set(c.key, `${params.courseId}-${c.key.toUpperCase()}`);
  }

  const curatedPrereqs = Array.from(
    new Set(
      readyConcepts.flatMap((c) =>
        c.prerequisites.filter((p) => !readyKeyToId.has(p) && CURATED_CONCEPT_ID_SET.has(p)),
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

  const edgeRows: Array<{ prereqId: string; conceptId: string }> = [];
  for (const c of readyConcepts) {
    const targetId = readyKeyToId.get(c.key)!;
    for (const prereq of c.prerequisites) {
      const local = readyKeyToId.get(prereq);
      if (local) {
        edgeRows.push({ prereqId: local, conceptId: targetId });
      } else if (existingCuratedPrereqs.has(prereq)) {
        edgeRows.push({ prereqId: prereq, conceptId: targetId });
      }
    }
  }

  const conceptRows = readyConcepts.map((c, idx) => ({
    id: readyKeyToId.get(c.key)!,
    chapterId: unitId,
    source: "generated",
    verifiability: c.verifiability,
    safetyClass: "standard",
    objective: c.objective,
    title: c.title,
    studentTitle: c.studentTitle,
    description: c.objective,
    gradeMin: gMin,
    gradeMax: gMax,
    topoOrder: idx + 1,
  }));

  const mapData = res.map;
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;
    await tx
      .insert(chapters)
      .values({
        id: unitId,
        courseId: params.courseId,
        strand: params.slug,
        title: mapData.topic,
        ord: 1,
      })
      .onConflictDoNothing();

    await tx.insert(concepts).values(conceptRows).onConflictDoNothing();

    if (edgeRows.length > 0) {
      await tx.insert(conceptEdges).values(edgeRows).onConflictDoNothing();
    }

    await tx
      .insert(courseTopics)
      .values({
        courseId: params.courseId,
        canonicalTitle: mapData.topic,
        slug: params.slug,
        gradeBand: String(params.gradeBand),
        locale,
        createdFrom: params.createdFrom,
        authorPromptVersion: AUTHOR_PROMPT_VERSION,
      })
      .onConflictDoUpdate({
        target: courseTopics.courseId,
        set: {
          canonicalTitle: mapData.topic,
          slug: params.slug,
          gradeBand: String(params.gradeBand),
          locale,
          createdFrom: params.createdFrom,
          authorPromptVersion: AUTHOR_PROMPT_VERSION,
        },
      });

    for (const c of readyConcepts) {
      const packRes = res.conceptPacks.find((p) => p.conceptKey === c.key);
      if (!packRes) continue;
      await persistConceptPackTx(txDb, {
        courseId: params.courseId,
        conceptId: readyKeyToId.get(c.key)!,
        gradeBand: params.gradeBand,
        locale,
        result: packRes.result,
        ...(options.newId ? { newId: options.newId } : {}),
      });
    }

    await tx
      .update(courses)
      .set({
        categoryId: options.categoryId ?? mapData.categoryId,
        icon: mapData.icon,
        title: options.title ?? mapData.topic,
        studentTitle: options.title ?? mapData.topic,
        gradeMin: numericGrade,
        gradeMax: numericGrade,
        status: "ready",
        contentVersion: sql`${courses.contentVersion} + 1`,
      })
      .where(eq(courses.id, params.courseId));

    const firstId = conceptRows[0]?.id ?? null;
    if (firstId) {
      await tx
        .update(worlds)
        .set({ focusConceptId: firstId })
        .where(eq(worlds.courseId, params.courseId));
    }
  });

  return { status: "ready" };
}

/**
 * Checks whether every concept in a generated course has at least one servable content pack
 * meeting §A12 post-drop minimums (>= 6 active items with >= 2 per difficulty, 3 explanations, 2 misconceptions).
 */
export async function isCourseMeetingA12Minimums(db: DbClient, courseId: string): Promise<boolean> {
  const conceptRows = await db
    .select({ id: concepts.id })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
    .where(eq(chapters.courseId, courseId));

  if (conceptRows.length === 0) return false;
  const conceptIds = conceptRows.map((c) => c.id);

  const packRows = await db
    .select({
      id: contentPacks.id,
      conceptId: contentPacks.conceptId,
      tier: contentPacks.tier,
      reviewStatus: contentPacks.reviewStatus,
    })
    .from(contentPacks)
    .where(
      and(
        inArray(contentPacks.conceptId, conceptIds),
        not(eq(contentPacks.tier, "T4")),
        not(inArray(contentPacks.reviewStatus, ["quarantined", "retired"])),
      ),
    );

  if (packRows.length === 0) return false;
  const packIds = packRows.map((p) => p.id);

  const [itemRows, expRows, mcRows] = await Promise.all([
    db
      .select({
        packId: packItems.packId,
        difficulty: packItems.difficulty,
        status: packItems.status,
      })
      .from(packItems)
      .where(and(inArray(packItems.packId, packIds), eq(packItems.status, "active"))),
    db
      .select({ packId: packExplanations.packId })
      .from(packExplanations)
      .where(inArray(packExplanations.packId, packIds)),
    db
      .select({ packId: packMisconceptions.packId })
      .from(packMisconceptions)
      .where(inArray(packMisconceptions.packId, packIds)),
  ]);

  const packValid = new Set<string>();
  for (const p of packRows) {
    const pItems = itemRows.filter((i) => i.packId === p.id);
    const d1 = pItems.filter((i) => i.difficulty === 1).length;
    const d2 = pItems.filter((i) => i.difficulty === 2).length;
    const d3 = pItems.filter((i) => i.difficulty === 3).length;
    const eCount = expRows.filter((e) => e.packId === p.id).length;
    const mCount = mcRows.filter((m) => m.packId === p.id).length;
    if (pItems.length >= 6 && d1 >= 2 && d2 >= 2 && d3 >= 2 && eCount >= 3 && mCount >= 2) {
      packValid.add(p.conceptId);
    }
  }

  return conceptIds.every((cid) => packValid.has(cid));
}

/**
 * §A20.6: Re-authors pre-I6 generated courses when opened if their content lacks §A12 minimums.
 * Preserves existing conceptIds so open worlds and practice_status rows remain valid.
 */
/**
 * Authors and stores one pack for one concept (§I14: the input carries no learner data). Used by
 * re-author on open and by the `author_concept` job. Returns whether a servable pack was stored.
 */
async function authorConceptPack(
  db: DbClient,
  params: {
    readonly course: { readonly id: string; readonly title: string };
    readonly concepts: ReadonlyArray<{
      readonly id: string;
      readonly title: string;
      readonly studentTitle: string;
      readonly objective: string | null;
      readonly description: string;
    }>;
    readonly index: number;
    readonly gradeBand: SnapshotGradeBand;
    readonly locale: string;
    readonly runner: AuthorPipelineRunner;
  },
): Promise<boolean> {
  const { course, concepts: courseConcepts, index: idx, gradeBand, locale, runner } = params;
  const c = courseConcepts[idx]!;
  // Strictly §I14 zero-learner-data AuthorPackInput
  const packInput: AuthorPackInput = {
    gradeBand,
    locale,
    topicTitle: course.title,
    conceptKey: `c${idx + 1}`,
    conceptTitle: c.title,
    studentTitle: c.studentTitle,
    objective: c.objective ?? c.description,
    earlierConcepts: courseConcepts.slice(0, idx).map((prev, pIdx) => ({
      key: `c${pIdx + 1}`,
      title: prev.title,
    })),
  };

  const packRes = await runPackAuthorPipeline({
    input: packInput,
    authorRunner: runner,
  });

  let stored = false;
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;
    const storedId = await persistConceptPackTx(txDb, {
      courseId: course.id,
      conceptId: c.id,
      gradeBand,
      locale,
      result: packRes,
    });
    stored = Boolean(storedId);
  });
  return stored;
}

/**
 * Background job handler for `kind: "author_concept"` (Session 8): more items for a concept that
 * cannot be demonstrated yet. Runs under the staff model gate (kill switch, budget, provider
 * terms); new items start in practice and earn E1 by the earned-trust rules. Does nothing once the
 * concept can be demonstrated.
 */
export async function handleAuthorConceptJob(
  db: DbClient,
  job: JobRow,
  options: {
    readonly runner?: AuthorPipelineRunner;
    readonly env?: Record<string, string | undefined>;
  } = {},
): Promise<void> {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  const conceptId = typeof payload.conceptId === "string" ? payload.conceptId : null;
  if (!conceptId) throw new Error(`Invalid author_concept job payload for job ${job.id}`);

  const { conceptItemSupply } = await import("../worlds/item-supply");
  if ((await conceptItemSupply(db, conceptId)).demonstrable) return;

  const env = options.env ?? process.env;
  if (!options.runner && !(await checkStaffAiPermission(db, env))) {
    log.info("intel.author_concept_skipped", { conceptId, reason: "model_gate" });
    return;
  }

  const [row] = await db
    .select({ courseId: chapters.courseId })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
    .where(eq(concepts.id, conceptId))
    .limit(1);
  if (!row) return;
  const [courseRow] = await db.select().from(courses).where(eq(courses.id, row.courseId)).limit(1);
  if (!courseRow) return;

  const courseConcepts = await db
    .select({
      id: concepts.id,
      title: concepts.title,
      studentTitle: concepts.studentTitle,
      objective: concepts.objective,
      description: concepts.description,
    })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
    .where(eq(chapters.courseId, courseRow.id))
    .orderBy(asc(concepts.topoOrder), asc(concepts.id));
  const index = courseConcepts.findIndex((c) => c.id === conceptId);
  if (index < 0) return;

  const stored = await authorConceptPack(db, {
    course: { id: courseRow.id, title: courseRow.title },
    concepts: courseConcepts,
    index,
    gradeBand: normalizeGradeBand(courseRow.gradeMin ?? "other"),
    locale: "en-IN",
    runner: options.runner ?? createModelCaller({ db, env }),
  });
  log.info("intel.author_concept_done", { conceptId, packStored: stored });
}

export async function ensureGeneratedCourseAuthoredOnOpen(
  db: DbClient,
  params: {
    readonly courseId: string;
    readonly courseKind: string;
    readonly courseStatus: string;
    readonly gradeBand?: string | number | null;
    readonly runner?: AuthorPipelineRunner;
    readonly env?: Record<string, string | undefined>;
  },
): Promise<boolean> {
  if (params.courseKind !== "generated" || params.courseStatus !== "ready") {
    return false;
  }

  const inflight = inflightReauthor.get(params.courseId);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    const okAlready = await isCourseMeetingA12Minimums(db, params.courseId);
    if (okAlready) return false;

    const env = params.env ?? process.env;
    if (!params.runner) {
      const staffAllowed = await checkStaffAiPermission(db, env);
      if (!staffAllowed) return false;
    }

    const [courseRow] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, params.courseId))
      .limit(1);
    if (!courseRow) return false;

    const gradeBand = normalizeGradeBand(params.gradeBand ?? courseRow.gradeMin ?? "other");
    const locale = "en-IN";

    const existingConcepts = await db
      .select({
        id: concepts.id,
        title: concepts.title,
        studentTitle: concepts.studentTitle,
        objective: concepts.objective,
        description: concepts.description,
        topoOrder: concepts.topoOrder,
      })
      .from(concepts)
      .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
      .where(eq(chapters.courseId, params.courseId))
      .orderBy(asc(concepts.topoOrder), asc(concepts.id));

    if (existingConcepts.length === 0) {
      const cat = resolveFallbackExploreCategory(courseRow.categoryId);
      const res = await authorCourseTopic(db, {
        courseId: courseRow.id,
        canonicalTitle: courseRow.title,
        slug: courseRow.generatedTopicRef ?? slugifyTopicRef(courseRow.title),
        gradeBand,
        locale,
        createdFrom: "student",
        fallbackCategoryId: cat.id,
        fallbackIcon: cat.icon,
        runner: params.runner,
        env,
      });
      return res.status === "ready";
    }

    const runner: AuthorPipelineRunner = params.runner ?? createModelCaller({ db, env });
    let packsCreated = 0;

    for (let idx = 0; idx < existingConcepts.length; idx++) {
      const c = existingConcepts[idx]!;
      const hasValidPack = await db
        .select({ id: contentPacks.id })
        .from(contentPacks)
        .where(
          and(
            eq(contentPacks.conceptId, c.id),
            not(eq(contentPacks.tier, "T4")),
            not(inArray(contentPacks.reviewStatus, ["quarantined", "retired"])),
          ),
        )
        .limit(1);
      if (hasValidPack.length > 0) continue;

      if (
        await authorConceptPack(db, {
          course: { id: courseRow.id, title: courseRow.title },
          concepts: existingConcepts,
          index: idx,
          gradeBand,
          locale,
          runner,
        })
      ) {
        packsCreated += 1;
      }
    }

    if (packsCreated > 0) {
      await db
        .insert(courseTopics)
        .values({
          courseId: courseRow.id,
          canonicalTitle: courseRow.title,
          slug: courseRow.generatedTopicRef ?? slugifyTopicRef(courseRow.title),
          gradeBand: String(gradeBand),
          locale,
          createdFrom: "student",
          authorPromptVersion: AUTHOR_PROMPT_VERSION,
        })
        .onConflictDoNothing();

      await db
        .update(courses)
        .set({ contentVersion: sql`${courses.contentVersion} + 1` })
        .where(eq(courses.id, courseRow.id));
    }

    return packsCreated > 0;
  })().finally(() => {
    inflightReauthor.delete(params.courseId);
  });

  inflightReauthor.set(params.courseId, task);
  return task;
}

/**
 * Staff Explore Catalog batch generator (POST /api/v1/admin/catalog/courses, §A13 / §A19 / §A20.2):
 * Creates catalog courses and enqueues author_topic jobs with ZERO student context.
 */
export async function createStaffCatalogCourses(
  db: DbClient,
  params: {
    readonly titles: readonly string[];
    readonly gradeBand: SnapshotGradeBand;
    readonly locale?: string;
    readonly runner?: AuthorPipelineRunner;
    readonly env?: Record<string, string | undefined>;
  },
): Promise<{
  readonly jobs: readonly {
    readonly jobId: string;
    readonly courseId: string;
    readonly title: string;
    readonly deduped: boolean;
  }[];
}> {
  const locale = params.locale ?? "en-IN";
  const env = params.env ?? process.env;
  const fallback = resolveFallbackExploreCategory(null);
  const results: Array<{
    readonly jobId: string;
    readonly courseId: string;
    readonly title: string;
    readonly deduped: boolean;
  }> = [];

  for (const rawTitle of params.titles) {
    const cleanTitle = rawTitle.trim().slice(0, 120);
    const slug = slugifyTopicRef(cleanTitle);

    const existing = await findCanonicalTopicCourse(db, {
      slug,
      gradeBand: params.gradeBand,
      locale,
    });
    if (existing) {
      results.push({
        jobId: "deduped",
        courseId: existing.id,
        title: cleanTitle,
        deduped: true,
      });
      continue;
    }

    const suffix = makeIntelId("pck").slice(-6).toUpperCase();
    const courseId = makeCourseIdFromSlug(slug, suffix);
    const numericGrade = typeof params.gradeBand === "number" ? params.gradeBand : null;

    await db.transaction(async (tx) => {
      await tx.insert(courses).values({
        id: courseId,
        kind: "generated",
        categoryId: fallback.id,
        subjectId: null,
        title: cleanTitle,
        studentTitle: cleanTitle,
        description: `Explore ${cleanTitle} one step at a time.`.slice(0, 140),
        icon: fallback.icon,
        gradeMin: numericGrade,
        gradeMax: numericGrade,
        status: "preparing",
        generatedTopicRef: slug,
        contentVersion: 1,
      });

      await tx.insert(courseTopics).values({
        courseId,
        canonicalTitle: cleanTitle,
        slug,
        gradeBand: String(params.gradeBand),
        locale,
        createdFrom: "catalog",
        authorPromptVersion: AUTHOR_PROMPT_VERSION,
      });
    });

    const job = await enqueueJob(db, {
      kind: "author_topic",
      dedupeKey: `author:${courseId}`,
      payload: {
        courseId,
        canonicalTitle: cleanTitle,
        slug,
        gradeBand: params.gradeBand,
        locale,
        createdFrom: "catalog",
        fallbackCategoryId: fallback.id,
        fallbackIcon: fallback.icon,
      },
    });

    results.push({
      jobId: job.id,
      courseId,
      title: cleanTitle,
      deduped: false,
    });

    // If caller/runner was supplied directly in tests, allow synchronous invocation cleanly elsewhere
    void env;
  }

  return { jobs: results };
}

/** Background job handler for `kind: "author_topic"` (§A12). */
export async function handleAuthorTopicJob(db: DbClient, job: JobRow): Promise<void> {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  const courseId = typeof payload.courseId === "string" ? payload.courseId : null;
  const canonicalTitle = typeof payload.canonicalTitle === "string" ? payload.canonicalTitle : null;
  const slug = typeof payload.slug === "string" ? payload.slug : null;
  if (!courseId || !canonicalTitle || !slug) {
    throw new Error(`Invalid author_topic job payload for job ${job.id}`);
  }

  const [course] = await db
    .select({ id: courses.id, status: courses.status })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!course) return;
  if (course.status === "ready" && (await isCourseMeetingA12Minimums(db, courseId))) {
    return;
  }

  const fallback = resolveFallbackExploreCategory(
    typeof payload.fallbackCategoryId === "string" ? payload.fallbackCategoryId : null,
  );

  await authorCourseTopic(db, {
    courseId,
    ...(typeof payload.worldId === "string" ? { worldId: payload.worldId } : {}),
    canonicalTitle,
    slug,
    gradeBand: normalizeGradeBand(payload.gradeBand as string | number | undefined),
    locale: typeof payload.locale === "string" ? payload.locale : "en-IN",
    createdFrom: payload.createdFrom === "catalog" ? "catalog" : "student",
    fallbackCategoryId: fallback.id,
    fallbackIcon: typeof payload.fallbackIcon === "string" ? payload.fallbackIcon : fallback.icon,
  });
}

export async function runPendingAuthorTopicJobForCourse(
  db: DbClient,
  courseId: string,
  runner?: AuthorPipelineRunner,
  env?: Record<string, string | undefined>,
): Promise<boolean> {
  const [jobRow] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.dedupeKey, `author:${courseId}`), eq(jobs.status, "pending")))
    .limit(1);

  if (!jobRow) return false;
  await db
    .update(jobs)
    .set({ status: "running", lockedAt: new Date(), attempts: sql`${jobs.attempts} + 1` })
    .where(eq(jobs.id, jobRow.id));

  try {
    const payload = (jobRow.payload ?? {}) as Record<string, unknown>;
    const fallback = resolveFallbackExploreCategory(
      typeof payload.fallbackCategoryId === "string" ? payload.fallbackCategoryId : null,
    );
    await authorCourseTopic(db, {
      courseId,
      ...(typeof payload.worldId === "string" ? { worldId: payload.worldId } : {}),
      canonicalTitle: String(payload.canonicalTitle ?? ""),
      slug: String(payload.slug ?? ""),
      gradeBand: normalizeGradeBand(payload.gradeBand as string | number | undefined),
      locale: typeof payload.locale === "string" ? payload.locale : "en-IN",
      createdFrom: payload.createdFrom === "catalog" ? "catalog" : "student",
      fallbackCategoryId: fallback.id,
      fallbackIcon: typeof payload.fallbackIcon === "string" ? payload.fallbackIcon : fallback.icon,
      runner,
      env,
    });
    await db
      .update(jobs)
      .set({ status: "done", completedAt: new Date(), lockedAt: null, lastError: null })
      .where(eq(jobs.id, jobRow.id));
    return true;
  } catch (err) {
    await db
      .update(jobs)
      .set({
        status: "failed",
        lockedAt: null,
        lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      })
      .where(eq(jobs.id, jobRow.id));
    return false;
  }
}

/**
 * Unified v2 writer for generated topics: stores a validated TopicFileV2 through the exact same
 * `syncV2TopicFileToDb` path as curated v2 topic files so it plays immediately on method-1.0
 * once approved in /console/review.
 */
export async function persistGeneratedV2Topic(
  db: DbClient,
  topicFile: TopicFileV2,
  options: {
    readonly courseId?: string;
    readonly categoryId?: string;
    readonly icon?: string;
    readonly createdFrom?: "catalog" | "student_request";
    readonly reviewStatus?: "pending" | "approved";
  } = {},
): Promise<SyncedV2Topic> {
  return syncV2TopicFileToDb(db, topicFile, {
    ...options,
    authorPromptVersion: AUTHOR_PROMPT_VERSION,
    reviewStatus: options.reviewStatus ?? "pending",
    status: "ready",
  });
}

export type PackAuthorBuilderHelper = {
  readonly buildPackOutputForTest: typeof buildMockAuthorPackPayload;
  readonly serializePack: () => PackAuthorOutput;
};
