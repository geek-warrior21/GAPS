import { afterEach, describe, expect, it, vi } from "vitest";
import { formatModelListing, formatPingRows, runAiPing } from "./ping";

/**
 * `pnpm ai:ping` logic (E2.5) against a stubbed fetch and a fake `.invalid` host: no real call is
 * ever made. The script itself (scripts/ai-ping.ts) is never run by tests or agents.
 */
const ENV = {
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
  USD_INR: "1",
  LLM_PRICE_WRITER_INPUT_USD_PER_MTOK: "20",
  LLM_PRICE_WRITER_OUTPUT_USD_PER_MTOK: "80",
  LLM_PRICE_CHECKER_INPUT_USD_PER_MTOK: "10",
  LLM_PRICE_CHECKER_OUTPUT_USD_PER_MTOK: "40",
};

const ok = () =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: '{"reply":"OK"}' } }],
      usage: { prompt_tokens: 50, completion_tokens: 5 },
    }),
    { status: 200 },
  );

/** Session 11: GET /v1/models lists both configured ids (plus another). */
const models = () =>
  new Response(
    JSON.stringify({
      data: [{ id: "deepseek-v4.1-flash" }, { id: "glm-5.3-flash" }, { id: "other-model" }],
    }),
    { status: 200, headers: { "x-request-id": "req_models_1" } },
  );

type Handler = (url: string, init: RequestInit) => Promise<Response> | Response;
/** Answers GET /v1/models with `list`, and the chat calls with `chat`. */
const route =
  (chat: Handler, list: (init: RequestInit) => Response = models): Handler =>
  (url, init) =>
    String(url).endsWith("/models") && (init.method ?? "GET") === "GET"
      ? list(init)
      : chat(url, init);

afterEach(() => vi.unstubAllGlobals());

describe("ai:ping (E2.5)", () => {
  it("refuses in CI and without the keys, before any call", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await runAiPing({ ...ENV, CI: "true" })).toEqual({
      status: "refused",
      reason: "ai:ping never runs in CI.",
    });
    expect(await runAiPing({ ...ENV, ISOQUANT_API_KEY: "" })).toMatchObject({ status: "refused" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("asks each model once to reply OK, reporting model, latency, JSON mode and cost", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      route((_url, init) => {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return ok();
      }),
    );
    let t = 0;
    const out = await runAiPing(ENV, () => (t += 100));
    expect(out.status).toBe("done");
    if (out.status !== "done") return;
    expect(bodies.map((b) => b.model)).toEqual(["deepseek-v4.1-flash", "glm-5.3-flash"]);
    expect(
      bodies.every((b) => (b.response_format as { type: string }).type === "json_object"),
    ).toBe(true);
    expect(JSON.stringify(bodies)).toContain("Reply with OK");
    expect(out.rows).toEqual([
      {
        role: "writer",
        model: "deepseek-v4.1-flash",
        family: "deepseek",
        ok: true,
        latencyMs: 100,
        jsonMode: true,
        usageReported: true,
        reasoningTokens: null,
        finishReason: null,
        cachedInputTokens: null,
        requestId: null,
        listed: true,
        costInr: 0.0014,
        detail: "OK",
      },
      {
        role: "checker",
        model: "glm-5.3-flash",
        family: "glm",
        ok: true,
        latencyMs: 100,
        jsonMode: true,
        usageReported: true,
        reasoningTokens: null,
        finishReason: null,
        cachedInputTokens: null,
        requestId: null,
        listed: true,
        costInr: 0.0007,
        detail: "OK",
      },
    ]);
    const lines = formatPingRows(out.rows);
    expect(lines[0]).toContain(
      "deepseek-v4.1-flash (deepseek): OK · 100 ms · JSON mode yes · usage reported · reasoning tokens not reported · cached input tokens not reported · finish_reason none · ₹0.001400 · request none",
    );
    expect(lines.join("\n")).not.toContain("iso-test-key-1234567890");
  });

  it("sends the ZDR header and the role's reasoning effort, and reports usage, reasoning tokens and finish_reason", async () => {
    const seen: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      route((_url: string, init: RequestInit) => {
        seen.push({
          headers: init.headers as Record<string, string>,
          body: JSON.parse(String(init.body)) as Record<string, unknown>,
        });
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: '{"reply":"OK"}' } }],
            usage: {
              prompt_tokens: 50,
              completion_tokens: 40,
              completion_tokens_details: { reasoning_tokens: 35 },
            },
          }),
          { status: 200 },
        );
      }),
    );
    const out = await runAiPing(ENV);
    expect(seen.every((c) => c.headers["Isoquant-ZDR"] === "required")).toBe(true);
    expect(seen.map((c) => [c.body.reasoning_effort, c.body.max_tokens])).toEqual([
      ["low", 20 + 2048],
      ["low", 20 + 2048],
    ]);
    expect(
      out.status === "done" &&
        out.rows.map((r) => [r.usageReported, r.reasoningTokens, r.finishReason]),
    ).toEqual([
      [true, 35, "stop"],
      [true, 35, "stop"],
    ]);
  });

  it("detects a model without JSON mode (400 on response_format) and retries without it", async () => {
    vi.stubGlobal(
      "fetch",
      route((_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { model: string; response_format?: unknown };
        if (body.model === "glm-5.3-flash" && body.response_format) {
          return new Response(
            JSON.stringify({ error: { message: "response_format not supported" } }),
            { status: 400 },
          );
        }
        return ok();
      }),
    );
    const out = await runAiPing(ENV);
    expect(out.status === "done" && out.rows.map((r) => [r.role, r.ok, r.jsonMode])).toEqual([
      ["writer", true, true],
      ["checker", true, false],
    ]);
  });

  it("lists the key's models first (GET /v1/models, ZDR header) and confirms both configured ids", async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    const listCalls: Array<Record<string, string>> = [];
    vi.stubGlobal(
      "fetch",
      route(
        (url, init) => {
          calls.push({
            url,
            method: init.method ?? "GET",
            headers: init.headers as Record<string, string>,
          });
          return ok();
        },
        (init) => {
          listCalls.push(init.headers as Record<string, string>);
          return models();
        },
      ),
    );
    const out = await runAiPing(ENV);
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]!["Isoquant-ZDR"]).toBe("required");
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.headers["Isoquant-ZDR"] === "required")).toBe(true);
    expect(out.status === "done" && out.listing).toEqual({
      ok: true,
      httpStatus: 200,
      requestId: "req_models_1",
      count: 3,
    });
    if (out.status !== "done") return;
    expect(out.rows.map((r) => r.listed)).toEqual([true, true]);
    expect(formatModelListing(out.listing, out.rows)).toBe(
      "models  GET /v1/models: 3 available · both configured models listed · request req_models_1",
    );
  });

  it("flags a configured model the key cannot use, and a failed listing", async () => {
    vi.stubGlobal(
      "fetch",
      route(
        () => ok(),
        () =>
          new Response(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }), {
            status: 200,
          }),
      ),
    );
    const out = await runAiPing(ENV);
    if (out.status !== "done") throw new Error("expected done");
    expect(out.rows.map((r) => [r.role, r.listed])).toEqual([
      ["writer", true],
      ["checker", false],
    ]);
    expect(formatModelListing(out.listing, out.rows)).toContain("NOT listed: glm-5.3-flash");

    vi.stubGlobal(
      "fetch",
      route(
        () => ok(),
        () =>
          new Response(JSON.stringify({ error: { message: "bad key iso-test-key-1234567890" } }), {
            status: 401,
            headers: { "x-request-id": "req_models_401" },
          }),
      ),
    );
    const failed = await runAiPing(ENV);
    if (failed.status !== "done") throw new Error("expected done");
    expect(failed.listing).toEqual({
      ok: false,
      httpStatus: 401,
      requestId: "req_models_401",
      count: 0,
    });
    expect(failed.rows.map((r) => r.listed)).toEqual([null, null]);
    const line = formatModelListing(failed.listing, failed.rows);
    expect(line).toBe("models  GET /v1/models FAILED (HTTP 401) · request req_models_401");
    expect(line).not.toContain("iso-test-key-1234567890");
  });

  it("reports the request id and the reasoning and cached input tokens of each call", async () => {
    vi.stubGlobal(
      "fetch",
      route((_url, init) => {
        const body = JSON.parse(String(init.body)) as { model: string };
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: '{"reply":"OK"}' } }],
            usage: {
              prompt_tokens: 50,
              completion_tokens: 40,
              completion_tokens_details: { reasoning_tokens: 30 },
              prompt_tokens_details: { cached_tokens: 32 },
            },
          }),
          { status: 200, headers: { "x-request-id": `req_${body.model}` } },
        );
      }),
    );
    const out = await runAiPing(ENV);
    if (out.status !== "done") throw new Error("expected done");
    expect(out.rows.map((r) => [r.requestId, r.reasoningTokens, r.cachedInputTokens])).toEqual([
      ["req_deepseek-v4.1-flash", 30, 32],
      ["req_glm-5.3-flash", 30, 32],
    ]);
    // Cached input bills at the cached price (unset here, so the published DeepSeek ₹ rate at
    // USD_INR 1): 18 × 20 + 32 × 0.005 + 40 × 80 micro-₹, rounded up.
    expect(out.rows[0]!.costInr).toBe(Math.ceil(18 * 20 + 32 * 0.005 + 40 * 80) / 1_000_000);
    const lines = formatPingRows(out.rows);
    expect(lines[0]).toContain("reasoning tokens 30 · cached input tokens 32");
    expect(lines[0]).toContain("request req_deepseek-v4.1-flash");
  });

  it("reports a failing model without leaking the key", async () => {
    vi.stubGlobal(
      "fetch",
      route(
        () =>
          new Response(JSON.stringify({ error: { message: "bad key iso-test-key-1234567890" } }), {
            status: 401,
          }),
      ),
    );
    const out = await runAiPing(ENV);
    expect(out.status).toBe("done");
    if (out.status !== "done") return;
    expect(out.rows.every((r) => !r.ok && r.detail === "error (HTTP 401)")).toBe(true);
    expect(JSON.stringify(out) + formatPingRows(out.rows).join("\n")).not.toContain(
      "iso-test-key-1234567890",
    );
  });
});
