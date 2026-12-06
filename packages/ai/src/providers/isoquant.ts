import { parseRetryTime } from "./groq";
import type {
  GenerateRequest,
  GenerateResult,
  LLMProvider,
  ModerationResult,
  ReasoningEffort,
} from "../types";

/**
 * ISOQUANT provider (task E2.1, founder decisions H2/H3): ISOQUANT hosts both Gaps models on its own
 * hardware behind one OpenAI-compatible Chat Completions endpoint. One instance serves one model
 * (the writer or the checker); the factory picks the instance from the role map.
 *
 * - Structured output: `response_format: { type: "json_object" }` only when the model's JSON-mode
 *   flag is on; otherwise the reply is parsed strictly (one JSON object, optionally in a single
 *   ```json fence, nothing else) and then goes through the usual schema validator, repair and
 *   fallback.
 * - Zero data retention: every request carries `Isoquant-ZDR: required`, always; it cannot be
 *   switched off. A reply saying ISOQUANT cannot honour it (an error mentioning ZDR, or 412) is a
 *   refusal, never retried without the header. The header alone does not confirm ZDR for Gaps:
 *   that still needs the founder's PROVIDER_TERMS_* from ISOQUANT's written terms.
 * - Reasoning: the role's effort is sent through the configured control (`reasoning_effort` by
 *   default, per the founder; `chat_template_kwargs` maps it to enable_thinking).
 * - finish_reason and token usage (reasoning and cached-input counts too) and the x-request-id are
 *   returned for accounting (llm_calls) and `pnpm ai:ping`.
 * - Session 11 hygiene: `include_reasoning: false` on every call (the reasoning text is never
 *   returned, read, stored or logged; it is still billed), and `Tag: gaps_<purpose>` (never a
 *   learner, session or class id).
 * - The API key never appears in logs or error messages.
 */

/** How the host switches a model's reasoning ("thinking") mode. */
export type ReasoningControl = "none" | "chat_template_kwargs" | "reasoning_effort";

export interface IsoquantProviderOptions {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;
  /** Model family label (for example `deepseek`, `glm`); the writer and checker must differ. */
  readonly family: string;
  /** Send `response_format: { type: "json_object" }`. */
  readonly jsonMode: boolean;
  readonly reasoningControl?: ReasoningControl;
}

interface ProviderErrorPayload {
  error?: { code?: unknown; type?: unknown; param?: unknown; message?: unknown };
}

/** The header that asks ISOQUANT for zero data retention on every request (not configurable). */
export const ISOQUANT_ZDR_HEADER = { name: "Isoquant-ZDR", value: "required" } as const;

const ZDR_ERROR_RE = /\bzdr\b|zero[_ -]?data[_ -]?retention|isoquant-zdr|data[_ -]?retention/i;

const POLICY_REFUSAL_RE =
  /content[_ -]?policy|content[_ -]?filter|policy[_ -]?violation|safety[_ -]?system|safety[_ -]?filter/i;

function safeToken(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return /^[a-z0-9_.-]{1,64}$/i.test(trimmed) ? trimmed : undefined;
}

function sanitizeErrorMessage(raw: unknown, apiKey: string): string {
  if (typeof raw !== "string") return "Unknown provider error";
  let out = raw.replace(/bearer\s+[a-z0-9_.-]+/gi, "Bearer [REDACTED]");
  if (apiKey.length >= 8) out = out.split(apiKey).join("[REDACTED_KEY]");
  return out.slice(0, 300);
}

function logProviderFailure(meta: Record<string, unknown>): void {
  process.stderr.write(
    `${JSON.stringify({
      ts: new Date().toISOString(),
      level: "warn",
      event: "ai.isoquant.request_failed",
      meta,
    })}\n`,
  );
}

/**
 * Strict JSON extraction for models without JSON mode: the whole reply must be one JSON object,
 * either bare or inside a single ```json (or ```) fence. Anything else is invalid output.
 */
export function parseStrictJsonReply(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed);
  const body = (fence ? fence[1]! : trimmed).trim();
  if (!body.startsWith("{") || !body.endsWith("}")) return { ok: false };
  try {
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false };
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

/** The request fields that set reasoning, for a configured control. */
function reasoningFields(
  control: ReasoningControl,
  effort: ReasoningEffort | undefined,
): Record<string, unknown> {
  if (effort === undefined || control === "none") return {};
  if (control === "chat_template_kwargs") {
    return { chat_template_kwargs: { enable_thinking: effort !== "none" } };
  }
  return { reasoning_effort: effort };
}

/**
 * The Tag header for a call (Session 11): `gaps_<purpose>`, at most 64 printable ASCII characters.
 * It names the kind of call only, never a learner, session or class.
 */
export function isoquantTag(purpose: string): string {
  return `gaps_${purpose}`.replace(/[^\x21-\x7e]/g, "_").slice(0, 64);
}

/** The request headers (exported for request-shape tests). The ZDR header is always present. */
export function isoquantHeaders(apiKey: string, purpose?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
    [ISOQUANT_ZDR_HEADER.name]: ISOQUANT_ZDR_HEADER.value,
    ...(purpose ? { Tag: isoquantTag(purpose) } : {}),
  };
}

/** The provider's request id from x-request-id (a short token), or undefined. */
function requestIdOf(headers: Headers): string | undefined {
  const raw = headers.get("x-request-id")?.trim();
  return raw && /^[\x21-\x7e]{1,128}$/.test(raw) ? raw : undefined;
}

export class IsoquantProvider implements LLMProvider {
  readonly name = "isoquant" as const;
  private readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly family: string;
  readonly jsonMode: boolean;
  readonly reasoningControl: ReasoningControl;

  constructor(options: IsoquantProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, "");
    this.model = options.model.trim();
    this.family = options.family.trim().toLowerCase();
    this.jsonMode = options.jsonMode;
    this.reasoningControl = options.reasoningControl ?? "reasoning_effort";
  }

  /** The exact Chat Completions body sent for a request (exported for request-shape tests). */
  buildBody<T>(req: GenerateRequest<T>): Record<string, unknown> {
    return {
      model: this.model,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.input },
      ],
      max_tokens: req.maxOutputTokens,
      temperature: req.temperature ?? 0.2,
      stream: false,
      // Session 11: reasoning text is never returned (it is still billed as output tokens).
      include_reasoning: false,
      // Session 11: the role's response_format (json_schema from its contract, or json_object);
      // otherwise json_object only when the model's JSON-mode flag is on.
      ...(req.responseFormat
        ? { response_format: req.responseFormat }
        : this.jsonMode
          ? { response_format: { type: "json_object" } }
          : {}),
      ...reasoningFields(this.reasoningControl, req.reasoningEffort),
    };
  }

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), req.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: isoquantHeaders(this.apiKey, req.purpose),
        body: JSON.stringify(this.buildBody(req)),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      const requestId = requestIdOf(response.headers);
      const rid = requestId ? { requestId } : {};

      if (!response.ok) {
        let errorPayload: ProviderErrorPayload | null = null;
        try {
          errorPayload = (await response.json()) as ProviderErrorPayload;
        } catch {
          errorPayload = null;
        }
        if (response.status === 429) {
          const { retryAfterMs, retryAfterHuman } = parseRetryTime(response.headers, errorPayload);
          logProviderFailure({
            purpose: req.purpose,
            model: this.model,
            httpStatus: 429,
            reason: "rate_limited",
          });
          return {
            ok: false,
            reason: "rate_limited",
            httpStatus: 429,
            ...rid,
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
            ...(retryAfterHuman ? { retryAfterHuman } : {}),
            message: "Rate limit reached (429).",
          };
        }
        const err = errorPayload?.error;
        const message = typeof err?.message === "string" ? err.message : "";
        // ISOQUANT cannot honour the ZDR header: a refusal, never retried without the header.
        const zdrRefused =
          response.status === 412 ||
          [err?.code, err?.type, err?.param, message].some(
            (v) => typeof v === "string" && ZDR_ERROR_RE.test(v),
          );
        if (zdrRefused) {
          logProviderFailure({
            purpose: req.purpose,
            model: this.model,
            httpStatus: response.status,
            reason: "refused",
            zdr: "not_honoured",
          });
          return {
            ok: false,
            reason: "refused",
            httpStatus: response.status,
            ...rid,
            providerErrorCode: "zdr_not_honoured",
            message: "ISOQUANT could not honour zero data retention for this request",
          };
        }
        const refused =
          (response.status === 400 || response.status === 422) &&
          (POLICY_REFUSAL_RE.test(typeof err?.code === "string" ? err.code : "") ||
            POLICY_REFUSAL_RE.test(typeof err?.type === "string" ? err.type : "") ||
            POLICY_REFUSAL_RE.test(message));
        const providerErrorCode = safeToken(err?.code);
        const providerErrorType = safeToken(err?.type);
        const providerErrorParam = safeToken(err?.param);
        logProviderFailure({
          purpose: req.purpose,
          model: this.model,
          httpStatus: response.status,
          reason: refused ? "refused" : "error",
          ...(providerErrorCode ? { providerErrorCode } : {}),
          ...(providerErrorType ? { providerErrorType } : {}),
          ...(providerErrorParam ? { providerErrorParam } : {}),
        });
        return {
          ok: false,
          reason: refused ? "refused" : "error",
          httpStatus: response.status,
          ...rid,
          ...(providerErrorCode ? { providerErrorCode } : {}),
          ...(providerErrorType ? { providerErrorType } : {}),
          ...(providerErrorParam ? { providerErrorParam } : {}),
          message: message ? sanitizeErrorMessage(message, this.apiKey) : undefined,
        };
      }

      const body = (await response.json()) as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: { content?: string | null; refusal?: string | null };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          reasoning_tokens?: number;
          completion_tokens_details?: { reasoning_tokens?: number };
          prompt_tokens_details?: { cached_tokens?: number };
          prompt_cache_hit_tokens?: number;
        };
      };
      const first = body.choices?.[0];
      const finishReason =
        typeof first?.finish_reason === "string" ? first.finish_reason : undefined;
      // The request id travels with every outcome from here on (fin is spread into each).
      const fin = { ...(finishReason ? { finishReason } : {}), ...rid };
      if (
        first?.finish_reason === "content_filter" ||
        (typeof first?.message?.refusal === "string" && first.message.refusal.trim().length > 0)
      ) {
        return {
          ok: false,
          reason: "refused",
          ...fin,
          message: "Model refused output due to safety policy",
        };
      }
      // Session 11: a reply cut off at max_tokens (reasoning and answer share it) is a failed call.
      // Its partial output is never parsed; the caller repairs or falls back as for invalid output.
      if (first?.finish_reason === "length") {
        return {
          ok: false,
          reason: "invalid_output",
          ...fin,
          message: "Reply cut off at max_tokens (finish_reason length)",
        };
      }
      const rawContent = first?.message?.content;
      if (!rawContent) {
        return {
          ok: false,
          reason: "invalid_output",
          ...fin,
          message: "Empty content returned by provider",
        };
      }
      const parsed = parseStrictJsonReply(rawContent);
      if (!parsed.ok) {
        return {
          ok: false,
          reason: "invalid_output",
          ...fin,
          message: "Reply was not one JSON object",
        };
      }
      const schemaResult = req.schema.safeParse(parsed.value);
      if (!schemaResult.success) {
        const summary = schemaResult.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .slice(0, 3)
          .join("; ");
        return {
          ok: false,
          reason: "invalid_output",
          ...fin,
          message: `Output failed schema validation: ${summary}`,
        };
      }
      const u = body.usage;
      const reasoningTok =
        u?.completion_tokens_details?.reasoning_tokens ?? u?.reasoning_tokens ?? undefined;
      const cachedInTok =
        u?.prompt_tokens_details?.cached_tokens ?? u?.prompt_cache_hit_tokens ?? undefined;
      return {
        ok: true,
        value: schemaResult.data,
        ...fin,
        usage: {
          inTok: u?.prompt_tokens ?? 0,
          outTok: u?.completion_tokens ?? 0,
          ...(typeof reasoningTok === "number" ? { reasoningTok } : {}),
          ...(typeof cachedInTok === "number" ? { cachedInTok } : {}),
          reported:
            typeof u?.prompt_tokens === "number" && typeof u?.completion_tokens === "number",
        },
      };
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === "AbortError") {
        return {
          ok: false,
          reason: "timeout",
          message: `Request timed out after ${req.timeoutMs}ms`,
        };
      }
      return {
        ok: false,
        reason: "error",
        message:
          err instanceof Error ? sanitizeErrorMessage(err.message, this.apiKey) : "Network error",
      };
    }
  }

  async moderate(_text: string): Promise<ModerationResult> {
    // No moderation route on the host; safety is checked by the prompts and server validators.
    return { ok: true, flagged: false, categories: [] };
  }
}
