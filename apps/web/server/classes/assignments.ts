import {
  and,
  auditLog,
  classMemberships,
  classWorldAssignments,
  conceptBeliefs,
  createOrUnarchiveWorld,
  eq,
  getDb,
  inArray,
  isNull,
  sql,
  users,
  worlds,
  type DbClient,
} from "@gaps/db";
import { conceptItemSupplies, queueAuthorJobIfNeeded } from "../worlds/item-supply";
import type {
  AssignableCourseDto,
  ClassAssignmentDto,
  ClassAssignmentsResponse,
} from "@gaps/contracts";
import { makeUlid } from "@gaps/domain";
import { cryptoRng } from "../auth/learner";
import { AuthError } from "../auth/service";
import { assertCanAccessCohort } from "../auth/guard";
import type { Principal } from "../auth/session";
import { log } from "../log";
import { withLearnerLock } from "../session/learner-lock";
import { loadCourseGraph } from "../worlds/course-graph";

/**
 * E5 (founder decision I6): teachers assign worlds and focus concepts to their class.
 *
 * - Assignable: ready catalog courses (curated, or staff catalog topics) in a `school` category,
 *   never an adult-tier topic. Teachers only ever see school-subject work (class join CJ.4), so an
 *   assignment never shows a teacher anything outside that scope.
 * - Assigning gives every active class learner the world (origin `class_assigned`), or marks their
 *   existing world assigned. Learners who join later get it as they join.
 * - The optional focus concept is the world's focus for each learner until they demonstrate it.
 * - Unassigning (or leaving the class) leaves the world with the learner as their own.
 * - Teachers act only on their own classes (404 otherwise); every change is audit-logged.
 */

type AssignmentRow = typeof classWorldAssignments.$inferSelect;

const DEMONSTRATED = new Set(["demonstrated", "retained"]);

function newId(prefix: "cwa" | "wld" | "aud", now: Date): string {
  return `${prefix}_${makeUlid(now.getTime(), cryptoRng)}`;
}

async function writeAudit(
  db: DbClient,
  now: Date,
  entry: {
    readonly actorId: string;
    readonly action: string;
    readonly targetId: string;
    readonly metadata: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(auditLog).values({
    id: newId("aud", now),
    actorId: entry.actorId,
    action: entry.action,
    targetType: "cohort",
    targetId: entry.targetId,
    metadata: entry.metadata,
    createdAt: now,
  });
}

/** Ready school-subject catalog courses a teacher may assign. */
export async function listAssignableCourses(db: DbClient): Promise<AssignableCourseDto[]> {
  // Session 3 answer 4: any ready catalog course in any category — curated, staff-written, or
  // AI-made from the staff title list (course_topics.created_from = 'catalog') — on the under-18
  // topic tier. A course made from a learner's own typed topic (created_from = 'student') never
  // appears.
  const result = await db.execute(sql`
    SELECT DISTINCT c.id, c.student_title AS title, c.icon, c.kind
    FROM courses c
    LEFT JOIN course_topics t ON t.course_id = c.id
    WHERE c.status = 'ready'
      AND (c.kind = 'curated' OR t.created_from = 'catalog')
      AND (c.kind = 'curated' OR t.policy_tier = 'under_18')
      AND NOT EXISTS (
        SELECT 1 FROM course_topics s WHERE s.course_id = c.id AND s.created_from = 'student'
      )
    ORDER BY title
  `);
  const rows = result as unknown as ReadonlyArray<{
    id: string;
    title: string;
    icon: string;
    kind: string;
  }>;
  return Promise.all(
    rows.map(async (r) => {
      const graph = await loadCourseGraph(r.id, db);
      const supplies = await conceptItemSupplies(
        db,
        graph.ownConcepts.map((c) => c.id),
      );
      return {
        courseId: r.id,
        title: r.title,
        icon: r.icon,
        aiMade: r.kind === "generated",
        concepts: graph.ownConcepts.map((c) => ({
          id: c.id,
          title: c.studentTitle,
          needsMoreQuestions: supplies.get(c.id)?.demonstrable === false,
        })),
      };
    }),
  );
}

async function isAssignable(db: DbClient, courseId: string): Promise<boolean> {
  return (await listAssignableCourses(db)).some((c) => c.courseId === courseId);
}

/**
 * Gives one learner the assigned world, or marks their existing world assigned. Idempotent; runs
 * under the caller's learner lock.
 */
async function applyAssignmentToLearner(
  tx: DbClient,
  studentId: string,
  assignment: AssignmentRow,
  now: Date,
): Promise<void> {
  const { world } = await createOrUnarchiveWorld(tx, {
    id: newId("wld", now),
    studentId,
    courseId: assignment.courseId,
    origin: "class_assigned",
    lastOpenedAt: null,
  });
  await tx
    .update(worlds)
    .set({ assignmentId: assignment.id, assignedFocusConceptId: assignment.focusConceptId })
    .where(and(eq(worlds.id, world.id), eq(worlds.studentId, studentId)));
}

async function activeMemberIds(db: DbClient, cohortId: string): Promise<string[]> {
  const rows = await db
    .select({ studentId: classMemberships.studentId })
    .from(classMemberships)
    .where(and(eq(classMemberships.cohortId, cohortId), isNull(classMemberships.endedAt)));
  return rows.map((r) => r.studentId);
}

async function activeAssignments(db: DbClient, cohortId: string): Promise<AssignmentRow[]> {
  return db
    .select()
    .from(classWorldAssignments)
    .where(
      and(eq(classWorldAssignments.cohortId, cohortId), isNull(classWorldAssignments.unassignedAt)),
    );
}

/** A learner entering a class (join or roster) gets the class's assigned worlds. */
export async function applyClassAssignmentsOnJoin(
  tx: DbClient,
  studentId: string,
  cohortId: string,
  now: Date = new Date(),
): Promise<void> {
  for (const assignment of await activeAssignments(tx, cohortId)) {
    await applyAssignmentToLearner(tx, studentId, assignment, now);
  }
}

/** A learner leaving a class keeps its assigned worlds as their own. */
export async function releaseClassAssignmentsOnLeave(
  tx: DbClient,
  studentId: string,
  cohortId: string,
): Promise<void> {
  const ids = (await activeAssignments(tx, cohortId)).map((a) => a.id);
  if (ids.length === 0) return;
  await tx
    .update(worlds)
    .set({ assignmentId: null, assignedFocusConceptId: null })
    .where(and(eq(worlds.studentId, studentId), inArray(worlds.assignmentId, ids)));
}

export class AssignmentError extends AuthError {}

/** Assigns a world (and optional focus concept) to a class. Re-assigning updates the focus. */
export async function assignWorldToClass(
  principal: Principal,
  cohortId: string,
  input: { readonly courseId: string; readonly focusConceptId?: string | null },
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<ClassAssignmentDto> {
  await assertCanAccessCohort(principal, cohortId, db);
  if (!(await isAssignable(db, input.courseId))) {
    throw new AssignmentError("That world can't be assigned.", 400, "COURSE_NOT_ASSIGNABLE");
  }
  const focusConceptId = input.focusConceptId ?? null;
  if (focusConceptId) {
    const graph = await loadCourseGraph(input.courseId, db);
    if (!graph.ownConcepts.some((c) => c.id === focusConceptId)) {
      throw new AssignmentError("That skill isn't part of this world.", 400, "FOCUS_NOT_IN_COURSE");
    }
    // A focus with too few questions gets one author job (the screen says so too).
    await queueAuthorJobIfNeeded(db, focusConceptId, now);
  }

  const [existing] = await db
    .select()
    .from(classWorldAssignments)
    .where(
      and(
        eq(classWorldAssignments.cohortId, cohortId),
        eq(classWorldAssignments.courseId, input.courseId),
        isNull(classWorldAssignments.unassignedAt),
      ),
    )
    .limit(1);
  let assignment: AssignmentRow;
  if (existing) {
    const [updated] = await db
      .update(classWorldAssignments)
      .set({ focusConceptId })
      .where(eq(classWorldAssignments.id, existing.id))
      .returning();
    assignment = updated ?? existing;
  } else {
    const [inserted] = await db
      .insert(classWorldAssignments)
      .values({
        id: newId("cwa", now),
        cohortId,
        courseId: input.courseId,
        focusConceptId,
        assignedBy: principal.userId,
        assignedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (!inserted) {
      // A concurrent request assigned it first; apply that one.
      return assignWorldToClass(principal, cohortId, input, db, now);
    }
    assignment = inserted;
  }
  await writeAudit(db, now, {
    actorId: principal.userId,
    action: existing ? "class_world_focus_changed" : "class_world_assigned",
    targetId: cohortId,
    metadata: { assignmentId: assignment.id, courseId: input.courseId, focusConceptId },
  });

  // Each learner under their own lock (the same order every learner writer uses).
  for (const studentId of await activeMemberIds(db, cohortId)) {
    await withLearnerLock(db, studentId, (tx) =>
      applyAssignmentToLearner(tx, studentId, assignment, now),
    );
  }
  log.info("classes.world_assigned", { assignmentId: assignment.id });
  return (await describeAssignments(db, cohortId, [assignment])).find(
    (a) => a.id === assignment.id,
  )!;
}

/** Unassigns a world; every learner keeps it as their own. */
export async function unassignWorldFromClass(
  principal: Principal,
  cohortId: string,
  assignmentId: string,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<void> {
  await assertCanAccessCohort(principal, cohortId, db);
  const [ended] = await db
    .update(classWorldAssignments)
    .set({ unassignedAt: now, unassignedBy: principal.userId })
    .where(
      and(
        eq(classWorldAssignments.id, assignmentId),
        eq(classWorldAssignments.cohortId, cohortId),
        isNull(classWorldAssignments.unassignedAt),
      ),
    )
    .returning();
  if (!ended) throw new AssignmentError("Assignment not found", 404, "NOT_FOUND");
  await db
    .update(worlds)
    .set({ assignmentId: null, assignedFocusConceptId: null })
    .where(eq(worlds.assignmentId, assignmentId));
  await writeAudit(db, now, {
    actorId: principal.userId,
    action: "class_world_unassigned",
    targetId: cohortId,
    metadata: { assignmentId, courseId: ended.courseId },
  });
}

/** Per-assigned-world progress for the class: each member's demonstrated skills and focus. */
async function describeAssignments(
  db: DbClient,
  cohortId: string,
  assignments: readonly AssignmentRow[],
): Promise<ClassAssignmentDto[]> {
  const memberIds = await activeMemberIds(db, cohortId);
  const members =
    memberIds.length === 0
      ? []
      : await db
          .select({ id: users.id, displayName: users.displayName })
          .from(users)
          .where(inArray(users.id, memberIds))
          .orderBy(users.displayName);
  const beliefs =
    memberIds.length === 0
      ? []
      : await db
          .select({
            studentId: conceptBeliefs.studentId,
            conceptId: conceptBeliefs.conceptId,
            status: conceptBeliefs.status,
          })
          .from(conceptBeliefs)
          .where(inArray(conceptBeliefs.studentId, memberIds));
  const demonstrated = new Set(
    beliefs.filter((b) => DEMONSTRATED.has(b.status)).map((b) => `${b.studentId}:${b.conceptId}`),
  );

  const out: ClassAssignmentDto[] = [];
  for (const a of assignments) {
    const graph = await loadCourseGraph(a.courseId, db);
    const [course] = await db.execute(
      sql`SELECT student_title AS title, icon FROM courses WHERE id = ${a.courseId}`,
    );
    const focus = a.focusConceptId
      ? graph.ownConcepts.find((c) => c.id === a.focusConceptId)
      : undefined;
    const worldRows =
      memberIds.length === 0
        ? []
        : await db
            .select({ studentId: worlds.studentId, lastOpenedAt: worlds.lastOpenedAt })
            .from(worlds)
            .where(and(eq(worlds.assignmentId, a.id), inArray(worlds.studentId, memberIds)));
    const opened = new Map(worldRows.map((w) => [w.studentId, w.lastOpenedAt]));
    out.push({
      id: a.id,
      courseId: a.courseId,
      title: String((course as { title?: unknown } | undefined)?.title ?? ""),
      icon: String((course as { icon?: unknown } | undefined)?.icon ?? ""),
      focusConcept: focus ? { id: focus.id, title: focus.studentTitle } : null,
      assignedAt: a.assignedAt.toISOString(),
      totalConcepts: graph.ownConcepts.length,
      learners: members.map((m) => ({
        studentId: m.id,
        displayName: m.displayName,
        demonstrated: graph.ownConcepts.filter((c) => demonstrated.has(`${m.id}:${c.id}`)).length,
        focusDemonstrated: focus ? demonstrated.has(`${m.id}:${focus.id}`) : null,
        lastOpenedAt: opened.get(m.id)?.toISOString() ?? null,
      })),
    });
  }
  return out;
}

/** The class's assignments with progress, plus the courses a teacher can assign. */
export async function getClassAssignments(
  principal: Principal,
  cohortId: string,
  db: DbClient = getDb(),
): Promise<ClassAssignmentsResponse> {
  await assertCanAccessCohort(principal, cohortId, db);
  const [assignments, assignable] = await Promise.all([
    activeAssignments(db, cohortId),
    listAssignableCourses(db),
  ]);
  return {
    assignments: await describeAssignments(db, cohortId, assignments),
    assignable,
  };
}
