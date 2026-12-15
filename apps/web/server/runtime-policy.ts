import { loadRootEnv } from "@gaps/db";
import type { ContentReview } from "@gaps/contracts";
import {
  areTestSwitchesAllowed,
  isLocalBrowserTestHarness as isHarness,
} from "@gaps/contracts/runtime-switches";

/**
 * Environment rules for what this server may serve.
 *
 * - Production serves only reviewed lesson content. Drafts are refused there
 *   whatever CONTENT_SERVE_DRAFTS says, with one exception: the browser-test
 *   harness, which runs the production build on a loopback address.
 * - Outside production (local development, tests) drafts are served unless
 *   CONTENT_SERVE_DRAFTS=false. This is the explicit local demo configuration.
 * - Developer tools never run in production, and elsewhere only when
 *   DEV_TOOLS_ENABLED=true. They additionally require a staff-admin session.
 */

export type RuntimeEnv = Record<string, string | undefined>;

let rootEnvLoaded = false;

export function runtimeEnv(): RuntimeEnv {
  if (!rootEnvLoaded) {
    // Root .env values are needed before the first database call loads them.
    loadRootEnv();
    rootEnvLoaded = true;
  }
  return process.env;
}

export function isProductionRuntime(env: RuntimeEnv = runtimeEnv()): boolean {
  return env.NODE_ENV === "production";
}

/** The Playwright harness: production build, test flag set, served on loopback only. */
export function isLocalBrowserTestHarness(env: RuntimeEnv = runtimeEnv()): boolean {
  return isHarness(env);
}

export function areDraftsServable(env: RuntimeEnv = runtimeEnv()): boolean {
  if (env.CONTENT_SERVE_DRAFTS === "false") return false;
  if (!isProductionRuntime(env)) return true;
  return isLocalBrowserTestHarness(env) && env.CONTENT_SERVE_DRAFTS === "true";
}

/** A review record counts as reviewed only with a named reviewer and a review time. */
export function isReviewed(review: ContentReview | undefined): boolean {
  return review?.status === "reviewed" && Boolean(review.reviewedBy) && Boolean(review.reviewedAt);
}

export function isContentServable(
  review: ContentReview | undefined,
  env: RuntimeEnv = runtimeEnv(),
): boolean {
  if (review?.status === "retired") return false;
  if (isReviewed(review)) return true;
  // Draft, missing or malformed review records are all treated as unreviewed.
  return areDraftsServable(env);
}

/**
 * Tier and status guard for authored/generated content packs (§A5):
 * - T4 (generated-unchecked) and quarantined/retired items are NEVER served.
 * - T3 (generated-checked) serves in learn, explore, and extra practice, NEVER in boss/quick_check.
 * - T1 (promoted/reviewed) serves everywhere.
 */
export function isPackServable(pack: {
  readonly tier: string;
  readonly reviewStatus: string;
}): boolean {
  if (pack.tier === "T4") return false;
  return pack.reviewStatus !== "quarantined" && pack.reviewStatus !== "retired";
}

export function isPackItemServable(
  item: { readonly tier: string; readonly status: string },
  context: "learn" | "review" | "explore" | "quest" | "boss" | "quick_check" | "diagnostic",
): boolean {
  if (item.status !== "active") return false;
  if (item.tier === "T4") return false;
  if (item.tier === "T3") {
    return context !== "boss" && context !== "quick_check";
  }
  return item.tier === "T1";
}

export function areDevToolsEnabled(env: RuntimeEnv = runtimeEnv()): boolean {
  return !isProductionRuntime(env) && env.DEV_TOOLS_ENABLED === "true";
}

/**
 * Founder decision (16 Dec): the 13+ pilot is for individual learners. School-side features
 * (teacher routes/APIs, teacher sign-in, class join, school shelves, DEMO7A seed) are parked
 * behind SCHOOL_FEATURES_ENABLED. Default false in production and every env example; defaults to
 * true only inside automated tests (NODE_ENV=test / VITEST=true) when unset so existing school
 * and teacher test suites stay green unchanged.
 */
export function isSchoolFeaturesEnabled(env: RuntimeEnv = runtimeEnv()): boolean {
  const raw = env.SCHOOL_FEATURES_ENABLED?.trim().toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  // Never honour test-only switches (VITEST / NODE_ENV=test) when NODE_ENV=production.
  if (isProductionRuntime(env)) return false;
  return env.NODE_ENV === "test" || env.VITEST === "true";
}

export function schoolFeatureNotFoundResponse(): Response {
  return Response.json({ error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
}

/**
 * The seeded demo administrator (admin@demo.gaps) exists to facilitate local
 * development preview. In a production runtime, this seeded credential must
 * never be allowed to authenticate.
 * (The local Playwright test harness is permitted to exercise role gates on loopback).
 */
export function isDemoAdminAuthAllowed(env: RuntimeEnv = runtimeEnv()): boolean {
  return areTestSwitchesAllowed(env);
}
