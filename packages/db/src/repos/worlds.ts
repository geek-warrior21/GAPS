import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import type { DbClient } from "../client";
import { categories, courses, worlds } from "../schema";

export type CategoryRow = typeof categories.$inferSelect;
export type CourseRow = typeof courses.$inferSelect;
export type WorldRow = typeof worlds.$inferSelect;

export interface WorldWithCourse {
  readonly world: WorldRow;
  readonly course: CourseRow;
  readonly category: CategoryRow;
}

export async function listCategories(db: DbClient): Promise<CategoryRow[]> {
  return db.select().from(categories).orderBy(asc(categories.ord));
}

export async function listCourses(
  db: DbClient,
  options?: { readonly status?: string; readonly categoryId?: string },
): Promise<CourseRow[]> {
  const conds = [];
  if (options?.status) conds.push(eq(courses.status, options.status));
  if (options?.categoryId) conds.push(eq(courses.categoryId, options.categoryId));
  return db
    .select()
    .from(courses)
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(asc(courses.kind), asc(courses.title));
}

export async function getCourseById(db: DbClient, courseId: string): Promise<CourseRow | null> {
  const rows = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  return rows[0] ?? null;
}

export async function listStudentWorlds(
  db: DbClient,
  studentId: string,
  options?: { readonly includeArchived?: boolean; readonly status?: string },
): Promise<WorldWithCourse[]> {
  const conds = [eq(worlds.studentId, studentId)];
  if (options?.status) {
    conds.push(eq(worlds.status, options.status));
  } else if (!options?.includeArchived) {
    conds.push(ne(worlds.status, "archived"));
  }

  return db
    .select({
      world: worlds,
      course: courses,
      category: categories,
    })
    .from(worlds)
    .innerJoin(courses, eq(worlds.courseId, courses.id))
    .innerJoin(categories, eq(courses.categoryId, categories.id))
    .where(and(...conds))
    .orderBy(
      desc(worlds.pinned),
      sql`${worlds.lastOpenedAt} DESC NULLS LAST`,
      desc(worlds.createdAt),
    );
}

export async function getStudentWorld(
  db: DbClient,
  studentId: string,
  worldId: string,
): Promise<WorldWithCourse | null> {
  const rows = await db
    .select({
      world: worlds,
      course: courses,
      category: categories,
    })
    .from(worlds)
    .innerJoin(courses, eq(worlds.courseId, courses.id))
    .innerJoin(categories, eq(courses.categoryId, categories.id))
    .where(and(eq(worlds.id, worldId), eq(worlds.studentId, studentId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getStudentWorldByCourse(
  db: DbClient,
  studentId: string,
  courseId: string,
): Promise<WorldRow | null> {
  const rows = await db
    .select()
    .from(worlds)
    .where(
      and(
        eq(worlds.studentId, studentId),
        eq(worlds.courseId, courseId),
        ne(worlds.status, "archived"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function createOrUnarchiveWorld(
  db: DbClient,
  input: {
    readonly id: string;
    readonly studentId: string;
    readonly courseId: string;
    readonly origin:
      "suggested" | "typed" | "browsed" | "first_run" | "migrated" | "seeded" | "class_assigned";
    readonly focusConceptId?: string | null;
    readonly startConceptId?: string | null;
    readonly quickCheckDoneAt?: Date | null;
    readonly lastOpenedAt?: Date | null;
    readonly reactivatePaused?: boolean;
  },
): Promise<{ world: WorldRow; created: boolean }> {
  const active = await getStudentWorldByCourse(db, input.studentId, input.courseId);
  if (active) {
    if (input.reactivatePaused && active.status === "paused") {
      const [updated] = await db
        .update(worlds)
        .set({
          status: "active",
          lastOpenedAt: input.lastOpenedAt ?? active.lastOpenedAt ?? new Date(),
        })
        .where(eq(worlds.id, active.id))
        .returning();
      return { world: updated ?? active, created: false };
    }
    return { world: active, created: false };
  }

  // Un-archive the most recent archived world for this (student, course) if one exists.
  const archivedRows = await db
    .select()
    .from(worlds)
    .where(
      and(
        eq(worlds.studentId, input.studentId),
        eq(worlds.courseId, input.courseId),
        eq(worlds.status, "archived"),
      ),
    )
    .orderBy(desc(worlds.createdAt))
    .limit(1);

  if (archivedRows[0]) {
    const [restored] = await db
      .update(worlds)
      .set({
        status: "active",
        lastOpenedAt: input.lastOpenedAt ?? new Date(),
      })
      .where(eq(worlds.id, archivedRows[0].id))
      .returning();
    if (restored) {
      return { world: restored, created: false };
    }
  }

  const [created] = await db
    .insert(worlds)
    .values({
      id: input.id,
      studentId: input.studentId,
      courseId: input.courseId,
      status: "active",
      origin: input.origin,
      focusConceptId: input.focusConceptId ?? null,
      startConceptId: input.startConceptId ?? null,
      quickCheckDoneAt: input.quickCheckDoneAt ?? null,
      lastOpenedAt: input.lastOpenedAt ?? null,
    })
    .returning();
  if (!created) {
    throw new Error(
      `Failed to create world for student ${input.studentId} course ${input.courseId}`,
    );
  }
  return { world: created, created: true };
}

export async function updateStudentWorld(
  db: DbClient,
  studentId: string,
  worldId: string,
  updates: Partial<
    Pick<
      typeof worlds.$inferInsert,
      | "status"
      | "pinned"
      | "focusConceptId"
      | "startConceptId"
      | "quickCheckDoneAt"
      | "lastOpenedAt"
    >
  >,
): Promise<WorldRow | null> {
  const [updated] = await db
    .update(worlds)
    .set(updates)
    .where(and(eq(worlds.id, worldId), eq(worlds.studentId, studentId)))
    .returning();
  return updated ?? null;
}
