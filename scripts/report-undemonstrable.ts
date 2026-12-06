/**
 * Prints the concepts that cannot be demonstrated yet (too few distinct E1 questions), the same
 * list as /console. Report only: always exits 0 unless the database cannot be read.
 *
 *   pnpm content:undemonstrable              against DATABASE_URL
 *   pnpm content:undemonstrable --test-db    against the test database (pnpm verify)
 */
import { closeSqlClients, getDb, loadRootEnv } from "../packages/db/src/index";
import { listUndemonstrableConcepts } from "../apps/web/server/worlds/item-supply";
import { testDatabaseUrl } from "./test-db-url";

async function main(): Promise<void> {
  loadRootEnv();
  if (process.argv.includes("--test-db")) process.env.DATABASE_URL = testDatabaseUrl(process.env);
  const list = await listUndemonstrableConcepts(getDb());
  process.stdout.write(`Concepts that can't be demonstrated yet: ${list.length}\n`);
  for (const c of list) {
    process.stdout.write(
      `  ${c.conceptId} (${c.courseId}): ${c.source}, ${c.servableItems ?? "unlimited"} questions, ${c.e1Items ?? "unlimited"} that count\n`,
    );
  }
}

main()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => closeSqlClients());
