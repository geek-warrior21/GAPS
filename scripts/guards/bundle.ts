/**
 * Pure checker behind `pnpm check:bundle` (SPEC §16 / INTELLIGENCE §B5 performance budget:
 * first-load JavaScript for every student route ≤ 200 KB gzipped).
 *
 * A route's first-load JavaScript is what a browser downloads before the page is interactive:
 * the root main files every App Router page loads, plus the route's entry chunks from its client
 * reference manifest (the layouts and the page). Polyfills are excluded: Next serves them with
 * `noModule`, so supported browsers never download them. Chunks loaded later (next/dynamic,
 * lazy imports) are not first-load.
 */

export const STUDENT_ROUTE_BUDGET_BYTES = 200 * 1024;

/** Student-facing routes, as App Router page paths (`/` is the root page). */
export const STUDENT_ROUTES = [
  "/",
  "/login",
  "/signup",
  "/welcome",
  "/home",
  "/learn",
  "/gapmap",
  "/worlds",
  "/worlds/new",
  "/worlds/[worldId]",
  "/map",
  "/play",
  "/session",
  "/solve",
  "/profile",
  "/join/[code]",
] as const;

export interface BuildManifestLike {
  readonly rootMainFiles: readonly string[];
  readonly polyfillFiles?: readonly string[];
}

export interface RouteManifestLike {
  /** `entryJSFiles` from the route's page_client-reference-manifest.js. */
  readonly entryJSFiles: Readonly<Record<string, readonly string[]>>;
}

/** The distinct first-load chunk files of one route (paths relative to the Next dist dir). */
export function firstLoadFiles(build: BuildManifestLike, route: RouteManifestLike): string[] {
  const polyfills = new Set(build.polyfillFiles ?? []);
  const files = new Set<string>();
  for (const f of build.rootMainFiles) files.add(f);
  for (const list of Object.values(route.entryJSFiles)) for (const f of list) files.add(f);
  return [...files].filter((f) => f.endsWith(".js") && !polyfills.has(f)).sort();
}

export interface RouteBundleResult {
  readonly route: string;
  readonly gzipBytes: number;
}

export interface BundleViolation {
  readonly route: string;
  readonly gzipBytes: number;
  readonly limitBytes: number;
}

/** Routes over the budget; empty when every route fits. */
export function checkBundleBudget(
  results: readonly RouteBundleResult[],
  limitBytes: number = STUDENT_ROUTE_BUDGET_BYTES,
): BundleViolation[] {
  return results
    .filter((r) => r.gzipBytes > limitBytes)
    .map((r) => ({ route: r.route, gzipBytes: r.gzipBytes, limitBytes }));
}

/** Parses the JSON object a page_client-reference-manifest.js assigns to __RSC_MANIFEST. */
export function parseClientReferenceManifest(source: string): RouteManifestLike {
  const start = source.indexOf("= {");
  if (start < 0) throw new Error("not a client reference manifest");
  const json = source
    .slice(start + 2)
    .trim()
    .replace(/;\s*$/, "");
  const parsed = JSON.parse(json) as { entryJSFiles?: Record<string, string[]> };
  return { entryJSFiles: parsed.entryJSFiles ?? {} };
}
