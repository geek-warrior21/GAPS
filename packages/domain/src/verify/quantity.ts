import { parseAnswer } from "../parse";
import { cmp, eq } from "../rational";
import type { Rational } from "../types";

export const QUANTITY_VERIFIER_VERSION = "quantity-1.0" as const;

export interface QuantityAnswerSpec {
  readonly kind: "quantity";
  readonly value: string;
  readonly acceptedUnits: readonly string[];
  readonly interval?: { readonly min: string; readonly max: string };
}

export interface QuantityVerifyResult {
  readonly outcome: "correct" | "incorrect" | "unparseable";
  readonly verifierVersion: typeof QUANTITY_VERIFIER_VERSION;
}

const NUMERIC_PREFIX_RES = [
  /^([+-]?\s*\d+\s+\d+\s*\/\s*\d+)(?:\s+([^\d./].*)|([^\d.\s/].*))$/,
  /^([+-]?\s*\d+\s*\/\s*\d+)(?:\s+([^\d./].*)|([^\d.\s/].*))$/,
  /^([+-]?\s*(?:\d+\.\d+|\.\d+|\d+))(?:\s+([^\d./].*)|([^\d.\s/].*))$/,
] as const;

function normalizeNumericToken(raw: string): string {
  const mapped = raw
    .trim()
    .replace(/\u2212/g, "-")
    .replace(/\u00f7/g, "/")
    .replace(/\u2044/g, "/")
    .replace(/\s*\/\s*/g, "/")
    .replace(/^([+-]?)\s+/, "$1")
    .replace(/\s+/g, " ");
  if (mapped.startsWith(".")) return `0${mapped}`;
  if (mapped.startsWith("-.")) return `-0${mapped.slice(1)}`;
  if (mapped.startsWith("+.")) return `0${mapped.slice(1)}`;
  if (mapped.startsWith("+")) return mapped.slice(1);
  return mapped;
}

function parseExactRational(raw: string): Rational | null {
  const parsed = parseAnswer(normalizeNumericToken(raw));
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

function normalizeUnit(unit: string): string {
  return unit.normalize("NFC").trim().replace(/\s+/g, " ");
}

function splitQuantityString(
  raw: string,
): { readonly numPart: string; readonly unitPart: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as { value?: unknown; unit?: unknown };
      if (
        (typeof obj.value === "string" || typeof obj.value === "number") &&
        typeof obj.unit === "string"
      ) {
        return {
          numPart: String(obj.value),
          unitPart: obj.unit,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  const normalizedChars = trimmed
    .replace(/\u2212/g, "-")
    .replace(/\u00f7/g, "/")
    .replace(/\u2044/g, "/");

  for (const re of NUMERIC_PREFIX_RES) {
    const match = re.exec(normalizedChars);
    const numPart = match?.[1];
    const unitPart = match?.[2] ?? match?.[3];
    if (numPart && unitPart) {
      return { numPart, unitPart };
    }
  }
  return null;
}

/**
 * An empty `acceptedUnits` list means "no unit expected" (§A20.14, computed lane): the value is
 * parsed exactly, and an answer that carries any unit is "not yet".
 */
function verifyUnitlessQuantity(
  spec: QuantityAnswerSpec,
  raw: string | { readonly value: string | number; readonly unit: string },
): QuantityVerifyResult {
  let numPart: string;
  let unitPart: string;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
    if (trimmed.startsWith("{")) {
      const split = splitQuantityString(trimmed);
      if (!split) return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
      numPart = split.numPart;
      unitPart = split.unitPart;
    } else {
      const split = splitQuantityString(trimmed);
      numPart = split ? split.numPart : trimmed;
      unitPart = split ? split.unitPart : "";
    }
  } else if (
    raw &&
    typeof raw === "object" &&
    (typeof raw.value === "string" || typeof raw.value === "number") &&
    typeof raw.unit === "string"
  ) {
    numPart = String(raw.value);
    unitPart = raw.unit;
  } else {
    return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }

  const submittedVal = parseExactRational(numPart);
  if (!submittedVal) return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  if (normalizeUnit(unitPart) !== "") {
    return { outcome: "incorrect", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }
  return compareToKey(spec, submittedVal);
}

function compareToKey(spec: QuantityAnswerSpec, submittedVal: Rational): QuantityVerifyResult {
  if (spec.interval) {
    const minR = parseExactRational(spec.interval.min);
    const maxR = parseExactRational(spec.interval.max);
    if (!minR || !maxR) {
      return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
    }
    const inBounds = cmp(submittedVal, minR) >= 0 && cmp(submittedVal, maxR) <= 0;
    return {
      outcome: inBounds ? "correct" : "incorrect",
      verifierVersion: QUANTITY_VERIFIER_VERSION,
    };
  }
  const expectedVal = parseExactRational(spec.value);
  if (!expectedVal) {
    return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }
  return {
    outcome: eq(submittedVal, expectedVal) ? "correct" : "incorrect",
    verifierVersion: QUANTITY_VERIFIER_VERSION,
  };
}

/**
 * Pure exact `quantity-1.0` verifier (§A4): parses value strictly as BigInt `Rational`, validates
 * unit membership in `acceptedUnits`, and enforces exact equality (or explicit `interval` bounds).
 */
export function verifyQuantity(
  spec: QuantityAnswerSpec,
  raw: string | { readonly value: string | number; readonly unit: string },
): QuantityVerifyResult {
  if (spec.acceptedUnits.length === 0) return verifyUnitlessQuantity(spec, raw);
  const extracted =
    typeof raw === "string"
      ? splitQuantityString(raw)
      : raw &&
          typeof raw === "object" &&
          (typeof raw.value === "string" || typeof raw.value === "number") &&
          typeof raw.unit === "string"
        ? { numPart: String(raw.value), unitPart: raw.unit }
        : null;

  if (!extracted) {
    return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }

  const submittedVal = parseExactRational(extracted.numPart);
  const unit = normalizeUnit(extracted.unitPart);
  if (!submittedVal || !unit) {
    return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }

  const unitAllowed = spec.acceptedUnits.some((u) => normalizeUnit(u) === unit);
  if (!unitAllowed) {
    return { outcome: "incorrect", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }

  if (spec.interval) {
    const minR = parseExactRational(spec.interval.min);
    const maxR = parseExactRational(spec.interval.max);
    if (!minR || !maxR) {
      return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
    }
    const inBounds = cmp(submittedVal, minR) >= 0 && cmp(submittedVal, maxR) <= 0;
    return {
      outcome: inBounds ? "correct" : "incorrect",
      verifierVersion: QUANTITY_VERIFIER_VERSION,
    };
  }

  const expectedVal = parseExactRational(spec.value);
  if (!expectedVal) {
    return { outcome: "unparseable", verifierVersion: QUANTITY_VERIFIER_VERSION };
  }

  return {
    outcome: eq(submittedVal, expectedVal) ? "correct" : "incorrect",
    verifierVersion: QUANTITY_VERIFIER_VERSION,
  };
}
