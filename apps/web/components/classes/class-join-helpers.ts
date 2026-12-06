import classJoinMessages from "@/messages/groups/classJoin.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { classJoin: classJoinMessages };

// Kept here rather than imported from @gaps/contracts so student pages do not load every schema
// for two constants; class-join-helpers.test.ts pins them to the contract.
export const CLASS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CLASS_CODE_LENGTH = 6;

export const CLASS_JOIN_COPY = messages.classJoin;

const PENDING_KEY = "gaps.pendingClassCode";
const ALPHABET = new Set(CLASS_CODE_ALPHABET.split(""));

/** Uppercases what the learner typed and keeps only class-code characters, up to 6. */
export function normalizeClassCodeInput(raw: string): string {
  return Array.from(raw.toUpperCase())
    .filter((ch) => ALPHABET.has(ch))
    .slice(0, CLASS_CODE_LENGTH)
    .join("");
}

export function isCompleteClassCode(code: string): boolean {
  return normalizeClassCodeInput(code) === code && code.length === CLASS_CODE_LENGTH;
}

/** Learner-facing copy for a class-join error code, in the calm student voice (see copy:check). */
const ERROR_COPY: Readonly<Record<string, string>> = {
  CLASS_NOT_FOUND: CLASS_JOIN_COPY.errors.classNotFound,
  CLASS_FULL: CLASS_JOIN_COPY.errors.classFull,
  ALREADY_IN_CLASS: CLASS_JOIN_COPY.errors.alreadyInClass,
  RATE_LIMITED: CLASS_JOIN_COPY.errors.rateLimited,
  NOT_SELF_SIGNUP: CLASS_JOIN_COPY.errors.notSelfSignup,
};

export function classJoinErrorCopy(code: string | null | undefined): string {
  return (code && ERROR_COPY[code]) || CLASS_JOIN_COPY.errors.generic;
}

export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

/**
 * A class code carried across sign-up or log-in (including the Google round trip) in this tab
 * only. It is only ever used to show the confirm card again: joining always needs the tap.
 */
export function savePendingClassCode(code: string): void {
  const normalized = normalizeClassCodeInput(code);
  if (!isCompleteClassCode(normalized)) return;
  try {
    window.sessionStorage.setItem(PENDING_KEY, normalized);
  } catch {
    // Storage can be unavailable (private mode); the learner can type the code again.
  }
}

export function peekPendingClassCode(): string | null {
  try {
    const value = window.sessionStorage.getItem(PENDING_KEY);
    return value && isCompleteClassCode(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingClassCode(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function takePendingClassCode(): string | null {
  try {
    const value = window.sessionStorage.getItem(PENDING_KEY);
    window.sessionStorage.removeItem(PENDING_KEY);
    return value && isCompleteClassCode(value) ? value : null;
  } catch {
    return null;
  }
}

export function joinPathFor(code: string): string {
  return `/join/${encodeURIComponent(code)}`;
}
