import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeSqlClients, getDb } from "./client";
import { loadRootEnv } from "./env";

export interface EvidenceGradeAuditCounts {
  readonly total: number;
  readonly nulls: number;
  readonly e1: number;
  readonly e2: number;
  readonly e3: number;
}

export async function runMigrations(databaseUrl?: string): Promise<EvidenceGradeAuditCounts> {
  loadRootEnv();
  const db = getDb(databaseUrl);
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = resolve(currentDir, "../migrations");

  await migrate(db, { migrationsFolder });

  const [counts] = (await db.execute(sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE evidence_grade IS NULL)::int AS nulls,
      count(*) FILTER (WHERE evidence_grade = 'E1')::int AS e1,
      count(*) FILTER (WHERE evidence_grade = 'E2')::int AS e2,
      count(*) FILTER (WHERE evidence_grade = 'E3')::int AS e3
    FROM attempts
  `)) as unknown as Array<EvidenceGradeAuditCounts>;

  const result: EvidenceGradeAuditCounts = {
    total: Number(counts?.total ?? 0),
    nulls: Number(counts?.nulls ?? 0),
    e1: Number(counts?.e1 ?? 0),
    e2: Number(counts?.e2 ?? 0),
    e3: Number(counts?.e3 ?? 0),
  };
  if (result.nulls > 0) {
    throw new Error(
      `Migration check failed: ${result.nulls} NULL row(s) remain in attempts.evidence_grade`,
    );
  }
  return result;
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  runMigrations()
    .then(async (counts) => {
      process.stdout.write(
        `✓ Drizzle migrations applied successfully (attempts evidence_grade: total=${counts.total}, nulls=${counts.nulls}, E1=${counts.e1}, E2=${counts.e2}, E3=${counts.e3}).\n`,
      );
      await closeSqlClients();
      process.exitCode = 0;
    })
    .catch(async (err: unknown) => {
      process.stderr.write(
        `✗ Migration failed: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      await closeSqlClients();
      process.exitCode = 1;
    });
}
