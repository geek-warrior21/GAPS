import path from "node:path";
import { defineConfig } from "vitest/config";
import { loadRootEnv } from "./packages/db/src/env";
import { testDatabaseUrl } from "./scripts/test-db-url";

// Tests have their own database (pnpm test:db:prepare), never the one used to try the app.
loadRootEnv();
const TEST_DATABASE_URL = testDatabaseUrl(process.env);

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./apps/web"),
    },
  },
  test: {
    environment: "node",
    // The Gaps-wide daily topic cap (EXPLORE_GENERATIONS_PER_DAY, default 50) counts every topic
    // created today in the shared test database, so tests would fail after a few runs on one day.
    // Tests that check the cap pass their own env (packages/ai/src/author.test.ts).
    // Since E2.4 the binding Gaps-wide cap derives from the monthly AI budget (B4), so tests also
    // lift the budget; per-test budgets are passed through `env` where a test needs one.
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      EXPLORE_GENERATIONS_PER_DAY: "100000",
      AI_MONTHLY_BUDGET_INR: "100000000",
      // The suite was written against a pool of 5 (db-pool-timeout.test.ts exhausts exactly that);
      // production defaults to 10 (DB_POOL_MAX, Session 10).
      DB_POOL_MAX: "5",
    },
    fileParallelism: false,
    setupFiles: ["./apps/web/test/setup-next-dynamic.ts", "./apps/web/test/lock-watchdog-setup.ts"],
    include: ["packages/*/src/**/*.test.ts", "apps/web/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.next-e2e/**",
      "**/.next-e2e-dev/**",
      "**/e2e/**",
    ],
    coverage: {
      provider: "v8",
      include: ["packages/domain/src/**/*.ts", "packages/intelligence/src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      thresholds: {
        lines: 90,
      },
    },
  },
});
