import { SERVER_ERRORS } from "../server-errors";
import { randomInt } from "node:crypto";
import {
  CLASS_CODE_ALPHABET,
  CLASS_CODE_LENGTH,
  CLASS_CODE_PATTERN,
  type AdminCohortListResponse,
  type ClassInviteAction,
  type ClassInviteResponse,
  type ClassJoinResponse,
  type ClassSettings,
  type ClassLookupResponse,
  type MeClass,
} from "@gaps/contracts";
import { makeUlid } from "@gaps/domain";
import {
  and,
  asc,
  auditLog,
  classMemberships,
  cohorts,
  consentRecords,
  endMembership,
  eq,
  events,
  flags,
  getActiveMembership,
  getDb,
  getLatestEndedMembership,
  isNull,
  sql,
  startMembership,
  users,
  type DbClient,
} from "@gaps/db";
import { getLearnerAgePolicy } from "@/server/auth/age-policy";
import { assertCanAccessCohort } from "@/server/auth/guard";
import { cryptoRng } from "@/server/auth/learner";
import type { Principal } from "@/server/auth/session";
import { getAppBaseUrl } from "@/server/env";
import { applyClassAssignmentsOnJoin, releaseClassAssignmentsOnLeave } from "./assignments";
import { withLearnerLock } from "@/server/session/learner-lock";
import { getLearnerClassContext } from "./context";

/**
 * Class membership service (class join amendment). Every membership write in the application goes
 * through this module: join, leave, remove, provision (staff roster) and the invite-code controls.
 * Each write runs in one transaction under the learner lock, keeps the `users.cohort_id` cache in
 * step (through `startMembership` / `endMembership`), and writes an audit entry. A code a learner
 * typed is never logged or stored; only the outcome is.
 */

export class ClassJoinError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "ClassJoinError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** One answer for an unknown, disabled, rotated or malformed code. */
export const CLASS_NOT_FOUND_MESSAGE = SERVER_ERRORS.classNotFound;

const DEFAULT_CLASS_MAX_LEARNERS = 60;

export function readClassMaxLearners(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.CLASS_MAX_LEARNERS?.trim();
  if (!raw) return DEFAULT_CLASS_MAX_LEARNERS;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_CLASS_MAX_LEARNERS;
}

export const CLASS_JOIN_NOTICE_VERSION = "class-join-notice-v1";
export const LEFT_CLASS_FLAG_NOTE = "learner left the class";

function notFound(): ClassJoinError {
  return new ClassJoinError(CLASS_NOT_FOUND_MESSAGE, 404, "CLASS_NOT_FOUND");
}

function newId(prefix: "cmb" | "con" | "aud" | "evt", now: Date): string {
  return `${prefix}_${makeUlid(now.getTime(), cryptoRng)}`;
}

/** A self-signed-up learner (email or Google): an email and no class username. */
async function loadSelfSignupLearner(db: DbClient, studentId: string) {
  const [learner] = await db
    .select({
      id: users.id,
      role: users.role,
      email: users.email,
      username: users.username,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  if (!learner || learner.role !== "student" || learner.deletedAt) {
    throw new ClassJoinError("Learner not found", 404, "NOT_FOUND");
  }
  if (!learner.email || learner.username) {
    throw new ClassJoinError(SERVER_ERRORS.notSelfSignup, 403, "NOT_SELF_SIGNUP");
  }
  return learner;
}

async function findJoinableCohort(db: DbClient, code: string, forUpdate: boolean) {
  if (!CLASS_CODE_PATTERN.test(code)) return null;
  const rows = (await db.execute(sql`
    SELECT c.id, c.name, c.grade, o.name AS school_name
    FROM cohorts c
    JOIN organizations o ON o.id = c.org_id
    WHERE c.invite_code = ${code} AND c.self_join_enabled = true
    ${forUpdate ? sql`FOR UPDATE OF c` : sql``}
  `)) as unknown as Array<{ id: string; name: string; grade: number; school_name: string }>;
  const row = rows[0];
  return row
    ? { id: row.id, name: row.name, grade: Number(row.grade), schoolName: row.school_name }
    : null;
}

async function countActiveMembers(db: DbClient, cohortId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(classMemberships)
    .where(and(eq(classMemberships.cohortId, cohortId), isNull(classMemberships.endedAt)));
  return row?.n ?? 0;
}

async function writeAudit(
  tx: DbClient,
  now: Date,
  entry: {
    readonly actorId: string;
    readonly action: string;
    readonly targetType: string;
    readonly targetId: string;
    readonly metadata: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(auditLog).values({ id: newId("aud", now), ...entry, createdAt: now });
}

/** Preview a code: changes nothing. */
export async function lookupClass(
  studentId: string,
  code: string,
  db: DbClient = getDb(),
): Promise<ClassLookupResponse> {
  await loadSelfSignupLearner(db, studentId);
  const cohort = await findJoinableCohort(db, code, false);
  if (!cohort) throw notFound();
  return { className: cohort.name, schoolName: cohort.schoolName, grade: cohort.grade };
}

export async function joinClass(
  studentId: string,
  code: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<ClassJoinResponse> {
  return withLearnerLock(db, studentId, async (tx) => {
    await loadSelfSignupLearner(tx, studentId);
    if (await getActiveMembership(tx, studentId)) {
      throw new ClassJoinError(SERVER_ERRORS.alreadyInClass, 409, "ALREADY_IN_CLASS");
    }
    const cohort = await findJoinableCohort(tx, code, true);
    if (!cohort) throw notFound();
    if ((await countActiveMembers(tx, cohort.id)) >= readClassMaxLearners(env)) {
      throw new ClassJoinError(SERVER_ERRORS.classFull, 409, "CLASS_FULL");
    }

    const membership = await startMembership(tx, {
      id: newId("cmb", now),
      studentId,
      cohortId: cohort.id,
      source: "self_join",
      joinedAt: now,
    });
    // E5: a learner who joins later gets the class's assigned worlds.
    await applyClassAssignmentsOnJoin(tx, studentId, cohort.id, now);

    // A left-over active class_sharing grant (none is expected) is replaced, never duplicated.
    await tx
      .update(consentRecords)
      .set({ revokedAt: now, revokedBy: studentId })
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          eq(consentRecords.scope, "class_sharing"),
          isNull(consentRecords.revokedAt),
        ),
      );
    const policy = getLearnerAgePolicy(env.LEARNER_AGE_POLICY);
    await tx.insert(consentRecords).values({
      id: newId("con", now),
      studentId,
      scope: "class_sharing",
      method: "self_online",
      evidenceRef: `${CLASS_JOIN_NOTICE_VERSION}+cohort:${cohort.id}+policy:${policy}`,
      recordedBy: studentId,
      grantedAt: now,
    });

    await writeAudit(tx, now, {
      actorId: studentId,
      action: "class_joined",
      targetType: "cohort",
      targetId: cohort.id,
      metadata: { membershipId: membership.id, source: "self_join" },
    });
    await tx.insert(events).values({
      id: newId("evt", now),
      studentId,
      sessionId: null,
      type: "class_joined",
      payload: { cohortId: cohort.id, membershipId: membership.id },
      createdAt: now,
    });

    return { class: { name: cohort.name, schoolName: cohort.schoolName, grade: cohort.grade } };
  });
}

/** Shared effects of leave and remove, inside the learner-locked transaction. */
async function endWithEffects(
  tx: DbClient,
  params: {
    readonly membershipId: string;
    readonly studentId: string;
    readonly cohortId: string;
    readonly actorId: string;
    readonly reason: "left" | "removed";
    readonly now: Date;
  },
): Promise<void> {
  const { membershipId, studentId, cohortId, actorId, reason, now } = params;
  await endMembership(tx, { membershipId, studentId, endedBy: actorId, reason, endedAt: now });
  // E5: the class's assigned worlds stay with the learner as their own.
  await releaseClassAssignmentsOnLeave(tx, studentId, cohortId);

  await tx
    .update(consentRecords)
    .set({ revokedAt: now, revokedBy: actorId })
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        eq(consentRecords.scope, "class_sharing"),
        isNull(consentRecords.revokedAt),
      ),
    );

  // Review requests for that class close; safety flags stay open with staff.
  const closed = await tx
    .update(flags)
    .set({
      status: "resolved",
      resolvedBy: actorId,
      resolvedAt: now,
      resolutionNote: LEFT_CLASS_FLAG_NOTE,
    })
    .where(
      and(
        eq(flags.studentId, studentId),
        eq(flags.cohortId, cohortId),
        eq(flags.kind, "needs_teacher"),
        eq(flags.status, "open"),
      ),
    )
    .returning({ id: flags.id });

  await writeAudit(tx, now, {
    actorId,
    action: reason === "left" ? "class_left" : "class_member_removed",
    targetType: "cohort",
    targetId: cohortId,
    metadata: { membershipId, studentId, closedFlags: closed.length },
  });
  await tx.insert(events).values({
    id: newId("evt", now),
    studentId,
    sessionId: null,
    type: reason === "left" ? "class_left" : "class_removed",
    payload: { cohortId, membershipId },
    createdAt: now,
  });
}

export async function leaveClass(
  studentId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  await withLearnerLock(db, studentId, async (tx) => {
    const active = await getActiveMembership(tx, studentId);
    if (!active) {
      const [user] = await tx
        .select({ cohortId: users.cohortId })
        .from(users)
        .where(eq(users.id, studentId))
        .limit(1);
      if (user?.cohortId) {
        throw new ClassJoinError(SERVER_ERRORS.classStays, 403, "NOT_SELF_JOINED");
      }
      throw new ClassJoinError(SERVER_ERRORS.notInClass, 404, "NOT_IN_CLASS");
    }
    if (active.source !== "self_join") {
      // Provisioned learners sign in with their class code, so leaving would lock them out.
      throw new ClassJoinError(SERVER_ERRORS.classStays, 403, "NOT_SELF_JOINED");
    }
    await endWithEffects(tx, {
      membershipId: active.id,
      studentId,
      cohortId: active.cohortId,
      actorId: studentId,
      reason: "left",
      now,
    });
  });
}

/**
 * The assigned teacher or staff removes a student from a class. Teachers may remove self-joined
 * students only; provisioned students (whose sign-in depends on the class) only by staff.
 */
export async function removeFromClass(
  principal: Principal,
  cohortId: string,
  studentId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  await assertCanAccessCohort(principal, cohortId, db);
  await withLearnerLock(db, studentId, async (tx) => {
    const active = await getActiveMembership(tx, studentId);
    const [user] = await tx
      .select({ cohortId: users.cohortId, role: users.role, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, studentId))
      .limit(1);
    const inThisClass = active
      ? active.cohortId === cohortId
      : Boolean(user && user.cohortId === cohortId);
    if (!user || user.role !== "student" || user.deletedAt || !inThisClass) {
      throw new ClassJoinError("Student not found", 404, "NOT_FOUND");
    }
    const selfJoined = active !== null && active.source !== "provisioned";
    if (!selfJoined && principal.role !== "staff_admin") {
      throw new ClassJoinError(SERVER_ERRORS.staffOnlyRemove, 403, "PROVISIONED_STAFF_ONLY");
    }
    const membershipId =
      active?.id ??
      // A provisioned student with only the cache (no row) gets one, so the removal is recorded.
      (
        await tx
          .insert(classMemberships)
          .values({
            id: newId("cmb", now),
            studentId,
            cohortId,
            source: "provisioned",
            joinedAt: now,
          })
          .returning({ id: classMemberships.id })
      )[0]!.id;
    await endWithEffects(tx, {
      membershipId,
      studentId,
      cohortId,
      actorId: principal.userId,
      reason: "removed",
      now,
    });
  });
}

/**
 * Staff roster path: a new provisioned student enters their class. Call in the transaction that
 * created the user row.
 */
export async function provisionMembership(
  tx: DbClient,
  params: { readonly studentId: string; readonly cohortId: string; readonly actorId: string },
  now: Date = new Date(),
): Promise<void> {
  const membership = await startMembership(tx, {
    id: newId("cmb", now),
    studentId: params.studentId,
    cohortId: params.cohortId,
    source: "provisioned",
    joinedAt: now,
  });
  await applyClassAssignmentsOnJoin(tx, params.studentId, params.cohortId, now);
  await writeAudit(tx, now, {
    actorId: params.actorId,
    action: "class_member_provisioned",
    targetType: "cohort",
    targetId: params.cohortId,
    metadata: { membershipId: membership.id, studentId: params.studentId },
  });
}

/** A fresh invite code: unused by any class's invite code or login code. */
async function generateInviteCode(db: DbClient): Promise<string> {
  for (let tries = 0; tries < 20; tries += 1) {
    let code = "";
    for (let i = 0; i < CLASS_CODE_LENGTH; i += 1) {
      code += CLASS_CODE_ALPHABET[randomInt(CLASS_CODE_ALPHABET.length)];
    }
    const [clash] = await db
      .select({ id: cohorts.id })
      .from(cohorts)
      .where(sql`${cohorts.inviteCode} = ${code} OR upper(${cohorts.joinCode}) = ${code}`)
      .limit(1);
    if (!clash) return code;
  }
  throw new ClassJoinError(SERVER_ERRORS.codeUnavailable, 503, "CODE_UNAVAILABLE");
}

async function inviteView(
  db: DbClient,
  cohortId: string,
  env: Record<string, string | undefined>,
): Promise<ClassInviteResponse> {
  const [row] = await db
    .select({
      inviteCode: cohorts.inviteCode,
      enabled: cohorts.selfJoinEnabled,
      rotatedAt: cohorts.inviteCodeRotatedAt,
    })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId))
    .limit(1);
  if (!row) throw new ClassJoinError("Class not found", 404, "NOT_FOUND");
  const base = getAppBaseUrl().replace(/\/+$/, "");
  return {
    inviteCode: row.inviteCode,
    joinUrl: row.inviteCode ? `${base}/join/${row.inviteCode}` : null,
    enabled: row.enabled && row.inviteCode !== null,
    memberCount: await countActiveMembers(db, cohortId),
    max: readClassMaxLearners(env),
    rotatedAt: row.rotatedAt ? row.rotatedAt.toISOString() : null,
  };
}

export async function getClassInvite(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<ClassInviteResponse> {
  await assertCanAccessCohort(principal, cohortId, db);
  return inviteView(db, cohortId, env);
}

/** enable (making a code if there is none), disable, or rotate. Rotating never touches join_code. */
export async function manageClassInvite(
  principal: Principal,
  cohortId: string,
  action: ClassInviteAction,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<ClassInviteResponse> {
  await assertCanAccessCohort(principal, cohortId, db);
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DbClient;
    await tx.execute(sql`SELECT id FROM cohorts WHERE id = ${cohortId} FOR UPDATE`);
    const [current] = await tx
      .select({ inviteCode: cohorts.inviteCode })
      .from(cohorts)
      .where(eq(cohorts.id, cohortId))
      .limit(1);
    if (action === "enable") {
      const inviteCode = current?.inviteCode ?? (await generateInviteCode(tx));
      await tx
        .update(cohorts)
        .set({ selfJoinEnabled: true, inviteCode })
        .where(eq(cohorts.id, cohortId));
    } else if (action === "disable") {
      await tx.update(cohorts).set({ selfJoinEnabled: false }).where(eq(cohorts.id, cohortId));
    } else {
      const inviteCode = await generateInviteCode(tx);
      await tx
        .update(cohorts)
        .set({ inviteCode, inviteCodeRotatedAt: now })
        .where(eq(cohorts.id, cohortId));
    }
    await writeAudit(tx, now, {
      actorId: principal.userId,
      action: `class_invite_${action}`,
      targetType: "cohort",
      targetId: cohortId,
      metadata: {},
    });
  });
  return inviteView(db, cohortId, env);
}

/** Session 16 (A1): the class settings a teacher can change. */
export async function getClassSettings(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
): Promise<ClassSettings> {
  const cohort = await assertCanAccessCohort(principal, cohortId, db);
  return { under13TypedTopics: cohort.under13TypedTopics };
}

/** Changes the class settings; each change is audit-logged with its old and new value. */
export async function updateClassSettings(
  principal: Principal,
  cohortId: string,
  settings: ClassSettings,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<ClassSettings> {
  await assertCanAccessCohort(principal, cohortId, db);
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DbClient;
    const [current] = await tx
      .select({ under13TypedTopics: cohorts.under13TypedTopics })
      .from(cohorts)
      .where(eq(cohorts.id, cohortId))
      .for("update");
    if (current?.under13TypedTopics === settings.under13TypedTopics) return;
    await tx
      .update(cohorts)
      .set({ under13TypedTopics: settings.under13TypedTopics })
      .where(eq(cohorts.id, cohortId));
    await writeAudit(tx, now, {
      actorId: principal.userId,
      action: "class_under13_typed_topics",
      targetType: "cohort",
      targetId: cohortId,
      metadata: {
        from: current?.under13TypedTopics ?? false,
        to: settings.under13TypedTopics,
      },
    });
  });
  return getClassSettings(principal, cohortId, db);
}

/** `GET /me` `class` for a student: their active class, and whether they may leave it. */
export async function getMeClass(
  studentId: string,
  db: DbClient = getDb(),
): Promise<MeClass | null> {
  const ctx = await getLearnerClassContext(studentId, db);
  if (!ctx.cohort) return null;
  return {
    name: ctx.cohort.name,
    schoolName: ctx.cohort.schoolName,
    canLeave: ctx.kind === "self_join",
  };
}

/**
 * The one-time Home notice after a teacher or staff removed the learner from a class. Shown until
 * the learner has seen it (stored in `users.settings.classNoticeSeen`).
 */
export async function getClassRemovedNotice(
  studentId: string,
  db: DbClient = getDb(),
): Promise<{ readonly membershipId: string; readonly className: string } | null> {
  const ended = await getLatestEndedMembership(db, studentId);
  if (!ended || ended.endReason !== "removed") return null;
  const [user] = await db
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  const settings =
    user?.settings && typeof user.settings === "object" && !Array.isArray(user.settings)
      ? (user.settings as Record<string, unknown>)
      : {};
  if (settings.classNoticeSeen === ended.id) return null;
  const [cohort] = await db
    .select({ name: cohorts.name })
    .from(cohorts)
    .where(eq(cohorts.id, ended.cohortId))
    .limit(1);
  return cohort ? { membershipId: ended.id, className: cohort.name } : null;
}

export async function markClassNoticeSeen(
  studentId: string,
  db: DbClient = getDb(),
): Promise<void> {
  const notice = await getClassRemovedNotice(studentId, db);
  if (!notice) return;
  await db
    .update(users)
    .set({
      settings: sql`coalesce(${users.settings}, '{}'::jsonb) || ${JSON.stringify({ classNoticeSeen: notice.membershipId })}::jsonb`,
    })
    .where(eq(users.id, studentId));
}

/** Pilot Console > Classes: the staff member's organisation's classes, with active member counts. */
export async function listOrgCohorts(
  principal: Principal,
  db: DbClient = getDb(),
): Promise<AdminCohortListResponse> {
  if (principal.role !== "staff_admin" || !principal.orgId) return { cohorts: [] };
  const rows = await db
    .select({
      id: cohorts.id,
      name: cohorts.name,
      grade: cohorts.grade,
      selfJoinEnabled: cohorts.selfJoinEnabled,
      memberCount: sql<number>`(
        SELECT count(*)::int FROM class_memberships m
        WHERE m.cohort_id = "cohorts"."id" AND m.ended_at IS NULL
      )`,
    })
    .from(cohorts)
    .where(eq(cohorts.orgId, principal.orgId))
    .orderBy(asc(cohorts.name));
  return { cohorts: rows.map((r) => ({ ...r, memberCount: Number(r.memberCount) })) };
}
