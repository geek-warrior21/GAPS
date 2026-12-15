import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { CATEGORIES_BY_ID } from "@gaps/content";
import {
  TopicFileV2Schema,
  type ItemV2,
  type TopicFileConceptV2,
  type TopicFileV2,
} from "@gaps/contracts";
import { and, desc, eq } from "drizzle-orm";
import type { DbClient } from "./client";
import { findWorkspaceRoot } from "./env";
import {
  chapters,
  concepts,
  contentPacks,
  courses,
  courseTopics,
  packExplanations,
  packItems,
  packMisconceptions,
} from "./schema";

/**
 * Unified Content Standard v2 DB writer & loader (curated topic files, fixtures, and generated v2
 * packs all write through syncV2TopicFileToDb so they play identically on method-1.0).
 */

/** Keys that must never cross the server→client boundary before an item is resolved (I9). */
const FORBIDDEN_CLIENT_KEYS = new Set([
  "key",
  "answerKey",
  "reasonKey",
  "buggyAnswers",
  "distractorMap",
  "flawTags",
  "modelAnswer",
  "correct",
  "blankAnswer",
]);

function stripForbiddenDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripForbiddenDeep);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_CLIENT_KEYS.has(k)) continue;
      out[k] = stripForbiddenDeep(v);
    }
    return out;
  }
  return value;
}

/** Strips all answer keys, buggy answers, distractor maps, flaw tags, and model answers (I9). */
export function stripMethodV2ItemForClient(item: ItemV2): Record<string, unknown> {
  return stripForbiddenDeep(item) as Record<string, unknown>;
}

export function isMethodV2FixtureWorldEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  return env.METHOD_V2_FIXTURE_WORLD === "true";
}

export function loadMethodV2Fixtures(env: NodeJS.ProcessEnv = process.env): readonly TopicFileV2[] {
  if (!isMethodV2FixtureWorldEnabled(env)) {
    throw new Error("METHOD_V2_FIXTURE_WORLD_DISABLED");
  }
  const fixturesDir = path.join(findWorkspaceRoot(), "fixtures/content-v2");
  const files = readdirSync(fixturesDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((file) => {
    const raw = JSON.parse(readFileSync(path.join(fixturesDir, file), "utf8")) as unknown;
    return TopicFileV2Schema.parse(raw);
  });
}

export interface SyncedV2Topic {
  readonly courseId: string;
  readonly slug: string;
  readonly chapterId: string;
  readonly conceptIds: readonly string[];
  readonly packIds: readonly string[];
}

export interface SyncV2TopicOptions {
  readonly isFixture?: boolean;
  readonly courseId?: string;
  readonly chapterId?: string;
  readonly categoryId?: string;
  readonly icon?: string;
  readonly createdFrom?: "catalog" | "student_request";
  readonly authorPromptVersion?: string;
  readonly reviewStatus?: "pending" | "approved";
  readonly status?: "ready" | "preparing";
}

export interface LoadedV2Concept {
  readonly courseId: string;
  readonly chapterId: string;
  readonly conceptId: string;
  readonly packId: string;
  readonly concept: TopicFileConceptV2;
  readonly packItemIdByRef: ReadonlyMap<string, string>;
}

function deterministicId(prefix: string, seed: string): string {
  const hex = createHash("sha256").update(seed).digest("hex").slice(0, 24).toUpperCase();
  return `${prefix}_${hex}`;
}

function categoryIdForSubject(subject: string): string {
  const s = subject.trim().toLowerCase();
  if (s === "maths" || s === "math" || s === "mathematics") return "school-maths";
  if (s === "science" || s === "physics" || s === "chemistry" || s === "biology") {
    return "school-science";
  }
  if (CATEGORIES_BY_ID[s]) return s;
  return "how-things-work";
}

function parseGradeRange(level: string): { gradeMin: number | null; gradeMax: number | null } {
  const m = level.trim().match(/^(6|7|8|9|10|11|12)$/);
  if (!m) return { gradeMin: null, gradeMax: null };
  const g = Number.parseInt(m[1]!, 10);
  return { gradeMin: g, gradeMax: g };
}

function extractServerOnlyKeyPayload(item: ItemV2): Record<string, unknown> {
  if (item.kind === "answer_reason") {
    return {
      kind: item.kind,
      answerKey: item.answerKey,
      reasonKey: item.reasonKey,
      distractorMap: item.distractorMap ?? {},
    };
  }
  if (item.kind === "quantity") {
    return {
      kind: item.kind,
      value: item.value,
      acceptedUnits: item.acceptedUnits,
      buggyAnswers: item.buggyAnswers,
    };
  }
  if (item.kind === "checklist_plan" || item.kind === "off_app_task") {
    return { kind: item.kind, unscored: true };
  }
  return {
    kind: item.kind,
    ...("key" in item ? { key: item.key } : {}),
    ...("buggyAnswers" in item && item.buggyAnswers ? { buggyAnswers: item.buggyAnswers } : {}),
    ...("distractorMap" in item && item.distractorMap ? { distractorMap: item.distractorMap } : {}),
  };
}

export async function syncV2TopicFileToDb(
  db: DbClient,
  rawFile: TopicFileV2,
  options: SyncV2TopicOptions = {},
): Promise<SyncedV2Topic> {
  const file = TopicFileV2Schema.parse(rawFile);
  const isFixture = Boolean(options.isFixture);
  const courseId = options.courseId ?? `${isFixture ? "FIXTURE" : "CAT"}-${file.slug.toUpperCase()}`;
  const chapterId = options.chapterId ?? `${courseId}-CH1`;
  const categoryId = options.categoryId ?? categoryIdForSubject(file.subject);
  const icon = options.icon ?? "sparkles";
  const createdFrom = options.createdFrom ?? "catalog";
  const authorPromptVersion = options.authorPromptVersion ?? "v2-topic-file";
  const reviewStatus = options.reviewStatus ?? "pending";
  const courseStatus = options.status ?? "ready";
  const { gradeMin, gradeMax } = parseGradeRange(file.level);
  const now = new Date();

  await db
    .insert(courses)
    .values({
      id: courseId,
      kind: "generated",
      categoryId,
      subjectId:
        categoryId === "school-maths" ? "MATH" : categoryId === "school-science" ? "SCI" : null,
      title: file.title,
      studentTitle: file.title,
      description: file.concepts[0]?.objective ?? file.title,
      icon,
      gradeMin,
      gradeMax,
      status: courseStatus,
      generatedTopicRef: file.slug,
      contentVersion: 2,
    })
    .onConflictDoUpdate({
      target: courses.id,
      set: {
        categoryId,
        title: file.title,
        studentTitle: file.title,
        description: file.concepts[0]?.objective ?? file.title,
        icon,
        gradeMin,
        gradeMax,
        status: courseStatus,
        contentVersion: 2,
      },
    });

  await db
    .insert(courseTopics)
    .values({
      courseId,
      slug: file.slug,
      gradeBand: file.level,
      locale: "en-IN",
      canonicalTitle: file.title,
      createdFrom,
      policyTier: "under_18",
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: courseTopics.courseId,
      set: {
        canonicalTitle: file.title,
        gradeBand: file.level,
        policyTier: "under_18",
      },
    });

  await db
    .insert(chapters)
    .values({
      id: chapterId,
      courseId,
      subjectId:
        categoryId === "school-maths" ? "MATH" : categoryId === "school-science" ? "SCI" : null,
      strand: file.subject,
      ord: 1,
      title: file.title,
    })
    .onConflictDoUpdate({
      target: chapters.id,
      set: { title: file.title, strand: file.subject },
    });

  const conceptIds: string[] = [];
  const packIds: string[] = [];

  for (let idx = 0; idx < file.concepts.length; idx += 1) {
    const c = file.concepts[idx]!;
    const conceptId = `${courseId}::${c.key}`;
    conceptIds.push(conceptId);
    const resolvedPrereqs = c.prerequisites.map((p) =>
      p.includes("::") ? p : `${courseId}::${p}`,
    );

    await db
      .insert(concepts)
      .values({
        id: conceptId,
        chapterId,
        subjectId:
          categoryId === "school-maths" ? "MATH" : categoryId === "school-science" ? "SCI" : null,
        source: "generated",
        verifiability: c.verifiability === "open" ? "open" : "exact",
        title: c.title,
        studentTitle: c.studentTitle,
        description: c.objective,
        objective: c.objective,
        gradeMin: gradeMin ?? 6,
        gradeMax: gradeMax ?? 10,
        topoOrder: idx + 1,
      })
      .onConflictDoUpdate({
        target: concepts.id,
        set: {
          title: c.title,
          studentTitle: c.studentTitle,
          description: c.objective,
          objective: c.objective,
          gradeMin: gradeMin ?? 6,
          gradeMax: gradeMax ?? 10,
          topoOrder: idx + 1,
        },
      });

    const packId = deterministicId("pck", `${courseId}:${conceptId}:v2`);
    packIds.push(packId);
    const v2Kit = {
      standard: 2,
      knowledgeType: c.knowledgeType,
      involvesBodyOrTools: c.involvesBodyOrTools ?? false,
      verifiability: c.verifiability,
      prerequisites: resolvedPrereqs,
      minutes: c.minutes,
      keyIdea: c.keyIdea,
      hook: c.hook,
      model: c.model,
      explanations: c.explanations,
      misconceptions: c.misconceptions,
    };

    await db
      .insert(contentPacks)
      .values({
        id: packId,
        courseId,
        conceptId,
        version: 2,
        gradeBand: file.level,
        locale: "en-IN",
        authorPromptVersion,
        tier: "T3",
        reviewStatus,
        kit: v2Kit,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: contentPacks.id,
        set: {
          version: 2,
          gradeBand: file.level,
          authorPromptVersion,
          kit: v2Kit,
        },
      });

    for (const exp of c.explanations) {
      const expId = deterministicId("pke", `${packId}:${exp.route}`);
      await db
        .insert(packExplanations)
        .values({
          id: expId,
          packId,
          conceptId,
          route: exp.route,
          body: [{ t: "text", v: exp.body }],
          visual: exp.visual ?? null,
        })
        .onConflictDoUpdate({
          target: packExplanations.id,
          set: { body: [{ t: "text", v: exp.body }], visual: exp.visual ?? null },
        });
    }

    for (const mc of c.misconceptions) {
      const mcId = deterministicId("pkm", `${packId}:${mc.id}`);
      await db
        .insert(packMisconceptions)
        .values({
          id: mcId,
          packId,
          conceptId,
          code: mc.id,
          title: mc.title,
          studentFeedback: mc.refutation.actually,
          teacherNote: mc.refutation.because,
          refutation: mc.refutation.actually,
          diagnosticItemRef: null,
        })
        .onConflictDoUpdate({
          target: packMisconceptions.id,
          set: {
            title: mc.title,
            studentFeedback: mc.refutation.actually,
            teacherNote: mc.refutation.because,
            refutation: mc.refutation.actually,
          },
        });
    }

    for (const item of c.items) {
      const pkiId = deterministicId("pki", `${packId}:${item.id}`);
      const safeClientPrompt = stripMethodV2ItemForClient(item);
      const serverKeyPayload = extractServerOnlyKeyPayload(item);
      const dbRole =
        item.role === "review"
          ? "retrieval"
          : item.role === "challenge"
            ? "challenge"
            : "question";
      const serverDistractors =
        "distractorMap" in item && item.distractorMap
          ? item.distractorMap
          : "buggyAnswers" in item && item.buggyAnswers
            ? Object.fromEntries(item.buggyAnswers.map((b) => [b.value, b.misconceptionId]))
            : {};

      await db
        .insert(packItems)
        .values({
          id: pkiId,
          packId,
          conceptId,
          itemRefId: item.id,
          kind: item.kind,
          difficulty: item.difficulty,
          prompt: safeClientPrompt,
          key: serverKeyPayload,
          distractorMap: serverDistractors,
          hints: item.hints,
          workedExample: { model: c.model },
          visual: null,
          visualRole: "prompt",
          role: dbRole,
          skill: item.variantGroup ?? null,
          targets: [],
          tier: "T3",
          status: "active",
        })
        .onConflictDoUpdate({
          target: packItems.id,
          set: {
            kind: item.kind,
            difficulty: item.difficulty,
            prompt: safeClientPrompt,
            key: serverKeyPayload,
            distractorMap: serverDistractors,
            hints: item.hints,
            role: dbRole,
            skill: item.variantGroup ?? null,
            status: "active",
          },
        });
    }
  }

  return { courseId, slug: file.slug, chapterId, conceptIds, packIds };
}

/**
 * Seeds all 4 Content Standard v2 fixture topics from fixtures/content-v2/ into the DB.
 * Dev/test only, gated by METHOD_V2_FIXTURE_WORLD=true; refused in NODE_ENV=production.
 */
export async function syncMethodV2FixturesToDb(
  db: DbClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<readonly SyncedV2Topic[]> {
  if (!isMethodV2FixtureWorldEnabled(env)) {
    return [];
  }
  const fixtures = loadMethodV2Fixtures(env);
  const synced: SyncedV2Topic[] = [];
  for (const fixture of fixtures) {
    synced.push(await syncV2TopicFileToDb(db, fixture, { isFixture: true }));
  }
  return synced;
}

/**
 * Loads a Content Standard v2 concept from content_packs + pack_items for the live session engine.
 * Returns null for v1 concepts (so they keep running rules-1.0 unchanged).
 */
export async function loadV2ConceptFromDb(
  db: DbClient,
  conceptId: string,
): Promise<LoadedV2Concept | null> {
  const [pack] = await db
    .select()
    .from(contentPacks)
    .where(and(eq(contentPacks.conceptId, conceptId), eq(contentPacks.version, 2)))
    .orderBy(desc(contentPacks.createdAt))
    .limit(1);

  if (!pack || !pack.kit || typeof pack.kit !== "object") return null;
  const kit = pack.kit as Record<string, unknown>;
  if (kit.standard !== 2 || !kit.knowledgeType || !kit.model) return null;

  const [conceptRow] = await db.select().from(concepts).where(eq(concepts.id, conceptId)).limit(1);
  if (!conceptRow) return null;

  const dbItems = await db
    .select()
    .from(packItems)
    .where(and(eq(packItems.packId, pack.id), eq(packItems.status, "active")));

  const packItemIdByRef = new Map<string, string>();
  const reconstructedItems: ItemV2[] = [];

  for (const row of dbItems) {
    packItemIdByRef.set(row.itemRefId, row.id);
    const base = (
      row.prompt && typeof row.prompt === "object"
        ? { ...(row.prompt as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    const keyObj = (
      row.key && typeof row.key === "object" ? (row.key as Record<string, unknown>) : {}
    ) as Record<string, unknown>;

    if (row.kind === "answer_reason") {
      base.answerKey = keyObj.answerKey;
      base.reasonKey = keyObj.reasonKey;
      if (keyObj.distractorMap) base.distractorMap = keyObj.distractorMap;
    } else if (row.kind === "quantity") {
      base.value = keyObj.value;
      base.acceptedUnits = keyObj.acceptedUnits;
      if (keyObj.buggyAnswers) base.buggyAnswers = keyObj.buggyAnswers;
    } else if (row.kind !== "checklist_plan" && row.kind !== "off_app_task") {
      if (keyObj.key !== undefined && keyObj.key !== null) base.key = keyObj.key;
      if (keyObj.buggyAnswers !== undefined) base.buggyAnswers = keyObj.buggyAnswers;
      if (keyObj.distractorMap !== undefined) base.distractorMap = keyObj.distractorMap;
    }
    reconstructedItems.push(base as unknown as ItemV2);
  }

  const concept: TopicFileConceptV2 = {
    key: conceptId.includes("::") ? conceptId.split("::").pop()! : conceptId,
    title: conceptRow.title,
    studentTitle: conceptRow.studentTitle,
    objective: conceptRow.objective ?? conceptRow.description,
    knowledgeType: kit.knowledgeType as TopicFileConceptV2["knowledgeType"],
    involvesBodyOrTools: Boolean(kit.involvesBodyOrTools),
    verifiability: (kit.verifiability as "keyed" | "open") ?? "keyed",
    prerequisites: Array.isArray(kit.prerequisites) ? (kit.prerequisites as string[]) : [],
    minutes: (kit.minutes as 5 | 10 | 15) ?? 10,
    keyIdea: String(kit.keyIdea ?? ""),
    hook: kit.hook as TopicFileConceptV2["hook"],
    explanations: kit.explanations as TopicFileConceptV2["explanations"],
    misconceptions: kit.misconceptions as TopicFileConceptV2["misconceptions"],
    model: kit.model as TopicFileConceptV2["model"],
    items: reconstructedItems,
  };

  return {
    courseId: pack.courseId ?? "",
    chapterId: conceptRow.chapterId,
    conceptId,
    packId: pack.id,
    concept,
    packItemIdByRef,
  };
}
