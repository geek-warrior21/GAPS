import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

const CONCEPT_LITERAL_RE = /\b(MATH|SCI)-[A-Z0-9_-]+\b/g;
const TOPIC_WORD_RE =
  /\b(fractions|numerator|denominator|photosynthesis|circuits|conductor|condenser|volcano|volcanoes|lcm|hcf)\b/gi;

const CONCEPT_LITERAL_ALLOW_PREFIXES = [
  "apps/web/app/dev/",
  "apps/web/app/api/v1/dev/",
  "apps/web/server/teaching/",
  "apps/web/server/lesson/",
  "apps/web/components/lesson/",
  "apps/web/e2e/",
];

const TOPIC_WORD_EXEMPT_PREFIXES = [
  ...CONCEPT_LITERAL_ALLOW_PREFIXES,
  "apps/web/components/math/",
  "apps/web/components/ui/Frac.tsx",
  "apps/web/server/dynamic-curriculum/",
  "apps/web/server/tutor/",
  "apps/web/server/open-topic/",
  "apps/web/server/lesson/",
  "apps/web/server/teaching/",
  "packages/domain/src/policy/adaptive-selector.ts",
  "packages/ai/src/prompts/",
  "packages/content/",
];

const SCAN_ROOTS = [
  "apps/web",
  "packages/contracts",
  "packages/domain/src/policy",
  "packages/intelligence",
  "packages/registry",
  "apps/web/components/screen",
];

function isIgnoredDir(name: string): boolean {
  return name === "node_modules" || name === ".next" || name === "dist" || name === "coverage";
}

function isTestFile(relPath: string): boolean {
  return (
    relPath.endsWith(".test.ts") ||
    relPath.endsWith(".test.tsx") ||
    relPath.endsWith(".spec.ts") ||
    relPath.endsWith("test-fixtures.ts") ||
    relPath.includes("/__tests__/") ||
    relPath.includes("/test/") ||
    relPath.includes("/scripts/")
  );
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/.*$/gm, (line) => line.replace(/[^\n]/g, " "));
}

function walkFiles(dirAbs: string, out: string[]): void {
  if (!fs.existsSync(dirAbs)) return;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (isIgnoredDir(entry.name)) continue;
    const full = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(ts|tsx|json)$/.test(entry.name)) {
      out.push(full);
    }
  }
}

interface Violation {
  file: string;
  line: number;
  kind: string;
  match: string;
}

const files: string[] = [];
for (const root of SCAN_ROOTS) {
  walkFiles(path.join(ROOT, root), files);
}

const violations: Violation[] = [];

for (const absPath of files) {
  const relPath = path.relative(ROOT, absPath).split(path.sep).join("/");
  if (isTestFile(relPath)) continue;
  if (relPath.endsWith("tsconfig.json") || relPath.endsWith("package.json")) continue;

  const raw = fs.readFileSync(absPath, "utf8");
  const code = relPath.endsWith(".json") ? raw : stripComments(raw);
  const lines = code.split("\n");

  const allowConceptLiterals = CONCEPT_LITERAL_ALLOW_PREFIXES.some((p) => relPath.startsWith(p));
  const exemptTopicWords = TOPIC_WORD_EXEMPT_PREFIXES.some((p) => relPath.startsWith(p));

  lines.forEach((lineText, idx) => {
    const lineNo = idx + 1;

    if (!allowConceptLiterals) {
      CONCEPT_LITERAL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CONCEPT_LITERAL_RE.exec(lineText)) !== null) {
        violations.push({
          file: relPath,
          line: lineNo,
          kind: "concept-id-literal",
          match: m[0],
        });
      }
    }

    if (!exemptTopicWords) {
      // Allow strict icon registry key `fractions:` in WorldIcon matching @gaps/content ICON_SET
      const sanitizedLine =
        relPath === "apps/web/components/worlds/WorldIcon.tsx"
          ? lineText.replace(/^\s*fractions:\s*\(/, "  ICON_KEY: (")
          : lineText;
      TOPIC_WORD_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = TOPIC_WORD_RE.exec(sanitizedLine)) !== null) {
        violations.push({
          file: relPath,
          line: lineNo,
          kind: "topic-word-literal",
          match: m[0],
        });
      }
    }
  });
}

if (violations.length > 0) {
  process.stderr.write(
    `check:no-hardcoded-content found ${violations.length} hardcoded subject/concept leak(s):\n`,
  );
  for (const v of violations) {
    process.stderr.write(`  ${v.file}:${v.line} [${v.kind}] -> ${v.match}\n`);
  }
  process.exit(1);
}

process.stdout.write(`check:no-hardcoded-content passed across ${files.length} files.\n`);
