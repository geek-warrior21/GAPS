import { format, rational } from "./rational";
import type { AnswerSpec, Rational } from "./types";

/**
 * The correct answer typed the way a learner would type it, for the verifier to check (Session
 * 12: the content review queue shows each sample's answer and the verifier's result). Exact: no
 * floating point.
 */
export function correctAnswerText(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "rational":
      return format(spec.value, spec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return spec.value.toString();
    case "decimal":
      return decimalText(spec.value);
    case "comparison":
    case "choice":
      return spec.value;
    case "order":
      return spec.value.map((r) => format(r, "improper")).join(", ");
  }
}

const MAX_DECIMAL_PLACES = 12;

/** A rational as a decimal: exact when it terminates, else cut at 12 places. */
export function decimalText(value: Rational): string {
  const r = rational(value.n, value.d);
  const negative = r.n < 0n;
  const n = negative ? -r.n : r.n;
  const whole = n / r.d;
  let rest = n % r.d;
  let digits = "";
  while (rest !== 0n && digits.length < MAX_DECIMAL_PLACES) {
    rest *= 10n;
    digits += (rest / r.d).toString();
    rest %= r.d;
  }
  // A decimal answer is typed as a decimal ("2.0"); a bare "2" reads as an integer.
  const body = `${whole}.${digits || "0"}`;
  return negative ? `-${body}` : body;
}
