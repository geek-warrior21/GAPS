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
