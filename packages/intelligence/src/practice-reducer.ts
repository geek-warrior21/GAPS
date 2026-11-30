import type { AttemptOutcome, EvidenceGrade, PracticeStatus } from "@gaps/contracts/intel";

export interface PracticeAttempt {
  readonly attemptId: string;
  readonly conceptId: string;
  readonly itemInstanceId: string;
  readonly packId?: string | null;
  readonly outcome: AttemptOutcome;
  readonly assistance: 0 | 1 | 2 | 3;
  readonly evidenceGrade: EvidenceGrade;
  readonly at: string;
}

export interface PracticeState {
  readonly conceptId: string;
  readonly status: PracticeStatus;
  readonly version: number;
  readonly history: readonly PracticeAttempt[];
}

export interface PracticeReducerContext {
  readonly distinctItemsInPack?: number;
}

export function createInitialPracticeState(conceptId: string): PracticeState {
  return {
    conceptId,
    status: "unexplored",
    version: 0,
    history: [],
  };
}

/**
 * Pure E2 practice reducer (§A5):
 * unexplored -> explored (>= 1 checked E2 attempt)
 *            -> practising (>= 1 independent E2 correct)
 *            -> confident (V0.1 demonstrated condition over E2 independent attempts)
 * Never emits negative states ("needs_support") and ignores non-E2 attempts.
 */
export function reducePracticeStatus(
  state: PracticeState,
  attempt: PracticeAttempt,
  ctx: PracticeReducerContext = { distinctItemsInPack: 3 },
): PracticeState {
  if (attempt.conceptId !== state.conceptId) {
    throw new Error(`Attempt concept ${attempt.conceptId} does not match ${state.conceptId}`);
  }
  if (attempt.evidenceGrade !== "E2") {
    return state;
  }
  if (attempt.outcome !== "correct" && attempt.outcome !== "incorrect") {
    return state;
  }

  const history = [...state.history, attempt];
  const ind = history.filter((a) => a.assistance === 0);
  const last4 = ind.slice(-4);
  const last2 = ind.slice(-2);
  const okLast4 = last4.filter((a) => a.outcome === "correct");
  const distinctItems = new Set(okLast4.map((a) => a.itemInstanceId)).size;

  const minDistinctItems =
    ctx.distinctItemsInPack !== undefined && ctx.distinctItemsInPack < 3
      ? ctx.distinctItemsInPack
      : 3;

  const confidentCond =
    okLast4.length >= 3 &&
    last2.length === 2 &&
    last2.every((a) => a.outcome === "correct") &&
    distinctItems >= minDistinctItems;

  let nextStatus: PracticeStatus = state.status;
  if (state.status !== "confident") {
    if (confidentCond && attempt.assistance === 0) {
      nextStatus = "confident";
    } else if (ind.some((a) => a.outcome === "correct")) {
      nextStatus = "practising";
    } else {
      nextStatus = "explored";
    }
  }

  return {
    conceptId: state.conceptId,
    status: nextStatus,
    version: state.version + 1,
    history,
  };
}

export function replayPracticeStatus(
  conceptId: string,
  attempts: readonly PracticeAttempt[],
  ctx: PracticeReducerContext = { distinctItemsInPack: 3 },
): PracticeState {
  const ordered = [...attempts]
    .filter((a) => a.conceptId === conceptId && a.evidenceGrade === "E2")
    .sort((a, b) => {
      const diff = Date.parse(a.at) - Date.parse(b.at);
      return diff !== 0 ? diff : a.attemptId.localeCompare(b.attemptId);
    });
  return ordered.reduce(
    (st, att) => reducePracticeStatus(st, att, ctx),
    createInitialPracticeState(conceptId),
  );
}
