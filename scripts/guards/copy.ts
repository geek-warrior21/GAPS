/**
 * Pure checker behind `pnpm copy:check` (AGENTS.md non-negotiable 9, SPEC Appendix H.2).
 * Exported so the guard itself is tested with fixtures (I7 rev 2 Part 0.7).
 */

export const FORBIDDEN_NEGATIVE_WORDS = /\b(wrong|failed|incorrect)\b/i;
export const SUBJECT_OR_LEGACY_WORDS =
  /\b(maths|fractions|fraction|photosynthesis|volcano|volcanoes|circuits|gapmap|GapMap|Return to Learn)\b/;

/**
 * Founder decision D-I4 (docs/INTEL_PLAN.md §5, docs/INTELLIGENCE.md §A20.13): these two AI-made
 * label strings are the documented exception to the no-"wrong" rule. They instruct the learner;
 * they are not feedback on an answer. Exactly these strings are allowed, nothing else.
 */
export const D_I4_ALLOWED_STRINGS: ReadonlySet<string> = new Set([
  "Made by Gaps AI and checked by AI. Tell your teacher if something looks wrong.",
  "Made by Gaps AI and checked by AI. Tell us if something looks wrong.",
]);

export const REQUIRED_NAMESPACES = ["nav", "home", "worlds", "map", "play", "welcome", "profile"];

export interface CopyViolation {
  readonly location: string;
  readonly message: string;
}

/** Checks every string in a messages object (en.json). */
export function checkMessages(messages: Record<string, unknown>): CopyViolation[] {
  const errors: CopyViolation[] = [];
  const walk = (value: unknown, pathParts: string[]): void => {
    if (typeof value === "string") {
      const keyPath = pathParts.join(".");
      if (FORBIDDEN_NEGATIVE_WORDS.test(value) && !D_I4_ALLOWED_STRINGS.has(value)) {
        errors.push({
          location: `en.json:${keyPath}`,
          message: `Contains forbidden student word (wrong/failed/incorrect): ${JSON.stringify(value)}`,
        });
      }
      if (SUBJECT_OR_LEGACY_WORDS.test(value)) {
        errors.push({
          location: `en.json:${keyPath}`,
          message: `Contains subject-specific or legacy route copy: ${JSON.stringify(value)}`,
        });
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, idx) => walk(item, [...pathParts, String(idx)]));
      return;
    }
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        walk(v, [...pathParts, k]);
    }
  };
  walk(messages, []);
  for (const ns of REQUIRED_NAMESPACES) {
    if (!(ns in messages) || typeof messages[ns] !== "object" || messages[ns] === null) {
      errors.push({
        location: `en.json:${ns}`,
        message: `Missing required generic UI namespace "${ns}"`,
      });
    }
  }
  return errors;
}

/** Checks quoted literals in one student UI source file. */
export function checkUiSource(relPath: string, source: string): CopyViolation[] {
  const errors: CopyViolation[] = [];
  source.split("\n").forEach((line, idx) => {
    const literalRe = /(["'`])(?:(?=(\\?))\2.)*?\1/g;
    for (const match of line.matchAll(literalRe)) {
      const lit = match[0];
      const at = match.index ?? 0;
      // A literal compared with === / !== is a machine value (an API enum such as the
      // "incorrect" attempt outcome), never text shown to a learner.
      const before = line.slice(0, at).trimEnd();
      const after = line.slice(at + lit.length).trimStart();
      if (/[!=]==$/.test(before) || /^[!=]==/.test(after)) continue;
      if (FORBIDDEN_NEGATIVE_WORDS.test(lit)) {
        errors.push({
          location: `${relPath}:${idx + 1}`,
          message: `String literal contains forbidden word: ${lit}`,
        });
      }
    }
  });
  return errors;
}
