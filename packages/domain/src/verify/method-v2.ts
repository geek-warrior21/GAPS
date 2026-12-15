/**
 * Deterministic graders for Content Standard v2 / Show–Guide–Solo item kinds.
 * Pure functions, zero I/O, zero floating-point grading.
 */

export const METHOD_V2_VERIFIER_VERSION = "method-v2-1.0" as const;

export type MethodV2Outcome = "correct" | "not_yet" | "unscored";

export interface MethodV2VerifyResult {
  readonly outcome: MethodV2Outcome;
  readonly verifierVersion: typeof METHOD_V2_VERIFIER_VERSION;
  readonly feedbackTarget?: "answer" | "reason" | "both";
  readonly misconceptionId?: string | null;
  readonly evidenceGradeHint: "scored" | "E3";
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseListInput(rawAnswer: string): string[] | null {
  const trimmed = rawAnswer.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) return null;
      const out: string[] = [];
      for (const el of parsed) {
        if (typeof el !== "string") return null;
        const norm = normalizeToken(el);
        if (norm.length > 0) out.push(norm);
      }
      return out;
    } catch {
      return null;
    }
  }
  const parts = trimmed
    .split(",")
    .map(normalizeToken)
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : null;
}

/**
 * Exact unordered set match (used for sentence picking / evidence selection).
 * Case-insensitive, trims whitespace, deduplicates repeated picks, rejects missing or extra items.
 */
export function verifySetMatch(
  rawAnswer: string,
  expectedKeys: readonly string[],
): MethodV2VerifyResult {
  const expected = new Set(expectedKeys.map(normalizeToken).filter((s) => s.length > 0));
  if (expected.size === 0) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      evidenceGradeHint: "scored",
    };
  }
  const submittedList = parseListInput(rawAnswer);
  if (!submittedList || submittedList.length === 0) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      evidenceGradeHint: "scored",
    };
  }
  const submitted = new Set(submittedList);
  if (submitted.size !== expected.size) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      evidenceGradeHint: "scored",
    };
  }
  for (const key of expected) {
    if (!submitted.has(key)) {
      return {
        outcome: "not_yet",
        verifierVersion: METHOD_V2_VERIFIER_VERSION,
        evidenceGradeHint: "scored",
      };
    }
  }
  return {
    outcome: "correct",
    verifierVersion: METHOD_V2_VERIFIER_VERSION,
    evidenceGradeHint: "scored",
  };
}

/**
 * Exact ordered sequence match (used for ordering steps, demo moves, and text events).
 * Rejects wrong order, duplicates, missing items, or extra items.
 */
export function verifyOrderMatch(
  rawAnswer: string,
  expectedOrder: readonly string[],
): MethodV2VerifyResult {
  const expected = expectedOrder.map(normalizeToken).filter((s) => s.length > 0);
  if (expected.length === 0) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      evidenceGradeHint: "scored",
    };
  }
  const submitted = parseListInput(rawAnswer);
  if (!submitted || submitted.length !== expected.length) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      evidenceGradeHint: "scored",
    };
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (submitted[i] !== expected[i]) {
      return {
        outcome: "not_yet",
        verifierVersion: METHOD_V2_VERIFIER_VERSION,
        evidenceGradeHint: "scored",
      };
    }
  }
  return {
    outcome: "correct",
    verifierVersion: METHOD_V2_VERIFIER_VERSION,
    evidenceGradeHint: "scored",
  };
}

export interface AnswerReasonSubmission {
  readonly answer: string;
  readonly reason: string;
}

function parseAnswerReason(rawAnswer: string): AnswerReasonSubmission | null {
  const trimmed = rawAnswer.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.answer !== "string" || typeof obj.reason !== "string") return null;
    const answer = normalizeToken(obj.answer);
    const reason = normalizeToken(obj.reason);
    if (!answer || !reason) return null;
    return { answer, reason };
  } catch {
    return null;
  }
}

/**
 * Deterministic grader for Answer + Reason pairs.
 * Correct ONLY if both answer AND reason match.
 * Answer right + reason wrong -> `feedbackTarget: "reason"` so UI gives targeted reason feedback.
 */
export function verifyAnswerReasonPair(
  rawAnswer: string,
  answerKey: string,
  reasonKey: string,
  distractorMap?: Readonly<Record<string, string>>,
): MethodV2VerifyResult {
  const sub = parseAnswerReason(rawAnswer);
  if (!sub) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      feedbackTarget: "both",
      misconceptionId: null,
      evidenceGradeHint: "scored",
    };
  }
  const ansOk = sub.answer === normalizeToken(answerKey);
  const rsnOk = sub.reason === normalizeToken(reasonKey);
  if (ansOk && rsnOk) {
    return {
      outcome: "correct",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      misconceptionId: null,
      evidenceGradeHint: "scored",
    };
  }
  const lookupMisc = (key: string): string | null => {
    if (!distractorMap) return null;
    for (const [k, v] of Object.entries(distractorMap)) {
      if (normalizeToken(k) === key && v !== "careless") return v;
    }
    return null;
  };
  if (ansOk && !rsnOk) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      feedbackTarget: "reason",
      misconceptionId: lookupMisc(sub.reason),
      evidenceGradeHint: "scored",
    };
  }
  if (!ansOk && rsnOk) {
    return {
      outcome: "not_yet",
      verifierVersion: METHOD_V2_VERIFIER_VERSION,
      feedbackTarget: "answer",
      misconceptionId: lookupMisc(sub.answer),
      evidenceGradeHint: "scored",
    };
  }
  return {
    outcome: "not_yet",
    verifierVersion: METHOD_V2_VERIFIER_VERSION,
    feedbackTarget: "both",
    misconceptionId: lookupMisc(sub.answer) ?? lookupMisc(sub.reason),
    evidenceGradeHint: "scored",
  };
}

/**
 * Unscored self-check / if-then plan / off-app check-in grading: always returns E3 so it
 * is recorded for signals/history and NEVER feeds concept_beliefs.
 */
export function verifyUnscoredMethodResponse(rawAnswer: string): MethodV2VerifyResult {
  const trimmed = rawAnswer.trim();
  return {
    outcome: trimmed.length > 0 ? "unscored" : "not_yet",
    verifierVersion: METHOD_V2_VERIFIER_VERSION,
    misconceptionId: null,
    evidenceGradeHint: "E3",
  };
}
