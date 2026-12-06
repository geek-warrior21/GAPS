import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  DisabledProvider,
  IsoquantProvider,
  MockProvider,
  getLlmHealthStatus,
  areProviderTermsConfirmed,
  getLlmProvider,
  isAiRuntimeEnabled,
  isPlannerAiEnabled,
  readAiEnv,
  readProviderTerms,
  parseStrictJsonReply,
  runPackAuthorPipeline,
  type GenerateRequest,
  type LlmPurpose,
} from "./index";

/** A complete ISOQUANT configuration with fake values (no real endpoint is ever called). */
const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1/",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
  // Written no-retention terms (E2.3): without them ISOQUANT never gets learner data.
  PROVIDER_TERMS_PROVIDER: "isoquant",
  PROVIDER_TERMS_NO_RETENTION: "true",
  PROVIDER_TERMS_NO_TRAINING: "true",
  PROVIDER_TERMS_CONFIRMED_ON: "2026-12-04",
  PROVIDER_TERMS_REGION: "India",
};

interface Captured {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
}

function stubFetch(reply: (body: Record<string, unknown>) => Response): Captured[] {
  const captured: Captured[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const headers = init.headers as Record<string, string>;
    // Every ISOQUANT request in this file carries the zero-data-retention header.
    expect(headers["Isoquant-ZDR"]).toBe("required");
    captured.push({ url, headers, body });
    return reply(body);
  });
  return captured;
}

const okJson = (content: string, usage = { prompt_tokens: 120, completion_tokens: 30 }) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage }), { status: 200 });

const REQ: GenerateRequest<{ ok: boolean }> = {
  purpose: "topic_gate",
  system: "You screen topics.",
  input: "<student_text>volcanoes</student_text>",
  schema: z.object({ ok: z.boolean() }),
  maxOutputTokens: 200,
  timeoutMs: 5000,
  temperature: 0,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ISOQUANT provider (E2.1)", () => {
  it("the factory serves the writer model for writing purposes and the checker model for checking", () => {
    const writer: LlmPurpose[] = [
      "plan",
      "plan_repair",
      "topic_gate",
      "topic_map",
      "author",
      "rephrase",
      "tutor",
      "solve_check_writer",
    ];
    const checker: LlmPurpose[] = ["solve_check", "critic"];
    for (const purpose of writer) {
      const p = getLlmProvider(ISO_ENV, undefined, purpose);
      expect(p).toBeInstanceOf(IsoquantProvider);
      expect((p as IsoquantProvider).model, purpose).toBe("deepseek-v4.1-flash");
      expect((p as IsoquantProvider).family).toBe("deepseek");
    }
    for (const purpose of checker) {
      const p = getLlmProvider(ISO_ENV, undefined, purpose) as IsoquantProvider;
      expect(p.model, purpose).toBe("glm-5.3-flash");
      expect(p.family).toBe("glm");
    }
    expect((getLlmProvider(ISO_ENV) as IsoquantProvider).baseUrl).toBe(
      "https://isoquant.invalid/v1",
    );
  });

  it("is disabled (and health degraded) until the base URL, key and both model ids are set; runtime needs ZDR", () => {
    for (const missing of [
      "ISOQUANT_BASE_URL",
      "ISOQUANT_API_KEY",
      "LLM_MODEL_WRITER",
      "LLM_MODEL_CHECKER",
    ]) {
      const env = { ...ISO_ENV, [missing]: "  " };
      expect(getLlmProvider(env), missing).toBeInstanceOf(DisabledProvider);
      expect(getLlmHealthStatus(env), missing).toBe("degraded");
      expect(isAiRuntimeEnabled(env), missing).toBe(false);
    }
    expect(getLlmHealthStatus(ISO_ENV)).toBe("ok");
    expect(isAiRuntimeEnabled(ISO_ENV)).toBe(true);
    expect(isAiRuntimeEnabled({ ...ISO_ENV, PROVIDER_TERMS_NO_RETENTION: "false" })).toBe(false);
  });

  it("request shape (writer): OpenAI-compatible Chat Completions body, bearer key, no response_format without JSON mode", async () => {
    const captured = stubFetch(() => okJson('{"ok":true}'));
    const res = await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ);
    expect(res).toEqual({
      ok: true,
      value: { ok: true },
      usage: { inTok: 120, outTok: 30, reported: true },
    });
    expect(captured).toHaveLength(1);
    expect(captured[0]!.url).toBe("https://isoquant.invalid/v1/chat/completions");
    expect(captured[0]!.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer iso-test-key-1234567890",
      "Isoquant-ZDR": "required",
      Tag: "gaps_topic_gate",
    });
    expect(captured[0]!.body).toEqual({
      model: "deepseek-v4.1-flash",
      messages: [
        { role: "system", content: "You screen topics." },
        { role: "user", content: "<student_text>volcanoes</student_text>" },
      ],
      max_tokens: 200,
      temperature: 0,
      stream: false,
      include_reasoning: false,
    });
  });

  it("request shape (checker): its own model id, and response_format when its JSON-mode flag is on", async () => {
    const captured = stubFetch(() => okJson('{"ok":false}'));
    const env = { ...ISO_ENV, ISOQUANT_JSON_MODE_CHECKER: "true" };
    await getLlmProvider(env, undefined, "critic").generate({
      ...REQ,
      purpose: "critic",
      temperature: 0.1,
    });
    await getLlmProvider(env, undefined, "author").generate({ ...REQ, purpose: "author" });
    expect(captured[0]!.body).toMatchObject({
      model: "glm-5.3-flash",
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
    // The writer's flag is off, so its body has no response_format.
    expect(captured[1]!.body.model).toBe("deepseek-v4.1-flash");
    expect(captured[1]!.body).not.toHaveProperty("response_format");
  });

  it("sends the reasoning effort through the configured control (reasoning_effort by default)", async () => {
    const captured = stubFetch(() => okJson('{"ok":true}'));
    await getLlmProvider(ISO_ENV, undefined, "plan").generate({ ...REQ, reasoningEffort: "low" });
    await getLlmProvider(
      { ...ISO_ENV, ISOQUANT_REASONING_CONTROL: "chat_template_kwargs" },
      undefined,
      "plan",
    ).generate({ ...REQ, reasoningEffort: "none" });
    await getLlmProvider(
      { ...ISO_ENV, ISOQUANT_REASONING_CONTROL: "none" },
      undefined,
      "critic",
    ).generate({ ...REQ, reasoningEffort: "high" });
    await getLlmProvider(ISO_ENV, undefined, "plan").generate(REQ);
    expect(captured[0]!.body.reasoning_effort).toBe("low");
    expect(captured[0]!.body).not.toHaveProperty("chat_template_kwargs");
    expect(captured[1]!.body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(captured[1]!.body).not.toHaveProperty("reasoning_effort");
    expect(captured[2]!.body).not.toHaveProperty("chat_template_kwargs");
    expect(captured[2]!.body).not.toHaveProperty("reasoning_effort");
    // No effort on the request (the gateway always sets one) → nothing sent.
    expect(captured[3]!.body).not.toHaveProperty("reasoning_effort");
  });

  it("strict parsing without JSON mode: one JSON object, bare or in one fence; anything else is invalid output", async () => {
    expect(parseStrictJsonReply('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseStrictJsonReply('```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseStrictJsonReply('  ```\n{"a":1}\n```  ')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseStrictJsonReply('Sure! {"a":1}')).toEqual({ ok: false });
    expect(parseStrictJsonReply('{"a":1} Hope this helps')).toEqual({ ok: false });
    expect(parseStrictJsonReply("[1,2]")).toEqual({ ok: false });
    expect(parseStrictJsonReply("{not json}")).toEqual({ ok: false });

    stubFetch(() => okJson('Here it is: {"ok":true}'));
    const prose = await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ);
    expect(prose).toMatchObject({ ok: false, reason: "invalid_output" });
    vi.unstubAllGlobals();
    stubFetch(() => okJson('{"ok":"yes"}'));
    const wrongShape = await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ);
    expect(wrongShape).toMatchObject({ ok: false, reason: "invalid_output" });
  });

  it("maps 429, policy refusals and other errors, and never leaks the key", async () => {
    const provider = getLlmProvider(ISO_ENV, undefined, "author");
    stubFetch(
      () =>
        new Response(JSON.stringify({ error: { message: "slow down" } }), {
          status: 429,
          headers: { "retry-after": "3" },
        }),
    );
    expect(await provider.generate(REQ)).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAfterMs: 3000,
    });
    vi.unstubAllGlobals();
    stubFetch(
      () =>
        new Response(
          JSON.stringify({ error: { code: "content_policy_violation", message: "no" } }),
          { status: 400 },
        ),
    );
    expect(await provider.generate(REQ)).toMatchObject({
      ok: false,
      reason: "refused",
      httpStatus: 400,
    });
    vi.unstubAllGlobals();
    stubFetch(
      () =>
        new Response(JSON.stringify({ error: { message: "bad key iso-test-key-1234567890" } }), {
          status: 401,
        }),
    );
    const res = await provider.generate(REQ);
    expect(res).toMatchObject({ ok: false, reason: "error", httpStatus: 401 });
    expect(JSON.stringify(res)).not.toContain("iso-test-key-1234567890");
  });
});

/**
 * A fake ISOQUANT endpoint for capture tests: answers each Chat Completions call with what the
 * mock provider returns for the purpose the system prompt belongs to.
 */
function fakeIsoquantEndpoint(): Captured[] {
  const mock = new MockProvider();
  const purposeOf = (system: string): LlmPurpose =>
    system.startsWith("You write learning material")
      ? "author"
      : system.startsWith("You are a careful learner")
        ? "solve_check"
        : system.startsWith("You review learning material")
          ? "critic"
          : system.startsWith("You plan a short learning path")
            ? "topic_map"
            : "topic_gate";
  const captured: Captured[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      messages: Array<{ content: string }>;
      max_tokens: number;
      temperature?: number;
    };
    captured.push({
      url,
      headers: init.headers as Record<string, string>,
      body: body as unknown as Record<string, unknown>,
    });
    const res = await mock.generate({
      purpose: purposeOf(body.messages[0]!.content),
      system: body.messages[0]!.content,
      input: body.messages[1]!.content,
      schema: z.unknown(),
      maxOutputTokens: body.max_tokens,
      timeoutMs: 5000,
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
    });
    return okJson(res.ok ? JSON.stringify(res.value) : "{}");
  });
  return captured;
}

describe("I14 through the ISOQUANT provider", () => {
  it("author, solver and critic bodies carry no learner data, and checks go to the checker model", async () => {
    const captured = fakeIsoquantEndpoint();
    const runner = {
      generate: <T>(req: GenerateRequest<T>) =>
        getLlmProvider(ISO_ENV, undefined, req.purpose).generate(req),
      moderate: async () => ({ ok: true, flagged: false }),
    };
    const res = await runPackAuthorPipeline({
      input: {
        gradeBand: 7,
        locale: "en-IN",
        topicTitle: "Volcanoes",
        conceptKey: "c1",
        conceptTitle: "Volcanoes: Core Building Blocks",
        studentTitle: "Core parts of Volcanoes",
        objective: "I can identify key parts in volcanoes.",
        earlierConcepts: [],
      },
      authorRunner: runner,
    });
    expect(res.status).toBe("ready");
    expect(captured.length).toBeGreaterThan(3);
    for (const call of captured) {
      const text = JSON.stringify(call.body);
      expect(text).not.toMatch(/\b(usr|stu|coh|ses|att|evt|wld)_[A-Za-z0-9]+/);
      expect(text).not.toMatch(/studentId|cohortId|displayName|email|snapshot/);
      const system = (call.body.messages as Array<{ content: string }>)[0]!.content;
      const checking =
        system.startsWith("You are a careful learner") ||
        system.startsWith("You review learning material");
      expect(call.body.model).toBe(checking ? "glm-5.3-flash" : "deepseek-v4.1-flash");
    }
  });
});

describe("provider terms (E2.3, H6)", () => {
  const TERMS = {
    PROVIDER_TERMS_PROVIDER: "ISOQUANT",
    PROVIDER_TERMS_NO_RETENTION: "true",
    PROVIDER_TERMS_NO_TRAINING: "true",
    PROVIDER_TERMS_CONFIRMED_ON: "2026-12-04",
    PROVIDER_TERMS_REGION: "India",
  };
  const NO_TERMS = Object.fromEntries(
    Object.entries(ISO_ENV).filter(([k]) => !k.startsWith("PROVIDER_TERMS_")),
  );

  it("reads the written terms", () => {
    expect(readProviderTerms(TERMS)).toEqual({
      provider: "isoquant",
      noRetention: true,
      noTraining: true,
      confirmedOn: "2026-12-04",
      region: "India",
      privacyPolicyUrl: null,
      policyCheckedOn: null,
    });
    expect(readProviderTerms({})).toEqual({
      provider: null,
      noRetention: false,
      noTraining: false,
      confirmedOn: null,
      region: null,
      privacyPolicyUrl: null,
      policyCheckedOn: null,
    });
    expect(readProviderTerms({ PROVIDER_TERMS_CONFIRMED_ON: "soon" }).confirmedOn).toBeNull();
    // Session 11: the privacy-policy URL the founders read (https only) and when they checked it.
    expect(
      readProviderTerms({
        ...TERMS,
        PROVIDER_TERMS_PRIVACY_URL: "https://isoquant.ai/privacy",
        PROVIDER_TERMS_POLICY_CHECKED_ON: "2026-12-06",
      }),
    ).toMatchObject({
      privacyPolicyUrl: "https://isoquant.ai/privacy",
      policyCheckedOn: "2026-12-06",
    });
    expect(
      readProviderTerms({
        PROVIDER_TERMS_PRIVACY_URL: "http://isoquant.ai/privacy",
        PROVIDER_TERMS_POLICY_CHECKED_ON: "last week",
      }),
    ).toMatchObject({ privacyPolicyUrl: null, policyCheckedOn: null });
  });

  it("ZDR is confirmed for ISOQUANT only by written no-retention and no-training terms with a date", () => {
    expect(readAiEnv({ ...NO_TERMS, ...TERMS }).zdrConfirmed).toBe(true);
    expect(isAiRuntimeEnabled({ ...NO_TERMS, ...TERMS })).toBe(true);
    const missing: Array<[string, Record<string, string>]> = [
      ["no terms at all", {}],
      ["another provider's terms", { ...TERMS, PROVIDER_TERMS_PROVIDER: "openai" }],
      ["retention not ruled out", { ...TERMS, PROVIDER_TERMS_NO_RETENTION: "false" }],
      ["training not ruled out", { ...TERMS, PROVIDER_TERMS_NO_TRAINING: "false" }],
      ["no confirmation date", { ...TERMS, PROVIDER_TERMS_CONFIRMED_ON: "" }],
    ];
    for (const [name, terms] of missing) {
      const env = { ...NO_TERMS, ...terms };
      expect(areProviderTermsConfirmed("isoquant", env), name).toBe(false);
      expect(readAiEnv(env).zdrConfirmed, name).toBe(false);
      expect(isAiRuntimeEnabled(env), name).toBe(false);
      // The old switches are no substitute for written terms.
      expect(
        isPlannerAiEnabled({ ...env, AI_ZDR_CONFIRMED: "true", AI_DPA_NO_RETENTION: "true" }),
        name,
      ).toBe(false);
    }
  });
});

describe("ISOQUANT settings (zero data retention, finish reason, usage)", () => {
  it("sends Isoquant-ZDR: required on every call, for every purpose and both models", async () => {
    const captured = stubFetch(() => okJson('{"ok":true}'));
    const purposes: LlmPurpose[] = [
      "plan",
      "plan_repair",
      "topic_gate",
      "topic_map",
      "author",
      "rephrase",
      "tutor",
      "solve_check",
      "solve_check_writer",
      "critic",
    ];
    for (const purpose of purposes) {
      await getLlmProvider(ISO_ENV, undefined, purpose).generate({ ...REQ, purpose });
    }
    expect(captured).toHaveLength(purposes.length);
    expect(new Set(captured.map((c) => c.body.model))).toEqual(
      new Set(["deepseek-v4.1-flash", "glm-5.3-flash"]),
    );
    expect(captured.every((c) => c.headers["Isoquant-ZDR"] === "required")).toBe(true);
  });

  it("treats ISOQUANT not honouring ZDR as a refusal and never retries without the header", async () => {
    const replies: Array<() => Response> = [
      () =>
        new Response(
          JSON.stringify({ error: { message: "ZDR cannot be honoured for this model" } }),
          {
            status: 400,
          },
        ),
      () =>
        new Response(JSON.stringify({ error: { code: "zero_data_retention_unavailable" } }), {
          status: 403,
        }),
      () => new Response("{}", { status: 412 }),
    ];
    for (const reply of replies) {
      const captured = stubFetch(reply);
      const res = await getLlmProvider(ISO_ENV, undefined, "author").generate({
        ...REQ,
        purpose: "author",
      });
      expect(res).toMatchObject({
        ok: false,
        reason: "refused",
        providerErrorCode: "zdr_not_honoured",
      });
      expect(captured).toHaveLength(1);
      vi.unstubAllGlobals();
    }
  });

  it("returns finish_reason (length = cut off) and reasoning-token usage", async () => {
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "length", message: { content: '{"ok":tr' } }],
            usage: { prompt_tokens: 10, completion_tokens: 200 },
          }),
          { status: 200 },
        ),
    );
    expect(await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ)).toMatchObject({
      ok: false,
      reason: "invalid_output",
      finishReason: "length",
    });
    vi.unstubAllGlobals();
    // Session 11: a cut-off reply is never parsed, even when what arrived happens to be valid JSON.
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "length", message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 200 },
          }),
          { status: 200 },
        ),
    );
    expect(await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ)).toEqual({
      ok: false,
      reason: "invalid_output",
      finishReason: "length",
      message: "Reply cut off at max_tokens (finish_reason length)",
    });
    vi.unstubAllGlobals();
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }],
            usage: {
              prompt_tokens: 10,
              completion_tokens: 90,
              completion_tokens_details: { reasoning_tokens: 70 },
            },
          }),
          { status: 200 },
        ),
    );
    expect(await getLlmProvider(ISO_ENV, undefined, "topic_gate").generate(REQ)).toEqual({
      ok: true,
      value: { ok: true },
      finishReason: "stop",
      usage: { inTok: 10, outTok: 90, reasoningTok: 70, reported: true },
    });
  });
});
