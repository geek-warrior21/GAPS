import { computeSparksAward, toIstDateString, type AssistanceLevel } from "@gaps/domain";
import { and, createStudentRepo, eq, gte, sparksLedger, sql, type DbClient } from "@gaps/db";

export type SpecSparkKind =
  "correct" | "demonstrated" | "retained" | "quest" | "boss_finish" | "boss_win";

/**
 * Awards Sparks exactly as SPEC §19.7 defines them (amounts from the domain's SPARK_AMOUNTS,
 * idempotency key (sourceId, kind), daily cap of 300 per Asia/Kolkata day). Returns the amount
 * actually awarded (0 for a duplicate or when the cap is reached).
 */
export async function awardSpecSparks(
  db: DbClient,
  studentId: string,
  kind: SpecSparkKind,
  sourceId: string,
  at: Date,
  assistance: AssistanceLevel = 0,
): Promise<number> {
  const istToday = toIstDateString(at.toISOString());
  const istStartUtc = new Date(`${istToday}T00:00:00+05:30`);
  const [todayRow] = await db
    .select({ total: sql<number>`coalesce(sum(${sparksLedger.amount}), 0)::int` })
    .from(sparksLedger)
    .where(and(eq(sparksLedger.studentId, studentId), gte(sparksLedger.createdAt, istStartUtc)));
  const repo = createStudentRepo(studentId, db);
  const result = computeSparksAward({
    kind,
    sourceId,
    assistance,
    currentDailyTotal: todayRow?.total ?? 0,
    currentLifetimeTotal: await repo.getSparksTotal(),
  });
  if (result.awarded <= 0) return 0;
  const spk = await repo.awardSparks(sourceId, kind, result.awarded, at);
  return spk.awarded ? result.awarded : 0;
}
