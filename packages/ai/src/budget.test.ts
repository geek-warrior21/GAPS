import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BudgetedProvider, CallBudgetTracker } from "./budget";
import { MockProvider } from "./providers/mock";
import type { GenerateRequest } from "./types";

const SimpleSchema = z.object({
  message: z.string(),
  actionType: z.string().optional(),
});

describe("CallBudgetTracker", () => {
  it("enforces maxCalls cap and blocks third request before dispatch", () => {
    const tracker = new CallBudgetTracker({ maxCalls: 2 });
    expect(tracker.isBudgetExhausted()).toBe(false);

    // Call 1
    const call1 = tracker.acquireCall();
    expect(call1.ok).toBe(true);
    expect(tracker.getStatus().callsMade).toBe(1);
    expect(tracker.isBudgetExhausted()).toBe(false);

    // Call 2
    const call2 = tracker.acquireCall();
    expect(call2.ok).toBe(true);
    expect(tracker.getStatus().callsMade).toBe(2);
    expect(tracker.isBudgetExhausted()).toBe(true);

    // Call 3: must be blocked
    const call3 = tracker.acquireCall();
    expect(call3.ok).toBe(false);
    if (!call3.ok) {
      expect(call3.reason).toBe("budget_exceeded");
      expect(call3.message).toContain("Call budget cap reached");
    }
    // Call count remains 2
    expect(tracker.getStatus().callsMade).toBe(2);
  });

  it("aggregates token usage accurately", () => {
    const tracker = new CallBudgetTracker({ maxCalls: 5 });
    tracker.recordUsage({ inTok: 120, outTok: 45 });
    tracker.recordUsage({ inTok: 80, outTok: 30 });

    const status = tracker.getStatus();
    expect(status.inTokens).toBe(200);
    expect(status.outTokens).toBe(75);
    expect(status.totalTokens).toBe(275);
  });

  it("blocks calls if maxElapsedMs is exceeded", () => {
    const tracker = new CallBudgetTracker({ maxCalls: 5, maxElapsedMs: 1 });
    // Artificially simulate delay by overriding Date.now or small timeout
    const start = Date.now();
    while (Date.now() - start < 5) {
      // spin 5ms
    }

    const res = tracker.acquireCall();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("timeout");
      expect(res.message).toContain("Elapsed time limit");
    }
  });

  it("rejects maxCalls less than 1", () => {
    expect(() => new CallBudgetTracker({ maxCalls: 0 })).toThrow("requires maxCalls >= 1");
  });
});

describe("BudgetedProvider", () => {
  it("allows 2 calls and blocks the 3rd request before dispatching to inner provider", async () => {
    const mock = new MockProvider();
    const generateSpy = vi.spyOn(mock, "generate");

    const tracker = new CallBudgetTracker({ maxCalls: 2 });
    const budgeted = new BudgetedProvider(mock, tracker);

    const req: GenerateRequest<{ message: string; actionType?: string }> = {
      purpose: "tutor",
      system: "system",
      input: "input",
      schema: SimpleSchema,
      maxOutputTokens: 200,
      timeoutMs: 1000,
    };

    // Call 1: dispatches to mock
    const r1 = await budgeted.generate(req);
    expect(r1.ok).toBe(true);
    expect(generateSpy).toHaveBeenCalledTimes(1);
    expect(tracker.getStatus().callsMade).toBe(1);

    // Call 2: dispatches to mock
    const r2 = await budgeted.generate(req);
    expect(r2.ok).toBe(true);
    expect(generateSpy).toHaveBeenCalledTimes(2);
    expect(tracker.getStatus().callsMade).toBe(2);

    // Call 3: blocked before dispatch!
    const r3 = await budgeted.generate(req);
    expect(r3.ok).toBe(false);
    if (!r3.ok) {
      expect(r3.reason).toBe("budget_exceeded");
      expect(r3.message).toContain("Call budget cap reached");
    }
    // Spy must NOT have been called a 3rd time
    expect(generateSpy).toHaveBeenCalledTimes(2);
  });

  it("bounds output tokens when maxOutputTokens is configured", async () => {
    const mock = new MockProvider();
    const generateSpy = vi.spyOn(mock, "generate");

    const tracker = new CallBudgetTracker({ maxCalls: 2, maxOutputTokens: 150 });
    const budgeted = new BudgetedProvider(mock, tracker);

    const req: GenerateRequest<{ message: string; actionType?: string }> = {
      purpose: "tutor",
      system: "system",
      input: "input",
      schema: SimpleSchema,
      maxOutputTokens: 2000,
      timeoutMs: 1000,
    };

    await budgeted.generate(req);
    expect(generateSpy).toHaveBeenCalledTimes(1);
    const passedReq = generateSpy.mock.calls[0]?.[0];
    expect(passedReq?.maxOutputTokens).toBe(150);
  });

  it("shares budget across multiple fallback providers and counts retries", async () => {
    const p1 = new MockProvider();
    const p2 = new MockProvider();
    const p1Spy = vi.spyOn(p1, "generate");
    const p2Spy = vi.spyOn(p2, "generate");

    const sharedTracker = new CallBudgetTracker({ maxCalls: 2 });
    const b1 = new BudgetedProvider(p1, sharedTracker);
    const b2 = new BudgetedProvider(p2, sharedTracker);

    const req: GenerateRequest<{ message: string; actionType?: string }> = {
      purpose: "tutor",
      system: "system",
      input: "input",
      schema: SimpleSchema,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    };

    // Provider 1 takes call 1
    const r1 = await b1.generate(req);
    expect(r1.ok).toBe(true);
    expect(p1Spy).toHaveBeenCalledTimes(1);

    // Fallback Provider 2 takes call 2
    const r2 = await b2.generate(req);
    expect(r2.ok).toBe(true);
    expect(p2Spy).toHaveBeenCalledTimes(1);

    // Call 3 on Provider 1 is blocked
    const r3 = await b1.generate(req);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toBe("budget_exceeded");
    expect(p1Spy).toHaveBeenCalledTimes(1);

    // Call 3 on Provider 2 is also blocked
    const r4 = await b2.generate(req);
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.reason).toBe("budget_exceeded");
    expect(p2Spy).toHaveBeenCalledTimes(1);
  });
});
