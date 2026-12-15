import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  patternSampleOutputs,
  resolveKnowledgeTypeFallback,
  type RunAuthorTopicPipelineResult,
  type RunPackAuthorPipelineResult,
} from "@gaps/ai";
import { CATEGORIES_BY_ID } from "@gaps/content";
import type { CatalogPlanTopic } from "@gaps/content/catalog-plan";
import {
  AUTHOR_PROMPT_VERSION,
  CURATED_CONCEPT_ID_RE,
  TOPIC_FILE_STANDARD,
  TopicFileSchema,
  TopicFileV2Schema,
  topicFileSchemaErrors,
  type PackAuthorOutput,
  type TopicFile,
  type TopicFileConcept,
  type TopicFileV2,
} from "@gaps/contracts";
import { stableStringify } from "../content-review/catalog";

/**
 * Session 15: a built catalog topic as a file, content/catalog/topics/<slug>.json, committed to git
 * and loaded into any database by ops:migrate without regenerating.
 *
 * Session 16: on disk the file is a topic file of content standard v1 (TopicFileSchema in
 * @gaps/contracts), the same shape a founder's chat, a coding agent or staff write and
 * `pnpm catalog:import` checks, so a topic looks the same whoever wrote it. In memory it is read
 * back into the pipeline result shape the loader stores. The content hash (the one staff approve
 * for under-13s) covers the topic identity and every concept's kit, with each number pattern's
 * sample outputs; provenance, check reports, cost and timestamps are not in it.
 */

export const CATALOG_FILE_FORMAT = 2;

/** The catalog directory in the repository (content/catalog). */
export function catalogDir(root: string = process.cwd()): string {
  let dir = path.resolve(root);
  for (;;) {
    const candidate = path.join(dir, "content", "catalog");
    if (fs.existsSync(path.join(candidate, "plan.csv"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("content/catalog/plan.csv not found above " + root);
    dir = parent;
  }
}

/** A catalog topic in memory: the topic file plus the pipeline result the loader stores. */
export interface CatalogTopicFile {
  readonly format: typeof CATALOG_FILE_FORMAT;
  readonly slug: string;
  readonly level: string;
  readonly subject: string;
  readonly title: string;
  readonly syllabusRef: string;
  readonly source: "plan" | "curated";
  /** "mock" files are for development only: ops:migrate never loads one. */
  readonly provider: string;
  readonly models: { readonly writer: string; readonly checker: string };
  readonly promptVersions: Readonly<Record<string, string>>;
  readonly builtAt: string;
  readonly costInr: number;
  readonly contentHash: string;
  readonly result: RunAuthorTopicPipelineResult;
  /** The file as written to disk (content standard v1). */
  readonly topicFile: TopicFile;
}

/** The review hash of a topic file's content (content standard v1). */
export function topicFileContentHash(file: TopicFile): string {
  const content = {
    standard: file.standard,
    slug: file.slug,
    level: file.level,
    subject: file.subject,
    title: file.title,
    source: file.source,
    concepts: file.concepts.map((c) => ({
      ...c,
      // A pattern's hash covers its stem, values, expression and sample outputs (§6).
      patterns: c.patterns.map((p) => ({ ...p, samples: patternSampleOutputs(p) })),
    })),
  };
  return createHash("sha256").update(stableStringify(content)).digest("hex");
}

/** The pipeline result's concepts as topic-file concepts (rejected concepts left out). */
export function topicFileConcepts(result: RunAuthorTopicPipelineResult): {
  readonly concepts: TopicFileConcept[];
  readonly dropped: { readonly key: string; readonly reason: string }[];
} {
  const packs = new Map(result.conceptPacks.map((p) => [p.conceptKey, p.result]));
  const dropped: { key: string; reason: string }[] = [];
  const kept = new Set<string>();
  const concepts: TopicFileConcept[] = [];
  for (const c of result.map?.concepts ?? []) {
    const pack = packs.get(c.key);
    if (!pack || pack.status !== "ready" || !pack.pack) {
      dropped.push({ key: c.key, reason: pack?.failureReason ?? "no_pack" });
      continue;
    }
    kept.add(c.key);
    concepts.push({
      key: c.key,
      title: c.title,
      studentTitle: c.studentTitle,
      objective: c.objective,
      verifiability: c.verifiability,
      // A link to a concept that was left out goes too.
      prerequisites: c.prerequisites.filter((p) => kept.has(p) || !packs.has(p)),
      minutes: c.minutes,
      ...pack.pack,
    });
  }
  return { concepts, dropped };
}

export function makeCatalogTopicFile(params: {
  readonly topic: Omit<CatalogPlanTopic, "source"> & { readonly source?: "plan" | "curated" };
  readonly result: RunAuthorTopicPipelineResult;
  readonly provider: string;
  readonly models: { readonly writer: string; readonly checker: string };
  readonly promptVersions: Readonly<Record<string, string>>;
  readonly builtAt: Date;
  readonly costInr: number;
}): CatalogTopicFile {
  const { topic, result } = params;
  const { concepts, dropped } = topicFileConcepts(result);
  if (concepts.length < 3) {
    throw new Error(`${topic.slug}: only ${concepts.length} concepts passed checks (needs 3)`);
  }
  const costInr = Number(params.costInr.toFixed(4));
  const builtAt = params.builtAt.toISOString();
  const draft: TopicFile = {
    standard: TOPIC_FILE_STANDARD,
    slug: topic.slug,
    level: topic.level,
    subject: topic.subject,
    title: topic.title,
    syllabusRef: topic.syllabusRef,
    source: topic.source ?? "plan",
    ...(result.map?.icon ? { icon: result.map.icon } : {}),
    provenance: {
      authorSource: "pipeline",
      modelLabel: params.models.writer,
      promptVersion: params.promptVersions.author ?? AUTHOR_PROMPT_VERSION,
      date: builtAt.slice(0, 10),
      provider: params.provider,
      models: params.models,
      promptVersions: { ...params.promptVersions },
      costInr,
    },
    concepts,
    checks: {
      status: "passed",
      checkedAt: builtAt,
      concepts: Object.fromEntries(
        result.conceptPacks
          .filter((p) => concepts.some((c) => c.key === p.conceptKey))
          .map((p) => [p.conceptKey, checksOf(p.result)]),
      ),
      ...(dropped.length > 0 ? { droppedConcepts: dropped } : {}),
    },
  };
  const topicFile = { ...draft, contentHash: topicFileContentHash(draft) };
  return {
    format: CATALOG_FILE_FORMAT,
    slug: topic.slug,
    level: topic.level,
    subject: topic.subject,
    title: topic.title,
    syllabusRef: topic.syllabusRef,
    source: topicFile.source,
    provider: params.provider,
    models: params.models,
    promptVersions: params.promptVersions,
    builtAt,
    costInr,
    contentHash: topicFile.contentHash,
    // The loader stores exactly what the file holds.
    result: topicFileResult(topicFile),
    topicFile,
  };
}

/** A pack result's check record for the topic file. */
export function checksOf(
  pack: RunPackAuthorPipelineResult,
): NonNullable<TopicFile["checks"]>["concepts"][string] {
  return {
    attempts: pack.attempts,
    computedLane: { ...(pack.computedLane ?? {}) },
    reports: JSON.parse(
      JSON.stringify({
        criticOutput: pack.criticOutput,
        solverAudit: pack.solverAudit,
        traces: pack.traces,
      }),
    ) as Record<string, unknown>,
  };
}

/** A topic file read back into the pipeline result the loader stores. */
export function topicFileResult(file: TopicFile): RunAuthorTopicPipelineResult {
  const keys = new Set(file.concepts.map((c) => c.key));
  return {
    status: "ready",
    map: {
      topic: file.title,
      categoryId: file.subject,
      icon: file.icon ?? CATEGORIES_BY_ID[file.subject]?.icon ?? "",
      metadataFallbackUsed: false,
      metadataIssues: [],
      concepts: file.concepts.map((c) => ({
        key: c.key,
        title: c.title,
        studentTitle: c.studentTitle,
        objective: c.objective,
        knowledgeType: resolveKnowledgeTypeFallback(undefined, { objective: c.objective }),
        verifiability: c.verifiability,
        // Links to other topics stay in the file; the course graph holds this topic's own.
        prerequisites: c.prerequisites.filter((p) => keys.has(p) || CURATED_CONCEPT_ID_RE.test(p)),
        minutes: c.minutes,
      })),
    },
    conceptPacks: file.concepts.map((c) => {
      const checks = file.checks?.concepts[c.key];
      const reports = (checks?.reports ?? {}) as {
        criticOutput?: RunPackAuthorPipelineResult["criticOutput"];
        solverAudit?: RunPackAuthorPipelineResult["solverAudit"];
        traces?: RunPackAuthorPipelineResult["traces"];
      };
      return {
        conceptKey: c.key,
        result: {
          status: "ready" as const,
          tier: "T3" as const,
          attempts: checks?.attempts ?? 0,
          pack: kitOf(c),
          criticOutput: reports.criticOutput ?? null,
          solverAudit: reports.solverAudit ?? [],
          traces: reports.traces ?? [],
          computedLane: { ...(checks?.computedLane ?? {}) },
        },
      };
    }),
  };
}

/** A topic-file concept's kit (the C5 pack). */
export function kitOf(c: TopicFileConcept): PackAuthorOutput {
  return {
    keyIdea: c.keyIdea,
    hook: c.hook,
    misconceptions: c.misconceptions,
    explanations: c.explanations,
    items: c.items,
    patterns: c.patterns,
    retrieval: c.retrieval,
    challenge: c.challenge,
    ...(c.sequence ? { sequence: c.sequence } : {}),
  };
}

/** The in-memory catalog topic for a topic file whose checks passed. */
export function catalogTopicFromTopicFile(file: TopicFile): CatalogTopicFile {
  const contentHash = topicFileContentHash(file);
  return {
    format: CATALOG_FILE_FORMAT,
    slug: file.slug,
    level: file.level,
    subject: file.subject,
    title: file.title,
    syllabusRef: file.syllabusRef,
    source: file.source,
    provider: file.provenance.provider ?? file.provenance.authorSource,
    models: file.provenance.models ?? {
      writer: file.provenance.modelLabel,
      checker: file.provenance.modelLabel,
    },
    promptVersions: file.provenance.promptVersions ?? { author: file.provenance.promptVersion },
    builtAt: file.checks?.checkedAt ?? `${file.provenance.date}T00:00:00.000Z`,
    costInr: file.provenance.costInr ?? 0,
    contentHash,
    result: topicFileResult(file),
    topicFile: { ...file, contentHash },
  };
}

/**
 * Where built topic files live: content/catalog/topics (committed), or topics-mock for mock-provider
 * builds (git-ignored development output, never loaded by ops:migrate).
 */
export function catalogTopicsDir(dir: string, provider: string | undefined): string {
  return path.join(dir, provider === "mock" ? "topics-mock" : "topics");
}

/** The committed topic files (content/catalog/topics), the ones ops:migrate loads. */
export function committedCatalogTopicsDir(dir: string): string {
  return path.join(dir, "topics");
}

export function catalogTopicFilePath(topicsDir: string, slug: string): string {
  return path.join(topicsDir, `${slug}.json`);
}

/** Writes atomically (temp file, then rename), so a crash never leaves half a file. */
export function writeTopicFile(dir: string, file: TopicFile): string {
  const target = catalogTopicFilePath(dir, file.slug);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`);
  fs.renameSync(tmp, target);
  return target;
}

export function writeCatalogTopicFile(topicsDir: string, file: CatalogTopicFile): string {
  return writeTopicFile(topicsDir, file.topicFile);
}

/** A topic file's text checked against the schema; problems in plain words. */
export function parseTopicFileText(
  text: string,
):
  | { readonly ok: true; readonly file: TopicFile }
  | { readonly ok: false; readonly errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      errors: [`The file is not valid JSON: ${err instanceof Error ? err.message : String(err)}.`],
    };
  }
  const parsed = TopicFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: topicFileSchemaErrors(parsed.error, raw) };
  return { ok: true, file: parsed.data };
}

/**
 * Parses a committed catalog file; throws on a wrong shape (the file is checked, not trusted), or
 * when its checks have not passed (a queued file is never a catalog file).
 */
export function parseCatalogTopicFile(text: string, name: string): CatalogTopicFile {
  const parsed = parseTopicFileText(text);
  if (!parsed.ok) throw new Error(`${name}: ${parsed.errors.join(" ")}`);
  if (parsed.file.checks?.status !== "passed") {
    throw new Error(`${name}: its checks have not passed; only a checked topic is a catalog file`);
  }
  return catalogTopicFromTopicFile(parsed.file);
}

export function readCatalogTopicFiles(topicsDir: string): CatalogTopicFile[] {
  if (!fs.existsSync(topicsDir)) return [];
  const out: CatalogTopicFile[] = [];
  for (const f of fs
    .readdirSync(topicsDir)
    .filter((name) => name.endsWith(".json"))
    .sort()) {
    const text = fs.readFileSync(path.join(topicsDir, f), "utf8");
    try {
      const peek = JSON.parse(text) as { standard?: unknown };
      if (peek && peek.standard === 2) continue;
    } catch {
      // let parseCatalogTopicFile report the JSON error
    }
    const file = parseCatalogTopicFile(text, f);
    if (`${file.slug}.json` !== f) throw new Error(`${f}: slug ${file.slug} does not match`);
    out.push(file);
  }
  return out;
}

/** Reads committed Content Standard v2 topic files from content/catalog/topics/. */
export function readCatalogV2TopicFiles(topicsDir: string): TopicFileV2[] {
  if (!fs.existsSync(topicsDir)) return [];
  const out: TopicFileV2[] = [];
  for (const f of fs
    .readdirSync(topicsDir)
    .filter((name) => name.endsWith(".json"))
    .sort()) {
    const text = fs.readFileSync(path.join(topicsDir, f), "utf8");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      continue;
    }
    if (!raw || typeof raw !== "object" || (raw as { standard?: unknown }).standard !== 2) {
      continue;
    }
    const file = TopicFileV2Schema.parse(raw);
    if (`${file.slug}.json` !== f) throw new Error(`${f}: slug ${file.slug} does not match`);
    out.push(file);
  }
  return out;
}
