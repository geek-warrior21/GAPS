import type { GenerateResult } from "./types";

/**
 * Session 11: what the gateway does after a failed call, by ISOQUANT's documented error classes.
 * Pure (the gateway sleeps and counts).
 *
 * - 400, 401, 403, 404, 405, 413, 415 (and a ZDR refusal): no retry; log and fall back.
 * - 402 (insufficient credit): treated like the budget cap: no retry, model calls pause, staff alert.
 * - 429 (capacity): wait Retry-After, only within the bounded total wait; otherwise give up.
 * - 502, 503, 504 (temporary): bounded retry with backoff.
 * Anything else (timeouts, invalid output, refusals without a status) is not retried here.
 */

export interface RetrySettings {
  /** Total attempts, the first included (LLM_RETRY_MAX_ATTEMPTS, default 3). */
  readonly maxAttempts: number;
  /** The most the gateway waits across all retries of one call (LLM_RETRY_MAX_WAIT_MS, 10 s). */
  readonly maxWaitMs: number;
  /** First 5xx backoff; doubled per retry (500 ms, 1 s, …). */
  readonly backoffBaseMs: number;
  /** Wait for a 429 that sends no Retry-After. */
  readonly defaultRetryAfterMs: number;
}

function readInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const t = raw?.trim();
  if (!t || !/^\d+$/.test(t)) return fallback;
  const v = Number.parseInt(t, 10);
  return Math.min(max, Math.max(min, v));
}

export function readRetrySettings(
  env: Record<string, string | undefined> = process.env,
): RetrySettings {
  return {
    maxAttempts: readInt(env.LLM_RETRY_MAX_ATTEMPTS, 3, 1, 5),
    maxWaitMs: readInt(env.LLM_RETRY_MAX_WAIT_MS, 10_000, 0, 60_000),
    backoffBaseMs: 500,
    defaultRetryAfterMs: 1000,
  };
}

/** HTTP statuses that end a call at once (ISOQUANT: invalid request, key, access, path, body). */
export const NO_RETRY_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404, 405, 413, 415]);
export const TEMPORARY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);
export const INSUFFICIENT_CREDIT_STATUS = 402;

export type RetryStep =
  | { readonly action: "retry"; readonly delayMs: number }
  | {
      readonly action: "stop";
      /** Recorded in llm_calls.retry_decision. */
      readonly decision: "none" | "no_retry" | "credit" | "gave_up";
    };

/**
 * The next step after attempt `attempt` (1-based) returned `result`, having already waited
 * `waitedMs` for this call.
 */
export function nextRetryStep(
  result: GenerateResult<unknown>,
  attempt: number,
  waitedMs: number,
  settings: RetrySettings,
): RetryStep {
  if (result.ok) return { action: "stop", decision: "none" };
  const status = result.httpStatus;
  if (status === undefined) return { action: "stop", decision: "none" };
  if (status === INSUFFICIENT_CREDIT_STATUS) return { action: "stop", decision: "credit" };
  const temporary = TEMPORARY_STATUSES.has(status);
  if (status !== 429 && !temporary) return { action: "stop", decision: "no_retry" };
  if (result.providerErrorCode === "zdr_not_honoured")
    return { action: "stop", decision: "no_retry" };
  if (attempt >= settings.maxAttempts) return { action: "stop", decision: "gave_up" };
  const delayMs =
    status === 429
      ? (result.retryAfterMs ?? settings.defaultRetryAfterMs)
      : settings.backoffBaseMs * 2 ** (attempt - 1);
  // A wait that does not fit the bound is not started: the call gives up now.
  if (waitedMs + delayMs > settings.maxWaitMs) return { action: "stop", decision: "gave_up" };
  return { action: "retry", delayMs };
}
