import fs from "node:fs";
import path from "node:path";
import { CATEGORIES_BY_ID } from "@gaps/content";
import { parseCatalogPlan, type CatalogPlanTopic } from "@gaps/content/catalog-plan";
import {
  and,
  catalogTopics,
  contentPacks,
  courses,
  eq,
  inArray,
  not,
  packItems,
  sql,
  type DbClient,
} from "@gaps/db";
import { seededIntelIds } from "../intel/ids";
import { persistAuthoredTopic } from "../intel/author";
import { changePackItemTrust } from "../intel/trust-store";
import { catalogContentHash, type CatalogTopicFile } from "./files";

/**
 * Session 15: the premade topic catalog in the database. syncCatalogPlan copies plan.csv into
 * catalog_topics; loadCatalogTopicFile stores a built topic file (the one path both
 * `pnpm catalog:build` and ops:migrate use), with ids seeded from the slug and content hash.
 */

export function readCatalogPlan(dir: string): CatalogPlanTopic[] {
  return parseCatalogPlan(fs.readFileSync(path.join(dir, "plan.csv"), "utf8"));
}

/** A catalog topic's display title: the plan title with its class. */
export function catalogDisplayTitle(topic: {
  readonly title: string;
  readonly level: string;
}): string {
  return `${topic.title} (Class ${topic.level})`;
}

/** The catalog course id for a slug, the same in every database. */
export function catalogCourseId(slug: string): string {
  return `CAT-${slug.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}`.slice(0, 80);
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
      inPlan: true,
      updatedAt: now,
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
  const hash = catalogContentHash(file, file.result);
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
  return { planned, ...counts };
}
