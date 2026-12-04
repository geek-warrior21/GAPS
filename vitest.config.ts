import path from "node:path";
import { defineConfig } from "vitest/config";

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
    env: { EXPLORE_GENERATIONS_PER_DAY: "100000" },
    fileParallelism: false,
    setupFiles: ["./apps/web/test/setup-next-dynamic.ts", "./apps/web/test/lock-watchdog-setup.ts"],
    include: ["packages/*/src/**/*.test.ts", "apps/web/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/.next/**", "**/e2e/**"],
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
