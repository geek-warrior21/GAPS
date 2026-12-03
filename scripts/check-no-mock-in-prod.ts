import { execFileSync } from "node:child_process";
import fs from "node:fs";
import {
  checkSourceForTestSwitches,
  isShippedSource,
  type MockSwitchFinding,
} from "./guards/no-mock-in-prod";
import {
  areTestSwitchesAllowed,
  ignoredTestSwitches,
  TEST_SWITCHES,
} from "../packages/contracts/src/runtime-switches";
import { readAiEnv } from "../packages/ai/src/env";

/**
 * 1. Self-test: the failing fixture must fail and the passing fixture must pass.
 * 2. Every tracked shipped source file reads test switches only in the policy files.
 * 3. A production environment with every switch set, outside the browser-test harness,
 *    gets none of them.
 */
const fail = (message: string): never => {
  process.stderr.write(`check:no-mock-in-prod failed: ${message}\n`);
  process.exit(1);
};
const fixture = (name: string) =>
  fs.readFileSync(`scripts/guards/fixtures/no-mock-in-prod/${name}.txt`, "utf8");
const asShipped = "apps/web/app/api/v1/example/route.ts";

if (checkSourceForTestSwitches(asShipped, fixture("failing")).length === 0) {
  fail("the failing fixture passed; the guard no longer detects switch reads.");
}
if (checkSourceForTestSwitches(asShipped, fixture("passing")).length !== 0) {
  fail("the passing fixture failed.");
}

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  },
)
  .split("\0")
  .filter((f) => f && isShippedSource(f) && fs.existsSync(f));
const findings: MockSwitchFinding[] = files.flatMap((f) =>
  checkSourceForTestSwitches(f, fs.readFileSync(f, "utf8")),
);
if (findings.length > 0) {
  for (const f of findings) process.stderr.write(`${f.file}:${f.line} ${f.rule}\n`);
  fail(`${findings.length} read(s) outside the policy files; use the guarded helpers.`);
}

const everySwitch: Record<string, string> = {
  NODE_ENV: "production",
  APP_BASE_URL: "https://gaps.example.org",
  LLM_PROVIDER: "mock",
  GOOGLE_OIDC_MOCK: "1",
  PLAYWRIGHT_TEST: "1",
  CONTENT_SERVE_DRAFTS: "true",
  DEV_TOOLS_ENABLED: "true",
};
if (areTestSwitchesAllowed(everySwitch)) fail("production allows test switches.");
if (readAiEnv(everySwitch).provider !== "disabled") fail("production serves the mock model.");
if (ignoredTestSwitches(everySwitch).length !== TEST_SWITCHES.length) {
  fail("a switch set in production is not reported as ignored.");
}

process.stdout.write(
  `check:no-mock-in-prod passed: fixtures behave, ${files.length} shipped files read switches only in policy files, ${TEST_SWITCHES.length} switches off in production.\n`,
);
