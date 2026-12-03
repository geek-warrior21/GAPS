import {
  attempts,
  categories,
  chapters,
  concepts,
  courses,
  eq,
  getDb,
  inArray,
  learningSessions,
  packItems,
  worlds,
  type DbClient,
} from "@gaps/db";

/**
 * Teacher scope (class join amendment): the one rule for what a teacher may see of a class
 * learner, provisioned or self-joined.
 *
 * - Concepts: those that belong to any course in a `school`-group category. Concept status is per
 *   (learner, concept), so a school concept's status also reflects evidence earned in any other
 *   world that contains it. That is intended.
 * - Worlds: those whose course is in a `school`-group category.
 * - Sessions: those in a school world; a session with no world (Daily Quest) counts only when its
 *   focus concept is a school concept.
 * - Attempts: on a school concept, in a school world or in no world.
 * - Review flags (`needs_teacher`, `content_dispute`, `content_error`): only when they can be placed
 *   on a school concept or world; everything else goes to staff only. `safety` flags are unchanged
 *   (class teacher + staff).
 *
 * School or explore is decided from `categories.group` only, never from subject names.
 */
export interface TeacherScope {
  readonly schoolCourseIds: ReadonlySet<string>;
  readonly schoolConceptIds: ReadonlySet<string>;
  isSchoolConcept(conceptId: string | null | undefined): boolean;
  isSchoolWorld(worldId: string | null | undefined): boolean;
  isVisibleSession(session: {
    readonly worldId: string | null;
    readonly focusConceptId: string | null;
  }): boolean;
  isVisibleAttempt(attempt: {
    readonly worldId: string | null;
    readonly conceptId: string;
  }): boolean;
}

export const TEACHER_VISIBLE_FLAG_KINDS_ALWAYS = new Set(["safety"]);

/**
 * Loads the school concept and course sets, and the course of each world in `worldIds` (the
 * learners' worlds the caller is about to show).
 */
export async function loadTeacherScope(
  studentIds: readonly string[],
  db: DbClient = getDb(),
): Promise<TeacherScope> {
  const [schoolConceptRows, worldRows] = await Promise.all([
    db
      .select({ conceptId: concepts.id, courseId: courses.id })
      .from(concepts)
      .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
      .innerJoin(courses, eq(chapters.courseId, courses.id))
      .innerJoin(categories, eq(courses.categoryId, categories.id))
      .where(eq(categories.group, "school")),
    studentIds.length > 0
      ? db
          .select({ id: worlds.id, group: categories.group })
          .from(worlds)
          .innerJoin(courses, eq(worlds.courseId, courses.id))
          .innerJoin(categories, eq(courses.categoryId, categories.id))
          .where(inArray(worlds.studentId, [...studentIds]))
      : Promise.resolve([] as { id: string; group: string }[]),
  ]);

  const schoolConceptIds = new Set(schoolConceptRows.map((r) => r.conceptId));
  const schoolCourseIds = new Set(schoolConceptRows.map((r) => r.courseId));
  const schoolWorldIds = new Set(worldRows.filter((w) => w.group === "school").map((w) => w.id));

  const isSchoolConcept = (id: string | null | undefined) =>
    typeof id === "string" && schoolConceptIds.has(id);
  const isSchoolWorld = (id: string | null | undefined) =>
    typeof id === "string" && schoolWorldIds.has(id);

  return {
    schoolCourseIds,
    schoolConceptIds,
    isSchoolConcept,
    isSchoolWorld,
    isVisibleSession: (s) =>
      s.worldId !== null ? isSchoolWorld(s.worldId) : isSchoolConcept(s.focusConceptId),
    isVisibleAttempt: (a) =>
      isSchoolConcept(a.conceptId) && (a.worldId === null || isSchoolWorld(a.worldId)),
  };
}

/**
 * Whether a teacher may see a flag. `safety` flags always (their routing is unchanged); review
 * flags only when their source can be placed on a school concept or world.
 */
export async function filterTeacherVisibleFlags<
  T extends { readonly kind: string; readonly sourceType: string; readonly sourceId: string },
>(rows: readonly T[], scope: TeacherScope, db: DbClient = getDb()): Promise<T[]> {
  const review = rows.filter((r) => !TEACHER_VISIBLE_FLAG_KINDS_ALWAYS.has(r.kind));
  const ids = (type: string) =>
    Array.from(new Set(review.filter((r) => r.sourceType === type).map((r) => r.sourceId)));
  const packIds = ids("pack_item");
  const sessionIds = ids("learning_session");
  const attemptIds = ids("attempt");

  const [packRows, sessionRows, attemptRows] = await Promise.all([
    packIds.length > 0
      ? db
          .select({ id: packItems.id, conceptId: packItems.conceptId })
          .from(packItems)
          .where(inArray(packItems.id, packIds))
      : Promise.resolve([] as { id: string; conceptId: string }[]),
    sessionIds.length > 0
      ? db
          .select({
            id: learningSessions.id,
            worldId: learningSessions.worldId,
            focusConceptId: learningSessions.focusConceptId,
          })
          .from(learningSessions)
          .where(inArray(learningSessions.id, sessionIds))
      : Promise.resolve(
          [] as { id: string; worldId: string | null; focusConceptId: string | null }[],
        ),
    attemptIds.length > 0
      ? db
          .select({ id: attempts.id, worldId: attempts.worldId, conceptId: attempts.conceptId })
          .from(attempts)
          .where(inArray(attempts.id, attemptIds))
      : Promise.resolve([] as { id: string; worldId: string | null; conceptId: string }[]),
  ]);

  const visible = new Set<string>();
  for (const p of packRows)
    if (scope.isSchoolConcept(p.conceptId)) visible.add(`pack_item:${p.id}`);
  for (const s of sessionRows)
    if (scope.isVisibleSession(s)) visible.add(`learning_session:${s.id}`);
  for (const a of attemptRows) if (scope.isVisibleAttempt(a)) visible.add(`attempt:${a.id}`);
  // Escalation flags (F3) name the concept; they are raised only on school subjects.
  for (const id of ids("concept")) if (scope.isSchoolConcept(id)) visible.add(`concept:${id}`);

  return rows.filter(
    (r) =>
      TEACHER_VISIBLE_FLAG_KINDS_ALWAYS.has(r.kind) || visible.has(`${r.sourceType}:${r.sourceId}`),
  );
}
