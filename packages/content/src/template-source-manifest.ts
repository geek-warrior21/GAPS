import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Template } from "./types";

/**
 * Session 13: the template source manifest. A build step (`pnpm content:manifest`, run by the web
 * build) hashes each template's TypeScript source file, before compilation, into
 * src/templates/source-manifest.json, which ships with the server bundle. The review hash of a
 * template includes its file's source hash, so any edit to the file (even one that changes nothing
 * a learner sees at the hashed seeds) sends the template back to draft. content:check fails when
 * the manifest is out of date.
 */

export interface TemplateSourceManifest {
  /** Template file name (in src/templates) → sha256 of its source text. */
  readonly files: Record<string, string>;
  /** Template id → the file it is defined in. */
  readonly templates: Record<string, string>;
}

export const TEMPLATES_DIR = path.resolve(import.meta.dirname, "templates");
export const MANIFEST_PATH = path.join(TEMPLATES_DIR, "source-manifest.json");

export const sourceHash = (text: string) => createHash("sha256").update(text).digest("hex");

function isTemplate(value: unknown): value is Template {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Template).id === "string" &&
    typeof (value as Template).generate === "function"
  );
}

/** Builds the manifest from the template files on disk (index.ts only re-exports). */
export async function buildTemplateSourceManifest(): Promise<TemplateSourceManifest> {
  const files: Record<string, string> = {};
  const templates: Record<string, string> = {};
  const names = fs
    .readdirSync(TEMPLATES_DIR)
    .filter((n) => n.endsWith(".ts") && n !== "index.ts" && !n.endsWith(".test.ts"))
    .sort();
  for (const name of names) {
    const full = path.join(TEMPLATES_DIR, name);
    files[name] = sourceHash(fs.readFileSync(full, "utf8"));
    const mod = (await import(pathToFileURL(full).href)) as Record<string, unknown>;
    for (const value of Object.values(mod)) {
      for (const t of Array.isArray(value) ? value : [value]) {
        if (!isTemplate(t)) continue;
        const prior = templates[t.id];
        if (prior && prior !== name) throw new Error(`template ${t.id} is in ${prior} and ${name}`);
        templates[t.id] = name;
      }
    }
  }
  const sortedTemplates = Object.fromEntries(
    Object.entries(templates).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return { files, templates: sortedTemplates };
}

export const manifestText = (m: TemplateSourceManifest) => `${JSON.stringify(m, null, 2)}\n`;

/** Problems with the shipped manifest: stale file hashes, or templates it does not name. */
export async function templateSourceManifestProblems(
  templateIds: readonly string[],
): Promise<string[]> {
  const fresh = await buildTemplateSourceManifest();
  const shipped = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH, "utf8") : "";
  const problems: string[] = [];
  if (shipped !== manifestText(fresh)) {
    problems.push("src/templates/source-manifest.json is out of date; run pnpm content:manifest");
  }
  for (const id of templateIds) {
    if (!fresh.templates[id]) problems.push(`template ${id} is not defined in a template file`);
  }
  return problems;
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const manifest = await buildTemplateSourceManifest();
  fs.writeFileSync(MANIFEST_PATH, manifestText(manifest));
  process.stdout.write(
    `content:manifest: ${Object.keys(manifest.templates).length} templates in ${Object.keys(manifest.files).length} files\n`,
  );
}
