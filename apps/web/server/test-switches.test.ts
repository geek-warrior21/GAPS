import { describe, expect, it, vi, afterEach } from "vitest";
import {
  DisabledProvider,
  getLlmProvider,
  isAiRuntimeEnabled,
  MockProvider,
  readAiEnv,
  providerTermsEnv,
} from "@gaps/ai";
import { ignoredTestSwitches, TEST_SWITCHES } from "@gaps/contracts/runtime-switches";
import { isMockGoogleOidcAllowed } from "./auth/google/mock-oidc";
import { isSecureCookieEnv } from "./auth/service";
import {
  areDevToolsEnabled,
  areDraftsServable,
  isDemoAdminAuthAllowed,
  isLocalBrowserTestHarness,
} from "./runtime-policy";
import { reportIgnoredTestSwitches, resetTestSwitchReportForTests } from "./test-switches";

const EVERY_SWITCH = {
  LLM_PROVIDER: "mock",
  ...providerTermsEnv("mock"),
  GOOGLE_OIDC_MOCK: "1",
  PLAYWRIGHT_TEST: "1",
  CONTENT_SERVE_DRAFTS: "true",
  DEV_TOOLS_ENABLED: "true",
};
const PRODUCTION = {
  ...EVERY_SWITCH,
  NODE_ENV: "production",
  APP_BASE_URL: "https://gaps.example.org",
};
const HARNESS = { ...PRODUCTION, APP_BASE_URL: "http://127.0.0.1:3100" };
const DEVELOPMENT = { ...EVERY_SWITCH, NODE_ENV: "development" };

afterEach(() => {
  vi.unstubAllEnvs();
  resetTestSwitchReportForTests();
});

describe("test switches are off in production (class-join follow-up F1)", () => {
  it("production outside the browser-test harness gets no mock, test or dev behaviour", () => {
    expect(isLocalBrowserTestHarness(PRODUCTION)).toBe(false);
    expect(readAiEnv(PRODUCTION).provider).toBe("disabled");
    expect(getLlmProvider(PRODUCTION)).toBeInstanceOf(DisabledProvider);
    expect(isAiRuntimeEnabled(PRODUCTION)).toBe(false);
    expect(isMockGoogleOidcAllowed(PRODUCTION)).toBe(false);
    expect(isDemoAdminAuthAllowed(PRODUCTION)).toBe(false);
    expect(areDraftsServable(PRODUCTION)).toBe(false);
    expect(areDevToolsEnabled(PRODUCTION)).toBe(false);
    for (const [key, value] of Object.entries(PRODUCTION)) vi.stubEnv(key, value);
    expect(isSecureCookieEnv()).toBe(true);
  });

  it("a production build with no APP_BASE_URL is not the harness either", () => {
    const noUrl: Record<string, string | undefined> = { ...PRODUCTION, APP_BASE_URL: undefined };
    expect(isLocalBrowserTestHarness(noUrl)).toBe(false);
    expect(readAiEnv(noUrl).provider).toBe("disabled");
    expect(isDemoAdminAuthAllowed(noUrl)).toBe(false);
  });

  it("the browser-test harness gets the test switches but never the developer tools", () => {
    expect(isLocalBrowserTestHarness(HARNESS)).toBe(true);
    expect(getLlmProvider(HARNESS)).toBeInstanceOf(MockProvider);
    expect(isMockGoogleOidcAllowed(HARNESS)).toBe(true);
    expect(isDemoAdminAuthAllowed(HARNESS)).toBe(true);
    expect(areDraftsServable(HARNESS)).toBe(true);
    expect(areDevToolsEnabled(HARNESS)).toBe(false);
    for (const [key, value] of Object.entries(HARNESS)) vi.stubEnv(key, value);
    expect(isSecureCookieEnv()).toBe(false);
  });

  it("development keeps every switch", () => {
    expect(getLlmProvider(DEVELOPMENT)).toBeInstanceOf(MockProvider);
    expect(isMockGoogleOidcAllowed(DEVELOPMENT)).toBe(true);
    expect(areDevToolsEnabled(DEVELOPMENT)).toBe(true);
    expect(ignoredTestSwitches(DEVELOPMENT)).toEqual([]);
  });

  it("logs one error, once, naming every ignored switch", () => {
    const error = vi.fn();
    expect(reportIgnoredTestSwitches(PRODUCTION, { error })).toEqual(
      TEST_SWITCHES.map((s) => s.name),
    );
    reportIgnoredTestSwitches(PRODUCTION, { error });
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("runtime.test_switches_ignored", {
      switches: TEST_SWITCHES.map((s) => s.name),
    });
  });

  it("logs nothing on the harness (except dev tools) or in development", () => {
    const error = vi.fn();
    reportIgnoredTestSwitches(DEVELOPMENT, { error });
    const harnessNoDev = { ...HARNESS, DEV_TOOLS_ENABLED: undefined };
    reportIgnoredTestSwitches(harnessNoDev, { error });
    expect(error).not.toHaveBeenCalled();
    expect(ignoredTestSwitches(HARNESS)).toEqual(["DEV_TOOLS_ENABLED=true"]);
  });
});
