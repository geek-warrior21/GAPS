import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { MockProvider } from "@gaps/ai";
import {
  and,
  closeSqlClients,
  eq,
  events,
  getDb,
  gte,
  llmCalls,
  studentState,
  users,
} from "@gaps/db";
import { createModelCaller } from "./ai/gateway";

/**
 * Ported from open-topic.test.ts › "call accounting stores metadata only, never the prompt or the
 * output" (I7 rev 2 Part 0.6). The open-topic engine it exercised is deleted in I7; the gateway's
 * accounting is the single surviving path, so the invariant is proved on it directly (I5, §21:
 * "log metadata to llm_calls, never the prompt or output").
 */
describe("Model-call accounting stores metadata only (I5, SPEC §21 step 7)", () => {
  const db = getDb();
  const studentId = `stu_llmacc_${Date.now()}`;
  const marker = `unmistakable-topic-marker-${Date.now()}`;

  beforeAll(async () => {
    await db.insert(users).values({
      id: studentId,
      role: "student",
      displayName: "Accounting Learner",
      username: `llmacc_${Date.now()}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId, stateVersion: 0 });
  });

  afterAll(async () => {
    await closeSqlClients();
  });

  it("records purpose, provider, tokens and outcome, and never the prompt or the output", async () => {
    const startedAt = new Date(Date.now() - 1000);
    const caller = createModelCaller({ db, studentId, provider: new MockProvider() });
    await caller.generate({
      purpose: "topic_gate",
      system: `You check topics. ${marker}`,
      input: `<student_text>${marker}</student_text>`,
      schema: z.object({ decision: z.string() }).passthrough(),
      maxOutputTokens: 200,
      timeoutMs: 5000,
    });

    const added = await db.select().from(llmCalls).where(gte(llmCalls.createdAt, startedAt));
    expect(added.some((row) => row.purpose === "topic_gate")).toBe(true);
    // The table has no column that could hold a prompt or an output.
    expect(Object.keys(added[0]!).sort()).toEqual(
      [
        "costMicroInr",
        "createdAt",
        // E2 follow-ups: the provider's finish_reason ("stop", "length", …), never text.
        "finishReason",
        "id",
        "inputTokens",
        "latencyMs",
        "model",
        "outcome",
        "outputTokens",
        "provider",
        "purpose",
        // Session 11: request metadata from ISOQUANT (ids, status, codes, counts), never text.
        "requestId",
        "httpStatus",
        "errorCode",
        "reasoningTokens",
        "cachedInputTokens",
        "retryDecision",
      ].sort(),
    );
    // finish_reason is a short provider code, never model text.
    expect(
      added.every((row) => row.finishReason === null || /^[a-z_]{1,32}$/.test(row.finishReason)),
    ).toBe(true);
    const callEvents = await db
      .select()
      .from(events)
      .where(and(eq(events.studentId, studentId), eq(events.type, "ai_model_call")));
    expect(JSON.stringify([added, callEvents])).not.toContain(marker);
  });
});
