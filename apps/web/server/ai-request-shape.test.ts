import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  JSON_SCHEMA_PURPOSES,
  REASONING_BY_FAMILY,
  ROLE_MAP,
  roleOutputCap,
  type LlmPurpose,
} from "@gaps/ai";
import { aiBudgetMonths, and, eq, getDb, gte, llmCalls, lt } from "@gaps/db";
import { createModelCaller } from "./ai/gateway";
import { log } from "./log";

/**
 * Session 11, task 9: the request shape of every role on ISOQUANT, from the bodies and headers the
 * gateway really sends (fetch is stubbed; no real model call): model, one explicit max_tokens (no
 * aliases), a reasoning effort the model takes, response_format, include_reasoning false, no
 * streaming, and the ZDR and Tag headers. Plus what llm_calls keeps (metadata only).
 */

const ISO_ENV = {
  LLM_PROVIDER: "isoquant",
  ISOQUANT_BASE_URL: "https://isoquant.invalid/v1",
  ISOQUANT_API_KEY: "iso-test-key-1234567890",
  LLM_MODEL_WRITER: "deepseek-v4.1-flash-1017-fast",
  LLM_MODEL_CHECKER: "glm-5.3-flash",
  PROVIDER_TERMS_PROVIDER: "isoquant",
  PROVIDER_TERMS_NO_RETENTION: "true",
  PROVIDER_TERMS_NO_TRAINING: "true",
  PROVIDER_TERMS_CONFIRMED_ON: "2026-12-06",
};

const SECRET_PROMPT = "PROMPT-TEXT-THAT-MUST-NOT-BE-STORED";
const SECRET_REASONING = "REASONING-TEXT-THAT-MUST-NOT-BE-STORED";
const ALL_PURPOSES = Object.keys(ROLE_MAP) as LlmPurpose[];

interface Captured {
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
}

function stubIsoquant(): Captured[] {
  const captured: Captured[] = [];
  let n = 0;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    captured.push({
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    });
    n += 1;
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { content: '{"ok":true}', reasoning_content: SECRET_REASONING },
          },
        ],
        usage: {
          prompt_tokens: 900,
          completion_tokens: 120,
          completion_tokens_details: { reasoning_tokens: 80 },
          prompt_tokens_details: { cached_tokens: 640 },
        },
      }),
      { status: 200, headers: { "x-request-id": `req_shape_${n}` } },
    );
  });
  return captured;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ISOQUANT request shape for every role (Session 11)", () => {
  it("model, one max_tokens, a valid effort, response_format, include_reasoning false, no stream, ZDR and Tag", async () => {
    const db = getDb();
    const now = new Date("2025-05-10T06:00:00Z");
    const from = new Date("2025-04-30T18:30:00Z"); // 1 May 2025, 00:00 IST
    const to = new Date("2025-05-31T18:30:00Z"); // 1 June 2025, 00:00 IST: only this test's fake month
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-05"));
    const captured = stubIsoquant();
    const logged: string[] = [];
    for (const level of ["info", "warn", "error"] as const) {
      vi.spyOn(log, level).mockImplementation((event: string, meta?: unknown) => {
        logged.push(JSON.stringify([event, meta]));
      });
    }
    const caller = createModelCaller({ db, env: ISO_ENV, now: () => now });

    for (const purpose of ALL_PURPOSES) {
      const res = await caller.generate({
        purpose,
        system: `${SECRET_PROMPT} system`,
        input: `${SECRET_PROMPT} input`,
        schema: z.object({ ok: z.boolean() }),
        maxOutputTokens: 5000,
        timeoutMs: 60_000,
      });
      expect(res, purpose).toMatchObject({ ok: true, value: { ok: true } });
      // The reasoning text never reaches the caller.
      expect(JSON.stringify(res)).not.toContain(SECRET_REASONING);
    }

    expect(captured).toHaveLength(ALL_PURPOSES.length);
    captured.forEach(({ headers, body }, i) => {
      const purpose = ALL_PURPOSES[i]!;
      const checker = ROLE_MAP[purpose] === "checker";
      const family = checker ? "glm" : "deepseek";
      // Model by role.
      expect(body.model, purpose).toBe(checker ? "glm-5.3-flash" : "deepseek-v4.1-flash-1017-fast");
      // Exactly one explicit max_tokens (no alias), = the role's budget + its reasoning allowance.
      expect(body).not.toHaveProperty("max_completion_tokens");
      expect(body).not.toHaveProperty("max_output_tokens");
      const visible = Math.min(5000, roleOutputCap(purpose, ISO_ENV) ?? 5000);
      expect(body.max_tokens, purpose).toBe(visible + 2048);
      // A reasoning effort the model takes.
      expect(REASONING_BY_FAMILY[family]!.efforts, purpose).toContain(body.reasoning_effort);
      // response_format: json_schema for the JSON roles, none for the others (JSON-mode flags off).
      if (JSON_SCHEMA_PURPOSES.includes(purpose)) {
        expect(body.response_format, purpose).toMatchObject({
          type: "json_schema",
          json_schema: { name: `gaps_${purpose}` },
        });
      } else {
        expect(body, purpose).not.toHaveProperty("response_format");
      }
      expect(body.include_reasoning, purpose).toBe(false);
      // No streaming to anyone: replies arrive whole and are checked before use.
      expect(body.stream, purpose).toBe(false);
      expect(headers["Isoquant-ZDR"], purpose).toBe("required");
      // Tag names the kind of call only: never a learner, session or class id.
      expect(headers.Tag, purpose).toBe(`gaps_${purpose}`);
      expect(headers.Tag).toMatch(/^gaps_[a-z_]{1,58}$/);
    });

    // llm_calls keeps metadata: request id, status, model, usage with reasoning and cached
    // tokens, the retry decision. Never the prompt, the output or the reasoning text.
    const rows = await db
      .select()
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    expect(rows).toHaveLength(ALL_PURPOSES.length);
    for (const row of rows) {
      expect(row).toMatchObject({
        outcome: "ok",
        httpStatus: 200,
        inputTokens: 900,
        outputTokens: 120,
        reasoningTokens: 80,
        cachedInputTokens: 640,
        retryDecision: "none",
        errorCode: null,
      });
      expect(row.requestId).toMatch(/^req_shape_\d+$/);
      expect(JSON.stringify(row)).not.toContain(SECRET_PROMPT);
      expect(JSON.stringify(row)).not.toContain(SECRET_REASONING);
      expect(JSON.stringify(row)).not.toContain('{"ok":true}');
    }
    expect(logged.join("\n")).not.toContain(SECRET_REASONING);
    expect(logged.join("\n")).not.toContain(SECRET_PROMPT);
    await db.delete(llmCalls).where(and(gte(llmCalls.createdAt, from), lt(llmCalls.createdAt, to)));
    await db.delete(aiBudgetMonths).where(eq(aiBudgetMonths.month, "2025-05"));
  });
});
