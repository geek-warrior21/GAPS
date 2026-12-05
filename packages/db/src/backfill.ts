import { createHash } from "node:crypto";
import { CATEGORIES, CATEGORIES_BY_ID, resolveCategorySlugFromGate } from "@gaps/content";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, type DbClient } from "./client";
import {
  attempts,
  bossBattles,
  categories,
  chapters,
  conceptBeliefs,
  concepts,
  courses,
  learningSessions,
  quests,
  worlds,
} from "./schema";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Produces a deterministic, spec-valid 30-char `wld_` ULID from an arbitrary key so
 * repeated backfill runs converge cleanly without generating duplicate worlds.
 */
export function deterministicWorldId(seedKey: string): string {
  const hash = createHash("sha256").update(seedKey).digest();
  // First Crockford char must be 0..7 per packages/domain/src/ids.ts ULID_RE.
  const first = CROCKFORD[(hash[0] ?? 0) % 8] ?? "0";
  let rest = "";
  for (let i = 1; i < 26; i++) {
    const byte = hash[i % hash.length] ?? 0;
    rest += CROCKFORD[byte % 32] ?? "0";
  }
  return `wld_${first}${rest}`;
}

function toTopicCourseId(rawSlug: string): string {
  const clean = rawSlug
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `GEN-${clean || "TOPIC"}`;
}

export interface BackfillResult {
  readonly generatedCoursesCreated: number;
  readonly worldsCreated: number;
  readonly sessionsLinked: number;
  readonly attemptsLinked: number;
  readonly bossesLinked: number;
  readonly questsUpdated: number;
}

/**
 * Idempotent Worlds backfill:
 * 1. Converts existing generated open-topic lesson sessions -> generated courses + worlds.
 * 2. Ensures one migrated world per course in which a student has any evidence.
 * 3. Backfills world_id on attempts, learning_sessions, boss_battles, and quests.slots.
 * Never mutates concept_beliefs.
 */
export async function backfillWorlds(db: DbClient = getDb()): Promise<BackfillResult> {
  let generatedCoursesCreated = 0;
  let worldsCreated = 0;
  let sessionsLinked = 0;
  let attemptsLinked = 0;
  let bossesLinked = 0;
  let questsUpdated = 0;

  // Ensure catalog categories exist so generated courses can reference explore categories cleanly.
  for (const cat of CATEGORIES) {
    await db
      .insert(categories)
      .values({
        id: cat.id,
        group: cat.group,
        title: cat.title,
        icon: cat.icon,
        colour: cat.colour,
        ord: cat.ord,
      })
      .onConflictDoNothing();
  }

  // Track active/paused non-archived worlds per (studentId, courseId).
  // Only the columns the backfill needs, so it runs on any schema from 0004 on (later migrations
  // add worlds columns, e.g. 0022's assignment marks).
  const worldColumns = {
    id: worlds.id,
    studentId: worlds.studentId,
    courseId: worlds.courseId,
    lastOpenedAt: worlds.lastOpenedAt,
  };
  type BackfillWorld = {
    id: string;
    studentId: string;
    courseId: string;
    lastOpenedAt: Date | null;
  };
  const activeWorldMap = new Map<string, BackfillWorld>();
  const existingWorlds = await db
    .select(worldColumns)
    .from(worlds)
    .where(ne(worlds.status, "archived"));
  for (const w of existingWorlds) {
    activeWorldMap.set(`${w.studentId}::${w.courseId}`, w);
  }

  async function ensureMigratedWorld(params: {
    studentId: string;
    courseId: string;
    lastOpenedAt: Date | null;
    focusConceptId?: string | null;
  }): Promise<BackfillWorld> {
    const key = `${params.studentId}::${params.courseId}`;
    const existing = activeWorldMap.get(key);
    if (existing) {
      if (!existing.lastOpenedAt && params.lastOpenedAt) {
        const [updated] = await db
          .update(worlds)
          .set({ lastOpenedAt: params.lastOpenedAt })
          .where(eq(worlds.id, existing.id))
          .returning(worldColumns);
        if (updated) {
          activeWorldMap.set(key, updated);
          return updated;
        }
      }
      return existing;
    }

    const worldId = deterministicWorldId(`migrated-world:${params.studentId}:${params.courseId}`);
    // Raw SQL with an explicit column list: the backfill also runs on schemas older than the
    // current one (from 0004 on), where later worlds columns do not exist yet.
    const insertedRows = (await db.execute(sql`
      INSERT INTO worlds
        (id, student_id, course_id, status, origin, focus_concept_id, start_concept_id,
         quick_check_done_at, last_opened_at)
      VALUES
        (${worldId}, ${params.studentId}, ${params.courseId}, 'active', 'migrated',
         ${params.focusConceptId ?? null}, NULL, NULL, ${params.lastOpenedAt ? params.lastOpenedAt.toISOString() : null}::timestamptz)
      ON CONFLICT DO NOTHING
      RETURNING id, student_id, course_id, last_opened_at
    `)) as unknown as ReadonlyArray<{
      id: string;
      student_id: string;
      course_id: string;
      last_opened_at: Date | string | null;
    }>;
    const row = insertedRows[0];
    const inserted: BackfillWorld | undefined = row
      ? {
          id: row.id,
          studentId: row.student_id,
          courseId: row.course_id,
          lastOpenedAt: row.last_opened_at === null ? null : new Date(row.last_opened_at),
        }
      : undefined;

    if (inserted) {
      worldsCreated++;
      activeWorldMap.set(key, inserted);
      return inserted;
    }

    const [reloaded] = await db
      .select(worldColumns)
      .from(worlds)
      .where(
        and(
          eq(worlds.studentId, params.studentId),
          eq(worlds.courseId, params.courseId),
          ne(worlds.status, "archived"),
        ),
      )
      .limit(1);
    if (!reloaded) {
      throw new Error(`Backfill failed to load world for ${params.studentId} / ${params.courseId}`);
    }
    activeWorldMap.set(key, reloaded);
    return reloaded;
  }

  // 1. Existing open-topic lesson sessions -> generated courses + worlds.
  const openSessions = await db
    .select({
      id: learningSessions.id,
      studentId: learningSessions.studentId,
      worldId: learningSessions.worldId,
      counters: learningSessions.counters,
      startedAt: learningSessions.startedAt,
    })
    .from(learningSessions)
    .where(eq(learningSessions.mode, "lesson"));

  for (const session of openSessions) {
    const counters = session.counters as Record<string, unknown> | null;
    const rawOpen = counters?.openTopicState as Record<string, unknown> | undefined;
    if (!rawOpen || typeof rawOpen !== "object") continue;

    const title =
      typeof rawOpen.title === "string" && rawOpen.title.trim().length > 0
        ? rawOpen.title.trim()
        : typeof rawOpen.topicText === "string"
          ? rawOpen.topicText.trim()
          : "Explore topic";
    const slugSource =
      typeof rawOpen.slug === "string" && rawOpen.slug.trim().length > 0 ? rawOpen.slug : title;
    const courseId = toTopicCourseId(slugSource);
    const gateCategory =
      typeof rawOpen.categoryId === "string"
        ? rawOpen.categoryId
        : typeof rawOpen.subject === "string"
          ? rawOpen.subject
          : "how_things_work";
    const categoryId = resolveCategorySlugFromGate(gateCategory);
    const category = CATEGORIES_BY_ID[categoryId];
    const icon = category?.icon ?? "compass";
    const level = typeof rawOpen.level === "number" ? rawOpen.level : null;
    const descriptionRaw =
      typeof rawOpen.learningGoal === "string" && rawOpen.learningGoal.trim().length > 0
        ? rawOpen.learningGoal.trim()
        : `Explore ${title}`;
    const description = descriptionRaw.slice(0, 140);

    const [existingCourse] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);

    if (!existingCourse) {
      await db
        .insert(courses)
        .values({
          id: courseId,
          kind: "generated",
          categoryId,
          subjectId:
            rawOpen.subject === "maths" ? "MATH" : rawOpen.subject === "science" ? "SCI" : null,
          title,
          studentTitle: title,
          description,
          icon,
          gradeMin: level,
          gradeMax: level,
          status: "ready",
          generatedTopicRef: session.id,
          contentVersion: 1,
        })
        .onConflictDoNothing();
      generatedCoursesCreated++;
    }

    const world = await ensureMigratedWorld({
      studentId: session.studentId,
      courseId,
      lastOpenedAt: session.startedAt,
    });

    if (!session.worldId) {
      await db
        .update(learningSessions)
        .set({ worldId: world.id })
        .where(eq(learningSessions.id, session.id));
      sessionsLinked++;
    }
  }

  // 2. Map concepts & units -> courseId.
  const conceptRows = await db
    .select({
      conceptId: concepts.id,
      unitId: chapters.id,
      courseId: chapters.courseId,
      topoOrder: concepts.topoOrder,
    })
    .from(concepts)
    .innerJoin(chapters, eq(concepts.chapterId, chapters.id));

  const conceptToCourse = new Map<string, string>();
  const unitToCourse = new Map<string, string>();
  const firstConceptByCourse = new Map<string, string>();
  const sortedConcepts = [...conceptRows].sort((a, b) => a.topoOrder - b.topoOrder);
  for (const row of sortedConcepts) {
    conceptToCourse.set(row.conceptId, row.courseId);
    unitToCourse.set(row.unitId, row.courseId);
    if (!firstConceptByCourse.has(row.courseId)) {
      firstConceptByCourse.set(row.courseId, row.conceptId);
    }
  }

  // 3. Collect evidence per (studentId, courseId) -> MAX(attempt.createdAt).
  const evidenceCourses = new Set<string>();
  const latestAttemptAt = new Map<string, Date>();

  const attemptRows = await db
    .select({
      id: attempts.id,
      studentId: attempts.studentId,
      conceptId: attempts.conceptId,
      worldId: attempts.worldId,
      createdAt: attempts.createdAt,
    })
    .from(attempts);

  for (const row of attemptRows) {
    const courseId = conceptToCourse.get(row.conceptId);
    if (!courseId) continue;
    const key = `${row.studentId}::${courseId}`;
    evidenceCourses.add(key);
    const prev = latestAttemptAt.get(key);
    if (!prev || row.createdAt > prev) {
      latestAttemptAt.set(key, row.createdAt);
    }
  }

  // Read-only scan of concept_beliefs & boss_battles for evidence without attempts (e.g. partial fixtures).
  const beliefRows = await db
    .select({
      studentId: conceptBeliefs.studentId,
      conceptId: conceptBeliefs.conceptId,
      status: conceptBeliefs.status,
      independentN: conceptBeliefs.independentN,
    })
    .from(conceptBeliefs);

  for (const b of beliefRows) {
    if (b.status === "not_assessed" && b.independentN === 0) continue;
    const courseId = conceptToCourse.get(b.conceptId);
    if (courseId) {
      evidenceCourses.add(`${b.studentId}::${courseId}`);
    }
  }

  const bossRows = await db.select().from(bossBattles);
  for (const boss of bossRows) {
    const courseId = unitToCourse.get(boss.unitId);
    if (courseId) {
      evidenceCourses.add(`${boss.studentId}::${courseId}`);
    }
  }

  for (const key of evidenceCourses) {
    const [studentId, courseId] = key.split("::");
    if (!studentId || !courseId) continue;
    await ensureMigratedWorld({
      studentId,
      courseId,
      lastOpenedAt: latestAttemptAt.get(key) ?? null,
      focusConceptId: firstConceptByCourse.get(courseId) ?? null,
    });
  }

  // 4. Backfill attempts.worldId where null.
  for (const row of attemptRows) {
    if (row.worldId) continue;
    const courseId = conceptToCourse.get(row.conceptId);
    if (!courseId) continue;
    const world = activeWorldMap.get(`${row.studentId}::${courseId}`);
    if (!world) continue;
    await db.update(attempts).set({ worldId: world.id }).where(eq(attempts.id, row.id));
    attemptsLinked++;
  }

  // 5. Backfill learning_sessions.worldId for per-world session modes.
  const worldSessionRows = await db
    .select({
      id: learningSessions.id,
      studentId: learningSessions.studentId,
      focusConceptId: learningSessions.focusConceptId,
    })
    .from(learningSessions)
    .where(
      and(
        isNull(learningSessions.worldId),
        inArray(learningSessions.mode, ["learn", "review", "quick_check", "diagnostic"]),
      ),
    );

  for (const session of worldSessionRows) {
    const courseId = session.focusConceptId
      ? conceptToCourse.get(session.focusConceptId)
      : undefined;
    const world = courseId
      ? activeWorldMap.get(`${session.studentId}::${courseId}`)
      : Array.from(activeWorldMap.values()).find((w) => w.studentId === session.studentId);
    if (!world) continue;
    await db
      .update(learningSessions)
      .set({ worldId: world.id })
      .where(eq(learningSessions.id, session.id));
    sessionsLinked++;
  }

  // 6. Backfill boss_battles.worldId where null.
  for (const boss of bossRows) {
    if (boss.worldId) continue;
    const courseId = unitToCourse.get(boss.unitId);
    if (!courseId) continue;
    const world = activeWorldMap.get(`${boss.studentId}::${courseId}`);
    if (!world) continue;
    await db.update(bossBattles).set({ worldId: world.id }).where(eq(bossBattles.id, boss.id));
    bossesLinked++;
  }

  // 7. Backfill quests.slots[*].worldId when missing.
  const questRows = await db.select().from(quests);
  for (const q of questRows) {
    const rawSlots = Array.isArray(q.slots) ? (q.slots as Record<string, unknown>[]) : [];
    let modified = false;
    const updatedSlots = rawSlots.map((slot) => {
      if (typeof slot.worldId === "string" && slot.worldId.length > 0) {
        return slot;
      }
      const conceptId = typeof slot.conceptId === "string" ? slot.conceptId : undefined;
      const courseId = conceptId ? conceptToCourse.get(conceptId) : undefined;
      const world =
        (courseId ? activeWorldMap.get(`${q.studentId}::${courseId}`) : undefined) ??
        Array.from(activeWorldMap.values()).find((w) => w.studentId === q.studentId);
      if (!world) return slot;
      modified = true;
      return { ...slot, worldId: world.id };
    });

    if (modified) {
      await db.update(quests).set({ slots: updatedSlots }).where(eq(quests.id, q.id));
      questsUpdated++;
    }
  }

  return {
    generatedCoursesCreated,
    worldsCreated,
    sessionsLinked,
    attemptsLinked,
    bossesLinked,
    questsUpdated,
  };
}
