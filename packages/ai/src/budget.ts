import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "./types";

export interface CallBudgetOptions {
  /** Maximum number of external model calls permitted across the entire run. */
  readonly maxCalls: number;
  /** Maximum wall-clock elapsed time (ms) allowed before blocking further calls. */
  readonly maxElapsedMs?: number;
  /** Upper bound on output tokens per call. */
  readonly maxOutputTokens?: number;
}

export interface BudgetStatus {
  readonly callsMade: number;
  readonly maxCalls: number;
  readonly inTokens: number;
  readonly outTokens: number;
  readonly totalTokens: number;
  readonly elapsedMs: number;
  readonly maxElapsedMs?: number;
  readonly maxOutputTokens?: number;
  readonly isExhausted: boolean;
}

/**
 * Shared atomic call counter and resource bound tracker.
 * Enforces call caps, elapsed time bounds, and aggregates token usage
 * across retries, fallbacks, and concurrent requests.
 */
export class CallBudgetTracker {
  private calls = 0;
  private inTok = 0;
  private outTok = 0;
  private readonly startTime: number;

  constructor(readonly options: CallBudgetOptions) {
    if (options.maxCalls < 1) {
      throw new Error(`CallBudgetTracker requires maxCalls >= 1, received ${options.maxCalls}`);
    }
    this.startTime = Date.now();
  }

  /**
   * Evaluates budget and reserves a call before network dispatch.
   * Atomic check-and-increment within Node's event loop.
   */
  acquireCall():
    { ok: true } | { ok: false; reason: "budget_exceeded" | "timeout"; message: string } {
    const elapsed = Date.now() - this.startTime;
    if (this.options.maxElapsedMs && elapsed > this.options.maxElapsedMs) {
      return {
        ok: false,
        reason: "timeout",
        message: `Elapsed time limit of ${this.options.maxElapsedMs}ms exceeded (${elapsed}ms elapsed)`,
      };
    }

    if (this.calls >= this.options.maxCalls) {
      return {
        ok: false,
        reason: "budget_exceeded",
        message: `Call budget cap reached: attempted call ${this.calls + 1} blocked (limit: ${this.options.maxCalls})`,
      };
    }

    this.calls += 1;
    return { ok: true };
  }

  recordUsage(usage?: { inTok?: number; outTok?: number }): void {
    if (usage) {
      this.inTok += usage.inTok ?? 0;
      this.outTok += usage.outTok ?? 0;
    }
  }

  getStatus(): BudgetStatus {
    const elapsedMs = Date.now() - this.startTime;
    return {
      callsMade: this.calls,
      maxCalls: this.options.maxCalls,
      inTokens: this.inTok,
      outTokens: this.outTok,
      totalTokens: this.inTok + this.outTok,
      elapsedMs,
      maxElapsedMs: this.options.maxElapsedMs,
      maxOutputTokens: this.options.maxOutputTokens,
      isExhausted: this.calls >= this.options.maxCalls,
    };
  }

  isBudgetExhausted(): boolean {
    return this.calls >= this.options.maxCalls;
  }
}

/**
 * Provider wrapper that enforces budget constraints at the request boundary
 * before any network request or model dispatch takes place.
 */
export class BudgetedProvider implements LLMProvider {
  constructor(
    private readonly inner: LLMProvider,
    readonly budget: CallBudgetTracker,
  ) {}

  get name(): LLMProvider["name"] {
    return this.inner.name;
  }

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    // 1. Enforce call budget gate before dispatch
    const gate = this.budget.acquireCall();
    if (!gate.ok) {
      return {
        ok: false,
        reason: gate.reason,
        message: gate.message,
      };
    }

    // 2. Bound output tokens if configured
    const boundedMaxTokens = this.budget.options.maxOutputTokens
      ? Math.min(req.maxOutputTokens, this.budget.options.maxOutputTokens)
      : req.maxOutputTokens;

    const boundedReq =
      boundedMaxTokens !== req.maxOutputTokens
        ? { ...req, maxOutputTokens: boundedMaxTokens }
        : req;

    // 3. Dispatch to inner provider
    const result = await this.inner.generate(boundedReq);

    // 4. Record token usage
    if (result.ok && result.usage) {
      this.budget.recordUsage(result.usage);
    }

    return result;
  }

  async moderate(text: string): Promise<ModerationResult> {
    return this.inner.moderate(text);
  }
}
