import { z } from "zod";
import { callCostMicroInr, readModelPrices } from "./cost";
import { readIsoquantEnv } from "./env";
import { IsoquantProvider } from "./providers/isoquant";
import { roleReasoningAllowance, roleReasoningEffort } from "./roles";

/**
 * `pnpm ai:ping` (task E2.5, ISOQUANT settings): one harmless call per ISOQUANT model ("Reply with
 * OK"), sent exactly like a real call (the Isoquant-ZDR header, the role's reasoning effort and
 * allowance), printing the model id, latency, whether response_format json_object is accepted,
 * whether token usage is reported (and any reasoning-token count), the finish_reason, and the
 * call's cost. It sends no learner data and is
 * run only by the founder, by hand, with the keys set: it refuses in CI and without the keys, and
 * agents never run it.
 */

export interface PingRow {
  readonly role: "writer" | "checker";
  readonly model: string;
  readonly family: string;
  readonly ok: boolean;
  readonly latencyMs: number;
  /** Whether `response_format: json_object` was accepted; null when the call failed outright. */
  readonly jsonMode: boolean | null;
  /** Whether the reply carried a usage block (prompt and completion tokens). */
  readonly usageReported: boolean;
  /** Reasoning tokens the host reported separately, or null when it reported none. */
  readonly reasoningTokens: number | null;
  /** The reply's finish_reason, or null when none came back. */
  readonly finishReason: string | null;
  readonly costInr: number;
  readonly detail: string;
}

export type PingOutcome =
  | { readonly status: "refused"; readonly reason: string }
  | { readonly status: "done"; readonly rows: readonly PingRow[] };

const PING_SCHEMA = z.object({ reply: z.string() }).passthrough();
const PING_SYSTEM = 'Reply with OK. Return JSON: {"reply": "OK"}';
const PING_INPUT = "Reply with OK";

export async function runAiPing(
  env: Record<string, string | undefined>,
  clock: () => number = () => Date.now(),
): Promise<PingOutcome> {
  if (env.CI && env.CI !== "false" && env.CI !== "0") {
    return { status: "refused", reason: "ai:ping never runs in CI." };
  }
  const iso = readIsoquantEnv(env);
  if (!iso) {
    return {
      status: "refused",
      reason:
        "Set ISOQUANT_BASE_URL, ISOQUANT_API_KEY, LLM_MODEL_WRITER and LLM_MODEL_CHECKER first.",
    };
  }
  const prices = readModelPrices(env);
  const rows: PingRow[] = [];
  for (const role of ["writer", "checker"] as const) {
    const model = iso[role];
    const call = async (jsonMode: boolean) => {
      const provider = new IsoquantProvider({
        apiKey: iso.apiKey,
        baseUrl: iso.baseUrl,
        model: model.model,
        family: model.family,
        jsonMode,
        reasoningControl: iso.reasoningControl,
      });
      const purpose = role === "writer" ? "tutor" : "solve_check";
      // Sent like a real call: the role's reasoning effort, and its allowance on top of max_tokens.
      const reasoningEffort = roleReasoningEffort(purpose, env);
      const allowance =
        iso.reasoningControl !== "none" && reasoningEffort !== "none"
          ? roleReasoningAllowance(purpose, env)
          : 0;
      const started = clock();
      const res = await provider.generate({
        purpose,
        system: PING_SYSTEM,
        input: PING_INPUT,
        schema: PING_SCHEMA,
        maxOutputTokens: 20 + allowance,
        timeoutMs: 30_000,
        temperature: 0,
        reasoningEffort,
      });
      return { res, latencyMs: clock() - started };
    };
    // Try JSON mode first; a 400/422 means the endpoint does not accept it for this model.
    let attempt = await call(true);
    let jsonMode: boolean | null = true;
    if (!attempt.res.ok && (attempt.res.httpStatus === 400 || attempt.res.httpStatus === 422)) {
      jsonMode = false;
      attempt = await call(false);
    }
    const { res, latencyMs } = attempt;
    if (!res.ok && jsonMode === true && res.httpStatus === undefined) jsonMode = null;
    const cost = res.ok
      ? callCostMicroInr(
          res.usage.inTok,
          res.usage.outTok,
          prices[role],
          res.usage.cachedInTok ?? 0,
        ) / 1_000_000
      : 0;
    rows.push({
      role,
      model: model.model,
      family: model.family,
      ok: res.ok,
      latencyMs,
      jsonMode: res.ok ? jsonMode : jsonMode === false ? false : null,
      usageReported: res.ok ? res.usage.reported === true : false,
      reasoningTokens: res.ok ? (res.usage.reasoningTok ?? null) : null,
      finishReason: res.finishReason ?? null,
      costInr: Number(cost.toFixed(6)),
      detail: res.ok ? "OK" : `${res.reason}${res.httpStatus ? ` (HTTP ${res.httpStatus})` : ""}`,
    });
  }
  return { status: "done", rows };
}

/** The lines `pnpm ai:ping` prints (no key, no URL secrets). */
export function formatPingRows(rows: readonly PingRow[]): string[] {
  return rows.map(
    (r) =>
      `${r.role.padEnd(7)} ${r.model} (${r.family}): ${r.ok ? "OK" : "FAILED"} · ${r.latencyMs} ms · JSON mode ${
        r.jsonMode === null ? "unknown" : r.jsonMode ? "yes" : "no"
      } · usage ${r.usageReported ? "reported" : "not reported"} · reasoning tokens ${
        r.reasoningTokens === null ? "not reported" : r.reasoningTokens
      } · finish_reason ${r.finishReason ?? "none"} · ₹${r.costInr.toFixed(6)} · ${r.detail}`,
  );
}
