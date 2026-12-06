import fs from "node:fs";
import path from "node:path";
import { checkMessages, checkUiSource, type CopyViolation } from "./guards/copy";
import { checkGroupFiles } from "./messages-groups";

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

// Student routes load only the message groups they render: the per-group files must match en.json,
// and no client module (or module a client page imports) may import the whole en.json.
for (const problem of checkGroupFiles()) {
  errors.push({
    location: "apps/web/messages/groups",
    message: `${problem} (run pnpm messages:groups)`,
  });
}
const clientFiles: string[] = [];
for (const rel of ["apps/web/app", "apps/web/components"])
  collectTsx(path.join(ROOT, rel), clientFiles);
for (const file of clientFiles) {
  const src = fs.readFileSync(file, "utf8");
  const isClient = /^\s*["']use client["']/.test(src);
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  if (
    (isClient || rel.startsWith("apps/web/components/")) &&
    src.includes('"@/messages/en.json"')
  ) {
    errors.push({
      location: rel,
      message:
        'imports the whole en.json; import only the groups it renders ("@/messages/groups/<group>.json")',
    });
  }
}

if (errors.length > 0) {
  process.stderr.write(`copy:check found ${errors.length} copy violation(s):\n`);
  for (const e of errors) process.stderr.write(`  ${e.location}: ${e.message}\n`);
  process.exit(1);
}

process.stdout.write(
  `copy:check passed across en.json, en.console.json, the message groups and ${tsxFiles.length} Worlds UI source files.\n`,
);
