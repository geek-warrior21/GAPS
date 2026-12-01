import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import {
  checkBundleBudget,
  firstLoadFiles,
  parseClientReferenceManifest,
  STUDENT_ROUTE_BUDGET_BYTES,
  STUDENT_ROUTES,
  type BuildManifestLike,
  type RouteBundleResult,
} from "./guards/bundle";

// The production build the browser tests run against (see apps/web/e2e/build-dirs.ts). This
// script only reads it: it never builds, cleans or rewrites anything.
const NEXT_DIR = path.resolve(import.meta.dirname, "../apps/web/.next-e2e");

if (!fs.existsSync(path.join(NEXT_DIR, "build-manifest.json"))) {
  process.stderr.write(
    "check:bundle needs the E2E production build: run `pnpm build:e2e` first.\n",
  );
  process.exit(1);
}

const build = JSON.parse(
  fs.readFileSync(path.join(NEXT_DIR, "build-manifest.json"), "utf8"),
) as BuildManifestLike;

const gzipCache = new Map<string, number>();
const gzipBytes = (file: string): number => {
  const cached = gzipCache.get(file);
  if (cached !== undefined) return cached;
  const size = gzipSync(fs.readFileSync(path.join(NEXT_DIR, file)), { level: 9 }).length;
  gzipCache.set(file, size);
  return size;
};

const results: RouteBundleResult[] = [];
for (const route of STUDENT_ROUTES) {
  const dir = route === "/" ? "" : route.slice(1);
  const manifestPath = path.join(NEXT_DIR, "server/app", dir, "page_client-reference-manifest.js");
  if (!fs.existsSync(manifestPath)) {
    process.stderr.write(`check:bundle: no client reference manifest for ${route}.\n`);
    process.exit(1);
  }
  const manifest = parseClientReferenceManifest(fs.readFileSync(manifestPath, "utf8"));
  const total = firstLoadFiles(build, manifest).reduce((sum, f) => sum + gzipBytes(f), 0);
  results.push({ route, gzipBytes: total });
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
for (const r of results) process.stdout.write(`  ${r.route.padEnd(20)} ${kb(r.gzipBytes)}\n`);

const violations = checkBundleBudget(results);
if (violations.length > 0) {
  process.stderr.write(
    `check:bundle: ${violations.length} student route(s) over ${kb(STUDENT_ROUTE_BUDGET_BYTES)} gzipped first-load JS:\n`,
  );
  for (const v of violations) process.stderr.write(`  ${v.route}: ${kb(v.gzipBytes)}\n`);
  process.exit(1);
}
process.stdout.write(
  `check:bundle passed: ${results.length} student routes within ${kb(STUDENT_ROUTE_BUDGET_BYTES)} gzipped.\n`,
);
