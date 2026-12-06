/**
 * Pure checker behind `pnpm check:no-hardcoded-content` (SPEC Appendix H.2): generic code must
 * not embed concept ids or subject/topic words. Exported so the guard itself is tested with
 * fixtures (I7 rev 2 Part 0.7).
 */

export const CONCEPT_LITERAL_RE = /\b(MATH|SCI)-[A-Z0-9_-]+\b/g;
export const TOPIC_WORD_RE =
  /\b(fractions|numerator|denominator|photosynthesis|circuits|conductor|condenser|volcano|volcanoes|lcm|hcf)\b/gi;

export const CONCEPT_LITERAL_ALLOW_PREFIXES = ["apps/web/app/dev/", "apps/web/e2e/"];

export const TOPIC_WORD_EXEMPT_PREFIXES = [
  ...CONCEPT_LITERAL_ALLOW_PREFIXES,
  "apps/web/components/math/",
  "apps/web/components/ui/Frac.tsx",
  "apps/web/server/tutor/",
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

/**
 * Server modules whose errors reach a learner's screen. Their learner-facing text lives in en.json
 * (`serverErrors`, read through apps/web/server/server-errors.ts); a sentence literal in an error
 * constructor there is a violation (Session 8).
 */
export const LEARNER_SERVER_PREFIXES = [
  "apps/web/server/session/",
  "apps/web/server/worlds/",
  "apps/web/server/auth/",
  "apps/web/server/account/",
  "apps/web/server/classes/membership.ts",
  "apps/web/server/solve/",
  "apps/web/server/open-topic/",
  "apps/web/server/learn/",
  "apps/web/server/tutor/",
  "apps/web/server/explore/",
];

/** Route handlers send responses too: they are checked for learner sentences like the modules. */
export const RESPONSE_TEXT_PREFIXES = [...LEARNER_SERVER_PREFIXES, "apps/web/app/api/"];

/**
 * Files whose sentences are subject content, not copy (en.json may not name topics), until the
 * module's fate in INTEL_PLAN.md: the pre-intel tutor's authored fraction fallbacks.
 */
export const RESPONSE_TEXT_EXEMPT_FILES = ["apps/web/server/tutor/policy.ts"];

/**
 * A learner sentence as a property value, e.g. `notice: "Try again later."` or
 * `line: \`Done: ${title}.\``: a capitalised literal with a space, ending . ! or ?. Learner text
 * in a successful response comes from en.json (an en.json key, or text read from en.json).
 */
export const RESPONSE_SENTENCE_RE = /\b\w+\s*:\s*(["'`])([A-Z][^"'`\n]* [^"'`\n]*[.!?])\1/g;

/** `new SomeError("A learner sentence.")`: a capitalised literal with a space, ending . ! or ? */
export const SERVER_ERROR_SENTENCE_RE =
  /new [A-Z]\w*Error\(\s*(["'`])([A-Z][^"'`\n]* [^"'`\n]*[.!?])\1/g;

export interface ContentViolation {
  readonly file: string;
  readonly line: number;
  readonly kind:
    "concept-id-literal" | "topic-word-literal" | "server-learner-text" | "server-response-text";
  readonly match: string;
}

/** Dependencies and build output, never source: `.next`, `.next-e2e`, `.next-e2e-dev`, … */
export function isIgnoredDir(name: string): boolean {
  return (
    name === "node_modules" ||
    name === ".next" ||
    name.startsWith(".next-") ||
    name === "dist" ||
    name === "coverage"
  );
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

  if (LEARNER_SERVER_PREFIXES.some((p) => relPath.startsWith(p))) {
    for (const m of code.matchAll(SERVER_ERROR_SENTENCE_RE)) {
      const line = code.slice(0, m.index).split("\n").length;
      violations.push({ file: relPath, line, kind: "server-learner-text", match: m[2] ?? m[0] });
    }
  }

  if (
    RESPONSE_TEXT_PREFIXES.some((p) => relPath.startsWith(p)) &&
    !RESPONSE_TEXT_EXEMPT_FILES.includes(relPath)
  ) {
    for (const m of code.matchAll(RESPONSE_SENTENCE_RE)) {
      const line = code.slice(0, m.index).split("\n").length;
      violations.push({ file: relPath, line, kind: "server-response-text", match: m[2] ?? m[0] });
    }
  }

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
