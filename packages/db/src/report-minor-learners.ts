import { pathToFileURL } from "node:url";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { isMinorFromBirthMonthYear, todayInKolkata } from "@gaps/contracts";
import { closeSqlClients, getDb, type DbClient } from "./client";
import { loadRootEnv } from "./env";
import { users } from "./schema";

/**
 * Find user IDs of active self-signed-up learners (including those who joined a class with an
 * invite code) who are (or may conservatively be) under 18 as of `now` in Asia/Kolkata. Selects only id, birthYear and birthMonth so
 * names and emails are never read or printed.
 */
export async function findMinorLearnerIds(
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<string[]> {
  const today = todayInKolkata(now);
  const rows = await db
    .select({
      id: users.id,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(
      and(
        eq(users.role, "student"),
        eq(users.status, "active"),
        isNull(users.deletedAt),
        // Self-signed-up learners: no class, or a class they joined themselves (class join
        // amendment). Provisioned class accounts are the school's and are never reported.
        or(
          isNull(users.cohortId),
          sql`EXISTS (SELECT 1 FROM class_memberships m WHERE m.student_id = ${users.id} AND m.ended_at IS NULL AND m.source <> 'provisioned')`,
        ),
      ),
    )
    .orderBy(asc(users.id));

  return rows
    .filter((row) =>
      isMinorFromBirthMonthYear({ birthYear: row.birthYear, birthMonth: row.birthMonth }, today),
    )
    .map((row) => row.id);
}

/** Format the minor learner report cleanly with count and user IDs only (no names or emails). */
export function formatMinorLearnersReport(ids: readonly string[]): string {
  const header = `Minor self-sign-up learners: ${ids.length}`;
  return ids.length === 0 ? `${header}\n` : `${header}\n${ids.join("\n")}\n`;
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  loadRootEnv();
  findMinorLearnerIds()
    .then(async (ids) => {
      process.stdout.write(formatMinorLearnersReport(ids));
      await closeSqlClients();
      process.exitCode = 0;
    })
    .catch(async (err: unknown) => {
      process.stderr.write(`Report failed: ${err instanceof Error ? err.message : String(err)}\n`);
      await closeSqlClients();
      process.exitCode = 1;
    });
}
