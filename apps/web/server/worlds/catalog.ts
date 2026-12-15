import {
  CATEGORIES_BY_ID,
  LEARNER_LEVEL_KEYS,
  SUGGESTIONS_BY_LEVEL,
  type LearnerLevelKey,
} from "@gaps/content";
import type {
  CatalogSuggestionItem,
  CatalogSuggestionsResponse,
  CategoriesResponse,
  CoursesResponse,
  TopicTier,
} from "@gaps/contracts";
import {
  asc,
  categories,
  courseTopics,
  chapters,
  concepts,
  courses,
  eq,
  getDb,
  listCategories,
  listCourses,
  listStudentWorlds,
  sql,
  type DbClient,
} from "@gaps/db";
import { checkStudentAiPermission, isTopicRequestEntryAllowed } from "../ai/gateway";
import { isCatalogSearchOnlyLearner } from "../explore/tier";
import { reviewedForUnder13 } from "../catalog/match";
import { areDraftsServable, runtimeEnv } from "../runtime-policy";
import { deriveStudentLevel } from "./course-graph";

export function slugifyTopicRef(title: string): string {
  return (
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "topic"
  );
}

function normalizeLevelKey(raw: string | null | undefined): LearnerLevelKey {
  if (!raw) return "6";
  const trimmed = raw.trim().toLowerCase();
  if ((LEARNER_LEVEL_KEYS as readonly string[]).includes(trimmed)) {
    return trimmed as LearnerLevelKey;
  }
  const n = Number.parseInt(trimmed, 10);
  if (Number.isFinite(n)) {
    if (n <= 6) return "6";
    if (n >= 12) return "12";
    return String(n) as LearnerLevelKey;
  }
  return "6";
}

function parseNumericGrade(level: string): number | null {
  return /^\d+$/.test(level.trim()) ? Number.parseInt(level.trim(), 10) : null;
}

/** Returns all world categories sorted by catalog display order. */
export async function getCatalogCategories(db: DbClient = getDb()): Promise<CategoriesResponse> {
  const rows = await listCategories(db);
  return {
    categories: rows.map((c) => ({
      id: c.id,
      group: c.group as "school" | "explore",
      title: c.title,
      icon: c.icon,
      colour: c.colour,
      ord: c.ord,
    })),
  };
}

function rowsOfResult<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Returns ready courses filtered optionally by categoryId, search query q, or numeric level. */
export async function getCatalogCourses(
  filters: {
    readonly categoryId?: string;
    readonly q?: string;
    readonly level?: string;
    /**
     * B1: the viewer's topic tier; adult-tier generated topics are listed only for `adult`
     * viewers (learners 18+ and staff). Defaults to the stricter `under_18`.
     */
    readonly viewerTier?: TopicTier;
    /** A3 (Session 15): only curated courses and catalog topics reviewed for under-13 use. */
    readonly reviewedOnly?: boolean;
  } = {},
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = runtimeEnv(),
): Promise<CoursesResponse> {
  const mustBeReviewed = Boolean(filters.reviewedOnly || !areDraftsServable(env));
  const allRows = await listCourses(db, {
    status: "ready",
    categoryId: filters.categoryId || undefined,
  });
  const adultOnly =
    filters.viewerTier === "adult"
      ? new Set<string>()
      : new Set(
          (
            await db
              .select({ courseId: courseTopics.courseId })
              .from(courseTopics)
              .where(eq(courseTopics.policyTier, "adult"))
          ).map((r) => r.courseId),
        );
  // Session 15: browse lists curated courses and catalog topics (the plan, or staff-made), never
  // topics generated for one learner (those are reused only through typed-topic matching).
  const catalogIds = new Set(
    (
      await db
        .select({ courseId: courseTopics.courseId })
        .from(courseTopics)
        .where(eq(courseTopics.createdFrom, "catalog"))
    ).map((r) => r.courseId),
  );
  const reviewedIds = mustBeReviewed
    ? new Set(
        rowsOfResult<{ course_id: string }>(
          await db.execute(sql`
            SELECT ct.course_id FROM catalog_topics ct
            WHERE ct.course_id IS NOT NULL AND ${reviewedForUnder13("ct")}
          `),
        ).map((r) => r.course_id),
      )
    : null;
  const courseRows = allRows.filter(
    (c) =>
      !adultOnly.has(c.id) &&
      (c.kind === "curated" || (catalogIds.has(c.id) && (!reviewedIds || reviewedIds.has(c.id)))),
  );
  const catRows = await listCategories(db);
  const catMap = new Map(catRows.map((c) => [c.id, c]));

  const conceptCounts = await db
    .select({
      courseId: chapters.courseId,
      count: sql<number>`count(${concepts.id})::int`,
    })
    .from(chapters)
    .innerJoin(concepts, eq(concepts.chapterId, chapters.id))
    .groupBy(chapters.courseId);
  const countMap = new Map(conceptCounts.map((r) => [r.courseId, r.count]));

  const qRaw = filters.q?.trim().toLowerCase() || "";
  const classMatch = qRaw.match(/\b(?:class|grade|std)\s*(6|7|8|9|10|11|12)\b/i);
  const queryGrade = classMatch ? Number.parseInt(classMatch[1]!, 10) : null;
  const qRemainder = classMatch
    ? qRaw.replace(classMatch[0], " ").replace(/\s+/g, " ").trim()
    : qRaw;
  const numericLevel = filters.level ? parseNumericGrade(filters.level) : queryGrade;

  const filtered = courseRows
    .filter((course) => {
      // Never list empty school/curated chapters with zero concepts.
      if (course.kind === "curated" && (countMap.get(course.id) ?? 0) === 0) return false;
      if (numericLevel !== null) {
        if (course.gradeMin !== null && course.gradeMin > numericLevel) return false;
        if (course.gradeMax !== null && course.gradeMax < numericLevel) return false;
      }
      if (qRemainder) {
        const cat = catMap.get(course.categoryId);
        const haystack = [course.title, course.studentTitle, course.description, cat?.title ?? ""]
          .join(" ")
          .toLowerCase();
        const tokens = qRemainder.split(/\s+/).filter((t) => t.length > 0);
        if (!tokens.every((t) => haystack.includes(t))) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const ordA = catMap.get(a.categoryId)?.ord ?? 999;
      const ordB = catMap.get(b.categoryId)?.ord ?? 999;
      if (ordA !== ordB) return ordA - ordB;
      return a.title.localeCompare(b.title);
    });

  return {
    courses: filtered.map((course) => {
      const cat = catMap.get(course.categoryId);
      return {
        id: course.id,
        kind: course.kind as "curated" | "generated",
        categoryId: course.categoryId,
        categoryTitle: cat?.title,
        categoryColour: cat?.colour,
        subjectId: course.subjectId,
        title: course.title,
        studentTitle: course.studentTitle,
        description: course.description,
        icon: course.icon,
        gradeMin: course.gradeMin,
        gradeMax: course.gradeMax,
        status: course.status as "ready" | "preparing" | "unavailable",
        conceptCount: countMap.get(course.id) ?? 0,
      };
    }),
  };
}

/**
 * Computes suggestions for a learner level without creating any DB rows:
 * curated courses covering the level first, then hand-maintained explore picks
 * from suggestions.ts, minus courses already in an active world.
 */
export async function getCatalogSuggestions(
  studentId: string,
  levelOverride?: string | null,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<CatalogSuggestionsResponse> {
  const resolvedRaw = levelOverride ?? (await deriveStudentLevel(db, studentId));
  const levelKey = normalizeLevelKey(resolvedRaw);
  const numericGrade = parseNumericGrade(levelKey);

  const [studentWorlds, catRows, curatedCourseRows, aiPermission, catalogOnly] = await Promise.all([
    listStudentWorlds(db, studentId, { status: "active" }),
    listCategories(db),
    db
      .select({
        course: courses,
        category: categories,
      })
      .from(courses)
      .innerJoin(categories, eq(courses.categoryId, categories.id))
      .where(eq(courses.status, "ready"))
      .orderBy(asc(categories.ord), asc(courses.title)),
    checkStudentAiPermission(studentId, db, env),
    isCatalogSearchOnlyLearner(studentId, db),
  ]);

  const catalogCourseIds = new Set(
    (
      await db
        .select({ courseId: courseTopics.courseId })
        .from(courseTopics)
        .where(eq(courseTopics.createdFrom, "catalog"))
    ).map((r) => r.courseId),
  );
  const mustBeReviewed = Boolean(catalogOnly || !areDraftsServable(env));
  const reviewedCatalogIds = mustBeReviewed
    ? new Set(
        rowsOfResult<{ course_id: string }>(
          await db.execute(sql`
            SELECT ct.course_id FROM catalog_topics ct
            WHERE ct.course_id IS NOT NULL AND ${reviewedForUnder13("ct")}
          `),
        ).map((r) => r.course_id),
      )
    : null;
  const nonEmptyCourseIds = new Set(
    (
      await db
        .select({ courseId: chapters.courseId })
        .from(chapters)
        .innerJoin(concepts, eq(concepts.chapterId, chapters.id))
        .groupBy(chapters.courseId)
    ).map((r) => r.courseId),
  );

  const activeCourseIds = new Set(studentWorlds.map((w) => w.course.id));
  const activeTopicRefs = new Set(
    studentWorlds
      .map((w) => w.course.generatedTopicRef ?? slugifyTopicRef(w.course.title))
      .filter((v) => v.length > 0),
  );
  const catMap = new Map(catRows.map((c) => [c.id, c]));

  const suggestions: CatalogSuggestionItem[] = [];
  const seenCourseIds = new Set<string>();

  for (const row of curatedCourseRows) {
    if (!nonEmptyCourseIds.has(row.course.id)) continue;
    const isCurated = row.course.kind === "curated";
    const isEligibleCatalog =
      catalogCourseIds.has(row.course.id) &&
      (!reviewedCatalogIds || reviewedCatalogIds.has(row.course.id));
    if (!isCurated && !isEligibleCatalog) continue;
    if (activeCourseIds.has(row.course.id)) continue;
    if (numericGrade !== null) {
      if (row.course.gradeMin !== null && row.course.gradeMin > numericGrade) continue;
      if (row.course.gradeMax !== null && row.course.gradeMax < numericGrade) continue;
    } else {
      // Non-numeric levels (college/other) include curated courses listed in SUGGESTIONS_BY_LEVEL
      const listedIds = new Set(
        (SUGGESTIONS_BY_LEVEL[levelKey] ?? [])
          .filter((s) => s.kind === "course")
          .map((s) => s.courseId),
      );
      if (!listedIds.has(row.course.id)) continue;
    }

    seenCourseIds.add(row.course.id);
    suggestions.push({
      kind: "course",
      id: row.course.id,
      courseId: row.course.id,
      title: row.course.studentTitle,
      description: row.course.description,
      categoryId: row.category.id,
      categoryTitle: row.category.title,
      colour: row.category.colour,
      icon: row.course.icon,
      gradeMin: row.course.gradeMin,
      gradeMax: row.course.gradeMax,
    });
  }

  for (const pick of SUGGESTIONS_BY_LEVEL[levelKey] ?? []) {
    if (pick.kind === "course") {
      if (seenCourseIds.has(pick.courseId) || activeCourseIds.has(pick.courseId)) continue;
      const row = curatedCourseRows.find((r) => r.course.id === pick.courseId);
      if (!row) continue;
      seenCourseIds.add(pick.courseId);
      suggestions.push({
        kind: "course",
        id: row.course.id,
        courseId: row.course.id,
        title: row.course.studentTitle,
        description: row.course.description,
        categoryId: row.category.id,
        categoryTitle: row.category.title,
        colour: row.category.colour,
        icon: row.course.icon,
        gradeMin: row.course.gradeMin,
        gradeMax: row.course.gradeMax,
      });
      continue;
    }

    const topicRef = slugifyTopicRef(pick.topicText);
    if (activeTopicRefs.has(topicRef) || activeTopicRefs.has(slugifyTopicRef(pick.title))) {
      continue;
    }
    const cat = catMap.get(pick.categoryId) ?? CATEGORIES_BY_ID[pick.categoryId];
    suggestions.push({
      kind: "explore_topic",
      id: pick.id,
      title: pick.title,
      topicText: pick.topicText,
      description: pick.description,
      categoryId: pick.categoryId,
      categoryTitle: cat?.title ?? pick.categoryId,
      colour: cat?.colour ?? "primary",
      icon: pick.icon,
    });
  }

  // If AI is turned off and no curated courses matched numerically (e.g. levels 9–12 / college / other),
  // fall back to available starter curated courses so learners still have actionable Worlds picks.
  if (!aiPermission.allowed && !suggestions.some((s) => s.kind === "course")) {
    const fallbackCurated: CatalogSuggestionItem[] = [];
    for (const row of curatedCourseRows) {
      if (row.course.kind !== "curated") continue;
      if (activeCourseIds.has(row.course.id) || seenCourseIds.has(row.course.id)) continue;
      seenCourseIds.add(row.course.id);
      fallbackCurated.push({
        kind: "course",
        id: row.course.id,
        courseId: row.course.id,
        title: row.course.studentTitle,
        description: row.course.description,
        categoryId: row.category.id,
        categoryTitle: row.category.title,
        colour: row.category.colour,
        icon: row.course.icon,
        gradeMin: row.course.gradeMin,
        gradeMax: row.course.gradeMax,
      });
    }
    suggestions.unshift(...fallbackCurated);
  }

  return {
    level: levelKey,
    aiAllowed: aiPermission.allowed && (await isTopicRequestEntryAllowed(studentId, db, env)),
    catalogSearchOnly: catalogOnly,
    suggestions,
  };
}
