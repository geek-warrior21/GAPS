import { defineConfig, devices } from "@playwright/test";
import { loadRootEnv } from "../../packages/db/src/env";
import { testDatabaseUrl } from "../../scripts/test-db-url";
import { E2E_DEV_DIST_DIR, E2E_DIST_DIR } from "./e2e/build-dirs";

// Tests have their own database (pnpm test:db:prepare), never the one used to try the app. The web
// servers and the spec workers inherit this.
loadRootEnv();
process.env.DATABASE_URL = testDatabaseUrl(process.env);

const DEV_TOOLS_SPEC = /(dev-tools|welcome-ai|worlds-ai|intel-ai|method-v2)\.spec\.ts/;
// The class-join journey runs whole on the production build (F5): staff sign in at /staff-login,
// the learner taps real answer pads, and generated topics use the mock model on this server.
const DESKTOP_ONLY_PROD_SPEC = /class-join-ai\.spec\.ts/;
// Full-run stabilisation (2026-12-05): the class-join specs once failed only inside full runs: one
// test waited 5 minutes for a page, and every later sign-up on that server stalled until it
// restarted. Alone they always pass. They now run serially in their own project, against their own
// production server, so a stall there cannot spill into other specs (or theirs into them), and a
// failure keeps its trace. See BUILD_LOG (Session 4, Part 2) for what was found.
const CLASS_JOIN_SPEC = /class-join(-ai)?\.spec\.ts/;
const CLASS_JOIN_URL = "http://127.0.0.1:3102";
// Next allows dev-server assets only from its own origin, which is localhost.
const DEV_SERVER_URL = "http://localhost:3101";
// Specs that author directly from the test process (not through a web server) share the same
// test-only lift of the Gaps-wide daily topic cap as the web servers below and Vitest.
process.env.EXPLORE_GENERATIONS_PER_DAY ??= "100000";
// Since E2.4 the binding Gaps-wide cap derives from the monthly AI budget (B4); lift it too.
process.env.AI_MONTHLY_BUDGET_INR ??= "100000000";

export default defineConfig({
  testDir: "./e2e",
  // Fails the run at once if the E2E build is missing, deleted or replaced mid-run.
  globalSetup: "./e2e/global-build-guard.ts",
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    // Student journeys run against the production build.
    {
      name: "Desktop Chrome",
      testIgnore: [DEV_TOOLS_SPEC, CLASS_JOIN_SPEC],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "Mobile Chrome",
      testIgnore: [DEV_TOOLS_SPEC, CLASS_JOIN_SPEC],
      use: { ...devices["Pixel 7"] },
    },
    // Class join, serially on its own production server (see CLASS_JOIN_SPEC above).
    {
      name: "Class join (own server)",
      testMatch: CLASS_JOIN_SPEC,
      fullyParallel: false,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: CLASS_JOIN_URL,
        trace: "retain-on-failure",
      },
    },
    {
      name: "Class join (own server, mobile)",
      // The class-join journey sets its own two viewports, so it runs once, under desktop.
      testMatch: CLASS_JOIN_SPEC,
      testIgnore: DESKTOP_ONLY_PROD_SPEC,
      fullyParallel: false,
      dependencies: ["Class join (own server)"],
      use: { ...devices["Pixel 7"], baseURL: CLASS_JOIN_URL, trace: "retain-on-failure" },
    },
    // Developer tools are disabled in the production build, so their journeys
    // run against a development server with the tools explicitly enabled.
    // Pages and routes compile on first use there, hence the longer timeouts.
    {
      name: "Dev Server (developer tools, open topics)",
      testMatch: DEV_TOOLS_SPEC,
      timeout: 120000,
      expect: { timeout: 30000 },
      use: { ...devices["Desktop Chrome"], baseURL: DEV_SERVER_URL },
    },
  ],
  webServer: [
    {
      // Servers start before global setup, so the missing-build message is given here too.
      command:
        `test -f ${E2E_DIST_DIR}/standalone/apps/web/server.js || ` +
        `{ echo "E2E build guard: apps/web/${E2E_DIST_DIR} is missing. Run pnpm build:e2e first." >&2; exit 1; }; ` +
        `PORT=3100 node ${E2E_DIST_DIR}/standalone/apps/web/server.js`,
      url: "http://127.0.0.1:3100/api/v1/health",
      // Never reuse whatever already listens on the port: it may serve an older build.
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        PLAYWRIGHT_TEST: "1",
        // Production builds default to DB_SSL=require (Session 10); the local test database has no TLS.
        DB_SSL: process.env.DB_SSL ?? "disable",
        APP_BASE_URL: "http://127.0.0.1:3100",
        // Production defaults to invite-only sign-up (Session 10); journeys sign up freely here.
        // The invite path has its own route tests and the production-run check (docs/DEPLOY.md).
        SIGNUP_MODE: process.env.SIGNUP_MODE ?? "open",
        // Existing school & class-join E2E suites run with school features enabled.
        SCHOOL_FEATURES_ENABLED: process.env.SCHOOL_FEATURES_ENABLED ?? "true",
        // Dummy E2E-only Google OAuth values so Google buttons and redirects can be tested
        // against a stubbed consent endpoint; Playwright never contacts Google.
        GOOGLE_CLIENT_ID: "e2e-dummy-client-id.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-dummy-client-secret",
        SESSION_SECRET: "e2e-dummy-session-secret-32-bytes-minimum",
        // Google's token and key endpoints are mocked (server/auth/google/mock-oidc.ts); only
        // honoured on this loopback test harness.
        GOOGLE_OIDC_MOCK: "1",
        // The mock model, for journeys that generate topics (class join). Honoured in a production
        // build only on this loopback harness (@gaps/contracts/runtime-switches, F1); AI stays off
        // for every learner whose class or the individual flag does not allow it.
        LLM_PROVIDER: "mock",
        // The mock's "written terms" (H6): every provider, the mock included, needs them.
        PROVIDER_TERMS_PROVIDER: "mock",
        PROVIDER_TERMS_NO_RETENTION: "true",
        PROVIDER_TERMS_NO_TRAINING: "true",
        PROVIDER_TERMS_CONFIRMED_ON: "2026-12-01",
        // The Gaps-wide daily topic cap counts every topic created today in the shared test
        // database, so repeated runs on one day would exhaust it; browser tests never test it.
        EXPLORE_GENERATIONS_PER_DAY: "100000",
        AI_MONTHLY_BUDGET_INR: "100000000",
      },
    },
    {
      // Servers start before global setup, so the missing-build message is given here too.
      command:
        `test -f ${E2E_DIST_DIR}/standalone/apps/web/server.js || ` +
        `{ echo "E2E build guard: apps/web/${E2E_DIST_DIR} is missing. Run pnpm build:e2e first." >&2; exit 1; }; ` +
        `PORT=3102 node ${E2E_DIST_DIR}/standalone/apps/web/server.js`,
      url: "http://127.0.0.1:3102/api/v1/health",
      // Never reuse whatever already listens on the port: it may serve an older build.
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        PLAYWRIGHT_TEST: "1",
        // Production builds default to DB_SSL=require (Session 10); the local test database has no TLS.
        DB_SSL: process.env.DB_SSL ?? "disable",
        APP_BASE_URL: "http://127.0.0.1:3102",
        SIGNUP_MODE: process.env.SIGNUP_MODE ?? "open",
        SCHOOL_FEATURES_ENABLED: process.env.SCHOOL_FEATURES_ENABLED ?? "true",
        // Dummy E2E-only Google OAuth values so Google buttons and redirects can be tested
        // against a stubbed consent endpoint; Playwright never contacts Google.
        GOOGLE_CLIENT_ID: "e2e-dummy-client-id.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-dummy-client-secret",
        SESSION_SECRET: "e2e-dummy-session-secret-32-bytes-minimum",
        // Google's token and key endpoints are mocked (server/auth/google/mock-oidc.ts); only
        // honoured on this loopback test harness.
        GOOGLE_OIDC_MOCK: "1",
        // The mock model, for journeys that generate topics (class join). Honoured in a production
        // build only on this loopback harness (@gaps/contracts/runtime-switches, F1); AI stays off
        // for every learner whose class or the individual flag does not allow it.
        LLM_PROVIDER: "mock",
        // The mock's "written terms" (H6): every provider, the mock included, needs them.
        PROVIDER_TERMS_PROVIDER: "mock",
        PROVIDER_TERMS_NO_RETENTION: "true",
        PROVIDER_TERMS_NO_TRAINING: "true",
        PROVIDER_TERMS_CONFIRMED_ON: "2026-12-01",
        // The Gaps-wide daily topic cap counts every topic created today in the shared test
        // database, so repeated runs on one day would exhaust it; browser tests never test it.
        EXPLORE_GENERATIONS_PER_DAY: "100000",
        AI_MONTHLY_BUDGET_INR: "100000000",
      },
    },
    {
      command: "pnpm exec next dev --port 3101",
      url: `${DEV_SERVER_URL}/api/v1/health`,
      // Never reuse whatever already listens on the port: it may serve an older build.
      reuseExistingServer: false,
      timeout: 120000,
      env: {
        // Its own output folder, outside .next and the E2E production build, so it never
        // collides with a developer's `pnpm dev` (.next/dev/lock) or the build under test.
        NEXT_DIST_DIR: E2E_DEV_DIST_DIR,
        DEV_TOOLS_ENABLED: "true",
        METHOD_V2_FIXTURE_WORLD: "true",
        SCHOOL_FEATURES_ENABLED: process.env.SCHOOL_FEATURES_ENABLED ?? "true",
        // Open-topic journeys use the mock provider here. It proves the wiring
        // and the player, not that a real model can teach.
        LLM_PROVIDER: "mock",
        // The mock's "written terms" (H6): every provider, the mock included, needs them.
        PROVIDER_TERMS_PROVIDER: "mock",
        PROVIDER_TERMS_NO_RETENTION: "true",
        PROVIDER_TERMS_NO_TRAINING: "true",
        PROVIDER_TERMS_CONFIRMED_ON: "2026-12-01",
        EXPLORE_GENERATIONS_PER_DAY: "100000",
        AI_MONTHLY_BUDGET_INR: "100000000",
      },
    },
  ],
});
