/**
 * Build output folders for browser tests, kept apart from `.next` (the developer's own
 * `pnpm build` / `pnpm dev`). A `next build` empties its distDir first, so a build in `.next`
 * can never touch the build the tests run against, and the dev server never nests inside it.
 */
export const E2E_DIST_DIR = ".next-e2e";
export const E2E_DEV_DIST_DIR = ".next-e2e-dev";
