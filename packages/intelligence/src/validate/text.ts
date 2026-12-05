import type { Screen } from "@gaps/contracts/intel";
import type { ValidationError } from "../types";

export const WORD_LIMITS = {
  intent: 40,
  studentGoal: 15,
  "text.frame": 30,
  "celebrate.moment": 20,
  "nudge.toast": 20,
  "summary.card": 20,
} as const;

const URL_RE = /\bhttps?:\/\/|\bwww\.|[a-z0-9-]+\.(com|org|in|net|edu|io)\b/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s()-]{7,}\d)/;
const PERSONAL_QUESTION_RE =
  /\b(your (family|parents|mother|father|sister|brother|home|house|address|feelings|body|location|identity|school|real name|age)|where do you live|how old are you|who do you live with)\b/i;
const AI_SELF_REF_RE =
  /\b(i am an? ai|as an? ai|artificial intelligence|language model|chatgpt|openai|groq|llm)\b/i;
/** I12: plans carry no markup, styles or code (HTML tags, code fences, inline styles, script URLs, templates). */
const MARKUP_OR_CODE_RE = /<\/?[a-z!][^>]*>|```|\bstyle\s*=|\bjavascript:|\{\{|\}\}/i;
const BANNED_COPY_RE = /\b(wrong|failed|incorrect|hurry|quick|quickly|fast|easy|easily)\b/i;
export const TRAIT_LEXICON_RE =
  /\b(visual learner|auditory learner|kinesthetic learner|reading learner|weak|slow|smart|lazy|anxious|gifted|stupid|dumb|hopeless|talentless|bad at)\b/i;

const DIGIT_RE = /\d/;
const FRACTION_NOTATION_RE = /\d+\s*\/\s*\d+/;
const MATH_SIGN_RE = /[+−×÷=]|\d+\s*-\s*\d+/;

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export interface ValidateFrameTextOptions {
  readonly path: string;
  readonly maxWords: number;
  readonly checkMath?: boolean;
  readonly forbiddenAnswerKeys?: readonly string[];
  readonly moderateText?: (text: string) => boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function answerKeyAppearsInText(text: string, key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  // Require word boundaries around purely alphanumeric keys so '1' does not match inside '10' or 'a' inside 'area'
  const escaped = escapeRegExp(trimmed);
  const re = /^[A-Za-z0-9]+$/.test(trimmed)
    ? new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i")
    : new RegExp(escaped, "i");
  return re.test(text);
}

/**
 * Pure text guard implementing V10-V14 (§A11) for plan-written text fields & props.
 */
export function validateFrameText(text: string, opts: ValidateFrameTextOptions): ValidationError[] {
  const errors: ValidationError[] = [];

  if (countWords(text) > opts.maxWords) {
    errors.push({
      code: "V10",
      path: opts.path,
      message: `Text exceeds maximum of ${opts.maxWords} words`,
    });
  }

  if (opts.checkMath !== false) {
    // No digits at all (finding F1): a plan is written before its items are drawn, so any numeral
    // could be the key of the item it sits next to. Number words are caught on screen by the
    // on-screen answer guard.
    if (DIGIT_RE.test(text) || FRACTION_NOTATION_RE.test(text) || MATH_SIGN_RE.test(text)) {
      errors.push({
        code: "V11",
        path: opts.path,
        message: "Plan-written text violates numeral or math-notation limits",
      });
    }

    if (opts.forbiddenAnswerKeys && opts.forbiddenAnswerKeys.length > 0) {
      for (const k of opts.forbiddenAnswerKeys) {
        if (answerKeyAppearsInText(text, k)) {
          errors.push({
            code: "V12",
            path: opts.path,
            message: "Plan-written text leaks an answer or item key",
          });
          break;
        }
      }
    }
  }

  if (
    URL_RE.test(text) ||
    MARKUP_OR_CODE_RE.test(text) ||
    EMAIL_RE.test(text) ||
    PHONE_RE.test(text) ||
    PERSONAL_QUESTION_RE.test(text) ||
    AI_SELF_REF_RE.test(text) ||
    BANNED_COPY_RE.test(text) ||
    (opts.moderateText !== undefined && !opts.moderateText(text))
  ) {
    errors.push({
      code: "V13",
      path: opts.path,
      message:
        "Plan-written text fails safety, PII, markup/code, AI-reference, or student-copy rules",
    });
  }

  if (TRAIT_LEXICON_RE.test(text)) {
    errors.push({
      code: "V14",
      path: opts.path,
      message: "Plan text must not contain learner trait labels",
    });
  }

  return errors;
}

export function validateScreenTextProps(
  screen: Screen,
  basePath: string,
  opts: {
    readonly forbiddenAnswerKeys?: readonly string[];
    readonly moderateText?: (text: string) => boolean;
  },
): ValidationError[] {
  const errors: ValidationError[] = [];
  screen.components.forEach((dir, idx) => {
    const p = dir.props;
    if (!p || typeof p !== "object") return;
    if (dir.c === "text.frame" && typeof p.text === "string") {
      errors.push(
        ...validateFrameText(p.text, {
          path: `${basePath}.components[${idx}].props.text`,
          maxWords: WORD_LIMITS["text.frame"],
          forbiddenAnswerKeys: opts.forbiddenAnswerKeys,
          moderateText: opts.moderateText,
        }),
      );
    } else if (
      (dir.c === "celebrate.moment" || dir.c === "nudge.toast" || dir.c === "summary.card") &&
      typeof p.line === "string"
    ) {
      errors.push(
        ...validateFrameText(p.line, {
          path: `${basePath}.components[${idx}].props.line`,
          maxWords: WORD_LIMITS[dir.c],
          forbiddenAnswerKeys: opts.forbiddenAnswerKeys,
          moderateText: opts.moderateText,
        }),
      );
    }
  });
  return errors;
}
