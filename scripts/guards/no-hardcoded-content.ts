/**
 * Pure checker behind `pnpm check:no-hardcoded-content` (SPEC Appendix H.2): generic code must
 * not embed concept ids or subject/topic words. Exported so the guard itself is tested with
 * fixtures (I7 rev 2 Part 0.7).
 */

export const CONCEPT_LITERAL_RE = /\b(MATH|SCI)-[A-Z0-9_-]+\b/g;
export const TOPIC_WORD_RE =
  /\b(fractions|numerator|denominator|photosynthesis|circuits|conductor|condenser|volcano|volcanoes|lcm|hcf)\b/gi;

export const CONCEPT_LITERAL_ALLOW_PREFIXES = [
  "apps/web/app/dev/",
  "apps/web/app/api/v1/dev/",
  "apps/web/server/teaching/",
  "apps/web/server/lesson/",
  "apps/web/components/lesson/",
  "apps/web/e2e/",
];

export const TOPIC_WORD_EXEMPT_PREFIXES = [
  ...CONCEPT_LITERAL_ALLOW_PREFIXES,
  "apps/web/components/math/",
  "apps/web/components/ui/Frac.tsx",
  "apps/web/server/tutor/",
  "apps/web/server/open-topic/",
  "apps/web/server/lesson/",
  "apps/web/server/teaching/",
  "packages/domain/src/policy/adaptive-selector.ts",
  "packages/ai/src/prompts/",
  "packages/content/",
];

export const SCAN_ROOTS = [
  "apps/web",
  "packages/contracts",
  "packages/domain/src/policy",
  "packages/intelligence",
  "packages/registry",
  "apps/web/components/screen",
];

export interface ContentViolation {
  readonly file: string;
  readonly line: number;
  readonly kind: "concept-id-literal" | "topic-word-literal";
  readonly match: string;
}

export function isIgnoredDir(name: string): boolean {
  return name === "node_modules" || name === ".next" || name === "dist" || name === "coverage";
}

export function isTestFile(relPath: string): boolean {
  return (
    relPath.endsWith(".test.ts") ||
    relPath.endsWith(".test.tsx") ||
    relPath.endsWith(".spec.ts") ||
    relPath.endsWith("test-fixtures.ts") ||
    relPath.includes("/__tests__/") ||
    relPath.includes("/test/") ||
    relPath.includes("/scripts/")
  );
}

/** True when the file is skipped entirely (tests and package manifests). */
export function isSkippedFile(relPath: string): boolean {
  return (
    isTestFile(relPath) || relPath.endsWith("tsconfig.json") || relPath.endsWith("package.json")
  );
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/.*$/gm, (line) => line.replace(/[^\n]/g, " "));
}

/** Checks one file's source (repo-relative path, raw text) and returns every violation. */
export function checkSourceForHardcodedContent(relPath: string, raw: string): ContentViolation[] {
  if (isSkippedFile(relPath)) return [];
  const code = relPath.endsWith(".json") ? raw : stripComments(raw);
  const allowConceptLiterals = CONCEPT_LITERAL_ALLOW_PREFIXES.some((p) => relPath.startsWith(p));
  const exemptTopicWords = TOPIC_WORD_EXEMPT_PREFIXES.some((p) => relPath.startsWith(p));
  const violations: ContentViolation[] = [];

  code.split("\n").forEach((lineText, idx) => {
    const line = idx + 1;
    if (!allowConceptLiterals) {
      for (const m of lineText.matchAll(CONCEPT_LITERAL_RE)) {
        violations.push({ file: relPath, line, kind: "concept-id-literal", match: m[0] });
      }
    }
    if (!exemptTopicWords) {
      // Allow the strict icon registry key `fractions:` in WorldIcon (matches @gaps/content ICON_SET).
      const sanitized =
        relPath === "apps/web/components/worlds/WorldIcon.tsx"
          ? lineText.replace(/^\s*fractions:\s*\(/, "  ICON_KEY: (")
          : lineText;
      for (const m of sanitized.matchAll(TOPIC_WORD_RE)) {
        violations.push({ file: relPath, line, kind: "topic-word-literal", match: m[0] });
      }
    }
  });
  return violations;
}
