import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeSqlClients, getDb } from "./client";
import { loadRootEnv } from "./env";
import { applyRoleTimeouts, revokeSupabaseApiRoles } from "./managed-db";
import { backfillGeneratedEvidenceAndReplay } from "./replay-e2";
import { encryptTotpSecret, isEncryptedTotpSecret, resolveTotpKey } from "./totp";
import { users } from "./schema";
import { eq, isNotNull } from "drizzle-orm";

export interface EvidenceGradeAuditCounts {
  /** Attempts whose grade was NULL before migrations ran (0 on a fresh database). */
  readonly nullsBeforeMigration: number;
  readonly total: number;
  readonly nulls: number;
  readonly e1: number;
  readonly e2: number;
  readonly e3: number;
  /** Unverified E1 attempts on generated/pack content re-graded to E2 (D-I1 audit). */
  readonly e1OnGeneratedRegraded: number;
  readonly beliefsChanged: number;
  readonly learnersAffected: number;
}

async function countNullGradesBeforeMigration(db: ReturnType<typeof getDb>): Promise<number> {
  try {
    const [row] = (await db.execute(
      sql`SELECT count(*)::int AS n FROM attempts WHERE evidence_grade IS NULL`,
    )) as unknown as Array<{ n: number }>;
    return Number(row?.n ?? 0);
  } catch {
    // Fresh database: the attempts table or evidence_grade column does not exist yet.
    return 0;
  }
}

/**
 * A4: staff TOTP secrets are stored encrypted. Encrypts any secret still stored as plaintext
 * (the seeded demo admin before 0008). Idempotent; never prints a secret. Returns the count.
 */
export async function encryptPlaintextTotpSecrets(
  db: ReturnType<typeof getDb>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<number> {
  const rows = await db
    .select({ id: users.id, secret: users.totpSecretEnc })
    .from(users)
    .where(isNotNull(users.totpSecretEnc));
  const plaintext = rows.filter((r) => r.secret && !isEncryptedTotpSecret(r.secret));
  if (plaintext.length === 0) return 0;
  const resolved = resolveTotpKey(env, env.NODE_ENV !== "production");
  if (!resolved.ok) {
    throw new Error(
      `${plaintext.length} TOTP secret(s) are stored unencrypted and TOTP_SECRET_KEY is ${resolved.reason}`,
    );
  }
  for (const row of plaintext) {
    try {
      await db
        .update(users)
        .set({ totpSecretEnc: encryptTotpSecret(row.secret!, resolved.key), totpLastStep: null })
        .where(eq(users.id, row.id));
    } catch {
      // Never let a driver error echo the query parameters (they hold the secret).
      throw new Error(`Could not encrypt the TOTP secret for user ${row.id}`);
    }
  }
  return plaintext.length;
}

export async function runMigrations(databaseUrl?: string): Promise<EvidenceGradeAuditCounts> {
  loadRootEnv();
  const db = getDb(databaseUrl);
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = resolve(currentDir, "../migrations");

  const nullsBeforeMigration = await countNullGradesBeforeMigration(db);
  await migrate(db, { migrationsFolder });
  await encryptPlaintextTotpSecrets(db);
  // Session 10: any managed PostgreSQL. Supabase's Data API roles never see Gaps' tables, and
  // behind a pooler that refuses startup parameters the timeouts are the role's defaults.
  await revokeSupabaseApiRoles(db);
  await applyRoleTimeouts(db);

  const [counts] = (await db.execute(sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE evidence_grade IS NULL)::int AS nulls,
      count(*) FILTER (WHERE evidence_grade = 'E1')::int AS e1,
      count(*) FILTER (WHERE evidence_grade = 'E2')::int AS e2,
      count(*) FILTER (WHERE evidence_grade = 'E3')::int AS e3
    FROM attempts
  `)) as unknown as Array<EvidenceGradeAuditCounts>;

  const nulls = Number(counts?.nulls ?? 0);
  if (nulls > 0) {
    throw new Error(
      `Migration check failed: ${nulls} NULL row(s) remain in attempts.evidence_grade`,
    );
  }

  // D-I1 audit: re-grade unverified E1 attempts on generated/pack content to E2 and replay
  // beliefs for the affected learners. Idempotent, so it is safe on every migrate run.
  const regrade = await backfillGeneratedEvidenceAndReplay(db, () => undefined);

  const [after] = (await db.execute(sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE evidence_grade = 'E1')::int AS e1,
      count(*) FILTER (WHERE evidence_grade = 'E2')::int AS e2,
      count(*) FILTER (WHERE evidence_grade = 'E3')::int AS e3
    FROM attempts
  `)) as unknown as Array<{ total: number; e1: number; e2: number; e3: number }>;

  return {
    nullsBeforeMigration,
    total: Number(after?.total ?? 0),
    nulls,
    e1: Number(after?.e1 ?? 0),
    e2: Number(after?.e2 ?? 0),
    e3: Number(after?.e3 ?? 0),
    e1OnGeneratedRegraded: regrade.attemptsMarkedE2,
    beliefsChanged: regrade.beliefsChanged,
    learnersAffected: regrade.learnersAffected,
  };
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  runMigrations()
    .then(async (counts) => {
      process.stdout.write(
        `✓ Drizzle migrations applied successfully (attempts evidence_grade audit: nullsBeforeMigration=${counts.nullsBeforeMigration}, total=${counts.total}, nulls=${counts.nulls}, E1=${counts.e1}, E2=${counts.e2}, E3=${counts.e3}, e1OnGeneratedRegraded=${counts.e1OnGeneratedRegraded}, beliefsChanged=${counts.beliefsChanged}, learnersAffected=${counts.learnersAffected}).\n`,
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
