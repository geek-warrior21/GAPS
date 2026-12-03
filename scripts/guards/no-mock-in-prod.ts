/**
 * check:no-mock-in-prod: test and development switches may be read, and mocks built, only in
 * the policy files that lock them (see packages/contracts/src/runtime-switches.ts). Anywhere else
 * in shipped source, a read could switch a mock on in production without the lock.
 */
export interface MockSwitchFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

/** Files that read a switch or build a mock, each behind areTestSwitchesAllowed or its callers. */
export const POLICY_FILES: ReadonlySet<string> = new Set([
  "packages/contracts/src/runtime-switches.ts",
  "packages/ai/src/env.ts",
  "packages/ai/src/factory.ts",
  "apps/web/server/runtime-policy.ts",
  "apps/web/server/auth/google/mock-oidc.ts",
  "apps/web/server/auth/google/service.ts",
]);

/** Shipped source: route handlers, pages, server modules, components and package sources. */
export const SHIPPED_ROOTS = [
  "apps/web/app",
  "apps/web/server",
  "apps/web/components",
  "apps/web/lib",
  "apps/web/instrumentation.ts",
  "packages",
];

const RULES: readonly { readonly rule: string; readonly pattern: RegExp }[] = [
  {
    rule: "reads a test switch",
    pattern:
      /\b(GOOGLE_OIDC_MOCK|PLAYWRIGHT_TEST|DEV_TOOLS_ENABLED|CONTENT_SERVE_DRAFTS|LLM_PROVIDER)\b/,
  },
  { rule: "builds a mock provider", pattern: /\bnew MockProvider\s*\(/ },
  { rule: "builds the mock Google sign-in", pattern: /\bcreateMockGoogleOidcClient\s*\(/ },
  { rule: "resets a rate limiter", pattern: /Limiter\s*\.\s*reset\s*\(/ },
];

export function isShippedSource(file: string): boolean {
  if (!/\.(ts|tsx|mts)$/.test(file)) return false;
  if (/\.(test|spec)\.tsx?$/.test(file) || file.includes("/e2e/") || file.includes("/fixtures/"))
    return false;
  if (file.startsWith("packages/") && !/^packages\/[^/]+\/src\//.test(file)) return false;
  return SHIPPED_ROOTS.some((root) => file === root || file.startsWith(`${root}/`));
}

/** Comment lines are skipped so a policy can be described in prose anywhere. */
export function checkSourceForTestSwitches(file: string, source: string): MockSwitchFinding[] {
  if (POLICY_FILES.has(file)) return [];
  const findings: MockSwitchFinding[] = [];
  source.split("\n").forEach((text, index) => {
    const trimmed = text.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const { rule, pattern } of RULES) {
      if (pattern.test(text)) findings.push({ file, line: index + 1, rule });
    }
  });
  return findings;
}
