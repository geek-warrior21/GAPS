import { evaluateArithmeticExpression } from "./verify/expression";
import { add, cmp, eq, format, fromDecimalString, rational } from "./rational";
import { createRng } from "./rng";
import type { Rational } from "./types";

/**
 * Number patterns (Session 16, content standard v1 §6). A pattern is a question template held as
 * data: one stem with named variables, the values each variable may take, and an answer written
 * in the computed-lane expression language (digits, + - * / and brackets, exact). An instance is
 * the pattern plus a seed; code computes its answer, so it counts at once (computed lane, C1 = D).
 *
 * Placeholders in any text: {name} shows a variable's value; {=expression} shows the exact value
 * of an expression over the variables (for worked examples and hints).
 */

export interface PatternVariableRange {
  readonly min: string;
  readonly max: string;
  /** Default 1. */
  readonly step?: string;
  readonly exclude?: readonly string[];
}
export interface PatternVariableList {
  readonly values: readonly string[];
}
export type PatternVariable = PatternVariableRange | PatternVariableList;

/** integer: a whole number; fraction: a simple fraction (denominator at most 12); decimal: a
 *  decimal with at most 3 places; any: any exact number. */
export type PatternAnswerForm = "integer" | "fraction" | "decimal" | "any";

export interface PatternConstraint {
  readonly expression: string;
  readonly min?: string;
  readonly max?: string;
  readonly integer?: boolean;
}

export interface PatternSpec {
  readonly stem: string;
  readonly variables: Readonly<Record<string, PatternVariable>>;
  readonly constraints?: readonly PatternConstraint[];
  readonly answer: {
    readonly expression: string;
    readonly form: PatternAnswerForm;
    readonly min?: string;
    readonly max?: string;
  };
  readonly distractors?: readonly { readonly expression: string; readonly misconception: string }[];
  readonly hints: readonly [string, string, string];
  readonly workedExample: {
    readonly prompt: string;
    readonly steps: readonly string[];
    readonly result: string;
  };
}

export interface PatternInstance {
  readonly seed: number;
  /** Each variable's value as shown. */
  readonly values: Readonly<Record<string, string>>;
  readonly stem: string;
  readonly answer: Rational;
  readonly answerText: string;
  /** The answer expression with the values put in: what the computed lane evaluates. */
  readonly expression: string;
  readonly distractors: readonly {
    readonly text: string;
    readonly value: Rational;
    readonly misconception: string;
  }[];
  readonly hints: readonly [string, string, string];
  /** Rendered from a different draw, so it never shows this instance's numbers. */
  readonly workedExample: {
    readonly prompt: string;
    readonly steps: readonly string[];
    readonly result: string;
  };
}

export type PatternOutcome =
  | { readonly ok: true; readonly instance: PatternInstance }
  | { readonly ok: false; readonly problem: string };

export const PATTERN_VARIABLE_NAME_RE = /^[a-z][a-z0-9_]{0,15}$/;
export const PATTERN_MAX_VALUES_PER_VARIABLE = 2000;
export const PATTERN_FRACTION_MAX_DENOMINATOR = 12n;
export const PATTERN_DECIMAL_MAX_PLACES = 3;
/** Draws tried per instance before the constraints count as never met. */
const MAX_DRAWS = 200;
/** The worked example's draw: a different seed from the question's. */
const WORKED_EXAMPLE_SEED_OFFSET = 7919;

const PLACEHOLDER_RE = /\{(=[^{}]+|[a-z][a-z0-9_]{0,15})\}/g;

function parseExact(raw: string): Rational | null {
  const s = raw.trim();
  if (/^-?\d+$/.test(s)) return rational(BigInt(s), 1n);
  if (/^-?\d*\.\d+$/.test(s)) return fromDecimalString(s);
  const frac = /^(-?\d+)\/(\d+)$/.exec(s);
  if (frac && BigInt(frac[2]!) !== 0n) return rational(BigInt(frac[1]!), BigInt(frac[2]!));
  return null;
}

function decimalPlaces(r: Rational): number | null {
  let d = r.d;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos += 1;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives += 1;
  }
  return d === 1n ? Math.max(twos, fives) : null;
}

/** A value as a learner reads it: whole numbers plain, short decimals as decimals, else n/d. */
export function formatPatternNumber(r: Rational): string {
  const v = rational(r.n, r.d);
  if (v.d === 1n) return v.n.toString();
  const places = decimalPlaces(v);
  if (places !== null && places <= PATTERN_DECIMAL_MAX_PLACES) {
    const negative = v.n < 0n;
    const n = negative ? -v.n : v.n;
    const scale = 10n ** BigInt(places);
    const scaled = (n * scale) / v.d;
    const whole = scaled / scale;
    const frac = (scaled % scale).toString().padStart(places, "0");
    return `${negative ? "-" : ""}${whole}.${frac}`;
  }
  return format(v, "improper");
}

function variableValues(v: PatternVariable): Rational[] | string {
  if ("values" in v) {
    const out: Rational[] = [];
    for (const raw of v.values) {
      const r = parseExact(raw);
      if (!r) return `"${raw}" is not a number`;
      out.push(r);
    }
    return out;
  }
  const min = parseExact(v.min);
  const max = parseExact(v.max);
  const step = parseExact(v.step ?? "1");
  if (!min || !max || !step) return "min, max and step must be numbers";
  if (cmp(step, rational(0n)) <= 0) return "step must be more than 0";
  if (cmp(min, max) > 0) return "min is more than max";
  const exclude = (v.exclude ?? []).map(parseExact);
  if (exclude.some((e) => e === null)) return "every excluded value must be a number";
  const out: Rational[] = [];
  for (let x = min; cmp(x, max) <= 0; x = add(x, step)) {
    if (out.length >= PATTERN_MAX_VALUES_PER_VARIABLE) {
      return `more than ${PATTERN_MAX_VALUES_PER_VARIABLE} values`;
    }
    if (!exclude.some((e) => e && eq(e, x))) out.push(x);
  }
  return out;
}

/** Puts exact values into an expression, each in brackets so signs and fractions stay exact. */
function substitute(expression: string, values: Readonly<Record<string, Rational>>): string | null {
  let unknown = false;
  const out = expression.replace(/[a-z][a-z0-9_]*/g, (name) => {
    const v = values[name];
    if (!v) {
      unknown = true;
      return name;
    }
    return `(${format(v, "improper")})`;
  });
  return unknown ? null : out;
}

function evaluate(
  expression: string,
  values: Readonly<Record<string, Rational>>,
): Rational | "unknown_name" | "invalid" {
  const filled = substitute(expression, values);
  if (filled === null) return "unknown_name";
  return evaluateArithmeticExpression(filled) ?? "invalid";
}

function describeValues(values: Readonly<Record<string, Rational>>): string {
  return Object.entries(values)
    .map(([k, v]) => `${k}=${formatPatternNumber(v)}`)
    .join(", ");
}

function render(
  template: string,
  values: Readonly<Record<string, Rational>>,
): { readonly text: string } | { readonly problem: string } {
  let problem: string | null = null;
  const text = template.replace(PLACEHOLDER_RE, (_, inner: string) => {
    if (inner.startsWith("=")) {
      const v = evaluate(inner.slice(1), values);
      if (v === "unknown_name") problem ??= `{${inner}} uses a name that is not a variable`;
      else if (v === "invalid") {
        problem ??= `{${inner}} cannot be worked out for ${describeValues(values)}`;
      } else return formatPatternNumber(v);
      return "";
    }
    const v = values[inner];
    if (!v) {
      problem ??= `{${inner}} is not a variable`;
      return "";
    }
    return formatPatternNumber(v);
  });
  if (problem) return { problem };
  if (/[{}]/.test(text)) return { problem: `"${template}" has a { or } that is not a placeholder` };
  return { text };
}

function inRange(r: Rational, min?: string, max?: string): boolean {
  const lo = min !== undefined ? parseExact(min) : null;
  const hi = max !== undefined ? parseExact(max) : null;
  if (lo && cmp(r, lo) < 0) return false;
  if (hi && cmp(r, hi) > 0) return false;
  return true;
}

function fitsForm(r: Rational, form: PatternAnswerForm): boolean {
  const v = rational(r.n, r.d);
  if (form === "integer") return v.d === 1n;
  if (form === "fraction") return v.d <= PATTERN_FRACTION_MAX_DENOMINATOR;
  if (form === "decimal") {
    const places = decimalPlaces(v);
    return places !== null && places <= PATTERN_DECIMAL_MAX_PLACES;
  }
  return true;
}

const FORM_WORDS: Readonly<Record<PatternAnswerForm, string>> = {
  integer: "a whole number",
  fraction: `a simple fraction (denominator at most ${PATTERN_FRACTION_MAX_DENOMINATOR})`,
  decimal: `a decimal with at most ${PATTERN_DECIMAL_MAX_PLACES} places`,
  any: "a number",
};

/** Draws values that meet every constraint, or explains why it cannot. */
function drawValues(
  spec: PatternSpec,
  seed: number,
): { readonly values: Record<string, Rational> } | { readonly problem: string } {
  const names = Object.keys(spec.variables).sort();
  if (names.length === 0) return { problem: "a pattern needs at least one variable" };
  const domains: Record<string, Rational[]> = {};
  for (const name of names) {
    if (!PATTERN_VARIABLE_NAME_RE.test(name)) {
      return {
        problem: `variable "${name}": use lowercase letters, digits and _ (start with a letter)`,
      };
    }
    const d = variableValues(spec.variables[name]!);
    if (typeof d === "string") return { problem: `variable ${name}: ${d}` };
    if (d.length === 0) return { problem: `variable ${name} has no allowed values` };
    domains[name] = d;
  }
  const rng = createRng(seed);
  for (let draw = 0; draw < MAX_DRAWS; draw += 1) {
    const values: Record<string, Rational> = {};
    for (const name of names) values[name] = rng.pick(domains[name]!);
    let ok = true;
    for (const c of spec.constraints ?? []) {
      const v = evaluate(c.expression, values);
      if (v === "unknown_name") {
        return { problem: `constraint "${c.expression}" uses a name that is not a variable` };
      }
      if (v === "invalid" || !inRange(v, c.min, c.max) || (c.integer && v.d !== 1n)) {
        ok = false;
        break;
      }
    }
    if (ok) return { values };
  }
  return { problem: "the constraints are never met: widen the allowed values" };
}

/** One instance of a pattern: the same seed always gives the same question. */
export function instantiatePattern(spec: PatternSpec, seed: number): PatternOutcome {
  const drawn = drawValues(spec, seed);
  if ("problem" in drawn) return { ok: false, problem: drawn.problem };
  const { values } = drawn;
  const where = describeValues(values);

  const answer = evaluate(spec.answer.expression, values);
  if (answer === "unknown_name") {
    return {
      ok: false,
      problem: `the answer "${spec.answer.expression}" uses a name that is not a variable`,
    };
  }
  if (answer === "invalid") {
    return {
      ok: false,
      problem: `the answer divides by zero (or cannot be worked out) for ${where}`,
    };
  }
  if (!fitsForm(answer, spec.answer.form)) {
    return {
      ok: false,
      problem: `the answer ${formatPatternNumber(answer)} is not ${FORM_WORDS[spec.answer.form]} for ${where}`,
    };
  }
  if (!inRange(answer, spec.answer.min, spec.answer.max)) {
    return {
      ok: false,
      problem: `the answer ${formatPatternNumber(answer)} is outside ${spec.answer.min ?? "…"} to ${spec.answer.max ?? "…"} for ${where}`,
    };
  }

  const distractors: { text: string; value: Rational; misconception: string }[] = [];
  for (const [i, d] of (spec.distractors ?? []).entries()) {
    const v = evaluate(d.expression, values);
    if (v === "unknown_name") {
      return { ok: false, problem: `distractor ${i + 1} uses a name that is not a variable` };
    }
    if (v === "invalid") {
      return { ok: false, problem: `distractor ${i + 1} divides by zero for ${where}` };
    }
    if (eq(v, answer)) {
      return { ok: false, problem: `distractor ${i + 1} equals the answer for ${where}` };
    }
    const text = formatPatternNumber(v);
    if (distractors.some((o) => o.text === text)) {
      return { ok: false, problem: `two distractors are both ${text} for ${where}` };
    }
    distractors.push({ text, value: v, misconception: d.misconception });
  }

  const texts: string[] = [];
  for (const template of [spec.stem, ...spec.hints]) {
    const r = render(template, values);
    if ("problem" in r) return { ok: false, problem: r.problem };
    texts.push(r.text);
  }

  const exampleDraw = drawValues(spec, seed + WORKED_EXAMPLE_SEED_OFFSET);
  if ("problem" in exampleDraw) return { ok: false, problem: exampleDraw.problem };
  const example: string[] = [];
  for (const template of [
    spec.workedExample.prompt,
    ...spec.workedExample.steps,
    spec.workedExample.result,
  ]) {
    const r = render(template, exampleDraw.values);
    if ("problem" in r) return { ok: false, problem: `worked example: ${r.problem}` };
    example.push(r.text);
  }

  const shown: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) shown[k] = formatPatternNumber(v);
  return {
    ok: true,
    instance: {
      seed,
      values: shown,
      stem: texts[0]!,
      answer,
      answerText: formatPatternNumber(answer),
      expression: substitute(spec.answer.expression, values)!,
      distractors,
      hints: [texts[1]!, texts[2]!, texts[3]!],
      workedExample: {
        prompt: example[0]!,
        steps: example.slice(1, -1),
        result: example[example.length - 1]!,
      },
    },
  };
}

export const PATTERN_CHECK_INSTANCES = 50;
export const PATTERN_MIN_DISTINCT = 30;

export interface PatternCheck {
  /** Plain-language problems, each once. Empty: the pattern passes. */
  readonly problems: readonly string[];
  readonly distinct: number;
  /** The instances that were made (seeds 1..50), for further checks. */
  readonly instances: readonly PatternInstance[];
}

/**
 * The code check every pattern passes before any model sees it: 50 instances (seeds 1..50) must
 * each have a finite answer in range and in the stated form, no division by zero, distractors that
 * never equal the answer or each other, and at least 30 different questions among them.
 */
export function checkPattern(
  spec: PatternSpec,
  count: number = PATTERN_CHECK_INSTANCES,
  minDistinct: number = PATTERN_MIN_DISTINCT,
): PatternCheck {
  const problems: string[] = [];
  const instances: PatternInstance[] = [];
  for (let seed = 1; seed <= count; seed += 1) {
    const out = instantiatePattern(spec, seed);
    if (out.ok) instances.push(out.instance);
    else if (!problems.includes(out.problem)) problems.push(out.problem);
    if (problems.length >= 5) break;
  }
  const distinct = new Set(instances.map((i) => i.stem)).size;
  if (problems.length === 0 && distinct < minDistinct) {
    problems.push(
      `only ${distinct} different questions in ${count} (needs at least ${minDistinct}): allow more values`,
    );
  }
  return { problems, distinct, instances };
}

/** A pattern's distractors as choice options in a seeded order, the answer among them. */
export function patternOptionOrder(instance: PatternInstance): readonly number[] {
  const rng = createRng(instance.seed * 31 + 7);
  return rng.shuffle([...Array(instance.distractors.length + 1).keys()]);
}
