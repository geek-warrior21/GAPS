/**
 * `pnpm catalog:build [--dry-run] [--limit N] [--retry-failed]` (Session 15): builds the planned
 * premade catalog topics not yet built (scripts/catalog/build.ts). --dry-run prints the worst-case
 * cost per topic and in total and calls no model (and needs no database).
 */
import { closeSqlClients, getDb, loadRootEnv } from "../packages/db/src/index";
import { catalogDir, catalogTopicsDir } from "../apps/web/server/catalog/files";
import { catalogDryRun, runCatalogBuild } from "./catalog/build";

async function main(): Promise<void> {
  loadRootEnv();
  const args = process.argv.slice(2);
  const known = new Set(["--dry-run", "--limit", "--retry-failed"]);
  const limitAt = args.indexOf("--limit");
  const limit = limitAt >= 0 ? Number(args[limitAt + 1]) : undefined;
  for (const [i, a] of args.entries()) {
    if (!known.has(a) && !(i === limitAt + 1 && limitAt >= 0))
      throw new Error(`Unknown option ${a}`);
  }
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
    throw new Error("--limit needs a whole number above 0");
  }
  const print = (line: string) => process.stdout.write(`${line}\n`);
  const dir = catalogDir();
  // Mock-provider builds go to topics-mock (git-ignored), never to the committed topics.
  const topicsDir = catalogTopicsDir(dir, process.env.LLM_PROVIDER);
  if (args.includes("--dry-run")) {
    await catalogDryRun({ dir, topicsDir, env: process.env, limit, print });
    return;
  }
  try {
    const summary = await runCatalogBuild(getDb(), {
      dir,
      topicsDir,
      env: process.env,
      limit,
      retryFailed: args.includes("--retry-failed"),
      print,
    });
    if (summary.failed.length > 0) process.exitCode = 1;
  } finally {
    await closeSqlClients();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `catalog:build FAILED: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exitCode = 1;
});
