import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DisabledProvider } from "./providers/disabled";
import { GroqProvider } from "./providers/groq";
import { MockProvider } from "./providers/mock";
import { OpenAiProvider } from "./providers/openai";
import { getLlmProvider } from "./factory";

const TestSchema = z.object({
  message: z.string(),
  actionType: z.string().optional(),
});

describe("DisabledProvider", () => {
  it("returns disabled failure reason", async () => {
    const provider = new DisabledProvider();
    expect(provider.name).toBe("disabled");

    const res = await provider.generate({
      purpose: "tutor",
      system: "system",
      input: "input",
      schema: TestSchema,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("disabled");
    }
  });

  it("returns unflagged moderation", async () => {
    const provider = new DisabledProvider();
    const mod = await provider.moderate("hello");
    expect(mod.ok).toBe(true);
    expect(mod.flagged).toBe(false);
  });
});

describe("MockProvider", () => {
  it("returns structured mock value on success and records call", async () => {
    const provider = new MockProvider();
    expect(provider.name).toBe("mock");

    const res = await provider.generate({
      purpose: "tutor",
      system: "You are Gaps tutor",
      input: "Help me",
      schema: TestSchema,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(typeof res.value.message).toBe("string");
      expect(res.usage.inTok).toBeGreaterThan(0);
      expect(res.usage.outTok).toBeGreaterThan(0);
    }
    expect(provider.recordedCalls.length).toBe(1);
    expect(provider.recordedCalls[0]?.input).toBe("Help me");
  });

  it("handles fault modes: timeout, error, refused, invalid_json", async () => {
    const pTimeout = new MockProvider({ fault: "timeout" });
    const r1 = await pTimeout.generate({
      purpose: "tutor",
      system: "",
      input: "",
      schema: TestSchema,
      maxOutputTokens: 50,
      timeoutMs: 1000,
    });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toBe("timeout");

    const pError = new MockProvider({ fault: "error" });
    const r2 = await pError.generate({
      purpose: "tutor",
      system: "",
      input: "",
      schema: TestSchema,
      maxOutputTokens: 50,
      timeoutMs: 1000,
    });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe("error");

    const pRefused = new MockProvider({ fault: "refused" });
    const r3 = await pRefused.generate({
      purpose: "tutor",
      system: "",
      input: "",
      schema: TestSchema,
      maxOutputTokens: 50,
      timeoutMs: 1000,
    });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toBe("refused");

    const pInvalid = new MockProvider({ fault: "invalid_json" });
    const r4 = await pInvalid.generate({
      purpose: "tutor",
      system: "",
      input: "",
      schema: TestSchema,
      maxOutputTokens: 50,
      timeoutMs: 1000,
    });
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.reason).toBe("invalid_output");
  });

  it("handles moderation flagging fault", async () => {
    const provider = new MockProvider({ fault: "moderation_flagged" });
    const mod = await provider.moderate("harmful text");
    expect(mod.ok).toBe(true);
    expect(mod.flagged).toBe(true);
    expect(mod.categories).toContain("violence");
  });
});

describe("getLlmProvider factory", () => {
  it("defaults to DisabledProvider when LLM_PROVIDER is unset or disabled", () => {
    const provider = getLlmProvider({ LLM_PROVIDER: "disabled" });
    expect(provider.name).toBe("disabled");
  });

  it("returns MockProvider when LLM_PROVIDER=mock", () => {
    const provider = getLlmProvider({ LLM_PROVIDER: "mock" });
    expect(provider.name).toBe("mock");
  });

  it("returns OpenAiProvider when configured and defaults empty model/baseUrl (R10)", () => {
    const provider = getLlmProvider({
      LLM_PROVIDER: "openai",
      OPENAI_API_KEY: "sk-test",
      LLM_MODEL_TUTOR: "",
      OPENAI_BASE_URL: "   ",
    });
    expect(provider.name).toBe("openai");
    expect(provider).toBeInstanceOf(OpenAiProvider);
    const openAi = provider as OpenAiProvider;
    expect(openAi.model).toBe("gpt-4o-mini");
    expect(openAi.baseUrl).toBe("https://api.openai.com/v1");
  });
});

describe("OpenAiProvider error classification and model defaults (R10, R11)", () => {
  it("R10: defaults empty/whitespace model and baseUrl and sends non-empty model in payload", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ message: "ok" }) } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    try {
      const provider = new OpenAiProvider({ apiKey: "sk-secret-key", model: "  ", baseUrl: "" });
      expect(provider.model).toBe("gpt-4o-mini");
      expect(provider.baseUrl).toBe("https://api.openai.com/v1");

      const res = await provider.generate({
        purpose: "lesson_open",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });
      expect(res.ok).toBe(true);
      const [url, init] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://api.openai.com/v1/chat/completions");
      const sentBody = JSON.parse(String(init?.body)) as { model: string };
      expect(sentBody.model).toBe("gpt-4o-mini");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("R11: classifies HTTP 400 configuration/parameter errors as 'error' (not 'refused') and logs metadata safely", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            type: "invalid_request_error",
            code: "unsupported_parameter",
            param: "max_tokens",
            message: "Unsupported parameter: 'max_tokens' is not supported with this model.",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const provider = new OpenAiProvider({ apiKey: "sk-super-secret-value", model: "o3-mini" });
      const res = await provider.generate({
        purpose: "lesson_open",
        system: "secret-system-prompt",
        input: "secret-user-input",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });
      expect(res).toEqual({
        ok: false,
        reason: "error",
        httpStatus: 400,
        providerErrorCode: "unsupported_parameter",
        providerErrorType: "invalid_request_error",
        providerErrorParam: "max_tokens",
      });

      const logged = stderrSpy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(logged).toContain("ai.openai.request_failed");
      expect(logged).toContain("unsupported_parameter");
      expect(logged).not.toContain("sk-super-secret-value");
      expect(logged).not.toContain("secret-system-prompt");
      expect(logged).not.toContain("secret-user-input");
    } finally {
      fetchSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });

  it("R11: classifies explicit policy violation HTTP 400 and choice refusal as 'refused'", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              type: "invalid_request_error",
              code: "content_policy_violation",
              message: "Your request was rejected as a result of our safety system.",
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "content_filter",
                message: { content: null, refusal: "I cannot assist with that." },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const provider = new OpenAiProvider({ apiKey: "sk-test", model: "gpt-4o-mini" });
      const res1 = await provider.generate({
        purpose: "lesson_open",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });
      expect(res1.ok).toBe(false);
      if (!res1.ok) {
        expect(res1.reason).toBe("refused");
        expect(res1.providerErrorCode).toBe("content_policy_violation");
      }

      const res2 = await provider.generate({
        purpose: "lesson_open",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });
      expect(res2).toEqual({ ok: false, reason: "refused" });
    } finally {
      fetchSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });
});

describe("GroqProvider", () => {
  it("factory returns GroqProvider when configured and enforces secret isolation", () => {
    // Isolated: Groq key present
    const provider = getLlmProvider({
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: "gsk-groq-secret",
    });
    expect(provider.name).toBe("groq");
    expect(provider).toBeInstanceOf(GroqProvider);
    if (provider instanceof GroqProvider) {
      expect(provider.baseUrl).toBe("https://api.groq.com/openai/v1");
      expect(provider.model).toBe("llama-3.3-70b-versatile");
    }

    // Isolated: OpenAI key only -> returns DisabledProvider for groq
    const disabledForGroq = getLlmProvider({
      LLM_PROVIDER: "groq",
      OPENAI_API_KEY: "sk-openai-secret",
    });
    expect(disabledForGroq.name).toBe("disabled");
  });

  it("handles HTTP 429 rate limit and parses retry-after timing without leaking secrets", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message:
              "Rate limit reached for model llama-3.3-70b-versatile. Please try again in 6m12s",
            type: "tokens",
            code: "rate_limit_exceeded",
          },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "x-ratelimit-reset-requests": "6m12s",
          },
        },
      ),
    );
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    try {
      const provider = new GroqProvider({
        apiKey: "gsk_super_secret_groq_key_12345",
      });

      const res = await provider.generate({
        purpose: "lesson_open",
        system: "confidential system prompt",
        input: "confidential user input",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("rate_limited");
        expect(res.httpStatus).toBe(429);
        expect(res.retryAfterHuman).toBe("6m 12s");
        expect(res.retryAfterMs).toBe(372000);
        expect(res.message).toContain("Rate limit reached");
      }

      // Check log safety: secrets must NEVER be written to stderr
      const logged = stderrSpy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(logged).toContain("ai.groq.request_failed");
      expect(logged).toContain("rate_limited");
      expect(logged).not.toContain("gsk_super_secret_groq_key_12345");
      expect(logged).not.toContain("confidential system prompt");
      expect(logged).not.toContain("confidential user input");
    } finally {
      fetchSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });

  it("successfully parses valid response and returns token usage", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify({ message: "Hello from Groq" }) },
            },
          ],
          usage: { prompt_tokens: 42, completion_tokens: 18 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const provider = new GroqProvider({ apiKey: "gsk_test" });
      const res = await provider.generate({
        purpose: "tutor",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 100,
        timeoutMs: 2000,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.message).toBe("Hello from Groq");
        expect(res.usage.inTok).toBe(42);
        expect(res.usage.outTok).toBe(18);
      }

      // Check URL and auth header dispatched
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.groq.com/openai/v1/chat/completions",
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer gsk_test",
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("moderation returns unflagged without making network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = new GroqProvider({ apiKey: "gsk_test" });
    const mod = await provider.moderate("any text");
    expect(mod.ok).toBe(true);
    expect(mod.flagged).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("OpenAiProvider sends store:false when dpaNoRetention is true and routes planner model via factory", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify({ message: "Plan OK" }) },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const provider = getLlmProvider(
        {
          LLM_PROVIDER: "openai",
          OPENAI_API_KEY: "sk-test-openai",
          LLM_MODEL_PLANNER: "gpt-planner-custom",
          AI_DPA_NO_RETENTION: "true",
        },
        undefined,
        "plan",
      );
      expect(provider.name).toBe("openai");
      await provider.generate({
        purpose: "plan",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 200,
        timeoutMs: 2000,
      });

      const [, init] = fetchSpy.mock.calls[0] ?? [];
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.model).toBe("gpt-planner-custom");
      expect(body.store).toBe(false);
      expect(body.response_format).toEqual({ type: "json_object" });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("OpenAiProvider uses distinct solver model and forwards temperature on solve_check requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify({ message: "Solved" }) },
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const authorProvider = getLlmProvider(
        {
          LLM_PROVIDER: "openai",
          OPENAI_API_KEY: "sk-test-openai",
          LLM_MODEL_AUTHOR: "gpt-4o-mini",
        },
        undefined,
        "author",
      );
      const solverProvider = getLlmProvider(
        {
          LLM_PROVIDER: "openai",
          OPENAI_API_KEY: "sk-test-openai",
          LLM_MODEL_AUTHOR: "gpt-4o-mini",
        },
        undefined,
        "solve_check",
      );

      await authorProvider.generate({
        purpose: "author",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 200,
        timeoutMs: 2000,
      });
      await solverProvider.generate({
        purpose: "solve_check",
        system: "sys",
        input: "in",
        schema: TestSchema,
        maxOutputTokens: 200,
        timeoutMs: 2000,
        temperature: 0.5,
      });

      const bodyAuthor = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as Record<
        string,
        unknown
      >;
      const bodySolver = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body)) as Record<
        string,
        unknown
      >;
      expect(bodyAuthor.model).toBe("gpt-4o-mini");
      expect(bodySolver.model).toBe("gpt-4o");
      expect(bodySolver.temperature).toBe(0.5);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
