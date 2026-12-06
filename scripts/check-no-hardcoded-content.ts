import fs from "node:fs";
import path from "node:path";
import {
  checkSourceForHardcodedContent,
  isIgnoredDir,
  SCAN_ROOTS,
  type ContentViolation,
} from "./guards/no-hardcoded-content";

const ROOT = path.resolve(import.meta.dirname, "..");

function walkFiles(dirAbs: string, out: string[]): void {
  if (!fs.existsSync(dirAbs)) return;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (isIgnoredDir(entry.name)) continue;
    const full = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx|json)$/.test(entry.name)) out.push(full);
  }
}

const files: string[] = [];
for (const root of SCAN_ROOTS) walkFiles(path.join(ROOT, root), files);

const violations: ContentViolation[] = [];
for (const absPath of files) {
  const relPath = path.relative(ROOT, absPath).split(path.sep).join("/");
  violations.push(...checkSourceForHardcodedContent(relPath, fs.readFileSync(absPath, "utf8")));
}

if (violations.length > 0) {
  process.stderr.write(
    `check:no-hardcoded-content found ${violations.length} hardcoded subject/concept leak(s) or learner text in server errors (put it in en.json serverErrors):\n`,
  );
  for (const v of violations) {
    process.stderr.write(`  ${v.file}:${v.line} [${v.kind}] -> ${v.match}\n`);
  }
  process.exit(1);
}

process.stdout.write(`check:no-hardcoded-content passed across ${files.length} files.\n`);
