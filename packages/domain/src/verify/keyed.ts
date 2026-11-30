import { parseAnswer } from "../parse";
import { eq } from "../rational";
import type { Parsed, Rational } from "../types";

export const KEYED_VERIFIER_VERSION = "keyed-1.0" as const;

export type KeyedAnswerSpec =
  | {
      readonly kind: "choice";
      readonly key: string;
      readonly distractorMap?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: "multi_select";
      readonly key: readonly string[];
      readonly distractorMap?: Readonly<Record<string, string>>;
    }
  | { readonly kind: "order"; readonly key: readonly string[] }
  | { readonly kind: "match"; readonly key: Readonly<Record<string, string>> }
  | { readonly kind: "cloze"; readonly blanks: readonly (readonly string[])[] };

export interface KeyedVerifyResult {
  readonly outcome: "correct" | "incorrect" | "unparseable";
  readonly misconceptionId?: string;
  readonly verifierVersion: typeof KEYED_VERIFIER_VERSION;
}

function makeResult(
  outcome: KeyedVerifyResult["outcome"],
  misconceptionId?: string,
): KeyedVerifyResult {
  const validMc = misconceptionId && misconceptionId !== "careless" ? misconceptionId : undefined;
  return {
    outcome,
    ...(validMc ? { misconceptionId: validMc } : {}),
    verifierVersion: KEYED_VERIFIER_VERSION,
  };
}

/** Normalizes cloze strings per §A4: NFC, trim, collapse spaces, lowercase, strip trailing punctuation. */
export function normalizeClozeToken(raw: string): string {
  return raw
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/[.,!?;:]+$/u, "")
    .trim();
}

function coerceStringArray(raw: unknown): readonly string[] | null {
  if (Array.isArray(raw)) {
    if (!raw.every((v) => typeof v === "string")) return null;
    const cleaned = raw.map((v) => v.trim());
    return cleaned.every((v) => v.length > 0) ? cleaned : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return coerceStringArray(parsed);
      } catch {
        return null;
      }
    }
    if (trimmed.includes(",")) {
      const parts = trimmed.split(",").map((p) => p.trim());
      return parts.length > 0 && parts.every((p) => p.length > 0) ? parts : null;
    }
    return [trimmed];
  }
  return null;
}

function coerceMatchRecord(raw: unknown): Readonly<Record<string, string>> | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return coerceMatchRecord(parsed);
      } catch {
        return null;
      }
    }
    return null;
  }
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (const entry of raw) {
      if (
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        typeof entry[0] !== "string" ||
        typeof entry[1] !== "string"
      ) {
        return null;
      }
      const k = entry[0].trim();
      const v = entry[1].trim();
      if (!k || !v || k in out) return null;
      out[k] = v;
    }
    return Object.keys(out).length > 0 ? out : null;
  }
  if (raw && typeof raw === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v !== "string") return null;
      const tk = k.trim();
      const tv = v.trim();
      if (!tk || !tv) return null;
      out[tk] = tv;
    }
    return Object.keys(out).length > 0 ? out : null;
  }
  return null;
}

function asNumericRational(parsed: Parsed | null): Rational | null {
  if (!parsed) return null;
  if (
    parsed.kind === "integer" ||
    parsed.kind === "fraction" ||
    parsed.kind === "mixed" ||
    parsed.kind === "decimal"
  ) {
    const val = parsed.value;
    if (typeof val === "object" && !Array.isArray(val) && "n" in val && "d" in val) {
      return val;
    }
  }
  return null;
}

function clozeBlankMatches(rawBlank: string, acceptedSet: readonly string[]): boolean {
  const normRaw = normalizeClozeToken(rawBlank);
  if (!normRaw) return false;

  const parsedRaw = asNumericRational(parseAnswer(rawBlank));
  for (const candidate of acceptedSet) {
    if (normRaw === normalizeClozeToken(candidate)) {
      return true;
    }
    if (parsedRaw) {
      const parsedCandidate = asNumericRational(parseAnswer(candidate));
      if (parsedCandidate && eq(parsedRaw, parsedCandidate)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure deterministic `keyed-1.0` verifier (§A4) for `choice`, `multi_select`, `order`, `match`, `cloze`.
 */
export function verifyKeyed(spec: KeyedAnswerSpec, raw: unknown): KeyedVerifyResult {
  switch (spec.kind) {
    case "choice": {
      if (typeof raw !== "string") return makeResult("unparseable");
      const trimmed = raw.trim();
      if (!trimmed) return makeResult("unparseable");
      if (trimmed === spec.key) return makeResult("correct");
      const mappedMc = spec.distractorMap?.[trimmed];
      return makeResult("incorrect", mappedMc);
    }

    case "multi_select": {
      const items = coerceStringArray(raw);
      if (!items || items.length === 0) return makeResult("unparseable");
      const submittedSet = new Set(items);
      const expectedSet = new Set(spec.key);
      if (
        submittedSet.size === expectedSet.size &&
        [...expectedSet].every((k) => submittedSet.has(k))
      ) {
        return makeResult("correct");
      }
      if (spec.distractorMap) {
        const wrongChoices = [...submittedSet].filter((id) => !expectedSet.has(id));
        for (const wrongId of wrongChoices) {
          const mapped = spec.distractorMap[wrongId];
          if (mapped && mapped !== "careless") {
            return makeResult("incorrect", mapped);
          }
        }
      }
      return makeResult("incorrect");
    }

    case "order": {
      const items = coerceStringArray(raw);
      if (!items || items.length !== spec.key.length) {
        return makeResult(
          items && items.length > 0 && items.length !== spec.key.length
            ? "incorrect"
            : "unparseable",
        );
      }
      const match = items.every((val, idx) => val === spec.key[idx]);
      return makeResult(match ? "correct" : "incorrect");
    }

    case "match": {
      const pairs = coerceMatchRecord(raw);
      if (!pairs) return makeResult("unparseable");
      const expectedKeys = Object.keys(spec.key);
      const submittedKeys = Object.keys(pairs);
      if (submittedKeys.length !== expectedKeys.length) {
        return makeResult("incorrect");
      }
      const allEqual = expectedKeys.every((k) => pairs[k] === spec.key[k]);
      return makeResult(allEqual ? "correct" : "incorrect");
    }

    case "cloze": {
      let blanksInput: readonly string[] | null = null;
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed) return makeResult("unparseable");
        if (trimmed.startsWith("[")) {
          blanksInput = coerceStringArray(trimmed);
        } else if (spec.blanks.length === 1) {
          blanksInput = [trimmed];
        } else {
          return makeResult("unparseable");
        }
      } else {
        blanksInput = coerceStringArray(raw);
      }
      if (!blanksInput || blanksInput.length !== spec.blanks.length) {
        return makeResult("unparseable");
      }
      const allMatch = spec.blanks.every((acceptedSet, idx) =>
        clozeBlankMatches(blanksInput![idx]!, acceptedSet),
      );
      return makeResult(allMatch ? "correct" : "incorrect");
    }
  }
}
