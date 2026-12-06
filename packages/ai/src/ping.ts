import { z } from "zod";
import { callCostMicroInr, readModelPrices } from "./cost";
import { readIsoquantEnv } from "./env";
import { IsoquantProvider, isoquantHeaders } from "./providers/isoquant";
import { roleReasoningAllowance, roleReasoningEffort } from "./roles";

/**
 * `pnpm ai:ping` (task E2.5, ISOQUANT settings): one harmless call per ISOQUANT model ("Reply with
 * OK"), sent exactly like a real call (the Isoquant-ZDR header, the role's reasoning effort and
 * allowance), printing the model id, latency, whether response_format json_object is accepted,
 * whether token usage is reported (and any reasoning-token count), the finish_reason, and the
 * call's cost. Session 11: it first lists the models the key can use (GET /v1/models) and reports
 * whether both configured ids are there, and each row carries the x-request-id and the cached
 * input tokens. It sends no learner data and is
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
  /** Input tokens served from the prompt-prefix cache, or null when the host reported none. */
  readonly cachedInputTokens: number | null;
  /** The reply's x-request-id (quote it to ISOQUANT support), or null. */
  readonly requestId: string | null;
  /** Whether GET /v1/models listed this model id for the key; null when the listing failed. */
  readonly listed: boolean | null;
  readonly costInr: number;
  readonly detail: string;
}

/** Session 11: the result of GET /v1/models. */
export interface ModelListing {
  readonly ok: boolean;
  readonly httpStatus: number | null;
  readonly requestId: string | null;
  /** How many model ids the key can use (0 when the listing failed). */
  readonly count: number;
}

export type PingOutcome =
  | { readonly status: "refused"; readonly reason: string }
  | {
      readonly status: "done";
      readonly listing: ModelListing;
      readonly rows: readonly PingRow[];
    };

const ModelListSchema = z.object({ data: z.array(z.object({ id: z.string() }).passthrough()) });

/** GET /v1/models with the ZDR header; never throws, never echoes the body. */
async function listModels(
  baseUrl: string,
  apiKey: string,
): Promise<{ listing: ModelListing; ids: ReadonlySet<string> | null }> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
      method: "GET",
      headers: isoquantHeaders(apiKey),
      signal: AbortSignal.timeout(15_000),
    });
    const requestId = res.headers.get("x-request-id");
    const parsed = res.ok ? ModelListSchema.safeParse(await res.json().catch(() => null)) : null;
    if (!parsed?.success) {
      return {
        listing: { ok: false, httpStatus: res.status, requestId, count: 0 },
        ids: null,
      };
    }
    const ids = new Set(parsed.data.data.map((m) => m.id));
    return { listing: { ok: true, httpStatus: res.status, requestId, count: ids.size }, ids };
  } catch {
    return { listing: { ok: false, httpStatus: null, requestId: null, count: 0 }, ids: null };
  }
}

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
  const { listing, ids } = await listModels(iso.baseUrl, iso.apiKey);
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
      cachedInputTokens: res.ok ? (res.usage.cachedInTok ?? null) : null,
      requestId: res.requestId ?? null,
      listed: ids ? ids.has(model.model) : null,
      costInr: Number(cost.toFixed(6)),
      detail: res.ok ? "OK" : `${res.reason}${res.httpStatus ? ` (HTTP ${res.httpStatus})` : ""}`,
    });
  }
  return { status: "done", listing, rows };
}

/** The line for GET /v1/models (no key, no body). */
export function formatModelListing(listing: ModelListing, rows: readonly PingRow[]): string {
  if (!listing.ok) {
    return `models  GET /v1/models FAILED${listing.httpStatus ? ` (HTTP ${listing.httpStatus})` : ""} · request ${listing.requestId ?? "none"}`;
  }
  const missing = rows.filter((r) => r.listed === false).map((r) => r.model);
  return `models  GET /v1/models: ${listing.count} available · ${
    missing.length === 0 ? "both configured models listed" : `NOT listed: ${missing.join(", ")}`
  } · request ${listing.requestId ?? "none"}`;
}

/** The lines `pnpm ai:ping` prints (no key, no URL secrets). */
export function formatPingRows(rows: readonly PingRow[]): string[] {
  return rows.map(
    (r) =>
      `${r.role.padEnd(7)} ${r.model} (${r.family}): ${r.ok ? "OK" : "FAILED"} · ${r.latencyMs} ms · JSON mode ${
        r.jsonMode === null ? "unknown" : r.jsonMode ? "yes" : "no"
      } · usage ${r.usageReported ? "reported" : "not reported"} · reasoning tokens ${
        r.reasoningTokens === null ? "not reported" : r.reasoningTokens
      } · cached input tokens ${
        r.cachedInputTokens === null ? "not reported" : r.cachedInputTokens
      } · finish_reason ${r.finishReason ?? "none"} · ₹${r.costInr.toFixed(6)} · request ${
        r.requestId ?? "none"
      } · ${r.detail}`,
  );
}
