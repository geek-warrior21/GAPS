import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RunAuthorTopicPipelineResult } from "@gaps/ai";
import type { CatalogPlanTopic } from "@gaps/content/catalog-plan";
import { stableStringify } from "../content-review/catalog";

/**
 * Session 15: a built catalog topic as a file, content/catalog/topics/<slug>.json, committed to git
 * and loaded into any database by ops:migrate without regenerating.
 *
 * The file holds the whole pipeline result (the topic map, every concept's pack with its questions
 * and keys, and the checker reports: blind solver audits, critic output and every attempt's dropped
 * elements) plus where it came from (provider, model ids, prompt versions). The content hash covers
 * the content a learner sees and is graded on: the topic identity, the map, and each concept's
 * pack and lane. Reports, cost and timestamps are not in it.
 */

export const CATALOG_FILE_FORMAT = 1;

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

export interface CatalogTopicFile {
  readonly format: typeof CATALOG_FILE_FORMAT;
  readonly slug: string;
  readonly level: string;
  readonly subject: string;
  readonly title: string;
  readonly syllabusRef: string;
  /** "plan": every catalog file comes from plan.csv. */
  readonly source: "plan";
  /** "mock" files are for development only: ops:migrate never loads one. */
  readonly provider: string;
  readonly models: { readonly writer: string; readonly checker: string };
  readonly promptVersions: Readonly<Record<string, string>>;
  readonly builtAt: string;
  readonly costInr: number;
  readonly contentHash: string;
  readonly result: RunAuthorTopicPipelineResult;
}

export function catalogContentHash(
  topic: Pick<CatalogTopicFile, "slug" | "level" | "subject" | "title">,
  result: RunAuthorTopicPipelineResult,
): string {
  const content = {
    slug: topic.slug,
    level: topic.level,
    subject: topic.subject,
    title: topic.title,
    status: result.status,
    map: result.map,
    packs: result.conceptPacks.map((p) => ({
      conceptKey: p.conceptKey,
      status: p.result.status,
      tier: p.result.tier,
      pack: p.result.pack,
      computedLane: p.result.computedLane ?? {},
    })),
  };
  return createHash("sha256").update(stableStringify(content)).digest("hex");
}

export function makeCatalogTopicFile(params: {
  readonly topic: Omit<CatalogPlanTopic, "source">;
  readonly result: RunAuthorTopicPipelineResult;
  readonly provider: string;
  readonly models: { readonly writer: string; readonly checker: string };
  readonly promptVersions: Readonly<Record<string, string>>;
  readonly builtAt: Date;
  readonly costInr: number;
}): CatalogTopicFile {
  const { topic, result } = params;
  return {
    format: CATALOG_FILE_FORMAT,
    slug: topic.slug,
    level: topic.level,
    subject: topic.subject,
    title: topic.title,
    syllabusRef: topic.syllabusRef,
    source: "plan",
    provider: params.provider,
    models: params.models,
    promptVersions: params.promptVersions,
    builtAt: params.builtAt.toISOString(),
    costInr: Number(params.costInr.toFixed(4)),
    contentHash: catalogContentHash(topic, result),
    result,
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
export function writeCatalogTopicFile(topicsDir: string, file: CatalogTopicFile): string {
  const target = catalogTopicFilePath(topicsDir, file.slug);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`);
  fs.renameSync(tmp, target);
  return target;
}

/** Parses a catalog file; throws on a wrong shape (the file is checked, not trusted). */
export function parseCatalogTopicFile(text: string, name: string): CatalogTopicFile {
  const raw = JSON.parse(text) as Partial<CatalogTopicFile> | null;
  const problem = (what: string) => new Error(`${name}: ${what}`);
  if (!raw || typeof raw !== "object") throw problem("not a JSON object");
  if (raw.format !== CATALOG_FILE_FORMAT) throw problem(`format must be ${CATALOG_FILE_FORMAT}`);
  for (const key of ["slug", "level", "subject", "title", "provider", "contentHash"] as const) {
    if (typeof raw[key] !== "string" || raw[key].length === 0) throw problem(`missing ${key}`);
  }
  const result = raw.result;
  if (!result || !result.map || !Array.isArray(result.conceptPacks)) {
    throw problem("missing the topic map or concept packs");
  }
  if (result.status !== "ready") throw problem("only a ready topic is a catalog file");
  return raw as CatalogTopicFile;
}

export function readCatalogTopicFiles(topicsDir: string): CatalogTopicFile[] {
  if (!fs.existsSync(topicsDir)) return [];
  return fs
    .readdirSync(topicsDir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const file = parseCatalogTopicFile(fs.readFileSync(path.join(topicsDir, f), "utf8"), f);
      if (`${file.slug}.json` !== f) throw new Error(`${f}: slug ${file.slug} does not match`);
      return file;
    });
}
