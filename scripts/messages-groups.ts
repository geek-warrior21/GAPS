/**
 * Student copy lives in apps/web/messages/en.json (the one source). Student routes load only the
 * groups they render, so each top-level group is also written to apps/web/messages/groups/<group>.json,
 * which client code imports (`import worlds from "@/messages/groups/worlds.json"`). Server code may
 * read en.json directly: it is not shipped to the browser.
 *
 *   pnpm messages:groups          rewrite the group files from en.json
 *   pnpm messages:groups --check  exit 1 if any group file is missing, stale or extra (copy:check)
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCE = path.join(ROOT, "apps/web/messages/en.json");
const OUT_DIR = path.join(ROOT, "apps/web/messages/groups");

/** The group files en.json implies: file name -> exact contents. */
export function expectedGroupFiles(source: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [group, value] of Object.entries(source)) {
    out.set(`${group}.json`, `${JSON.stringify(value, null, 2)}\n`);
  }
  return out;
}

/** Problems with the group files on disk; empty when they match en.json exactly. */
export function checkGroupFiles(): string[] {
  const expected = expectedGroupFiles(
    JSON.parse(fs.readFileSync(SOURCE, "utf8")) as Record<string, unknown>,
  );
  const problems: string[] = [];
  const present = fs.existsSync(OUT_DIR)
    ? fs.readdirSync(OUT_DIR).filter((f) => f.endsWith(".json"))
    : [];
  for (const [file, body] of expected) {
    const abs = path.join(OUT_DIR, file);
    if (!fs.existsSync(abs)) problems.push(`missing messages/groups/${file}`);
    else if (fs.readFileSync(abs, "utf8") !== body) problems.push(`stale messages/groups/${file}`);
  }
  for (const file of present) {
    if (!expected.has(file))
      problems.push(`extra messages/groups/${file} (no such group in en.json)`);
  }
  return problems;
}

function writeGroupFiles(): number {
  const expected = expectedGroupFiles(
    JSON.parse(fs.readFileSync(SOURCE, "utf8")) as Record<string, unknown>,
  );
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const file of fs.readdirSync(OUT_DIR)) {
    if (file.endsWith(".json") && !expected.has(file)) fs.rmSync(path.join(OUT_DIR, file));
  }
  for (const [file, body] of expected) fs.writeFileSync(path.join(OUT_DIR, file), body);
  return expected.size;
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  if (process.argv.includes("--check")) {
    const problems = checkGroupFiles();
    if (problems.length > 0) {
      process.stderr.write(
        `messages:groups is out of date (run pnpm messages:groups):\n  ${problems.join("\n  ")}\n`,
      );
      process.exitCode = 1;
    } else {
      process.stdout.write("messages:groups matches en.json.\n");
    }
  } else {
    process.stdout.write(`messages:groups wrote ${writeGroupFiles()} group files from en.json.\n`);
  }
}
