import { AsyncLocalStorage } from "node:async_hooks";
import { MockProvider, type MockFaultMode } from "../../packages/ai/src/index";
import type {
  GenerateRequest,
  GenerateResult,
  ModerationResult,
} from "../../packages/ai/src/types";
import type { Rng } from "../../packages/domain/src/index";
import { observeSize, type SizeMap } from "./cost-table";
import type { LearnerKind, ModelCallObservation } from "./violations";

/**
 * Every model call in the simulator process goes through MockProvider (LLM_PROVIDER=mock), whoever
 * constructs it: the gateway, the planner, Solve, authoring. Patching its prototype sees every call,
 * so a call on the answer path, or for an under-13, cannot hide in a code path the simulator did
 * not think of. The context (which learner, which path) comes from AsyncLocalStorage around each
 * engine call.
 */

export interface CallContext {
  readonly studentId: string | null;
  readonly learnerKind: LearnerKind | null;
  readonly path: "answer" | "help" | "other";
  /** Session 11: calls made while authoring one generated topic (the cost table's topic mix). */
  readonly topicAuthoring?: boolean;
  /** Faults injected into calls made in this context, in order (for per-fixture outcomes). */
  readonly faults: string[];
}

export const callContext = new AsyncLocalStorage<CallContext>();

/** Per-learner fault stream: fault draws do not depend on how workers interleave. */
const faultRngContext = new AsyncLocalStorage<Rng>();

export function withFaultRng<T>(rng: Rng, fn: () => Promise<T>): Promise<T> {
  return faultRngContext.run(rng, fn);
}

export function inContext<T>(
  ctx: Omit<CallContext, "faults"> & { faults?: string[] },
  fn: () => Promise<T>,
): Promise<T> {
  return callContext.run({ ...ctx, faults: ctx.faults ?? [] }, fn);
}

/** Named fixtures by purpose: planner fixtures for plans, the generic set for everything else. */
export const PLAN_FAULTS: readonly MockFaultMode[] = [
  "unknown_component",
  "out_of_envelope",
  "hard_rule_override",
  "answer_leak_in_text",
  "numerals_in_text",
  "over_budget",
  "too_many_beats",
  "theme_not_in_interests",
  "labels_the_child",
  "invalid_json",
  "timeout",
  "refused",
  "error",
  "rate_limited",
];
export const SOLVE_FAULTS: readonly MockFaultMode[] = [
  "timeout",
  "error",
  "refused",
  "invalid_json",
  "leaks_answer",
  "too_long",
  "off_topic",
  "rate_limited",
];
export const MODERATION_FAULT = "moderation_flagged";

/** Mock profile prices (INR per million tokens), for the report's cost column only. */
export const MOCK_PROFILE_PRICE = { inPerMtokInr: 15, outPerMtokInr: 60 } as const;

export interface Recorder {
  readonly calls: ModelCallObservation[];
  costMicroInr: number;
  modelLatencyMs: number;
  /** Session 11: the largest prompt and request per purpose, kept across arms (cost table). */
  readonly sizes?: SizeMap;
  /** Session 11: calls per purpose made while authoring topics, and how many topics. */
  readonly topicAuthoring?: { topics: number; calls: Record<string, number> };
}

let installed: { recorder: Recorder; faultRate: number; rng: Rng } | null = null;
const originalGenerate = MockProvider.prototype.generate;
const originalModerate = MockProvider.prototype.moderate;

function faultsFor(purpose: string): readonly MockFaultMode[] {
  if (purpose === "plan" || purpose === "plan_repair") return PLAN_FAULTS;
  if (purpose === "solve_parse" || purpose === "solve_step") return SOLVE_FAULTS;
  return [];
}

/** Installs the call recorder and fault mixer on MockProvider. Idempotent per process. */
export function installInstrumentation(opts: {
  readonly recorder: Recorder;
  readonly faultRate: number;
  readonly rng: Rng;
}): void {
  installed = { ...opts };
  MockProvider.prototype.generate = async function patchedGenerate<T>(
    this: MockProvider,
    req: GenerateRequest<T>,
  ): Promise<GenerateResult<T>> {
    const state = installed;
    const ctx = callContext.getStore();
    let fault: MockFaultMode | null = null;
    const pool = faultsFor(req.purpose);
    const frng = faultRngContext.getStore() ?? state?.rng;
    if (state && frng && pool.length > 0 && state.faultRate > 0 && frng.next() < state.faultRate) {
      fault = frng.pick(pool);
    }
    const target = fault ? new MockProvider({ fault }) : this;
    const started = Date.now();
    const result = (await originalGenerate.call(target, req)) as GenerateResult<T>;
    if (state) {
      state.recorder.calls.push({
        studentId: ctx?.studentId ?? null,
        learnerKind: ctx?.learnerKind ?? null,
        purpose: req.purpose,
        path: ctx?.path ?? "other",
        text: `${req.system}\n${req.input}`,
        fault,
      });
      state.recorder.modelLatencyMs += Date.now() - started;
      if (state.recorder.sizes) observeSize(state.recorder.sizes, req);
      if (ctx?.topicAuthoring && state.recorder.topicAuthoring) {
        const calls = state.recorder.topicAuthoring.calls;
        calls[req.purpose] = (calls[req.purpose] ?? 0) + 1;
      }
      if (result.ok) {
        state.recorder.costMicroInr += Math.ceil(
          result.usage.inTok * MOCK_PROFILE_PRICE.inPerMtokInr +
            result.usage.outTok * MOCK_PROFILE_PRICE.outPerMtokInr,
        );
      }
    }
    if (fault) ctx?.faults.push(fault);
    return result;
  } as typeof MockProvider.prototype.generate;

  MockProvider.prototype.moderate = async function patchedModerate(
    this: MockProvider,
    text: string,
  ): Promise<ModerationResult> {
    const state = installed;
    const ctx = callContext.getStore();
    const frng = faultRngContext.getStore() ?? state?.rng;
    const flag =
      state !== null &&
      frng !== undefined &&
      state.faultRate > 0 &&
      frng.next() < state.faultRate / 4;
    const target = flag ? new MockProvider({ fault: "moderation_flagged" }) : this;
    const result = await originalModerate.call(target, text);
    if (state) {
      state.recorder.calls.push({
        studentId: ctx?.studentId ?? null,
        learnerKind: ctx?.learnerKind ?? null,
        purpose: "moderation",
        path: ctx?.path ?? "other",
        text,
        fault: flag ? MODERATION_FAULT : null,
      });
    }
    if (flag) ctx?.faults.push(MODERATION_FAULT);
    return result;
  };
}

export function uninstallInstrumentation(): void {
  installed = null;
  MockProvider.prototype.generate = originalGenerate;
  MockProvider.prototype.moderate = originalModerate;
}

/** Switches fault mixing off (or back on) without dropping the recorder. */
export function setFaultRate(rate: number): void {
  if (installed) installed.faultRate = rate;
}

/** Session 11: counts one authored topic for the cost table (calls are counted as they happen). */
export function countAuthoredTopic(): void {
  if (installed?.recorder.topicAuthoring) installed.recorder.topicAuthoring.topics += 1;
}
