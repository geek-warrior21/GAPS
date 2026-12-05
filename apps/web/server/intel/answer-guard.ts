import {
  eq as rationalEq,
  normalizeClozeToken,
  parseAnswer,
  rational,
  type Rational,
} from "@gaps/domain";
import type { ItemViewDto } from "@gaps/contracts";

/**
 * On-screen answer guard (I8 finding F1, I9). A plan is written before its items are drawn, so
 * the validator cannot know the key of the item a plan-written line will sit next to. Before a
 * screen is sent, every plan-written text is checked against the item on that screen and its
 * misconception answers:
 * - numeric answers: any numeral or number word in the text equal to the answer (exact Rational);
 * - keyed answers: the key's text (choice labels, order or match items, cloze accepted answers),
 *   normalised as keyed-1.0 normalises.
 * Deterministic and model-free (I10 holds). Server-only: a guard never reaches the client.
 */
export interface AnswerGuard {
  readonly numbers: readonly Rational[];
  readonly phrases: readonly string[];
}

type ChoiceLike = { readonly id: string; readonly label: unknown };

function richTextToString(label: unknown): string {
  if (typeof label === "string") return label;
  if (!Array.isArray(label)) return "";
  return label
    .map((raw) => {
      const seg = (raw ?? {}) as Record<string, unknown>;
      if (seg.t === "frac") return `${String(seg.n)}/${String(seg.d)}`;
      if (seg.t === "mixed") return `${String(seg.w)} ${String(seg.n)}/${String(seg.d)}`;
      if (seg.t === "blank") return "";
      return String(seg.v ?? "");
    })
    .join("")
    .trim();
}

function asRational(v: unknown): Rational | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return rational(v);
  if (typeof v === "number") return Number.isInteger(v) ? rational(BigInt(v)) : null;
  if (typeof v === "object" && "n" in v && "d" in v) {
    const o = v as { n: unknown; d: unknown };
    try {
      return rational(BigInt(String(o.n)), BigInt(String(o.d)));
    } catch {
      return null;
    }
  }
  if (typeof v === "string") return parseNumeral(v);
  return null;
}

/** A string that is wholly one number (integer, fraction, mixed or decimal), else null. */
function parseNumeral(raw: string): Rational | null {
  const s = raw.trim().replace(/(\d),(?=\d{3}\b)/g, "$1");
  if (!/^-?\d/.test(s)) return null;
  const parsed = parseAnswer(s);
  if (!parsed) return null;
  const v = parsed.value;
  return typeof v === "object" && v !== null && "n" in v ? (v as Rational) : null;
}

class GuardBuilder {
  readonly numbers: Rational[] = [];
  readonly phrases: string[] = [];

  addText(text: string): void {
    const n = parseNumeral(text);
    if (n) {
      this.numbers.push(n);
      return;
    }
    const norm = normalizeClozeToken(text);
    if (norm) this.phrases.push(norm);
  }

  addValue(v: unknown): void {
    const n = asRational(v);
    if (n) this.numbers.push(n);
    else if (typeof v === "string") this.addText(v);
  }
}

function labelsFor(ids: readonly unknown[], choices: readonly ChoiceLike[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const c = choices.find((x) => x.id === id);
    if (c) out.push(richTextToString(c.label));
  }
  return out;
}

/** Builds the guard from a stored item_instances row (answer + misconception answers). */
export function buildAnswerGuard(
  answer: unknown,
  misconceptionAnswers: unknown,
  input?: ItemViewDto["input"],
): AnswerGuard {
  const g = new GuardBuilder();
  const spec = (answer && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  const specOptions = Array.isArray(spec.options) ? (spec.options as ChoiceLike[]) : [];
  const choices: ChoiceLike[] = [...specOptions, ...((input?.choices ?? []) as ChoiceLike[])];
  const left = (input?.leftItems ?? []) as ChoiceLike[];
  const right = (input?.rightOptions ?? []) as ChoiceLike[];

  switch (spec.kind) {
    case "rational":
    case "decimal":
    case "integer":
    case "quantity":
      g.addValue(spec.value);
      break;
    case "comparison":
      if (typeof spec.value === "string") g.phrases.push(spec.value);
      break;
    case "order":
      if (Array.isArray(spec.value)) for (const v of spec.value) g.addValue(v);
      if (Array.isArray(spec.key)) for (const t of labelsFor(spec.key, choices)) g.addText(t);
      break;
    case "match":
      if (spec.key && typeof spec.key === "object") {
        for (const [l, r] of Object.entries(spec.key as Record<string, unknown>)) {
          for (const t of labelsFor([l], left)) g.addText(t);
          for (const t of labelsFor([r], right)) g.addText(t);
        }
      }
      break;
    case "cloze":
      if (Array.isArray(spec.blanks)) {
        for (const blank of spec.blanks) {
          if (Array.isArray(blank)) for (const a of blank) if (typeof a === "string") g.addText(a);
        }
      }
      break;
    default: {
      // choice (curated: value = option id; keyed: key = option id) and multi_select.
      const keyIds = Array.isArray(spec.key)
        ? spec.key
        : [spec.key ?? spec.value].filter((x) => typeof x === "string");
      for (const t of labelsFor(keyIds, choices)) g.addText(t);
    }
  }

  // Misconception answers: keyed distractor options, and the misconception map (curated:
  // misconception id -> value; pack items: option id -> misconception id).
  const distractors = spec.distractorMap;
  if (distractors && typeof distractors === "object") {
    for (const t of labelsFor(Object.keys(distractors), choices)) g.addText(t);
  }
  if (misconceptionAnswers && typeof misconceptionAnswers === "object") {
    for (const [k, v] of Object.entries(misconceptionAnswers as Record<string, unknown>)) {
      const keyLabel = labelsFor([k], choices);
      if (keyLabel.length > 0) {
        for (const t of keyLabel) g.addText(t);
        continue;
      }
      if (typeof v === "string" && labelsFor([v], choices).length > 0) {
        for (const t of labelsFor([v], choices)) g.addText(t);
        continue;
      }
      const n = asRational(v);
      if (n) g.numbers.push(n);
      else if (v === "<" || v === ">" || v === "=") g.phrases.push(v);
    }
  }
  return { numbers: g.numbers, phrases: [...new Set(g.phrases)] };
}

// ---------------------------------------------------------------------------------------------
// Numbers in text: numerals and English number words.

const NUMERAL_IN_TEXT_RE =
  /-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+\s+\d+\s*\/\s*\d+|-?\d+\s*\/\s*\d+|-?\d+(?:\.\d+)?/g;

const SMALL: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const TENS: Readonly<Record<string, number>> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const SCALES: Readonly<Record<string, number>> = { hundred: 100, thousand: 1000, million: 1e6 };
const ORDINAL_DENOMS: Readonly<Record<string, number>> = {
  half: 2,
  halves: 2,
  third: 3,
  quarter: 4,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  hundredth: 100,
  thousandth: 1000,
};

function denomOf(word: string): number | null {
  if (word in ORDINAL_DENOMS) return ORDINAL_DENOMS[word]!;
  if (word.endsWith("s") && word.slice(0, -1) in ORDINAL_DENOMS) {
    return ORDINAL_DENOMS[word.slice(0, -1)]!;
  }
  return null;
}

/** Reads a cardinal starting at i; returns the value and the index after it, or null. */
function readCardinal(words: readonly string[], i: number): { value: number; next: number } | null {
  let total = 0;
  let current = 0;
  let j = i;
  let any = false;
  while (j < words.length) {
    const w = words[j]!;
    if (w in SMALL) current += SMALL[w]!;
    else if (w in TENS) current += TENS[w]!;
    else if (w in SCALES && any) {
      const s = SCALES[w]!;
      if (s === 100) current *= 100;
      else {
        total += current * s;
        current = 0;
      }
    } else if (w === "and" && any && j + 1 < words.length) {
      // "one hundred and five"; "two and a half" is read by the caller.
      const nxt = words[j + 1]!;
      if (!(nxt in SMALL) && !(nxt in TENS)) break;
      j += 1;
      continue;
    } else break;
    any = true;
    j += 1;
  }
  return any ? { value: total + current, next: j } : null;
}

/** Every number written in words: cardinals, "a third", "three quarters", "two and a half". */
export function numberWordsIn(text: string): Rational[] {
  const words = text
    .toLowerCase()
    .replace(/-/g, " ")
    .split(/[^a-z]+/)
    .filter(Boolean);
  const out: Rational[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i]!;
    if ((w === "a" || w === "an") && i + 1 < words.length && denomOf(words[i + 1]!)) {
      out.push(rational(1n, BigInt(denomOf(words[i + 1]!)!)));
      i += 2;
      continue;
    }
    if (w === "half") {
      out.push(rational(1n, 2n));
      i += 1;
      continue;
    }
    const card = readCardinal(words, i);
    if (!card) {
      i += 1;
      continue;
    }
    const whole = BigInt(card.value);
    const j = card.next;
    const d = j < words.length ? denomOf(words[j]!) : null;
    if (d) {
      out.push(rational(whole, BigInt(d)));
      out.push(rational(whole)); // "three quarters" also says "three"
      i = j + 1;
      continue;
    }
    // "two and a half"
    if (words[j] === "and" && (words[j + 1] === "a" || words[j + 1] === "an")) {
      const d2 = words[j + 2] ? denomOf(words[j + 2]!) : null;
      if (d2) {
        out.push(rational(whole * BigInt(d2) + 1n, BigInt(d2)));
        out.push(rational(whole));
        i = j + 3;
        continue;
      }
    }
    out.push(rational(whole));
    i = j;
  }
  return out;
}

export function numbersIn(text: string): Rational[] {
  const out: Rational[] = [];
  for (const m of text.match(NUMERAL_IN_TEXT_RE) ?? []) {
    const n = parseNumeral(m.replace(/\s*\/\s*/g, "/"));
    if (n) out.push(n);
  }
  return [...out, ...numberWordsIn(text)];
}

function phraseIn(normText: string, phrase: string): boolean {
  if (!/[\p{L}\p{N}]/u.test(phrase)) return normText.includes(phrase);
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(normText);
}

/** True when the text states the item's answer, a key text or a misconception answer. */
export function textRevealsAnswer(text: string, guard: AnswerGuard): boolean {
  if (!text.trim()) return false;
  if (guard.numbers.length > 0) {
    for (const n of numbersIn(text)) {
      if (guard.numbers.some((a) => rationalEq(a, n))) return true;
    }
  }
  if (guard.phrases.length > 0) {
    const normText = text.normalize("NFC").toLowerCase().replace(/\s+/g, " ");
    if (guard.phrases.some((p) => phraseIn(normText, p))) return true;
  }
  return false;
}
