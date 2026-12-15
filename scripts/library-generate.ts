import { loadRootEnv, getDb, closeSqlClients } from "../packages/db/src/index";
import { getLlmProvider, readAiEnv } from "../packages/ai/src/index";
import {
  buildCustomTitlesInput,
  estimateLibraryBatch,
  isLibraryGenerationEnabled,
  loadCatalogPlanChapters,
  readMonthlySpendInr,
  runLibraryBatch,
  type LibraryBatchChapterInput,
} from "../apps/web/server/intel/library-batch";

/**
 * Founders' CLI for Content Standard v2 library batch generation:
 *   pnpm library:generate --subject maths --class 6 [--dry-run] [--confirm]
 *   pnpm library:generate --titles "Solar System,Money Basics" --class 7 [--dry-run] [--confirm]
 *
 * Always prints the dry-run cost estimate first. A real run requires --confirm and refuses if
 * the estimate exceeds LIBRARY_BATCH_CAP_INR (default ₹500) or the remaining monthly budget.
 */

function parseArgs(argv: readonly string[]): {
  subject?: string;
  classLevel?: string;
  titles?: string[];
  dryRun: boolean;
  confirm: boolean;
} {
  let subject: string | undefined;
  let classLevel: string | undefined;
  let titles: string[] | undefined;
  let dryRun = true;
  let confirm = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--subject" && argv[i + 1]) {
      subject = argv[++i];
    } else if (arg === "--class" && argv[i + 1]) {
      classLevel = argv[++i];
    } else if (arg === "--titles" && argv[i + 1]) {
      titles = argv[++i]!.split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--confirm") {
      confirm = true;
      dryRun = false;
    }
  }
  return { subject, classLevel, titles, dryRun, confirm };
}

async function main(): Promise<void> {
  loadRootEnv();
  const args = parseArgs(process.argv.slice(2));

  let chapters: readonly LibraryBatchChapterInput[];
  if (args.titles && args.titles.length > 0) {
    chapters = buildCustomTitlesInput(
      args.titles,
      args.classLevel ?? "7",
      args.subject ?? "how-things-work",
    );
  } else {
    const planRows = loadCatalogPlanChapters({
      ...(args.subject ? { subject: args.subject } : {}),
      ...(args.classLevel ? { classLevel: args.classLevel } : {}),
    });
    chapters = planRows.map((r) => ({
      slug: r.slug,
      title: r.title,
      subject: r.subject,
      level: r.level,
      syllabusRef: r.syllabusRef,
    }));
  }

  if (chapters.length === 0) {
    process.stderr.write("No matching chapters found in content/catalog/plan.csv.\n");
    process.exitCode = 1;
    return;
  }

  let monthlySpendInr = 0;
  if (!args.dryRun) {
    monthlySpendInr = await readMonthlySpendInr(getDb());
  }

  const estimate = estimateLibraryBatch(chapters, process.env, monthlySpendInr);
  process.stdout.write(
    `\nLibrary Batch Estimate (${estimate.chapterCount} chapters; reasoning allowance ${estimate.reasoningAllowanceTokens} tok/call)\n`,
  );
  process.stdout.write(
    `----------------------------------------------------------------------------\n`,
  );
  for (const ch of estimate.chapters) {
    process.stdout.write(
      `  [Class ${ch.level}] ${ch.title}\n` +
        `    expected:   ${ch.calls} calls, ${ch.totalTokens.toLocaleString()} tok, ₹${ch.costInr.toFixed(2)}\n` +
        `    worst case: ${ch.worstCaseCalls} calls, ${ch.worstCaseTokens.toLocaleString()} tok, ₹${ch.worstCaseCostInr.toFixed(2)}\n`,
    );
  }
  process.stdout.write(
    `----------------------------------------------------------------------------\n`,
  );
  process.stdout.write(
    `TOTAL expected:   ${estimate.chapterCount} chapters | ${estimate.totalCalls.toLocaleString()} calls | ${estimate.totalTokens.toLocaleString()} tokens | ₹${estimate.totalCostInr.toFixed(2)}\n`,
  );
  process.stdout.write(
    `TOTAL worst case: ${estimate.chapterCount} chapters | ${estimate.totalWorstCaseCalls.toLocaleString()} calls | ${estimate.totalWorstCaseTokens.toLocaleString()} tokens | ₹${estimate.totalWorstCaseCostInr.toFixed(2)}\n`,
  );
  process.stdout.write(
    `Cap (applies to worst case): ₹${estimate.capInr.toFixed(2)} (${estimate.exceedsCap ? "EXCEEDS CAP" : "within cap"}) | Monthly remaining: ₹${estimate.monthlyBudgetRemainingInr.toFixed(2)}\n`,
  );

  if (args.dryRun) {
    process.stdout.write(`\nDry run only. Pass --confirm to execute generation.\n`);
    return;
  }

  if (!isLibraryGenerationEnabled(process.env)) {
    process.stderr.write(
      "LIBRARY_GENERATION_ENABLED is not true; set LIBRARY_GENERATION_ENABLED=true in .env.local to run.\n",
    );
    process.exitCode = 1;
    return;
  }

  const aiCfg = readAiEnv(process.env);
  if (aiCfg.provider === "disabled") {
    process.stderr.write(
      "LLM_PROVIDER is disabled; set LLM_PROVIDER=isoquant (on key day) or mock.\n",
    );
    process.exitCode = 1;
    return;
  }

  const db = getDb();
  const provider = getLlmProvider(process.env);
  const res = await runLibraryBatch(db, {
    chapters,
    dryRun: false,
    confirm: args.confirm,
    runner: provider,
    env: process.env,
  });

  const ready = res.outcomes.filter((o) => o.status === "ready").length;
  const skipped = res.outcomes.filter((o) => o.status === "skipped_ready").length;
  const rejected = res.outcomes.filter((o) => o.status === "rejected").length;
  process.stdout.write(
    `\nDone: ${ready} ready (pending review in /console/review), ${skipped} skipped, ${rejected} rejected. Measured spend: ₹${res.totalMeasuredCostInr.toFixed(2)}\n`,
  );
  await closeSqlClients();
}

main().catch(async (err: unknown) => {
  process.stderr.write(
    `library:generate failed: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  await closeSqlClients().catch(() => undefined);
  process.exitCode = 1;
});
