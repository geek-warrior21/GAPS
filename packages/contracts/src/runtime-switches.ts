/**
 * Test and development switches, and the one rule that decides whether they may act.
 *
 * A switch acts only outside production (development, unit tests, scripts) or on the local
 * browser-test harness: the production build served on a loopback APP_BASE_URL with
 * PLAYWRIGHT_TEST=1. Anywhere else in production every switch is ignored, and the server logs
 * one error at start naming the switches it ignored (apps/web/instrumentation.ts).
 *
 * Pure and dependency-free so the AI package and the web server share one definition.
 */
export type SwitchEnv = Readonly<Record<string, string | undefined>>;

export function isProductionEnv(env: SwitchEnv): boolean {
  return env.NODE_ENV === "production";
}

export function isLoopbackUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

/** The Playwright harness: production build, test flag set, served on loopback only. */
export function isLocalBrowserTestHarness(env: SwitchEnv): boolean {
  return isProductionEnv(env) && env.PLAYWRIGHT_TEST === "1" && isLoopbackUrl(env.APP_BASE_URL);
}

/** Whether test switches may act in this process. */
export function areTestSwitchesAllowed(env: SwitchEnv): boolean {
  return !isProductionEnv(env) || isLocalBrowserTestHarness(env);
}

export interface TestSwitch {
  readonly name: string;
  /** What the switch would do. */
  readonly effect: string;
  readonly isSet: (env: SwitchEnv) => boolean;
  /** Also refused on the browser-test harness (developer tools never run in a production build). */
  readonly devOnly?: boolean;
}

export const TEST_SWITCHES: readonly TestSwitch[] = [
  {
    name: "LLM_PROVIDER=mock",
    effect: "answers model calls with the mock provider",
    isSet: (env) => env.LLM_PROVIDER === "mock",
  },
  {
    name: "GOOGLE_OIDC_MOCK=1",
    effect: "signs in with a mock Google account",
    isSet: (env) => env.GOOGLE_OIDC_MOCK === "1",
  },
  {
    name: "PLAYWRIGHT_TEST=1",
    effect: "lets the seeded demo admin sign in and sends cookies without Secure",
    isSet: (env) => env.PLAYWRIGHT_TEST === "1",
  },
  {
    name: "CONTENT_SERVE_DRAFTS=true",
    effect: "serves unreviewed lesson content",
    isSet: (env) => env.CONTENT_SERVE_DRAFTS === "true",
  },
  {
    name: "DEV_TOOLS_ENABLED=true",
    effect: "opens the developer tools and demo admin sign-in",
    isSet: (env) => env.DEV_TOOLS_ENABLED === "true",
    devOnly: true,
  },
];

/** Switches that are set in this environment but will be ignored. */
export function ignoredTestSwitches(env: SwitchEnv): string[] {
  if (!isProductionEnv(env)) return [];
  const harness = isLocalBrowserTestHarness(env);
  return TEST_SWITCHES.filter((s) => s.isSet(env) && (s.devOnly || !harness)).map((s) => s.name);
}
