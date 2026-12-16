import fs from "node:fs";
import {
  MockProvider,
  readIsoquantEnv,
  TOPIC_MAP_PROMPT_VERSION,
  type AuthorPipelineRunner,
  type GenerateRequest,
  type GenerateResult,
  type RunAuthorTopicPipelineResult,
} from "../../packages/ai/src/index";
import type { CatalogPlanTopic } from "../../packages/content/src/catalog-plan";
import { AUTHOR_PROMPT_VERSION } from "../../packages/contracts/src/index";
import {
  and,
  asc,
  catalogTopics,
  eq,
  inArray,
  sql,
  type DbClient,
} from "../../packages/db/src/index";
import { getMonthlyCapInr, monthToDateMicroInr } from "../../apps/web/server/ai/budget";
import { createModelCaller } from "../../apps/web/server/ai/gateway";
import { resolveFallbackExploreCategory, runAuthorTopic } from "../../apps/web/server/intel/author";
import {
  catalogTopicFilePath,
  makeCatalogTopicFile,
  parseCatalogTopicFile,
  writeCatalogTopicFile,
} from "../../apps/web/server/catalog/files";
import { readCatalogBudgetInr } from "../../apps/web/server/catalog/budget";
import {
  loadCatalogTopicFile,
  readCatalogPlan,
  syncCatalogPlan,
} from "../../apps/web/server/catalog/store";
import { buildCostTable, observeSize, type SizeMap } from "../simulator/cost-table";

/**
 * Session 15: `pnpm catalog:build`, the premade topic catalog builder. For each planned topic not
 * yet built it runs the same pipeline as a learner's topic (topic map → author → blind solvers →
 * critic; no topic gate: plan titles are syllabus names), writes content/catalog/topics/<slug>.json
 * and loads that file through the same loader ops:migrate uses.
 *
 * - Built once: a topic with a file is loaded, never rebuilt. A crash leaves the topic "building"
 *   with no file; the next run builds it again from the start.
 * - Budget: CATALOG_BUDGET_INR (default ₹1,500) over everything the catalog has spent, inside the
 *   monthly AI budget (the calls are ordinary llm_calls rows). A topic starts only if its
 *   worst-case estimate fits under both caps; a call that would pass the catalog cap is refused.
 *   A budget refusal puts the topic back to planned and stops the run (never "failed").
 * - The estimate prices the calls the pipeline makes for this title (the real prompt builders
 *   under the mock provider, nothing sent) with the cost table: every call's max_tokens all used,
 *   every pack authored twice.
 * - No learner data: the pipeline's input is the plan title and level only.
 */

const MICRO = 1_000_000;

export { readCatalogBudgetInr };

/** What the builder needs from a model caller: the pipeline's calls plus what they cost. */
export interface CatalogCaller extends AuthorPipelineRunner {
  readonly providerName: string;
  spentMicroInr(): number;
}

const inr = (micro: number) => `₹${(micro / MICRO).toFixed(2)}`;

function gradeBandOf(topic: Pick<CatalogPlanTopic, "level">): 6 | 7 | 8 | 9 | 10 | 11 | 12 {
  return Number(topic.level) as 6 | 7 | 8 | 9 | 10 | 11 | 12;
}

function pipelineParams(topic: CatalogPlanTopic, runner: AuthorPipelineRunner) {
  const fallback = resolveFallbackExploreCategory(null);
  return {
    canonicalTitle: topic.title,
    gradeBand: gradeBandOf(topic),
    locale: "en-IN",
    fallbackCategoryId: fallback.id,
    fallbackIcon: fallback.icon,
    runner,
  };
}

/** The worst-case ₹ for building one topic (see the header), in micro-INR. */
export async function estimateTopicWorstCaseMicroInr(
  topic: CatalogPlanTopic,
  env: Record<string, string | undefined>,
): Promise<number> {
  const mock = new MockProvider();
  await runAuthorTopic(pipelineParams(topic, mock));
  const sizes: SizeMap = new Map();
  const calls: Record<string, number> = {};
  for (const req of mock.recordedCalls) {
    observeSize(sizes, req);
    calls[req.purpose] = (calls[req.purpose] ?? 0) + 1;
  }
  const table = buildCostTable(sizes, env, { topics: 1, calls });
  return Math.ceil((table.perTopicRegenerated?.worstInr ?? 0) * MICRO);
}

/** One line per concept: kept items (computed), and dropped elements by checker and reason. */
export function describeChecks(result: RunAuthorTopicPipelineResult): string[] {
  const lines: string[] = [];
  for (const { conceptKey, result: pack } of result.conceptPacks) {
    const kept = pack.pack?.items.length ?? 0;
    const computed = Object.keys(pack.computedLane ?? {}).length;
    const dropped = new Map<string, number>();
    for (const trace of pack.traces) {
      for (const d of trace.dropped) {
        const reason = (d.reasons[0] ?? "no reason").slice(0, 60);
        const key = `${d.stage} ${d.kind}: ${reason}`;
        dropped.set(key, (dropped.get(key) ?? 0) + 1);
      }
    }
    const head =
      pack.status === "ready"
        ? `kept ${kept} questions (${computed} computed)`
        : `REJECTED (${pack.failureReason ?? "rejected"})`;
    const drops = [...dropped.entries()].map(([k, n]) => `${k} ×${n}`);
    lines.push(
      `    ${conceptKey}: ${head}, ${pack.attempts} attempt(s)${
        drops.length > 0 ? `; dropped: ${drops.join("; ")}` : ""
      }`,
    );
  }
  return lines;
}

export interface CatalogBuildOptions {
  /** content/catalog (plan.csv). */
  readonly dir: string;
  /** Where topic files are read and written (catalogTopicsDir). */
  readonly topicsDir: string;
  readonly env: Record<string, string | undefined>;
  readonly limit?: number;
  readonly retryFailed?: boolean;
  readonly now?: () => Date;
  readonly print: (line: string) => void;
  /** Tests: the caller per topic (default createModelCaller with the env's provider). */
  readonly makeCaller?: (db: DbClient) => CatalogCaller;
  /** Tests: the estimate per topic (default estimateTopicWorstCaseMicroInr). */
  readonly estimate?: (topic: CatalogPlanTopic) => Promise<number>;
}

export interface DryRunRow {
  readonly slug: string;
  readonly title: string;
  readonly level: string;
  readonly built: boolean;
  readonly worstMicroInr: number;
}

/** --dry-run: no database and no model call. Topics with a file count as built. */
export async function catalogDryRun(
  options: Pick<CatalogBuildOptions, "dir" | "topicsDir" | "env" | "limit" | "print" | "estimate">,
): Promise<{ readonly rows: readonly DryRunRow[]; readonly totalMicroInr: number }> {
  const estimate = options.estimate ?? ((t) => estimateTopicWorstCaseMicroInr(t, options.env));
  // A2: curated rows name a staff-made course; they are never built from the title.
  const topics = orderTopics(
    readCatalogPlan(options.dir).filter((t) => t.status !== "retired" && t.source === "plan"),
  );
  const rows: DryRunRow[] = [];
  for (const t of topics) {
    const built = fs.existsSync(catalogTopicFilePath(options.topicsDir, t.slug));
    rows.push({
      slug: t.slug,
      title: t.title,
      level: t.level,
      built,
      worstMicroInr: built ? 0 : await estimate(t),
    });
  }
  const toBuild = rows.filter((r) => !r.built);
  const capped = options.limit !== undefined ? toBuild.slice(0, options.limit) : toBuild;
  const p = options.print;
  p("catalog:build --dry-run (no model called; worst case: every call's max_tokens used, every");
  p("pack authored twice, at the cost table's prices):");
  for (const r of rows) {
    p(`  ${r.slug.padEnd(56)} ${r.built ? "built (file)" : inr(r.worstMicroInr)}`);
  }
  const total = capped.reduce((a, r) => a + r.worstMicroInr, 0);
  const all = toBuild.reduce((a, r) => a + r.worstMicroInr, 0);
  const budget = readCatalogBudgetInr(options.env);
  p(
    `To build: ${toBuild.length} of ${rows.length} topics; worst case ${inr(all)} in total` +
      (toBuild.length > 0 ? `, ${inr(all / toBuild.length)} per topic on average` : "") +
      (options.limit !== undefined ? `; --limit ${options.limit}: ${inr(total)}` : "") +
      `. CATALOG_BUDGET_INR ₹${budget.toLocaleString("en-IN")}.`,
  );
  return { rows, totalMicroInr: total };
}

function orderTopics(topics: CatalogPlanTopic[]): CatalogPlanTopic[] {
  return [...topics].sort(
    (a, b) =>
      a.priority - b.priority || Number(a.level) - Number(b.level) || a.slug.localeCompare(b.slug),
  );
}

export type CatalogStopReason = "done" | "limit" | "catalog_budget" | "monthly_budget";

export interface CatalogBuildSummary {
  readonly built: readonly string[];
  readonly failed: readonly string[];
  readonly loadedFromFile: readonly string[];
  readonly stoppedBy: CatalogStopReason;
  readonly spentMicroInr: number;
}

export async function runCatalogBuild(
  db: DbClient,
  options: CatalogBuildOptions,
): Promise<CatalogBuildSummary> {
  const now = options.now ?? (() => new Date());
  const p = options.print;
  const env = options.env;
  const estimate = options.estimate ?? ((t) => estimateTopicWorstCaseMicroInr(t, env));
  const makeCaller =
    options.makeCaller ??
    ((d: DbClient) => {
      const c = createModelCaller({ db: d, env, now });
      return {
        providerName: c.providerName,
        generate: (req) => c.generate(req),
        moderate: (text) => c.moderate(text),
        spentMicroInr: () => c.spentMicroInr?.() ?? 0,
      } satisfies CatalogCaller;
    });
  const plan = readCatalogPlan(options.dir);
  await syncCatalogPlan(db, plan, now());
  const bySlug = new Map(plan.map((t) => [t.slug, t]));

  // Topics with a file are built: load any the database does not have yet.
  const loadedFromFile: string[] = [];
  for (const t of plan) {
    const filePath = catalogTopicFilePath(options.topicsDir, t.slug);
    if (!fs.existsSync(filePath)) continue;
    const file = parseCatalogTopicFile(fs.readFileSync(filePath, "utf8"), filePath);
    if ((await loadCatalogTopicFile(db, file, { now: now() })) !== "unchanged") {
      loadedFromFile.push(t.slug);
      p(`loaded ${t.slug} from its file`);
    }
  }

  const statuses = options.retryFailed
    ? (["planned", "building", "failed"] as const)
    : (["planned", "building"] as const);
  const rows = await db
    .select({ slug: catalogTopics.slug, status: catalogTopics.buildStatus })
    .from(catalogTopics)
    .where(and(eq(catalogTopics.inPlan, true), inArray(catalogTopics.buildStatus, [...statuses])))
    .orderBy(asc(catalogTopics.priority), asc(catalogTopics.slug));
  const queue = orderTopics(
    rows
      .map((r) => bySlug.get(r.slug))
      .filter((t): t is CatalogPlanTopic => !!t && t.status !== "retired" && t.source === "plan")
      .filter((t) => !fs.existsSync(catalogTopicFilePath(options.topicsDir, t.slug))),
  );
  const catalogCapMicro = Math.round(readCatalogBudgetInr(env) * MICRO);
  const built: string[] = [];
  const failed: string[] = [];
  let spentThisRun = 0;
  let stoppedBy: CatalogStopReason = "done";
  p(
    `catalog:build: ${queue.length} topic(s) to build; provider ${env.LLM_PROVIDER ?? "(default)"}.`,
  );

  for (const [index, topic] of queue.entries()) {
    if (options.limit !== undefined && built.length + failed.length >= options.limit) {
      stoppedBy = "limit";
      break;
    }
    const planSlugs = [...bySlug.keys()];
    const [{ spent }] = (await db
      .select({ spent: sql<string>`coalesce(sum(${catalogTopics.buildCostMicroInr}), 0)::text` })
      .from(catalogTopics)
      .where(planSlugs.length > 0 ? inArray(catalogTopics.slug, planSlugs) : sql`false`)) as [
      { spent: string },
    ];
    const catalogSpent = Number(spent);
    const worst = await estimate(topic);
    if (catalogSpent + worst > catalogCapMicro) {
      stoppedBy = "catalog_budget";
      p(
        `STOP: ${topic.slug} could cost up to ${inr(worst)}; the catalog has spent ${inr(catalogSpent)} of CATALOG_BUDGET_INR ${inr(catalogCapMicro)}.`,
      );
      break;
    }
    const monthCapMicro = Math.round((await getMonthlyCapInr(db, env)) * MICRO);
    const monthSpent = await monthToDateMicroInr(db, now());
    if (monthSpent + worst > monthCapMicro) {
      stoppedBy = "monthly_budget";
      p(
        `STOP: ${topic.slug} could cost up to ${inr(worst)}; this month has spent ${inr(monthSpent)} of the monthly AI budget ${inr(monthCapMicro)}.`,
      );
      break;
    }

    p(`[${index + 1}/${queue.length}] ${topic.slug} (worst case ${inr(worst)})`);
    await db
      .update(catalogTopics)
      .set({ buildStatus: "building", buildError: null, updatedAt: now() })
      .where(eq(catalogTopics.slug, topic.slug));

    const caller = makeCaller(db);
    let refused: string | null = null;
    const runner: AuthorPipelineRunner = {
      async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
        if (refused || catalogSpent + caller.spentMicroInr() >= catalogCapMicro) {
          refused ??= "catalog_budget";
          return { ok: false, reason: "budget_exceeded" };
        }
        const res = await caller.generate(req);
        if (
          !res.ok &&
          (res.reason === "budget_monthly" ||
            res.reason === "budget_credit" ||
            res.reason === "budget_exceeded")
        ) {
          refused ??= res.reason === "budget_exceeded" ? "catalog_budget" : "monthly_budget";
        }
        return res;
      },
      moderate: (text) => caller.moderate(text),
    };

    let result: RunAuthorTopicPipelineResult | null = null;
    let error: string | null = null;
    try {
      result = await runAuthorTopic(pipelineParams(topic, runner));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const cost = caller.spentMicroInr();
    spentThisRun += cost;
    const addCost = sql`${catalogTopics.buildCostMicroInr} + ${cost}`;

    if (refused) {
      await db
        .update(catalogTopics)
        .set({ buildStatus: "planned", buildCostMicroInr: addCost, updatedAt: now() })
        .where(eq(catalogTopics.slug, topic.slug));
      stoppedBy = refused === "catalog_budget" ? "catalog_budget" : "monthly_budget";
      p(
        `  STOP: a call was refused by the ${stoppedBy.replace("_", " ")}; ${topic.slug} is planned again (spent ${inr(cost)}).`,
      );
      break;
    }

    p(`  cost ${inr(cost)}`);
    if (result) for (const line of describeChecks(result)) p(line);
    if (result && result.status === "ready" && result.map) {
      try {
        // A topic file of content standard v1 (fewer than 3 passing concepts throws).
        const file = makeCatalogTopicFile({
          topic,
          result,
          provider: caller.providerName,
          models: modelIds(caller.providerName, env),
          promptVersions: { topicMap: TOPIC_MAP_PROMPT_VERSION, author: AUTHOR_PROMPT_VERSION },
          builtAt: now(),
          costInr: cost / MICRO,
        });
        // Written first, then loaded: the file is the record, and a crash between the two
        // resumes by loading the file.
        writeCatalogTopicFile(options.topicsDir, file);
        await loadCatalogTopicFile(db, file, { now: now(), buildCostMicroInr: cost });
        built.push(topic.slug);
        p(`  built: ${catalogTopicFilePath(options.topicsDir, topic.slug)}`);
        continue;
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    }

    const reason = error ?? result?.failureCode ?? result?.failureReason ?? "rejected";
    await db
      .update(catalogTopics)
      .set({
        buildStatus: "failed",
        buildError: reason.slice(0, 500),
        buildCostMicroInr: addCost,
        updatedAt: now(),
      })
      .where(eq(catalogTopics.slug, topic.slug));
    failed.push(topic.slug);
    p(`  FAILED (${reason.slice(0, 120)}); cost ${inr(cost)}. Rerun with --retry-failed.`);
  }

  p(
    `catalog:build: ${built.length} built, ${failed.length} failed, ${loadedFromFile.length} loaded from files; spent ${inr(spentThisRun)} this run; stopped: ${stoppedBy}.`,
  );
  return { built, failed, loadedFromFile, stoppedBy, spentMicroInr: spentThisRun };
}

function modelIds(
  providerName: string,
  env: Record<string, string | undefined>,
): { readonly writer: string; readonly checker: string } {
  const iso = providerName === "isoquant" ? readIsoquantEnv(env) : null;
  return iso
    ? { writer: iso.writer.model, checker: iso.checker.model }
    : { writer: providerName, checker: providerName };
}
