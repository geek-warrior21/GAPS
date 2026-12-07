/**
 * Session 10: pnpm ops:migrate [--env-file ~/.gaps/ops.env] [--skip-backup]
 *
 * Takes a backup first (pnpm ops:backup) whenever the database already holds Gaps' tables, and
 * stops if that backup fails. Then applies every migration, re-applies the managed-database
 * settings (Supabase role revokes, DB_TIMEOUTS_VIA=role timeouts), syncs the curated lesson
 * content from packages/content (upserts only; the demo seed, which also does this, never runs in
 * production) and prints the counts. An empty database (first deploy) has nothing to back up.
 *
 * Session 15: then syncs the premade topic catalog: content/catalog/plan.csv into catalog_topics,
 * and every built topic file in content/catalog/topics into the database (no model call; files
 * whose content hash the database already has are skipped; a mock-built file stops it).
 */
import { describeDatabase, hasFlag, loadOpsEnv } from "./ops-env";

async function hasGapsTables(): Promise<boolean> {
  const { closeSqlClients, getDb, sql } = await import("../../packages/db/src/index");
  try {
    const [row] = (await getDb().execute(
      sql`SELECT to_regclass('public.users') IS NOT NULL AS present`,
    )) as unknown as Array<{ present: boolean }>;
    return Boolean(row?.present);
  } finally {
    await closeSqlClients();
  }
}

async function main(): Promise<void> {
  const { source } = loadOpsEnv();
  process.stdout.write(
    `ops:migrate: settings from ${source}; database ${describeDatabase(process.env.DATABASE_URL)}\n`,
  );
  if (await hasGapsTables()) {
    if (hasFlag("--skip-backup")) {
      process.stdout.write("ops:migrate: --skip-backup given; no backup taken.\n");
    } else {
      const { runBackup } = await import("./backup");
      const backup = await runBackup();
      process.stdout.write(
        `ops:migrate: backup ${backup.file} (${(backup.bytes / 1024 / 1024).toFixed(2)} MB) taken first.\n`,
      );
    }
  } else {
    process.stdout.write("ops:migrate: empty database (first deploy); nothing to back up.\n");
  }
  const { runMigrations } = await import("../../packages/db/src/migrate");
  const { closeSqlClients } = await import("../../packages/db/src/index");
  try {
    const counts = await runMigrations();
    process.stdout.write(
      `ops:migrate: migrations applied (attempts ${counts.total}, E1 ${counts.e1}, E2 ${counts.e2}, E3 ${counts.e3}; re-graded ${counts.e1OnGeneratedRegraded}).\n`,
    );
    const { syncContent } = await import("../../packages/db/src/content-sync");
    const content = await syncContent();
    process.stdout.write(
      `ops:migrate: curated content synced (${content.coursesCount} courses, ${content.conceptsCount} concepts, ${content.templatesCount} templates).\n`,
    );
    const { catalogDir, committedCatalogTopicsDir, readCatalogTopicFiles } =
      await import("../../apps/web/server/catalog/files");
    const { syncCatalog } = await import("../../apps/web/server/catalog/store");
    const { getDb } = await import("../../packages/db/src/index");
    const dir = catalogDir();
    const catalog = await syncCatalog(
      getDb(),
      dir,
      readCatalogTopicFiles(committedCatalogTopicsDir(dir)),
    );
    process.stdout.write(
      `ops:migrate: topic catalog synced (${catalog.planned} planned; files: ${catalog.loaded} loaded, ${catalog.replaced} replaced, ${catalog.unchanged} unchanged).\n`,
    );
  } finally {
    await closeSqlClients();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`ops:migrate FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
