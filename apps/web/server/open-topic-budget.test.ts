import { describe, expect, it, vi } from "vitest";
import {
  BudgetedProvider,
  CallBudgetTracker,
  GroqProvider,
  MockProvider,
  getLlmProvider,
} from "@gaps/ai";
import { OpenTopicEngine } from "./open-topic/engine";
import { advanceOpenLesson, initialOpenState } from "./open-topic/advance";
import { gradeOpenStep, resolveOpenStep } from "./open-topic/machine";
import { runSyntheticLesson, syntheticAnswer } from "./open-topic/simulate";

describe("Open-Topic Budget & Cap Enforcement", () => {
  it("enforces 2-call cap, allows opening and follow-up, and blocks 3rd call before dispatch", async () => {
    const mock = new MockProvider();
    const generateSpy = vi.spyOn(mock, "generate");

    const budget = new CallBudgetTracker({ maxCalls: 2 });
    const budgeted = new BudgetedProvider(mock, budget);
    const engine = new OpenTopicEngine(
      {
        providerName: budgeted.name,
        model: "mock",
        generate: (req) => budgeted.generate(req),
      },
      5000,
    );

    const run = await runSyntheticLesson(engine, {
      topic: "photosynthesis",
      level: 7,
      profile: "struggling",
    });

    // 1. Opening was accepted
    expect(run.state).not.toBeNull();
    expect(run.state?.title).toContain("Photosynthesis");

    // 2. Budget tracker recorded exactly 2 calls
    const status = budget.getStatus();
    expect(status.callsMade).toBe(2);
    expect(status.isExhausted).toBe(true);

    // 3. Mock provider was dispatched to exactly twice (call 1: opening, call 2: follow-up)
    expect(generateSpy).toHaveBeenCalledTimes(2);

    // 4. When 3rd call was attempted by the simulation loop, it was blocked before dispatch
    expect(run.outcome).toBe("waiting_for_provider");
    expect(run.detail).toContain("provider:budget_exceeded");
    expect(run.detail).toContain("Call budget cap reached");

    // 5. Steps were recorded and preserved in state
    const steps = run.state?.steps ?? [];
    expect(steps.length).toBeGreaterThanOrEqual(4); // 3 from opening plan + 1 follow-up diagnostic probe
    const followUp = steps[3];
    expect(followUp?.action).toBe("independent_check");
    expect(followUp?.role).toBe("diagnostic");

    // 6. Token usage was recorded
    expect(status.inTokens).toBeGreaterThan(0);
    expect(status.outTokens).toBeGreaterThan(0);
  });

  it("counts retries against the same cap: opening retry consumes call 2 and blocks follow-up", async () => {
    let callIndex = 0;
    // Attempt 1: model returns plan rejected by server validation (multi-step opening without independent_check)
    // Attempt 2: model corrects and returns valid plan (consuming call 2)
    // Subsequent step attempt is blocked before dispatch because budget is exhausted
    const mock = new MockProvider();
    vi.spyOn(mock, "generate").mockImplementation(async (req) => {
      callIndex += 1;
      if (callIndex === 1 && req.purpose === "lesson_open") {
        return {
          ok: true,
          value: {
            kind: "plan",
            title: "Photosynthesis",
            subject: "science",
            learningGoal: "Understand photosynthesis",
            proposedPrerequisites: [],
            suspectedMisconceptions: [],
            opening: [
              {
                action: "explain",
                activity: {
                  id: "act_1",
                  type: "intro",
                  title: "Intro",
                  instructions: "Read",
                  config: { type: "intro", headline: "Topic", body: "Explanation" },
                },
                rationale: "Intro",
              },
              {
                action: "explore",
                activity: {
                  id: "act_2",
                  type: "predict_and_observe",
                  title: "Predict",
                  instructions: "Predict",
                  config: {
                    type: "predict_and_observe",
                    prompt: "Question",
                    predictionChoices: [
                      { id: "a", text: "A", isExpected: true },
                      { id: "b", text: "B" },
                    ],
                    observationReveal: { expectedObservation: "A", explanation: "Obs" },
                  },
                },
                rationale: "Predict",
              },
            ],
          },
          usage: { inTok: 50, outTok: 50 },
        };
      }
      return new MockProvider().generate(req);
    });

    const budget = new CallBudgetTracker({ maxCalls: 2 });
    const budgeted = new BudgetedProvider(mock, budget);
    const engine = new OpenTopicEngine(
      {
        providerName: budgeted.name,
        model: "mock",
        generate: (req) => budgeted.generate(req),
      },
      5000,
    );

    const run = await runSyntheticLesson(engine, {
      topic: "photosynthesis",
      level: 7,
      profile: "struggling",
    });

    // Opening consumed both calls (attempt 1 rejected by validation, attempt 2 succeeded with correction)
    expect(budget.getStatus().callsMade).toBe(2);

    // Then when step advancement needed the next step, it was blocked before dispatch
    expect(run.outcome).toBe("waiting_for_provider");
    expect(run.detail).toContain("provider:budget_exceeded");
  });

  it("retains progress on rate limits and exposes retry time in developer reason", async () => {
    const rateLimitedMock = new MockProvider({ fault: "rate_limited" });
    const engine = new OpenTopicEngine(
      {
        providerName: "mock",
        model: "mock",
        generate: (req) => rateLimitedMock.generate(req),
      },
      5000,
    );

    const run = await runSyntheticLesson(engine, {
      topic: "photosynthesis",
      level: 7,
      profile: "struggling",
    });

    // Opening fails cleanly with rate_limited
    expect(run.outcome).toBe("opening_failed");
    expect(run.detail).toContain("provider: rate_limited");

    // Test advanceOpenLesson retaining progress when rate limit occurs mid-lesson
    const normalEngine = new OpenTopicEngine(
      {
        providerName: "mock",
        model: "mock",
        generate: (req) => new MockProvider().generate(req),
      },
      5000,
    );
    const validPlan = await normalEngine.planOpening({
      topic: "states of matter",
      level: 6,
      sources: { references: [], packs: [] },
      allowedSimulations: [],
      learnerEvidence: [],
    });
    expect(validPlan.kind).toBe("plan");
    if (validPlan.kind !== "plan") return;

    const state = initialOpenState({
      topic: "states of matter",
      level: 6,
      plan: validPlan,
      sources: [],
      generator: { provider: "mock", model: "mock" },
    });

    // Advance first step (from opening queue)
    const adv1 = await advanceOpenLesson(state, async () => engine);
    expect(adv1.waiting).toBe(false);

    // Solve step 1 with incorrect answer to trigger policy generate
    const step1 = adv1.state.steps[0]!;
    const graded = gradeOpenStep(step1, syntheticAnswer(step1, "struggling", 0));
    const resolvedState = resolveOpenStep(adv1.state, { acknowledged: true }, graded);

    // Next step advancement with empty queue calls engine.nextStep which encounters rateLimitedMock
    const clearedState = { ...resolvedState, queue: [] };
    const adv2 = await advanceOpenLesson(clearedState, async () => engine);
    expect(adv2.waiting).toBe(true);
    if (adv2.waiting) {
      expect(adv2.reason).toContain("provider:rate_limited (retry in 60s)");
    }
    // Progress is completely retained in state
    expect(adv2.state.steps.length).toBe(1);
    expect(adv2.state.awaitingNextStep).toBe(true);
  });
});

describe("Groq Connection & Secret Isolation", () => {
  it("explicitly maps GROQ_API_KEY for groq and never uses OPENAI_API_KEY", () => {
    // 1. Groq provider configured with GROQ_API_KEY
    const groqProvider = getLlmProvider({
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: "gsk_test_groq_key_987",
      OPENAI_API_KEY: "sk_openai_should_not_be_used",
    });
    expect(groqProvider.name).toBe("groq");
    expect(groqProvider).toBeInstanceOf(GroqProvider);
    if (groqProvider instanceof GroqProvider) {
      expect(groqProvider.baseUrl).toBe("https://api.groq.com/openai/v1");
      expect(groqProvider.model).toBe("llama-3.3-70b-versatile");
    }

    // 2. OpenAI provider configured with OPENAI_API_KEY
    const openAiProvider = getLlmProvider({
      LLM_PROVIDER: "openai",
      OPENAI_API_KEY: "sk_test_openai_key_123",
      GROQ_API_KEY: "gsk_groq_should_not_be_used",
    });
    expect(openAiProvider.name).toBe("openai");

    // 3. Groq without GROQ_API_KEY falls back to DisabledProvider even if OPENAI_API_KEY is present
    const disabledGroq = getLlmProvider({
      LLM_PROVIDER: "groq",
      OPENAI_API_KEY: "sk_openai_present_but_groq_missing",
    });
    expect(disabledGroq.name).toBe("disabled");

    // 4. Disabled provider by default
    const disabledDefault = getLlmProvider({});
    expect(disabledDefault.name).toBe("disabled");
  });
});
