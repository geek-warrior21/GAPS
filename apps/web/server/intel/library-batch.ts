import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  type AuthorPipelineRunner,
  callCostMicroInr,
  DEFAULT_REASONING_ALLOWANCE_TOKENS,
  readModelPrices,
  readMonthlyBudgetInr,
  runV2TopicAuthorPipeline,
  type RunV2TopicAuthorResult,
  type V2AuthorUsage,
} from "@gaps/ai";
import { CONCEPTS, EXPLORE_CATEGORY_SLUGS, ICON_SET } from "@gaps/content";
import {
  catalogTopicSlug,
  parseCatalogPlan,
  type CatalogPlanTopic,
} from "@gaps/content/catalog-plan";
import {
  AUTHOR_PROMPT_VERSION,
  normalizeGradeBand,
  TOPIC_FILE_STANDARD_V2,
  type AuthorTopicMapInput,
  type KnowledgeType,
  type SnapshotGradeBand,
  type TopicFileConceptV2,
  type TopicFileV2,
  validateTopicFileV2,
} from "@gaps/contracts";
import {
  and,
  catalogTopics,
  contentPacks,
  contentReviews,
  courses,
  courseTopics,
  desc,
  eq,
  findWorkspaceRoot,
  gte,
  llmCalls,
  loadV2ConceptFromDb,
  sql,
  type DbClient,
} from "@gaps/db";
import { log } from "../log";
import { persistGeneratedV2Topic, resolveFallbackExploreCategory } from "./author";

const EXPLORE_CATEGORY_SET = new Set<string>(EXPLORE_CATEGORY_SLUGS);
const ICON_ID_SET = new Set<string>(ICON_SET);
const CURATED_CONCEPT_ID_SET = new Set<string>(CONCEPTS.map((c) => c.id));

export const DEFAULT_LIBRARY_BATCH_CAP_INR = 500;

/**
 * Staff catalog authoring carries zero learner data (I14), so it does NOT require PROVIDER_TERMS_*.
 * Instead it is gated by LIBRARY_GENERATION_ENABLED=true (default false; never set in production).
 */
export function isLibraryGenerationEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.LIBRARY_GENERATION_ENABLED?.trim().toLowerCase() === "true";
}

/**
 * Per-chapter token estimates for Content Standard v2 (assuming 4 concepts/chapter):
 * - C4 Topic Map (writer): 1 call (~900 in, 600 out)
 * - C5 Pack Author split into 2 calls/concept (writer): 8 calls (~14,000 in, 26,000 out)
 * - C6 Blind Solver ×2 on ~18 scored items/concept (checker): 144 calls (~50,400 in, 14,400 out)
 * - C7 Critic per concept (checker): 4 calls (~16,000 in, 2,400 out)
 * Reasoning tokens bill as output tokens (packages/ai/src/roles.ts, default 2048 allowance/call):
 * - Expected: 1 attempt/concept + ~25% of reasoning allowance per call.
 * - Worst case: regenerate-once path (2 attempts/concept for C5+C6+C7) + full reasoning allowance
 *   per call. LIBRARY_BATCH_CAP_INR and monthly budget checks apply to the worst case.
 */
const EST_CONCEPTS_PER_CHAPTER = 4;
const EST_MAP_CALLS = 1;
const EST_C5_CALLS_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * 2;
const EST_CHECKER_CALLS_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * (18 * 2 + 1);
const EST_MAP_IN_TOK = 900;
const EST_MAP_OUT_TOK = 600;
const EST_C5_IN_TOK_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * 3500;
const EST_C5_OUT_TOK_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * 6500;
const EST_CHECKER_IN_TOK_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * (36 * 350 + 4000);
const EST_CHECKER_OUT_TOK_PER_ATTEMPT = EST_CONCEPTS_PER_CHAPTER * (36 * 100 + 600);

function readReasoningAllowance(env: Record<string, string | undefined>): number {
  const raw = env.LLM_REASONING_ALLOWANCE_TOKENS?.trim();
  if (!raw) return DEFAULT_REASONING_ALLOWANCE_TOKENS;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_REASONING_ALLOWANCE_TOKENS;
}

export function readLibraryBatchCapInr(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.LIBRARY_BATCH_CAP_INR?.trim();
  if (!raw) return DEFAULT_LIBRARY_BATCH_CAP_INR;
  const v = Number.parseFloat(raw);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_LIBRARY_BATCH_CAP_INR;
}

export interface LibraryBatchChapterInput {
  readonly slug: string;
  readonly title: string;
  readonly subject: string;
  readonly level: string;
  readonly syllabusRef?: string;
}

export interface LibraryChapterEstimate {
  readonly slug: string;
  readonly title: string;
  readonly subject: string;
  readonly level: string;
  readonly calls: number;
  readonly worstCaseCalls: number;
  readonly writerCalls: number;
  readonly checkerCalls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly worstCaseTokens: number;
  readonly costInr: number;
  readonly worstCaseCostInr: number;
}

export interface LibraryBatchEstimate {
  readonly chapters: readonly LibraryChapterEstimate[];
  readonly chapterCount: number;
  readonly totalCalls: number;
  readonly totalWorstCaseCalls: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalTokens: number;
  readonly totalWorstCaseTokens: number;
  readonly totalCostInr: number;
  readonly totalWorstCaseCostInr: number;
  readonly reasoningAllowanceTokens: number;
  readonly capInr: number;
  readonly monthlyBudgetInr: number;
  readonly monthlyBudgetRemainingInr: number;
  /** Cap applies to worst-case cost (reasoning allowance + regenerate-once path). */
  readonly exceedsCap: boolean;
  readonly exceedsMonthlyBudget: boolean;
}

export interface LibraryTopicReport {
  readonly slug: string;
  readonly courseId: string;
  readonly title: string;
  readonly subject: string;
  readonly level: string;
  readonly concepts: readonly {
    readonly key: string;
    readonly title: string;
    readonly knowledgeType: KnowledgeType;
    readonly itemsKept: number;
    readonly itemsDropped: number;
    readonly dropReasons: readonly string[];
  }[];
  readonly usage: V2AuthorUsage;
  readonly costInr: number;
  readonly promptVersions: {
    readonly map: string;
    readonly author: string;
    readonly solver: string;
    readonly critic: string;
  };
  readonly generatedAt: string;
}

function normalizeSubjectFilter(raw?: string): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "maths" || s === "math" || s === "mathematics") return "school-maths";
  if (s === "science" || s === "sci") return "school-science";
  return s;
}

/** Loads chapters from content/catalog/plan.csv filtered by subject and/or class level. */
export function loadCatalogPlanChapters(
  filter: {
    readonly subject?: string;
    readonly classLevel?: string;
    readonly slugs?: readonly string[];
  } = {},
): readonly CatalogPlanTopic[] {
  const csvPath = path.join(findWorkspaceRoot(), "content/catalog/plan.csv");
  const rows = parseCatalogPlan(readFileSync(csvPath, "utf8")).filter(
    (r) => r.status !== "retired" && r.source === "plan",
  );
  const subj = normalizeSubjectFilter(filter.subject);
  const lvl = filter.classLevel?.trim() || null;
  const slugSet = filter.slugs && filter.slugs.length > 0 ? new Set(filter.slugs) : null;

  return rows.filter((r) => {
    if (subj && r.subject !== subj) return false;
    if (lvl && r.level !== lvl) return false;
    if (slugSet && !slugSet.has(r.slug)) return false;
    return true;
  });
}

/** Converts pasted beyond-school titles into LibraryBatchChapterInput entries. */
export function buildCustomTitlesInput(
  titles: readonly string[],
  level: string = "7",
  subject: string = "how-things-work",
): readonly LibraryBatchChapterInput[] {
  return titles
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .map((title) => ({
      slug: catalogTopicSlug(level, title),
      title,
      subject,
      level,
    }));
}

/** Reads current calendar-month spend (INR) from llm_calls. */
export async function readMonthlySpendInr(db: DbClient): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${llmCalls.costMicroInr}), 0)::bigint` })
    .from(llmCalls)
    .where(gte(llmCalls.createdAt, monthStart));
  const micro = Number(row?.total ?? 0);
  return micro / 1_000_000;
}

/**
 * Pure dry-run estimator for a library batch at the active model prices in settings
 * (ISOQUANT published DeepSeek + GLM prices × USD_INR).
 */
export function estimateLibraryBatch(
  chapters: readonly LibraryBatchChapterInput[],
  env: Record<string, string | undefined> = process.env,
  monthlySpendInr = 0,
): LibraryBatchEstimate {
  const prices = readModelPrices(env);
  const capInr = readLibraryBatchCapInr(env);
  const monthlyBudgetInr = readMonthlyBudgetInr(env);
  const monthlyBudgetRemainingInr = Math.max(
    0,
    Number((monthlyBudgetInr - monthlySpendInr).toFixed(2)),
  );
  const reasoningAllowance = readReasoningAllowance(env);
  const expectedReasoningPerCall = Math.round(reasoningAllowance * 0.25);

  // Expected: 1 attempt per concept + ~25% reasoning allowance per call
  const expWriterCalls = EST_MAP_CALLS + EST_C5_CALLS_PER_ATTEMPT;
  const expCheckerCalls = EST_CHECKER_CALLS_PER_ATTEMPT;
  const expWriterIn = EST_MAP_IN_TOK + EST_C5_IN_TOK_PER_ATTEMPT;
  const expWriterOut =
    EST_MAP_OUT_TOK + EST_C5_OUT_TOK_PER_ATTEMPT + expWriterCalls * expectedReasoningPerCall;
  const expCheckerIn = EST_CHECKER_IN_TOK_PER_ATTEMPT;
  const expCheckerOut =
    EST_CHECKER_OUT_TOK_PER_ATTEMPT + expCheckerCalls * expectedReasoningPerCall;

  const perChapterExpMicro =
    callCostMicroInr(expWriterIn, expWriterOut, prices.writer) +
    callCostMicroInr(expCheckerIn, expCheckerOut, prices.checker);
  const perChapterExpInr = Number((perChapterExpMicro / 1_000_000).toFixed(4));
  const perChapterExpCalls = expWriterCalls + expCheckerCalls;
  const perChapterExpIn = expWriterIn + expCheckerIn;
  const perChapterExpOut = expWriterOut + expCheckerOut;

  // Worst case: regenerate-once path (2 attempts/concept) + full reasoning allowance on every call
  const worstWriterCalls = EST_MAP_CALLS + EST_C5_CALLS_PER_ATTEMPT * 2;
  const worstCheckerCalls = EST_CHECKER_CALLS_PER_ATTEMPT * 2;
  const worstWriterIn = EST_MAP_IN_TOK + EST_C5_IN_TOK_PER_ATTEMPT * 2;
  const worstWriterOut =
    EST_MAP_OUT_TOK + EST_C5_OUT_TOK_PER_ATTEMPT * 2 + worstWriterCalls * reasoningAllowance;
  const worstCheckerIn = EST_CHECKER_IN_TOK_PER_ATTEMPT * 2;
  const worstCheckerOut =
    EST_CHECKER_OUT_TOK_PER_ATTEMPT * 2 + worstCheckerCalls * reasoningAllowance;

  const perChapterWorstMicro =
    callCostMicroInr(worstWriterIn, worstWriterOut, prices.writer) +
    callCostMicroInr(worstCheckerIn, worstCheckerOut, prices.checker);
  const perChapterWorstInr = Number((perChapterWorstMicro / 1_000_000).toFixed(4));
  const perChapterWorstCalls = worstWriterCalls + worstCheckerCalls;
  const perChapterWorstTokens = worstWriterIn + worstWriterOut + worstCheckerIn + worstCheckerOut;

  const estimated: LibraryChapterEstimate[] = chapters.map((c) => ({
    slug: c.slug,
    title: c.title,
    subject: c.subject,
    level: c.level,
    calls: perChapterExpCalls,
    worstCaseCalls: perChapterWorstCalls,
    writerCalls: expWriterCalls,
    checkerCalls: expCheckerCalls,
    inputTokens: perChapterExpIn,
    outputTokens: perChapterExpOut,
    totalTokens: perChapterExpIn + perChapterExpOut,
    worstCaseTokens: perChapterWorstTokens,
    costInr: perChapterExpInr,
    worstCaseCostInr: perChapterWorstInr,
  }));

  const totalCostInr = Number((perChapterExpInr * chapters.length).toFixed(2));
  const totalWorstCaseCostInr = Number((perChapterWorstInr * chapters.length).toFixed(2));
  return {
    chapters: estimated,
    chapterCount: chapters.length,
    totalCalls: perChapterExpCalls * chapters.length,
    totalWorstCaseCalls: perChapterWorstCalls * chapters.length,
    totalInputTokens: perChapterExpIn * chapters.length,
    totalOutputTokens: perChapterExpOut * chapters.length,
    totalTokens: (perChapterExpIn + perChapterExpOut) * chapters.length,
    totalWorstCaseTokens: perChapterWorstTokens * chapters.length,
    totalCostInr,
    totalWorstCaseCostInr,
    reasoningAllowanceTokens: reasoningAllowance,
    capInr,
    monthlyBudgetInr,
    monthlyBudgetRemainingInr,
    exceedsCap: totalWorstCaseCostInr > capInr,
    exceedsMonthlyBudget: totalWorstCaseCostInr > monthlyBudgetRemainingInr,
  };
}

/**
 * Pure I14 zero-learner-data input builder for a staff library chapter.
 * Carries ONLY chapter title, subject/class grade band, curated concept ids, explore categories, icons.
 */
export function buildLibraryBatchMapInput(chapter: LibraryBatchChapterInput): AuthorTopicMapInput {
  return {
    gradeBand: normalizeGradeBand(chapter.level),
    canonicalTitle: chapter.title,
    curatedConceptIds: CONCEPTS.map((c) => c.id),
    exploreCategoryIds: [...EXPLORE_CATEGORY_SLUGS],
    iconIds: [...ICON_SET],
  };
}

export interface LibraryBatchChapterOutcome {
  readonly slug: string;
  readonly title: string;
  readonly status: "ready" | "skipped_ready" | "rejected";
  readonly courseId?: string;
  readonly report?: LibraryTopicReport;
  readonly failureReason?: string;
}

export interface LibraryBatchRunResult {
  readonly dryRun: boolean;
  readonly estimate: LibraryBatchEstimate;
  readonly outcomes: readonly LibraryBatchChapterOutcome[];
  readonly totalMeasuredCostInr: number;
}

/**
 * Runs a staff library batch job (one chapter at a time, resumable):
 * - Always computes dry-run estimate first.
 * - Real run requires explicit `confirm: true` and refuses if over `LIBRARY_BATCH_CAP_INR`
 *   or remaining monthly AI budget.
 * - Skips chapters already ready at v2; resumes from existing finished v2 concepts.
 * - Stores finished topics via `persistGeneratedV2Topic` (`syncV2TopicFileToDb`) + `catalog_topics`.
 */
export async function runLibraryBatch(
  db: DbClient,
  params: {
    readonly chapters: readonly LibraryBatchChapterInput[];
    readonly dryRun: boolean;
    readonly confirm?: boolean;
    readonly runner: AuthorPipelineRunner;
    readonly solverRunner?: AuthorPipelineRunner;
    readonly criticRunner?: AuthorPipelineRunner;
    readonly env?: Record<string, string | undefined>;
  },
): Promise<LibraryBatchRunResult> {
  const env = params.env ?? process.env;
  const monthlySpend = await readMonthlySpendInr(db);
  const estimate = estimateLibraryBatch(params.chapters, env, monthlySpend);

  if (params.dryRun) {
    return { dryRun: true, estimate, outcomes: [], totalMeasuredCostInr: 0 };
  }

  if (!isLibraryGenerationEnabled(env)) {
    throw new Error(
      "LIBRARY_GENERATION_DISABLED: set LIBRARY_GENERATION_ENABLED=true to run library batch generation.",
    );
  }
  if (!params.confirm) {
    throw new Error("LIBRARY_BATCH_CONFIRM_REQUIRED: pass confirm=true for a real batch run.");
  }
  if (estimate.exceedsCap) {
    throw new Error(
      `LIBRARY_BATCH_CAP_EXCEEDED: worst-case estimated ₹${estimate.totalWorstCaseCostInr} exceeds LIBRARY_BATCH_CAP_INR (₹${estimate.capInr}).`,
    );
  }
  if (estimate.exceedsMonthlyBudget) {
    throw new Error(
      `LIBRARY_BATCH_MONTHLY_BUDGET_EXCEEDED: worst-case estimated ₹${estimate.totalWorstCaseCostInr} exceeds remaining monthly budget (₹${estimate.monthlyBudgetRemainingInr}).`,
    );
  }

  const prices = readModelPrices(env);
  const outcomes: LibraryBatchChapterOutcome[] = [];
  let totalMeasuredCostInr = 0;

  for (const chapter of params.chapters) {
    const courseId = `CAT-${chapter.slug.toUpperCase()}`;

    // Skip chapters already ready at v2
    const [existingCourse] = await db
      .select({ id: courses.id, status: courses.status, contentVersion: courses.contentVersion })
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);

    if (
      existingCourse &&
      existingCourse.status === "ready" &&
      existingCourse.contentVersion === 2
    ) {
      outcomes.push({
        slug: chapter.slug,
        title: chapter.title,
        status: "skipped_ready",
        courseId,
      });
      continue;
    }

    // Resumability: load any already-completed v2 concepts for this course
    const existingPacks = await db
      .select({ conceptId: contentPacks.conceptId })
      .from(contentPacks)
      .where(and(eq(contentPacks.courseId, courseId), eq(contentPacks.version, 2)));

    const existingConceptsByKey = new Map<string, TopicFileConceptV2>();
    for (const row of existingPacks) {
      const loaded = await loadV2ConceptFromDb(db, row.conceptId);
      if (loaded) existingConceptsByKey.set(loaded.concept.key, loaded.concept);
    }

    const mapInput = buildLibraryBatchMapInput(chapter);
    const gradeBand: SnapshotGradeBand = mapInput.gradeBand;
    const fallback = resolveFallbackExploreCategory(chapter.subject);

    const pipelineRes: RunV2TopicAuthorResult = await runV2TopicAuthorPipeline({
      mapInput,
      slug: chapter.slug,
      subject: chapter.subject,
      gradeBand,
      fallbackCategoryId: chapter.subject || fallback.id,
      fallbackIcon: fallback.icon,
      knownCuratedConceptIds: CURATED_CONCEPT_ID_SET,
      exploreCategoryIds: EXPLORE_CATEGORY_SET,
      iconIds: ICON_ID_SET,
      authorRunner: params.runner,
      ...(params.solverRunner ? { solverRunner: params.solverRunner } : {}),
      ...(params.criticRunner ? { criticRunner: params.criticRunner } : {}),
      existingConceptsByKey,
    });

    const measuredMicro = callCostMicroInr(
      pipelineRes.usage.inTok,
      pipelineRes.usage.outTok,
      prices.writer,
    );
    const measuredInr = Number((measuredMicro / 1_000_000).toFixed(4));
    totalMeasuredCostInr = Number((totalMeasuredCostInr + measuredInr).toFixed(4));

    if (pipelineRes.status !== "ready" || !pipelineRes.topicFile) {
      await db
        .insert(catalogTopics)
        .values({
          slug: chapter.slug,
          level: chapter.level,
          subjectId: chapter.subject,
          title: chapter.title,
          syllabusRef: chapter.syllabusRef ?? "",
          source: "plan",
          buildStatus: "failed",
          buildError: (pipelineRes.failureReason ?? "v2_author_rejected").slice(0, 500),
          buildCostMicroInr: measuredMicro,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: catalogTopics.slug,
          set: {
            buildStatus: "failed",
            buildError: (pipelineRes.failureReason ?? "v2_author_rejected").slice(0, 500),
            buildCostMicroInr: measuredMicro,
            updatedAt: new Date(),
          },
        });

      outcomes.push({
        slug: chapter.slug,
        title: chapter.title,
        status: "rejected",
        failureReason: pipelineRes.failureReason ?? "v2_author_rejected",
      });
      continue;
    }

    const synced = await persistGeneratedV2Topic(db, pipelineRes.topicFile, {
      courseId,
      categoryId: chapter.subject,
      icon: pipelineRes.map?.icon ?? fallback.icon,
      createdFrom: "catalog",
      reviewStatus: "pending",
    });

    const contentHash = createHash("sha256")
      .update(JSON.stringify(pipelineRes.topicFile))
      .digest("hex");

    const report: LibraryTopicReport = {
      slug: chapter.slug,
      courseId: synced.courseId,
      title: pipelineRes.topicFile.title,
      subject: chapter.subject,
      level: chapter.level,
      concepts: pipelineRes.conceptResults.map((cr) => ({
        key: cr.conceptKey,
        title: cr.result.concept?.title ?? cr.conceptKey,
        knowledgeType: cr.knowledgeType,
        itemsKept: cr.result.concept?.items.length ?? 0,
        itemsDropped: cr.result.dropped.length,
        dropReasons: cr.result.dropped.flatMap((d) => d.reasons),
      })),
      usage: pipelineRes.usage,
      costInr: measuredInr,
      promptVersions: pipelineRes.promptVersions,
      generatedAt: new Date().toISOString(),
    };

    // Store per-topic report on the first concept pack kit metadata for /console/review
    if (synced.packIds[0]) {
      const [firstPack] = await db
        .select({ kit: contentPacks.kit })
        .from(contentPacks)
        .where(eq(contentPacks.id, synced.packIds[0]))
        .limit(1);
      const kitObj =
        firstPack?.kit && typeof firstPack.kit === "object"
          ? { ...(firstPack.kit as Record<string, unknown>), _batchReport: report }
          : { _batchReport: report };
      await db
        .update(contentPacks)
        .set({ kit: kitObj })
        .where(eq(contentPacks.id, synced.packIds[0]));
    }

    await db
      .insert(catalogTopics)
      .values({
        slug: chapter.slug,
        level: chapter.level,
        subjectId: chapter.subject,
        title: pipelineRes.topicFile.title,
        syllabusRef: chapter.syllabusRef ?? "",
        source: "plan",
        courseId: synced.courseId,
        buildStatus: "built",
        buildError: null,
        buildCostMicroInr: measuredMicro,
        contentHash,
        builtAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: catalogTopics.slug,
        set: {
          courseId: synced.courseId,
          title: pipelineRes.topicFile.title,
          buildStatus: "built",
          buildError: null,
          buildCostMicroInr: measuredMicro,
          contentHash,
          builtAt: new Date(),
          updatedAt: new Date(),
        },
      });

    log.info("library.batch.chapter_built", {
      slug: chapter.slug,
      courseId: synced.courseId,
      concepts: report.concepts.length,
      costInr: measuredInr,
    });

    outcomes.push({
      slug: chapter.slug,
      title: pipelineRes.topicFile.title,
      status: "ready",
      courseId: synced.courseId,
      report,
    });
  }

  return {
    dryRun: false,
    estimate,
    outcomes,
    totalMeasuredCostInr,
  };
}

export interface UnreviewedV2TopicForSkim {
  readonly courseId: string;
  readonly slug: string;
  readonly title: string;
  readonly subject: string;
  readonly level: string;
  readonly conceptCount: number;
  readonly report: LibraryTopicReport | null;
  /** Two randomly sampled concepts in full for staff "skim and approve" in /console/review. */
  readonly sampledConcepts: readonly TopicFileConceptV2[];
}

/** Lists unreviewed v2 generated topics with their report + 2 random concepts in full. */
export async function listUnreviewedV2Topics(
  db: DbClient,
): Promise<readonly UnreviewedV2TopicForSkim[]> {
  const pendingPacks = await db
    .select({
      courseId: contentPacks.courseId,
      conceptId: contentPacks.conceptId,
      kit: contentPacks.kit,
    })
    .from(contentPacks)
    .where(and(eq(contentPacks.version, 2), eq(contentPacks.reviewStatus, "pending")))
    .orderBy(desc(contentPacks.createdAt));

  const byCourse = new Map<string, { conceptIds: string[]; report: LibraryTopicReport | null }>();
  for (const row of pendingPacks) {
    if (!row.courseId || row.courseId.startsWith("FIXTURE-")) continue;
    const entry = byCourse.get(row.courseId) ?? { conceptIds: [], report: null };
    entry.conceptIds.push(row.conceptId);
    if (!entry.report && row.kit && typeof row.kit === "object") {
      const rep = (row.kit as Record<string, unknown>)._batchReport;
      if (rep && typeof rep === "object") entry.report = rep as LibraryTopicReport;
    }
    byCourse.set(row.courseId, entry);
  }

  const out: UnreviewedV2TopicForSkim[] = [];
  for (const [courseId, entry] of byCourse.entries()) {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    const [ct] = await db
      .select()
      .from(courseTopics)
      .where(eq(courseTopics.courseId, courseId))
      .limit(1);
    if (!course) continue;

    // Pick 2 random concepts in full for skim-and-approve
    const shuffled = [...entry.conceptIds].sort(() => Math.random() - 0.5);
    const sampleIds = shuffled.slice(0, 2);
    const sampledConcepts: TopicFileConceptV2[] = [];
    for (const cid of sampleIds) {
      const loaded = await loadV2ConceptFromDb(db, cid);
      if (loaded) sampledConcepts.push(loaded.concept);
    }

    out.push({
      courseId,
      slug: ct?.slug ?? course.generatedTopicRef ?? courseId.toLowerCase(),
      title: course.title,
      subject: course.categoryId,
      level: ct?.gradeBand ?? String(course.gradeMin ?? ""),
      conceptCount: entry.conceptIds.length,
      report: entry.report,
      sampledConcepts,
    });
  }

  return out;
}

/**
 * Staff "skim and approve" action in /console/review:
 * Approving marks all v2 packs for the course as approved AND writes the `content_reviews`
 * (`kind = 'catalog_topic'`) approval row so production Browse immediately serves the chapter.
 */
export async function reviewV2Topic(
  db: DbClient,
  params: {
    readonly courseId: string;
    readonly action: "approve" | "reject";
    readonly staffId: string;
    readonly note?: string;
  },
): Promise<{ readonly ok: boolean; readonly courseId: string; readonly status: string }> {
  const now = new Date();
  const nextPackStatus = params.action === "approve" ? "approved" : "quarantined";

  await db
    .update(contentPacks)
    .set({
      reviewStatus: nextPackStatus,
      reviewedBy: params.staffId,
      reviewedAt: now,
    })
    .where(and(eq(contentPacks.courseId, params.courseId), eq(contentPacks.version, 2)));

  const [catTopic] = await db
    .select()
    .from(catalogTopics)
    .where(eq(catalogTopics.courseId, params.courseId))
    .limit(1);

  if (catTopic) {
    const contentHash =
      catTopic.contentHash ??
      createHash("sha256").update(`${catTopic.slug}:${params.courseId}`).digest("hex");
    if (!catTopic.contentHash) {
      await db
        .update(catalogTopics)
        .set({ contentHash, updatedAt: now })
        .where(eq(catalogTopics.slug, catTopic.slug));
    }

    await db
      .insert(contentReviews)
      .values({
        kind: "catalog_topic",
        contentId: catTopic.slug,
        contentHash,
        status: params.action === "approve" ? "approved" : "needs_changes",
        note:
          params.note ??
          (params.action === "approve"
            ? "Skim-approved in /console/review"
            : "Rejected in /console/review"),
        reviewedBy: params.staffId,
        reviewedAt: now,
      })
      .onConflictDoUpdate({
        target: [contentReviews.kind, contentReviews.contentId, contentReviews.contentHash],
        set: {
          status: params.action === "approve" ? "approved" : "needs_changes",
          note: params.note ?? null,
          reviewedBy: params.staffId,
          reviewedAt: now,
        },
      });
  }

  log.info("library.review.v2_topic", {
    courseId: params.courseId,
    action: params.action,
  });

  return { ok: true, courseId: params.courseId, status: nextPackStatus };
}

export interface ExportApprovedV2Result {
  readonly exported: number;
  readonly unchanged: number;
  readonly files: readonly string[];
}

/**
 * Exports every approved generated Content Standard v2 topic as an idempotent v2 topic file
 * in `outDir` (default `content/catalog/topics/`), carrying its review record, prompt versions,
 * and `rights: "original"`. Validates every exported file with `validateTopicFileV2` before writing.
 */
export async function exportApprovedV2TopicsToDir(
  db: DbClient,
  outDir: string = path.join(findWorkspaceRoot(), "content/catalog/topics"),
  options: { readonly courseIdFilter?: string } = {},
): Promise<ExportApprovedV2Result> {
  const approvedPacks = await db
    .select({
      courseId: contentPacks.courseId,
      conceptId: contentPacks.conceptId,
      reviewedBy: contentPacks.reviewedBy,
      reviewedAt: contentPacks.reviewedAt,
      authorPromptVersion: contentPacks.authorPromptVersion,
      kit: contentPacks.kit,
    })
    .from(contentPacks)
    .where(and(eq(contentPacks.version, 2), eq(contentPacks.reviewStatus, "approved")));

  const byCourse = new Map<
    string,
    {
      conceptIds: string[];
      reviewedBy: string;
      reviewedAt: Date;
      promptVersion: string;
      report: LibraryTopicReport | null;
    }
  >();

  for (const row of approvedPacks) {
    if (!row.courseId || row.courseId.startsWith("FIXTURE-")) continue;
    if (options.courseIdFilter && row.courseId !== options.courseIdFilter) continue;
    const entry = byCourse.get(row.courseId) ?? {
      conceptIds: [],
      reviewedBy: row.reviewedBy ?? "founders",
      reviewedAt: row.reviewedAt ?? new Date(),
      promptVersion: row.authorPromptVersion ?? AUTHOR_PROMPT_VERSION,
      report: null,
    };
    entry.conceptIds.push(row.conceptId);
    if (!entry.report && row.kit && typeof row.kit === "object") {
      const rep = (row.kit as Record<string, unknown>)._batchReport;
      if (rep && typeof rep === "object") entry.report = rep as LibraryTopicReport;
    }
    byCourse.set(row.courseId, entry);
  }

  mkdirSync(outDir, { recursive: true });
  let exported = 0;
  let unchanged = 0;
  const files: string[] = [];

  for (const [courseId, entry] of byCourse.entries()) {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    const [ct] = await db
      .select()
      .from(courseTopics)
      .where(eq(courseTopics.courseId, courseId))
      .limit(1);
    const [catTopic] = await db
      .select()
      .from(catalogTopics)
      .where(eq(catalogTopics.courseId, courseId))
      .limit(1);
    if (!course) continue;

    const slug = catTopic?.slug ?? ct?.slug ?? course.generatedTopicRef ?? courseId.toLowerCase();
    const sortedConceptIds = [...entry.conceptIds].sort();
    const loadedConcepts: TopicFileConceptV2[] = [];
    for (const cid of sortedConceptIds) {
      const loaded = await loadV2ConceptFromDb(db, cid);
      if (loaded) {
        loadedConcepts.push({
          ...loaded.concept,
          prerequisites: loaded.concept.prerequisites.map((p) =>
            p.startsWith(`${courseId}::`) ? p.slice(`${courseId}::`.length) : p,
          ),
        });
      }
    }
    if (loadedConcepts.length === 0) continue;

    const baseFile: TopicFileV2 = {
      standard: TOPIC_FILE_STANDARD_V2,
      slug,
      level: catTopic?.level ?? ct?.gradeBand ?? String(course.gradeMin ?? "7"),
      subject: catTopic?.subjectId ?? course.categoryId,
      title: course.title,
      syllabusRef: catTopic?.syllabusRef ?? "",
      source: "plan",
      icon: course.icon,
      provenance: {
        authorSource: "pipeline",
        modelLabel: "author-v2",
        promptVersion: entry.promptVersion,
        date: entry.reviewedAt.toISOString().slice(0, 10),
        ...(entry.report?.promptVersions ? { promptVersions: entry.report.promptVersions } : {}),
        ...(entry.report?.costInr !== undefined ? { costInr: entry.report.costInr } : {}),
      },
      concepts: loadedConcepts,
      review: {
        reviewedBy: entry.reviewedBy,
        reviewedAt: entry.reviewedAt.toISOString(),
        note: "Approved in /console/review; exported via pnpm library:export",
      },
    };

    const contentHash = createHash("sha256").update(JSON.stringify(baseFile)).digest("hex");
    const fullFile: TopicFileV2 = { ...baseFile, contentHash };

    const problems = validateTopicFileV2(fullFile);
    if (problems.length > 0) {
      throw new Error(`Exported topic ${slug} failed validateTopicFileV2: ${problems[0]}`);
    }

    const filePath = path.join(outDir, `${slug}.json`);
    const nextText = `${JSON.stringify(fullFile, null, 2)}\n`;
    if (existsSync(filePath) && readFileSync(filePath, "utf8") === nextText) {
      unchanged += 1;
    } else {
      writeFileSync(filePath, nextText, "utf8");
      exported += 1;
    }
    files.push(filePath);
  }

  return { exported, unchanged, files };
}
