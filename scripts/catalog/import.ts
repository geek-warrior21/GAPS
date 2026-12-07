import fs from "node:fs";
import path from "node:path";
import {
  checkConceptKit,
  MockProvider,
  type AuthorPipelineRunner,
  type DroppedElementRecord,
  type GenerateRequest,
  type GenerateResult,
  type PackCheckOutcome,
} from "../../packages/ai/src/index";
import {
  normalizeGradeBand,
  topicFileProblems,
  type AuthorPackInput,
  type TopicFile,
} from "../../packages/contracts/src/index";
import { catalogTopics, eq, sql, type DbClient } from "../../packages/db/src/index";
import { getMonthlyCapInr, monthToDateMicroInr } from "../../apps/web/server/ai/budget";
import { createModelCaller } from "../../apps/web/server/ai/gateway";
import { readCatalogBudgetInr } from "../../apps/web/server/catalog/budget";
import {
  catalogTopicFromTopicFile,
  checksOf,
  parseTopicFileText,
  topicFileContentHash,
  writeTopicFile,
} from "../../apps/web/server/catalog/files";
import {
  loadCatalogTopicFile,
  readCatalogPlan,
  syncCatalogPlan,
} from "../../apps/web/server/catalog/store";
import { buildCostTable, observeSize, type SizeMap } from "../simulator/cost-table";
import type { CatalogCaller } from "./build";

/**
 * Session 16: `pnpm catalog:import`, the gate for topic files written outside the API pipeline (a
 * founder's chat, a coding agent, staff; docs/authoring/). Every file passes the same checks as an
 * API-written topic (docs/CONTENT_STANDARD.md §8):
 *
 * 1. the schema, with errors in plain words the founder can paste back into the chat;
 * 2. the plan: the slug is a plan.csv row (source plan) and the title, level and subject match it;
 * 3. topic checks: keys, prerequisite order, depth, objective length, house style;
 * 4. code checks per concept (no model): counts, limits, house style, keys and computed keys,
 *    pattern validation, the hint leak guard, option uniqueness, diagnostics;
 * 5. model checks per concept: moderation, both blind solvers and the critic, within
 *    CATALOG_BUDGET_INR (and the monthly AI budget). `--checks-later` stops after step 4 and puts
 *    the file in content/catalog/queue/; `--queued` runs the owed checks later.
 *
 * An accepted file moves to content/catalog/topics/ (topics-mock/ for the mock provider) with its
 * check reports, and is loaded like any catalog topic: AI-made, so its questions start as practice
 * and earn trust (computed ones count at once), and under-13s see it only after staff review.
 * A queued or rejected file is never loaded, so it is never served.
 */

const MICRO = 1_000_000;
const inr = (micro: number) => `₹${(micro / MICRO).toFixed(2)}`;

export function catalogInboxDir(dir: string): string {
  return path.join(dir, "inbox");
}
export function catalogQueueDir(dir: string): string {
  return path.join(dir, "queue");
}

export interface ImportOptions {
  /** content/catalog (plan.csv, inbox/, queue/). */
  readonly dir: string;
  /** Where accepted files go: topics/, or topics-mock/ for the mock provider. */
  readonly topicsDir: string;
  readonly env: Record<string, string | undefined>;
  readonly print: (line: string) => void;
  /** Stop after the code checks and queue the model checks. */
  readonly checksLater?: boolean;
  readonly now?: () => Date;
  /** Tests: the model caller (default: the AI gateway). */
  readonly makeCaller?: (db: DbClient) => CatalogCaller;
  /** Tests: the worst-case cost of the model checks for one file, in micro-INR. */
  readonly estimate?: (file: TopicFile) => Promise<number>;
}

export type ImportOutcome = "accepted" | "queued" | "rejected" | "stopped";

export interface ImportReport {
  readonly file: string;
  readonly slug: string | null;
  readonly outcome: ImportOutcome;
  /** Why the file was rejected or stopped, in plain words. */
  readonly errors: readonly string[];
  /** Pieces the checks dropped (the file can still be accepted without them). */
  readonly dropped: readonly string[];
}

function packInput(file: TopicFile, index: number): AuthorPackInput {
  const c = file.concepts[index]!;
  return {
    gradeBand: normalizeGradeBand(file.level),
    locale: "en-IN",
    topicTitle: file.title,
    conceptKey: c.key,
    conceptTitle: c.title,
    studentTitle: c.studentTitle,
    objective: c.objective,
    earlierConcepts: file.concepts.slice(0, index).map((e) => ({ key: e.key, title: e.title })),
  };
}

function describeDrop(conceptKey: string, d: DroppedElementRecord): string {
  const piece =
    d.kind === "item"
      ? "question"
      : d.kind === "kit"
        ? "key idea or hook"
        : d.kind === "retrieval"
          ? "retrieval question"
          : d.kind;
  return `Concept "${conceptKey}": ${piece} "${d.refId}" failed the ${d.stage} check: ${d.reasons.join("; ")}.`;
}

const FAILURE_WORDS: Readonly<Record<string, string>> = {
  kit_key_idea_or_hook_failed: "the key idea or hook failed its checks",
  pack_initial_structure_or_counts_failed:
    "the kit does not have the required pieces (2–5 misconceptions, exactly 3 explanations, 10–14 questions with at least 3 per tier, 2–3 retrieval questions, 1–2 challenges)",
  pack_below_minimum_after_code_checks:
    "too few pieces passed the code checks (needs 6 questions with 2 per tier, a retrieval question, a challenge and 2 misconceptions with diagnostic questions)",
  pack_below_minimum_after_solver: "too few questions passed the blind solvers",
  pack_below_minimum_after_critic: "too few pieces passed the critic",
};

function describeFailure(conceptKey: string, out: PackCheckOutcome): string {
  const reason = out.failureReason ?? "rejected";
  return `Concept "${conceptKey}": ${FAILURE_WORDS[reason] ?? reason}.`;
}

/** Schema, plan and topic checks: the file, or plain-language errors. */
export function checkTopicFileText(
  text: string,
  plan: ReturnType<typeof readCatalogPlan>,
): { readonly file: TopicFile | null; readonly errors: string[] } {
  const parsed = parseTopicFileText(text);
  if (!parsed.ok) return { file: null, errors: parsed.errors };
  const file = parsed.file;
  const errors: string[] = [];
  const row = plan.find((t) => t.slug === file.slug);
  if (!row) {
    errors.push(
      `The slug "${file.slug}" is not a topic in plan.csv. Use the plan's slug: class-<level>-<title words>.`,
    );
  } else {
    if (row.source !== "plan") {
      errors.push(
        `"${file.slug}" is a staff-made (curated) course in the plan; it is not imported from a file.`,
      );
    }
    if (row.status === "retired") errors.push(`"${file.slug}" is retired in the plan.`);
    if (file.title !== row.title) {
      errors.push(`The title must be exactly "${row.title}" (the plan's title).`);
    }
    if (file.level !== row.level) errors.push(`The level must be "${row.level}" (the plan's).`);
    if (file.subject !== row.subject) {
      errors.push(`The subject must be "${row.subject}" (the plan's).`);
    }
    if (file.source !== row.source) errors.push(`The source must be "${row.source}".`);
  }
  errors.push(...topicFileProblems(file));
  return { file, errors };
}

/** Code checks for every concept: the checked kits, or plain-language errors. */
async function codeChecks(file: TopicFile): Promise<{
  readonly errors: string[];
  readonly dropped: string[];
  readonly outcomes: PackCheckOutcome[];
}> {
  const errors: string[] = [];
  const dropped: string[] = [];
  const outcomes: PackCheckOutcome[] = [];
  for (const [i, c] of file.concepts.entries()) {
    const out = await checkConceptKit({ input: packInput(file, i), pack: c, stages: "code" });
    outcomes.push(out);
    for (const d of out.dropped) dropped.push(describeDrop(c.key, d));
    if (!out.ok) errors.push(describeFailure(c.key, out));
  }
  return { errors, dropped, outcomes };
}

/** The worst-case ₹ of the model checks for a file: the mock's calls priced at max_tokens. */
export async function estimateImportWorstCaseMicroInr(
  file: TopicFile,
  env: Record<string, string | undefined>,
): Promise<number> {
  const mock = new MockProvider();
  for (const [i, c] of file.concepts.entries()) {
    await checkConceptKit({ input: packInput(file, i), pack: c, stages: "all", runner: mock });
  }
  const sizes: SizeMap = new Map();
  const calls: Record<string, number> = {};
  for (const req of mock.recordedCalls) {
    observeSize(sizes, req);
    calls[req.purpose] = (calls[req.purpose] ?? 0) + 1;
  }
  const table = buildCostTable(sizes, env);
  // Every call at its largest size and max_tokens, plus a margin.
  const perCall = table.rows.reduce((a, r) => a + r.worstInr * r.calls, 0);
  return Math.ceil(perCall * 1.25 * MICRO);
}

function removeIfInside(filePath: string, dirs: readonly string[]): void {
  const abs = path.resolve(filePath);
  if (dirs.some((d) => path.dirname(abs) === path.resolve(d)) && fs.existsSync(abs)) {
    fs.rmSync(abs);
  }
}

/**
 * Imports topic files. The database is needed for the model checks (the gateway, the budgets) and
 * to load accepted files; `--checks-later` needs none.
 */
export async function importTopicFiles(
  db: DbClient | null,
  files: readonly string[],
  options: ImportOptions,
): Promise<ImportReport[]> {
  const p = options.print;
  const now = options.now ?? (() => new Date());
  const plan = readCatalogPlan(options.dir);
  const reports: ImportReport[] = [];
  const managed = [catalogInboxDir(options.dir), catalogQueueDir(options.dir)];
  let stopped = false;
  if (db && !options.checksLater) await syncCatalogPlan(db, plan, now());

  for (const filePath of files) {
    const name = path.basename(filePath);
    const report = (
      outcome: ImportOutcome,
      slug: string | null,
      errors: string[],
      dropped: string[] = [],
    ): void => {
      reports.push({ file: filePath, slug, outcome, errors, dropped });
      p(`${outcome.toUpperCase()}: ${name}${slug ? ` (${slug})` : ""}`);
      for (const e of errors) p(`  - ${e}`);
      if (dropped.length > 0) {
        p(`  Dropped (the topic can pass without them; fix them to keep them):`);
        for (const d of dropped) p(`  - ${d}`);
      }
    };
    if (stopped) {
      report("stopped", null, ["Not checked: the budget stopped this run."]);
      continue;
    }

    const checked = checkTopicFileText(fs.readFileSync(filePath, "utf8"), plan);
    if (!checked.file || checked.errors.length > 0) {
      report("rejected", checked.file?.slug ?? null, checked.errors);
      continue;
    }
    const file = checked.file;
    const code = await codeChecks(file);
    if (code.errors.length > 0) {
      report("rejected", file.slug, code.errors, code.dropped);
      continue;
    }

    if (options.checksLater) {
      const queued: TopicFile = {
        ...file,
        checks: {
          status: "queued",
          checkedAt: now().toISOString(),
          concepts: Object.fromEntries(
            file.concepts.map((c, i) => [
              c.key,
              {
                attempts: 0,
                computedLane: {},
                reports: { codeDropped: JSON.parse(JSON.stringify(code.outcomes[i]!.dropped)) },
              },
            ]),
          ),
        },
      };
      const target = writeTopicFile(catalogQueueDir(options.dir), {
        ...queued,
        contentHash: topicFileContentHash(queued),
      });
      removeIfInside(filePath, [catalogInboxDir(options.dir)]);
      report(
        "queued",
        file.slug,
        [`Code checks passed; model checks queued (${target}).`],
        code.dropped,
      );
      continue;
    }

    if (!db) throw new Error("catalog:import needs the database for the model checks");
    const outcome = await modelChecks(db, file, options, now);
    if (outcome.kind === "stopped") {
      stopped = true;
      report("stopped", file.slug, [outcome.reason]);
      continue;
    }
    if (outcome.kind === "rejected") {
      report("rejected", file.slug, outcome.errors, [...code.dropped, ...outcome.dropped]);
      continue;
    }
    const target = writeTopicFile(options.topicsDir, outcome.file);
    await loadCatalogTopicFile(db, catalogTopicFromTopicFile(outcome.file), {
      now: now(),
      buildCostMicroInr: outcome.costMicroInr,
    });
    if (path.resolve(target) !== path.resolve(filePath)) removeIfInside(filePath, managed);
    report(
      "accepted",
      file.slug,
      [`Checks passed (${inr(outcome.costMicroInr)}); written to ${target} and loaded.`],
      outcome.dropped,
    );
  }
  return reports;
}

type ModelOutcome =
  | { readonly kind: "stopped"; readonly reason: string }
  | { readonly kind: "rejected"; readonly errors: string[]; readonly dropped: string[] }
  | {
      readonly kind: "accepted";
      readonly file: TopicFile;
      readonly dropped: string[];
      readonly costMicroInr: number;
    };

async function modelChecks(
  db: DbClient,
  file: TopicFile,
  options: ImportOptions,
  now: () => Date,
): Promise<ModelOutcome> {
  const env = options.env;
  const estimate = options.estimate ?? ((f: TopicFile) => estimateImportWorstCaseMicroInr(f, env));
  const worst = await estimate(file);
  const [{ spent }] = (await db
    .select({ spent: sql<string>`coalesce(sum(${catalogTopics.buildCostMicroInr}), 0)::text` })
    .from(catalogTopics)) as [{ spent: string }];
  const catalogCap = Math.round(readCatalogBudgetInr(env) * MICRO);
  if (Number(spent) + worst > catalogCap) {
    return {
      kind: "stopped",
      reason: `The checks could cost up to ${inr(worst)}; the catalog has spent ${inr(Number(spent))} of CATALOG_BUDGET_INR ${inr(catalogCap)}. Nothing was checked.`,
    };
  }
  const monthCap = Math.round((await getMonthlyCapInr(db, env)) * MICRO);
  const monthSpent = await monthToDateMicroInr(db, now());
  if (monthSpent + worst > monthCap) {
    return {
      kind: "stopped",
      reason: `The checks could cost up to ${inr(worst)}; this month has spent ${inr(monthSpent)} of the monthly AI budget ${inr(monthCap)}. Nothing was checked.`,
    };
  }

  const caller =
    options.makeCaller?.(db) ??
    (() => {
      const c = createModelCaller({ db, env, now });
      return {
        providerName: c.providerName,
        generate: (req) => c.generate(req),
        moderate: (text) => c.moderate(text),
        spentMicroInr: () => c.spentMicroInr?.() ?? 0,
      } satisfies CatalogCaller;
    })();
  let refused = false;
  const runner: AuthorPipelineRunner = {
    async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
      if (refused || Number(spent) + caller.spentMicroInr() >= catalogCap) {
        refused = true;
        return { ok: false, reason: "budget_exceeded" };
      }
      return caller.generate(req);
    },
    moderate: (text) => caller.moderate(text),
  };

  const errors: string[] = [];
  const dropped: string[] = [];
  const concepts: TopicFile["concepts"] = [];
  const checks: NonNullable<TopicFile["checks"]>["concepts"] = {};
  for (const [i, c] of file.concepts.entries()) {
    const out = await checkConceptKit({
      input: packInput(file, i),
      pack: c,
      stages: "all",
      runner,
    });
    for (const d of out.dropped) dropped.push(describeDrop(c.key, d));
    if (!out.ok || !out.pack) {
      errors.push(describeFailure(c.key, out));
      continue;
    }
    concepts.push({ ...c, ...out.pack });
    checks[c.key] = checksOf({
      status: "ready",
      tier: "T3",
      attempts: 1,
      pack: out.pack,
      criticOutput: out.criticOutput,
      solverAudit: out.solverAudit,
      traces: [
        {
          attemptNumber: 1,
          ok: true,
          dropped: out.dropped,
          solverAudit: out.solverAudit,
          criticOutput: out.criticOutput,
        },
      ],
      computedLane: out.computedLane ?? {},
    });
  }
  const cost = caller.spentMicroInr();
  await db
    .update(catalogTopics)
    .set({
      buildCostMicroInr: sql`${catalogTopics.buildCostMicroInr} + ${cost}`,
      updatedAt: now(),
    })
    .where(eq(catalogTopics.slug, file.slug));
  if (refused) {
    return {
      kind: "stopped",
      reason: `A check call was refused by CATALOG_BUDGET_INR after ${inr(cost)}; the file was not accepted. Raise the budget or try later.`,
    };
  }
  if (errors.length > 0) return { kind: "rejected", errors, dropped };

  const accepted: TopicFile = {
    ...file,
    concepts,
    checks: { status: "passed", checkedAt: now().toISOString(), concepts: checks },
  };
  return {
    kind: "accepted",
    file: { ...accepted, contentHash: topicFileContentHash(accepted) },
    dropped,
    costMicroInr: cost,
  };
}
