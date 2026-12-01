import { auditLog, eq, getDb, learningSessions, type DbClient } from "@gaps/db";

/**
 * SPEC §26 S9: when a learner asks for a session that exists but belongs to someone else, the
 * response stays a plain 404 and an audit entry is written. The entry holds ids only (actor and
 * requested session), never the owner's id, names or any content.
 */
export async function auditForeignSessionRequest(
  actorId: string,
  sessionId: string,
  db: DbClient = getDb(),
): Promise<void> {
  const [owner] = await db
    .select({ studentId: learningSessions.studentId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .limit(1);
  if (!owner || owner.studentId === actorId) return;
  await db.insert(auditLog).values({
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    actorId,
    action: "access_denied",
    targetType: "learning_session",
    targetId: sessionId,
    metadata: {},
  });
}
