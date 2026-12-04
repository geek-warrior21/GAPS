import { parseRetryTime } from "./groq";
import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "../types";

/**
 * ISOQUANT provider (task E2.1, founder decisions H2/H3): ISOQUANT hosts both Gaps models on its own
 * hardware behind one OpenAI-compatible Chat Completions endpoint. One instance serves one model
 * (the writer or the checker); the factory picks the instance from the role map.
 *
 * - Structured output: `response_format: { type: "json_object" }` only when the model's JSON-mode
 *   flag is on; otherwise the reply is parsed strictly (one JSON object, optionally in a single
 *   ```json fence, nothing else) and then goes through the usual schema validator, repair and
 *   fallback.
 * - Reasoning on or off is sent only when a reasoning control is configured, because how (and
 *   whether) the host switches it is not yet known (see the E2 STOP report).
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

/** The request fields that switch reasoning on or off, for a configured control. */
function reasoningFields(
  control: ReasoningControl,
  reasoning: boolean | undefined,
): Record<string, unknown> {
  if (reasoning === undefined || control === "none") return {};
  if (control === "chat_template_kwargs") {
    return { chat_template_kwargs: { enable_thinking: reasoning } };
  }
  return { reasoning_effort: reasoning ? "medium" : "none" };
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
    this.reasoningControl = options.reasoningControl ?? "none";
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
      ...(this.jsonMode ? { response_format: { type: "json_object" } } : {}),
      ...reasoningFields(this.reasoningControl, req.reasoning),
    };
  }

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), req.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(this.buildBody(req)),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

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
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
            ...(retryAfterHuman ? { retryAfterHuman } : {}),
            message: "Rate limit reached (429).",
          };
        }
        const err = errorPayload?.error;
        const message = typeof err?.message === "string" ? err.message : "";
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
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const first = body.choices?.[0];
      if (
        first?.finish_reason === "content_filter" ||
        (typeof first?.message?.refusal === "string" && first.message.refusal.trim().length > 0)
      ) {
        return {
          ok: false,
          reason: "refused",
          message: "Model refused output due to safety policy",
        };
      }
      const rawContent = first?.message?.content;
      if (!rawContent) {
        return {
          ok: false,
          reason: "invalid_output",
          message: "Empty content returned by provider",
        };
      }
      const parsed = parseStrictJsonReply(rawContent);
      if (!parsed.ok) {
        return { ok: false, reason: "invalid_output", message: "Reply was not one JSON object" };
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
          message: `Output failed schema validation: ${summary}`,
        };
      }
      return {
        ok: true,
        value: schemaResult.data,
        usage: {
          inTok: body.usage?.prompt_tokens ?? 0,
          outTok: body.usage?.completion_tokens ?? 0,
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
