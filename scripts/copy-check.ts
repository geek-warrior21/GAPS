import fs from "node:fs";
import path from "node:path";
import { checkMessages, checkUiSource, type CopyViolation } from "./guards/copy";

const ROOT = path.resolve(import.meta.dirname, "..");
const MESSAGES_PATH = path.join(ROOT, "apps/web/messages/en.json");
// Staff-only Pilot Console copy lives beside it so student routes do not bundle it (check:bundle).
const CONSOLE_MESSAGES_PATH = path.join(ROOT, "apps/web/messages/en.console.json");

// Student pages and components scanned for forbidden negative copy in string literals.
const STUDENT_PAGE_PATHS = [
  "apps/web/app/home/page.tsx",
  "apps/web/app/worlds/page.tsx",
  "apps/web/app/worlds/new/page.tsx",
  "apps/web/app/worlds/[worldId]/page.tsx",
  "apps/web/app/map/page.tsx",
  "apps/web/app/play/page.tsx",
  "apps/web/app/solve/page.tsx",
  "apps/web/components/worlds",
  // I7 student surfaces: the single Screen renderer, the session player, Profile and GapMap.
  "apps/web/app/profile/page.tsx",
  "apps/web/app/session/page.tsx",
  "apps/web/components/screen",
  "apps/web/components/session",
  "apps/web/components/profile",
  "apps/web/components/gapmap",
  // Class join: the code entry, /join links, sign-up and first run.
  "apps/web/components/classes",
  "apps/web/app/join",
  "apps/web/app/signup/page.tsx",
  "apps/web/app/welcome/page.tsx",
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

const messages = {
  ...(JSON.parse(fs.readFileSync(MESSAGES_PATH, "utf8")) as Record<string, unknown>),
  ...(JSON.parse(fs.readFileSync(CONSOLE_MESSAGES_PATH, "utf8")) as Record<string, unknown>),
};
const errors: CopyViolation[] = [...checkMessages(messages)];

const tsxFiles: string[] = [];
for (const rel of STUDENT_PAGE_PATHS) collectTsx(path.join(ROOT, rel), tsxFiles);
for (const file of tsxFiles) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  errors.push(...checkUiSource(rel, fs.readFileSync(file, "utf8")));
}

if (errors.length > 0) {
  process.stderr.write(`copy:check found ${errors.length} copy violation(s):\n`);
  for (const e of errors) process.stderr.write(`  ${e.location}: ${e.message}\n`);
  process.exit(1);
}

process.stdout.write(
  `copy:check passed across en.json, en.console.json and ${tsxFiles.length} Worlds UI source files.\n`,
);
