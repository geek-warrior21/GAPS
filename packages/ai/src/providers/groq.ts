import { resolveGroqBaseUrl, resolveGroqModel } from "../env";
import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "../types";

export interface GroqProviderOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly model?: string;
}

interface ProviderErrorPayload {
  error?: {
    code?: unknown;
    type?: unknown;
    param?: unknown;
    message?: unknown;
  };
}

const POLICY_REFUSAL_RE =
  /content[_ -]?policy|content[_ -]?filter|policy[_ -]?violation|safety[_ -]?system|safety[_ -]?filter/i;

function safeToken(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return /^[a-z0-9_.-]{1,64}$/i.test(trimmed) ? trimmed : undefined;
}

function isPolicyRefusalError(status: number, payload: ProviderErrorPayload | null): boolean {
  if (status !== 400 && status !== 422) return false;
  const err = payload?.error;
  if (!err) return false;
  const code = typeof err.code === "string" ? err.code : "";
  const type = typeof err.type === "string" ? err.type : "";
  const message = typeof err.message === "string" ? err.message : "";
  return (
    POLICY_REFUSAL_RE.test(code) || POLICY_REFUSAL_RE.test(type) || POLICY_REFUSAL_RE.test(message)
  );
}

/** Parses Groq / HTTP rate limit reset durations into milliseconds and a readable string. */
export function parseRetryTime(
  headers?: Headers,
  payload?: ProviderErrorPayload | null,
): { retryAfterMs?: number; retryAfterHuman?: string } {
  // 1. Check standard HTTP Retry-After header (seconds or http-date)
  const retryAfterHeader = headers?.get("retry-after")?.trim();
  if (retryAfterHeader) {
    const sec = Number.parseFloat(retryAfterHeader);
    if (!Number.isNaN(sec) && sec > 0) {
      const ms = Math.round(sec * 1000);
      return {
        retryAfterMs: ms,
        retryAfterHuman:
          sec >= 60 ? `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`,
      };
    }
  }

  // 2. Check Groq-specific headers: x-ratelimit-reset-requests, x-ratelimit-reset-tokens
  const groqResetHeader =
    headers?.get("x-ratelimit-reset-requests")?.trim() ||
    headers?.get("x-ratelimit-reset-tokens")?.trim();

  if (groqResetHeader) {
    const parsed = parseDurationString(groqResetHeader);
    if (parsed) return parsed;
  }

  // 3. Check error message in payload body (e.g. "Please try again in 6m12s" or "try again in 12s")
  const rawMsg = typeof payload?.error?.message === "string" ? payload.error.message : "";
  const match = rawMsg.match(/try again in\s+([0-9a-z.]+)/i);
  if (match?.[1]) {
    const parsed = parseDurationString(match[1]);
    if (parsed) return parsed;
  }

  return {};
}

function parseDurationString(
  str: string,
): { retryAfterMs: number; retryAfterHuman: string } | null {
  const trimmed = str.trim().toLowerCase();
  // Match patterns like "6m12.5s", "12s", "500ms", "2m"
  const minSecMatch = trimmed.match(/^(?:([0-9]+(?:\.[0-9]+)?)m)?(?:([0-9]+(?:\.[0-9]+)?)s)?$/);
  if (minSecMatch && (minSecMatch[1] || minSecMatch[2])) {
    const mins = minSecMatch[1] ? Number.parseFloat(minSecMatch[1]) : 0;
    const secs = minSecMatch[2] ? Number.parseFloat(minSecMatch[2]) : 0;
    const totalMs = Math.round((mins * 60 + secs) * 1000);
    if (totalMs > 0) {
      const human = mins > 0 ? `${mins}m ${Math.round(secs)}s` : `${secs}s`;
      return { retryAfterMs: totalMs, retryAfterHuman: human };
    }
  }

  const msMatch = trimmed.match(/^([0-9]+)ms$/);
  if (msMatch?.[1]) {
    const ms = Number.parseInt(msMatch[1], 10);
    return { retryAfterMs: ms, retryAfterHuman: `${ms}ms` };
  }

  const num = Number.parseFloat(trimmed);
  if (!Number.isNaN(num) && num > 0) {
    return { retryAfterMs: Math.round(num * 1000), retryAfterHuman: `${Math.round(num)}s` };
  }

  return null;
}

function sanitizeErrorMessage(raw: unknown): string {
  if (typeof raw !== "string") return "Unknown provider error";
  // Remove potential secrets / bearer tokens
  return raw
    .replace(/bearer\s+[a-z0-9_.-]+/gi, "Bearer [REDACTED]")
    .replace(/gsk_[a-z0-9_.-]+/gi, "[REDACTED_KEY]")
    .slice(0, 300);
}

function logProviderFailure(meta: Record<string, unknown>): void {
  process.stderr.write(
    `${JSON.stringify({
      ts: new Date().toISOString(),
      level: "warn",
      event: "ai.groq.request_failed",
      meta,
    })}\n`,
  );
}

export class GroqProvider implements LLMProvider {
  readonly name = "groq" as const;
  private readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;

  constructor(options: GroqProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = resolveGroqBaseUrl(options.baseUrl);
    this.model = resolveGroqModel(options.model);
  }

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    const url = `${this.baseUrl}/chat/completions`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), req.timeoutMs);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.input },
          ],
          max_tokens: req.maxOutputTokens,
          temperature: req.temperature ?? 0.2,
          response_format: { type: "json_object" },
        }),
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

        const isRateLimit =
          response.status === 429 || errorPayload?.error?.code === "rate_limit_exceeded";

        if (isRateLimit) {
          const { retryAfterMs, retryAfterHuman } = parseRetryTime(response.headers, errorPayload);
          const rawMsg =
            typeof errorPayload?.error?.message === "string"
              ? sanitizeErrorMessage(errorPayload.error.message)
              : undefined;

          logProviderFailure({
            purpose: req.purpose,
            model: this.model,
            httpStatus: response.status,
            reason: "rate_limited",
            retryAfterMs,
            retryAfterHuman,
          });

          return {
            ok: false,
            reason: "rate_limited",
            httpStatus: response.status,
            providerErrorCode: "rate_limit_exceeded",
            retryAfterMs,
            retryAfterHuman,
            message:
              rawMsg ??
              (retryAfterHuman
                ? `Rate limit reached (429). Retry in ${retryAfterHuman}.`
                : "Rate limit reached (429)."),
          };
        }

        const providerErrorCode = safeToken(errorPayload?.error?.code);
        const providerErrorType = safeToken(errorPayload?.error?.type);
        const providerErrorParam = safeToken(errorPayload?.error?.param);
        const reason = isPolicyRefusalError(response.status, errorPayload) ? "refused" : "error";
        const message =
          typeof errorPayload?.error?.message === "string"
            ? sanitizeErrorMessage(errorPayload.error.message)
            : undefined;

        logProviderFailure({
          purpose: req.purpose,
          model: this.model,
          httpStatus: response.status,
          reason,
          ...(providerErrorCode ? { providerErrorCode } : {}),
          ...(providerErrorType ? { providerErrorType } : {}),
          ...(providerErrorParam ? { providerErrorParam } : {}),
        });

        return {
          ok: false,
          reason,
          httpStatus: response.status,
          ...(providerErrorCode ? { providerErrorCode } : {}),
          ...(providerErrorType ? { providerErrorType } : {}),
          ...(providerErrorParam ? { providerErrorParam } : {}),
          message,
        };
      }

      const body = (await response.json()) as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: { content?: string | null; refusal?: string | null };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      const firstChoice = body.choices?.[0];
      // E2 follow-ups: replies cut off by max_tokens are counted per role on /console/intel.
      const cut = firstChoice?.finish_reason === "length" ? { finishReason: "length" } : {};
      if (
        firstChoice?.finish_reason === "content_filter" ||
        (typeof firstChoice?.message?.refusal === "string" &&
          firstChoice.message.refusal.trim().length > 0)
      ) {
        return {
          ok: false,
          reason: "refused",
          message: "Model refused output due to safety policy",
        };
      }

      const rawContent = firstChoice?.message?.content;
      if (!rawContent) {
        return {
          ok: false,
          reason: "invalid_output",
          ...cut,
          message: "Empty content returned by provider",
        };
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawContent);
      } catch (err: unknown) {
        const parseErr = err instanceof Error ? err.message : "Malformed JSON";
        return {
          ok: false,
          reason: "invalid_output",
          ...cut,
          message: `Malformed JSON from model: ${parseErr.slice(0, 100)}`,
        };
      }

      const schemaResult = req.schema.safeParse(parsedJson);
      if (!schemaResult.success) {
        const issuesSummary = schemaResult.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .slice(0, 3)
          .join("; ");
        return {
          ok: false,
          reason: "invalid_output",
          ...cut,
          message: `Output failed schema validation: ${issuesSummary}`,
        };
      }

      return {
        ok: true,
        value: schemaResult.data,
        ...cut,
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
          err instanceof Error ? sanitizeErrorMessage(err.message) : "Network/dispatch error",
      };
    }
  }

  async moderate(_text: string): Promise<ModerationResult> {
    // Groq OpenAI-compatible endpoint does not host a /moderations route.
    // Content safety is evaluated directly by the model and server validators.
    return {
      ok: true,
      flagged: false,
      categories: [],
    };
  }
}
