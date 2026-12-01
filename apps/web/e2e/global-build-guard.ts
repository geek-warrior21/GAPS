import fs from "node:fs";
import path from "node:path";
import { E2E_DIST_DIR } from "./build-dirs";

/**
 * Playwright global setup: the production build the tests run against must exist when the run
 * starts and stay the same build until it ends. A build that vanishes or is replaced mid-run
 * otherwise shows up as a hundred unrelated timeouts; this stops the run at once instead.
 */
const DIST = path.resolve(import.meta.dirname, "..", E2E_DIST_DIR);
const BUILD_ID_FILE = path.join(DIST, "BUILD_ID");
const SERVER_FILE = path.join(DIST, "standalone/apps/web/server.js");

function readBuild(): { buildId: string | null; server: boolean } {
  const buildId = fs.existsSync(BUILD_ID_FILE)
    ? fs.readFileSync(BUILD_ID_FILE, "utf8").trim()
    : null;
  return { buildId, server: fs.existsSync(SERVER_FILE) };
}

function problem(expected: string | null): string | null {
  const now = readBuild();
  if (!now.buildId || !now.server) {
    return `the E2E build in apps/web/${E2E_DIST_DIR} is missing or incomplete`;
  }
  if (expected && now.buildId !== expected) {
    return `the E2E build was replaced during the run (BUILD_ID ${expected} -> ${now.buildId})`;
  }
  return null;
}

export default function globalSetup(): () => void {
  const start = readBuild();
  const atStart = problem(null);
  if (atStart || !start.buildId) {
    throw new Error(`E2E build guard: ${atStart}. Run \`pnpm build:e2e\` first.`);
  }
  const expected = start.buildId;

  const timer = setInterval(() => {
    const issue = problem(expected);
    if (issue) {
      process.stderr.write(
        `\nE2E build guard: ${issue}. Stopping the run: every test after this would fail on ` +
          `missing assets. Something rebuilt or deleted apps/web/${E2E_DIST_DIR}; rebuild with ` +
          "`pnpm build:e2e` and run again.\n",
      );
      process.exit(1);
    }
  }, 2000);
  timer.unref();

  return () => {
    clearInterval(timer);
    const atEnd = problem(expected);
    if (atEnd) throw new Error(`E2E build guard: ${atEnd}.`);
  };
}
