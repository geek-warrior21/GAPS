import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MESSAGES_PATH = path.join(ROOT, "apps/web/messages/en.json");

const FORBIDDEN_NEGATIVE_WORDS = /\b(wrong|failed|incorrect)\b/i;
const SUBJECT_OR_LEGACY_WORDS =
  /\b(maths|fractions|fraction|photosynthesis|volcano|volcanoes|circuits|gapmap|GapMap|Return to Learn)\b/;

interface CopyError {
  location: string;
  message: string;
}

const errors: CopyError[] = [];

function checkJsonStrings(value: unknown, pathParts: string[]): void {
  if (typeof value === "string") {
    const keyPath = pathParts.join(".");
    if (FORBIDDEN_NEGATIVE_WORDS.test(value)) {
      errors.push({
        location: `en.json:${keyPath}`,
        message: `Contains forbidden student word (wrong/failed/incorrect): ${JSON.stringify(value)}`,
      });
    }
    if (SUBJECT_OR_LEGACY_WORDS.test(value)) {
      errors.push({
        location: `en.json:${keyPath}`,
        message: `Contains subject-specific or legacy route copy: ${JSON.stringify(value)}`,
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => checkJsonStrings(item, [...pathParts, String(idx)]));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      checkJsonStrings(v, [...pathParts, k]);
    }
  }
}

const messagesRaw = fs.readFileSync(MESSAGES_PATH, "utf8");
const messages = JSON.parse(messagesRaw) as Record<string, unknown>;
checkJsonStrings(messages, []);

// Ensure required generic namespaces exist in messages/en.json
for (const ns of ["nav", "home", "worlds", "map", "play", "welcome", "profile"]) {
  if (!(ns in messages) || typeof messages[ns] !== "object" || messages[ns] === null) {
    errors.push({
      location: `en.json:${ns}`,
      message: `Missing required generic UI namespace "${ns}"`,
    });
  }
}

// Also scan Worlds, Home, Worlds/New, World detail, Map, Play, Solve pages for forbidden negative student copy
const STUDENT_PAGE_PATHS = [
  "apps/web/app/home/page.tsx",
  "apps/web/app/worlds/page.tsx",
  "apps/web/app/worlds/new/page.tsx",
  "apps/web/app/worlds/[worldId]/page.tsx",
  "apps/web/app/map/page.tsx",
  "apps/web/app/play/page.tsx",
  "apps/web/app/solve/page.tsx",
  "apps/web/components/worlds",
];

function collectTsx(absPath: string, out: string[]): void {
  if (!fs.existsSync(absPath)) return;
  const stat = fs.statSync(absPath);
  if (stat.isFile()) {
    if (!absPath.endsWith(".test.ts") && !absPath.endsWith(".test.tsx")) out.push(absPath);
    return;
  }
  for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
    collectTsx(path.join(absPath, entry.name), out);
  }
}

const tsxFiles: string[] = [];
for (const rel of STUDENT_PAGE_PATHS) {
  collectTsx(path.join(ROOT, rel), tsxFiles);
}

for (const file of tsxFiles) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  const lines = fs.readFileSync(file, "utf8").split("\n");
  lines.forEach((line, idx) => {
    // Scan quoted literals and JSX text content
    const stringMatches = line.match(/(["'`])(?:(?=(\\?))\2.)*?\1/g) ?? [];
    for (const lit of stringMatches) {
      if (FORBIDDEN_NEGATIVE_WORDS.test(lit)) {
        errors.push({
          location: `${rel}:${idx + 1}`,
          message: `String literal contains forbidden word: ${lit}`,
        });
      }
    }
  });
}

if (errors.length > 0) {
  process.stderr.write(`copy:check found ${errors.length} copy violation(s):\n`);
  for (const e of errors) {
    process.stderr.write(`  ${e.location}: ${e.message}\n`);
  }
  process.exit(1);
}

process.stdout.write(
  `copy:check passed across en.json and ${tsxFiles.length} Worlds UI source files.\n`,
);
