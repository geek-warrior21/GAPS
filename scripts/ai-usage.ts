/**
 * `pnpm ai:usage [--from YYYY-MM-DD] [--to YYYY-MM-DD]` (Session 14): per purpose and model, from
 * llm_calls over a range of IST days (default: the last 30): calls; p50, p95 and p99 reasoning
 * tokens; p95 output tokens; truncation rate; cache hit rate; average and worst ₹ per call.
 * Read-only; it reads only call metadata (never prompts or replies) and calls no model.
 */
import { closeSqlClients, getDb, loadRootEnv } from "../packages/db/src/index";
import {
  defaultUsageRange,
  formatUsageReport,
  usageReport,
  type UsageRange,
} from "../apps/web/server/ai/usage";

function parseRange(argv: readonly string[]): UsageRange {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const fallback = defaultUsageRange();
  return { from: value("--from") ?? fallback.from, to: value("--to") ?? fallback.to };
}

async function main(): Promise<number> {
  loadRootEnv();
  if (!process.env.DATABASE_URL) {
    process.stderr.write("ai:usage: DATABASE_URL is not set.\n");
    return 1;
  }
  const range = parseRange(process.argv.slice(2));
  const rows = await usageReport(getDb(), range);
  for (const line of formatUsageReport(range, rows)) process.stdout.write(`${line}\n`);
  return 0;
}

main()
  .then(async (code) => {
    await closeSqlClients();
    process.exitCode = code;
  })
  .catch(async (err: unknown) => {
    process.stderr.write(`ai:usage failed: ${err instanceof Error ? err.message : "error"}\n`);
    await closeSqlClients();
    process.exitCode = 1;
  });
