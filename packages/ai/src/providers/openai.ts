import { resolveOpenAiBaseUrl, resolveOpenAiModel } from "../env";
import { parseRetryTime } from "./groq";
import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "../types";

export interface OpenAiProviderOptions {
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

function logProviderFailure(meta: Record<string, unknown>): void {
  process.stderr.write(
    `${JSON.stringify({ ts: new Date().toISOString(), level: "warn", event: "ai.openai.request_failed", meta })}\n`,
  );
}

export class OpenAiProvider implements LLMProvider {
  readonly name = "openai" as const;
  private readonly apiKey: string;
  readonly baseUrl: string;
  readonly model: string;

  constructor(options: OpenAiProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = resolveOpenAiBaseUrl(options.baseUrl);
    this.model = resolveOpenAiModel(options.model);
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
          // H6: never stored by the provider (always sent; no separate no-retention switch).
          store: false,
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
              ? errorPayload.error.message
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
        return { ok: false, reason: "refused" };
      }

      const rawContent = firstChoice?.message?.content;
      if (!rawContent) {
        return { ok: false, reason: "invalid_output", ...cut };
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawContent);
      } catch {
        return { ok: false, reason: "invalid_output", ...cut };
      }

      const schemaResult = req.schema.safeParse(parsedJson);
      if (!schemaResult.success) {
        return { ok: false, reason: "invalid_output", ...cut };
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
        return { ok: false, reason: "timeout" };
      }
      return { ok: false, reason: "error" };
    }
  }

  async moderate(text: string): Promise<ModerationResult> {
    const url = `${this.baseUrl}/moderations`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ input: text }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return { ok: false };
      }

      const body = (await response.json()) as {
        results?: Array<{
          flagged?: boolean;
          categories?: Record<string, boolean>;
        }>;
      };

      const firstResult = body.results?.[0];
      if (!firstResult) {
        return { ok: false };
      }

      const categories: string[] = [];
      if (firstResult.categories) {
        for (const [cat, flagged] of Object.entries(firstResult.categories)) {
          if (flagged) {
            categories.push(cat);
          }
        }
      }

      return {
        ok: true,
        flagged: Boolean(firstResult.flagged),
        categories,
      };
    } catch {
      clearTimeout(timeoutId);
      return { ok: false };
    }
  }
}
