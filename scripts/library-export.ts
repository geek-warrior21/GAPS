import path from "node:path";
import { closeSqlClients, findWorkspaceRoot, getDb, loadRootEnv } from "../packages/db/src/index";
import { exportApprovedV2TopicsToDir } from "../apps/web/server/intel/library-batch";

/**
 * Exports every approved generated Content Standard v2 topic to content/catalog/topics/<slug>.json
 * with its review record, prompt versions, and rights: original. Idempotent.
 */
async function main(): Promise<void> {
  loadRootEnv();
  const outDir = path.join(findWorkspaceRoot(), "content/catalog/topics");
  const res = await exportApprovedV2TopicsToDir(getDb(), outDir);
  process.stdout.write(
    `library:export complete: ${res.exported} exported, ${res.unchanged} unchanged (${res.files.length} total approved v2 topic(s)).\n`,
  );
  for (const f of res.files) {
    process.stdout.write(`  - ${path.relative(findWorkspaceRoot(), f)}\n`);
  }
  await closeSqlClients();
}

main().catch(async (err: unknown) => {
  process.stderr.write(
    `library:export failed: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  await closeSqlClients().catch(() => undefined);
  process.exitCode = 1;
});
