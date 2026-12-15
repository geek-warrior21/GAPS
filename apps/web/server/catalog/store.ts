import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CATEGORIES_BY_ID } from "@gaps/content";
import { parseCatalogPlan, type CatalogPlanTopic } from "@gaps/content/catalog-plan";
import {
  and,
  catalogTopics,
  contentPacks,
  contentReviews,
  courses,
  eq,
  inArray,
  not,
  packItems,
  sql,
  syncV2TopicFileToDb,
  type DbClient,
} from "@gaps/db";
import { seededIntelIds } from "../intel/ids";
import { persistAuthoredTopic } from "../intel/author";
import { changePackItemTrust } from "../intel/trust-store";
import { slugifyTopicRef } from "../worlds/catalog";
import { courseContentHash, findCuratedCatalogCourse } from "./curated";
import {
  committedCatalogTopicsDir,
  readCatalogV2TopicFiles,
  topicFileContentHash,
  type CatalogTopicFile,
} from "./files";
import { catalogCourseId, catalogDisplayTitle } from "./names";

export { catalogCourseId, catalogDisplayTitle };

/**
 * Session 15: the premade topic catalog in the database. syncCatalogPlan copies plan.csv into
 * catalog_topics; loadCatalogTopicFile stores a built topic file (the one path both
 * `pnpm catalog:build` and ops:migrate use), with ids seeded from the slug and content hash.
 */

export function readCatalogPlan(dir: string): CatalogPlanTopic[] {
  return parseCatalogPlan(fs.readFileSync(path.join(dir, "plan.csv"), "utf8"));
}

/**
 * Upserts every plan row (plan fields only; build state is kept). Rows that left the plan stay,
 * marked in_plan = false, so their built courses and history are not lost.
 */
export async function syncCatalogPlan(
  db: DbClient,
  topics: readonly CatalogPlanTopic[],
  now: Date = new Date(),
): Promise<{ readonly planned: number; readonly leftPlan: number }> {
  for (const t of topics) {
    const plan = {
      level: t.level,
      subjectId: t.subject,
      title: t.title,
      aliases: [...t.aliases],
      syllabusRef: t.syllabusRef,
      priority: t.priority,
      planStatus: t.status,
      source: t.source,
      inPlan: true,
      updatedAt: now,
      // A2: a curated row is "built" when its staff-made course exists, with a hash read from the
      // database; it is never built from the title.
      ...(t.source === "curated" ? await curatedBuildState(db, t, now) : {}),
    };
    await db
      .insert(catalogTopics)
      .values({ slug: t.slug, ...plan })
      .onConflictDoUpdate({ target: catalogTopics.slug, set: plan });
  }
  const left = await db
    .update(catalogTopics)
    .set({ inPlan: false, updatedAt: now })
    .where(
      and(
        eq(catalogTopics.inPlan, true),
        topics.length > 0
          ? not(
              inArray(
                catalogTopics.slug,
                topics.map((t) => t.slug),
              ),
            )
          : sql`true`,
      ),
    )
    .returning({ slug: catalogTopics.slug });
  return { planned: topics.length, leftPlan: left.length };
}

/** A2: the build state of a curated plan row, from its staff-made course (by title and level). */
async function curatedBuildState(
  db: DbClient,
  t: CatalogPlanTopic,
  now: Date,
): Promise<{
  courseId: string | null;
  buildStatus: "built" | "planned";
  buildError: string | null;
  contentHash: string | null;
  builtAt: Date | null;
}> {
  const courseId = await findCuratedCatalogCourse(db, {
    titleSlug: slugifyTopicRef(t.title),
    level: t.level,
  });
  if (!courseId) {
    return {
      courseId: null,
      buildStatus: "planned",
      buildError: "curated_course_not_found",
      contentHash: null,
      builtAt: null,
    };
  }
  return {
    courseId,
    buildStatus: "built",
    buildError: null,
    contentHash: await courseContentHash(db, courseId),
    builtAt: now,
  };
}

export type CatalogLoadOutcome = "loaded" | "replaced" | "unchanged";

/**
 * Stores a catalog file. Unchanged content (the recorded hash equals the file's) is skipped. New
 * content gets new pack and item ids (seeded from the slug and the new hash), so its trust starts
 * again; the previous version's items are retired (trust reason catalog_replaced) in the same
 * transaction. The course id stays the same, so learners' worlds keep working.
 */
export async function loadCatalogTopicFile(
  db: DbClient,
  file: CatalogTopicFile,
  options: { readonly now?: Date; readonly buildCostMicroInr?: number } = {},
): Promise<CatalogLoadOutcome> {
  const now = options.now ?? new Date();
  const hash = topicFileContentHash(file.topicFile);
  const [row] = await db
    .select()
    .from(catalogTopics)
    .where(eq(catalogTopics.slug, file.slug))
    .limit(1);
  const courseId = row?.courseId ?? catalogCourseId(file.slug);
  if (row?.contentHash === hash && row.buildStatus === "built") {
    const [course] = await db
      .select({ status: courses.status })
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);
    if (course?.status === "ready") return "unchanged";
  }

  const title = catalogDisplayTitle(file);
  const level = Number(file.level);
  let replaced = false;
  await db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as DbClient;
    await tx
      .insert(catalogTopics)
      .values({ slug: file.slug, level: file.level, subjectId: file.subject, title: file.title })
      .onConflictDoNothing();
    await tx
      .insert(courses)
      .values({
        id: courseId,
        kind: "generated",
        categoryId: file.subject,
        subjectId: null,
        title,
        studentTitle: title,
        description: title,
        icon: CATEGORIES_BY_ID[file.subject]?.icon ?? "",
        gradeMin: level,
        gradeMax: level,
        status: "preparing",
        generatedTopicRef: file.slug,
        contentVersion: 1,
      })
      .onConflictDoNothing();

    // The previous version (if any) stops serving: its items retire through the trust store.
    const oldPacks = await tx
      .select({ id: contentPacks.id })
      .from(contentPacks)
      .where(
        and(eq(contentPacks.courseId, courseId), not(eq(contentPacks.reviewStatus, "retired"))),
      );
    if (oldPacks.length > 0) {
      replaced = true;
      const packIds = oldPacks.map((p) => p.id);
      const oldItems = await tx
        .select({ id: packItems.id })
        .from(packItems)
        .where(inArray(packItems.packId, packIds));
      for (const item of oldItems) {
        await changePackItemTrust(tx, {
          packItemId: item.id,
          to: "retired",
          reason: "catalog_replaced",
          stats: { contentHash: hash },
          now,
        });
      }
      await tx
        .update(contentPacks)
        .set({ reviewStatus: "retired" })
        .where(inArray(contentPacks.id, packIds));
    }

    const out = await persistAuthoredTopic(
      tx,
      { courseId, slug: file.slug, gradeBand: level, locale: "en-IN", createdFrom: "catalog" },
      file.result,
      { newId: seededIntelIds(`${file.slug}:${hash}`), categoryId: file.subject, title },
    );
    if (out.status !== "ready") {
      throw new Error(`${file.slug}: no concept pack passed checks; not loaded`);
    }
    await tx
      .update(catalogTopics)
      .set({
        courseId,
        buildStatus: "built",
        buildError: null,
        contentHash: hash,
        builtAt: new Date(file.builtAt),
        updatedAt: now,
        ...(options.buildCostMicroInr !== undefined
          ? {
              buildCostMicroInr: sql`${catalogTopics.buildCostMicroInr} + ${options.buildCostMicroInr}`,
            }
          : {}),
      })
      .where(eq(catalogTopics.slug, file.slug));
  });
  return replaced ? "replaced" : "loaded";
}

/**
 * ops:migrate: sync the plan, then load every topic file. Mock-built files are refused (they are
 * development output and never reach a database through ops:migrate).
 */
export async function syncCatalog(
  db: DbClient,
  dir: string,
  files: readonly CatalogTopicFile[],
  now: Date = new Date(),
): Promise<{
  readonly planned: number;
  readonly loaded: number;
  readonly replaced: number;
  readonly unchanged: number;
}> {
  const { planned } = await syncCatalogPlan(db, readCatalogPlan(dir), now);
  const counts = { loaded: 0, replaced: 0, unchanged: 0 };
  for (const file of files) {
    if (file.provider === "mock") {
      throw new Error(`${file.slug}.json was built with the mock provider; delete it`);
    }
    counts[await loadCatalogTopicFile(db, file, { now })] += 1;
  }
  const v2Files = readCatalogV2TopicFiles(committedCatalogTopicsDir(dir));
  for (const v2File of v2Files) {
    if (v2File.provenance.provider === "mock") {
      throw new Error(`${v2File.slug}.json was built with the mock provider; delete it`);
    }
    const contentHash =
      v2File.contentHash ?? createHash("sha256").update(JSON.stringify(v2File)).digest("hex");
    const [existing] = await db
      .select({ contentHash: catalogTopics.contentHash, buildStatus: catalogTopics.buildStatus })
      .from(catalogTopics)
      .where(eq(catalogTopics.slug, v2File.slug))
      .limit(1);
    if (existing?.buildStatus === "built" && existing.contentHash === contentHash) {
      counts.unchanged += 1;
      continue;
    }
    const synced = await syncV2TopicFileToDb(db, v2File, {
      categoryId: v2File.subject,
      ...(v2File.icon ? { icon: v2File.icon } : {}),
      createdFrom: "catalog",
      authorPromptVersion: v2File.provenance.promptVersion,
      reviewStatus: v2File.review ? "approved" : "pending",
    });
    await db
      .insert(catalogTopics)
      .values({
        slug: v2File.slug,
        level: v2File.level,
        subjectId: v2File.subject,
        title: v2File.title,
        syllabusRef: v2File.syllabusRef,
        source: v2File.source === "curated" ? "curated" : "plan",
        courseId: synced.courseId,
        buildStatus: "built",
        buildError: null,
        contentHash,
        builtAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: catalogTopics.slug,
        set: {
          courseId: synced.courseId,
          title: v2File.title,
          buildStatus: "built",
          buildError: null,
          contentHash,
          builtAt: now,
          updatedAt: now,
        },
      });
    if (v2File.review) {
      await db
        .insert(contentReviews)
        .values({
          kind: "catalog_topic",
          contentId: v2File.slug,
          contentHash,
          status: "approved",
          note: v2File.review.note ?? null,
          reviewedBy: v2File.review.reviewedBy,
          reviewedAt: new Date(v2File.review.reviewedAt),
        })
        .onConflictDoUpdate({
          target: [contentReviews.kind, contentReviews.contentId, contentReviews.contentHash],
          set: {
            status: "approved",
            note: v2File.review.note ?? null,
            reviewedBy: v2File.review.reviewedBy,
            reviewedAt: new Date(v2File.review.reviewedAt),
          },
        });
    }
    counts[existing?.buildStatus === "built" ? "replaced" : "loaded"] += 1;
  }
  return { planned, ...counts };
}
