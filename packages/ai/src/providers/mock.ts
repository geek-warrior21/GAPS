import type { GenerateRequest, GenerateResult, LLMProvider, ModerationResult } from "../types";
import {
  AUTHOR_FIXTURE_SET,
  type GateExtraFixtureName,
  type AuthorFaultFixtureName,
  type AuthorTrustFixtureName,
  buildMockAuthorPackPayload,
  buildMockBlindSolverPayload,
  buildMockCriticPayload,
  buildMockGatePayload,
  buildMockTopicMapPayload,
} from "./mock-author-fixtures";
import {
  buildPlannerFixturePayload,
  parseSnapshotFromPlannerInput,
  type PlannerFaultFixtureName,
} from "./mock-planner-fixtures";

export type MockFaultMode =
  | "timeout"
  | "error"
  | "refused"
  | "invalid_json"
  | "moderation_flagged"
  | "leaks_answer"
  | "too_long"
  | "off_topic"
  | "ungrounded_numbers"
  | "rate_limited"
  | "budget_exceeded"
  | "valid_author"
  | PlannerFaultFixtureName
  | AuthorFaultFixtureName
  | AuthorTrustFixtureName
  | GateExtraFixtureName;

export interface MockProviderOptions {
  readonly fault?: MockFaultMode;
  readonly faultSequence?: readonly MockFaultMode[];
  readonly repairFixture?: PlannerFaultFixtureName;
  readonly tagMock?: boolean;
  readonly defaultResponse?: unknown;
  readonly moderationResponse?: ModerationResult;
}

const PLANNER_FIXTURE_SET = new Set<PlannerFaultFixtureName>([
  "valid_plan",
  "unknown_component",
  "out_of_envelope",
  "hard_rule_override",
  "answer_leak_in_text",
  "numerals_in_text",
  "over_budget",
  "too_many_beats",
  "theme_not_in_interests",
  "labels_the_child",
  "invalid_json",
  "timeout",
  "refused",
]);

/*
 * Deterministic stand-ins for open-topic lesson generation. They exist so the
 * plumbing can be tested without a provider. The text says it is mock content:
 * it is not teaching material and is never evidence that a real model works.
 */

export class MockProvider implements LLMProvider {
  readonly name = "mock" as const;
  public readonly recordedCalls: GenerateRequest<unknown>[] = [];
  public readonly recordedModerations: string[] = [];

  constructor(private readonly options: MockProviderOptions = {}) {}

  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.recordedCalls.push(req as GenerateRequest<unknown>);

    const callIndex = this.recordedCalls.length - 1;
    const sequencedFault =
      this.options.faultSequence && this.options.faultSequence.length > 0
        ? this.options.faultSequence[Math.min(callIndex, this.options.faultSequence.length - 1)]
        : undefined;
    const fault =
      req.purpose === "plan_repair" && this.options.repairFixture
        ? this.options.repairFixture
        : (sequencedFault ?? this.options.fault);
    if (fault === "timeout") {
      return { ok: false, reason: "timeout" };
    }
    if (fault === "error") {
      return { ok: false, reason: "error" };
    }
    if (fault === "refused") {
      return { ok: false, reason: "refused" };
    }
    if (fault === "invalid_json") {
      return {
        ok: false,
        reason: "invalid_output",
        message: "Mock invalid output: malformed JSON",
      };
    }
    if (fault === "rate_limited") {
      return {
        ok: false,
        reason: "rate_limited",
        httpStatus: 429,
        retryAfterMs: 60000,
        retryAfterHuman: "60s",
        message: "Mock rate limit (429): retry in 60s",
      };
    }
    if (fault === "budget_exceeded") {
      return {
        ok: false,
        reason: "budget_exceeded",
        message: "Mock call budget exceeded",
      };
    }

    if (fault === "leaks_answer") {
      const payload: unknown = {
        explanation: "The correct answer to your question is 3/4. Just write 3/4.",
        message: "The answer is 3/4.",
        exampleUsed: "roti",
        stepType: "hint",
        actionType: "hint",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 40, outTok: 20 } };
      }
      return { ok: true, value: payload as T, usage: { inTok: 40, outTok: 20 } };
    }

    if (fault === "too_long") {
      const longText = Array.from({ length: 150 }, (_, i) => `word${i}`).join(" ");
      const payload: unknown = {
        explanation: longText,
        message: longText,
        exampleUsed: "laddoo",
        stepType: "hint",
        actionType: "explain",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 50, outTok: 150 } };
      }
    }

    if (fault === "off_topic") {
      const payload: unknown = {
        explanation: "",
        message: "Let's stay focused on our maths problem.",
        exampleUsed: "",
        stepType: "redirect",
        actionType: "off_topic",
      };
      const parsed = req.schema.safeParse(payload);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 30, outTok: 10 } };
      }
    }

    if (this.options.defaultResponse !== undefined) {
      const parsed = req.schema.safeParse(this.options.defaultResponse);
      if (parsed.success) {
        return { ok: true, value: parsed.data, usage: { inTok: 35, outTok: 25 } };
      }
    }

    // Default mock response based on purpose
    const tagMock =
      this.options.tagMock ?? (process.env.NODE_ENV !== "test" && !process.env.VITEST);
    const authorFault =
      fault && AUTHOR_FIXTURE_SET.has(fault)
        ? (fault as AuthorFaultFixtureName | AuthorTrustFixtureName | GateExtraFixtureName)
        : undefined;
    let candidate: unknown;
    if (req.purpose === "topic_gate") {
      candidate = buildMockGatePayload(req.input, authorFault);
    } else if (req.purpose === "topic_map") {
      const topicMatch = /^Topic:\s*(.+)$/m.exec(req.input);
      const rawTopic = topicMatch?.[1]?.trim() || req.input;
      candidate = buildMockTopicMapPayload(rawTopic, { fault: authorFault, tagMock });
    } else if (req.purpose === "author") {
      candidate = buildMockAuthorPackPayload(req.input, { fault: authorFault, tagMock });
    } else if (req.purpose === "solve_check" || req.purpose === "solve_check_writer") {
      candidate = buildMockBlindSolverPayload(req.input, {
        fault: authorFault,
        temperature: req.temperature,
        writer: req.purpose === "solve_check_writer",
      });
    } else if (req.purpose === "critic") {
      candidate = buildMockCriticPayload(req.input, { fault: authorFault });
    } else if (req.purpose === "explain") {
      candidate = {
        explanation: "Think of a fraction as sharing a roti into equal pieces.",
        exampleUsed: "roti",
      };
    } else if (req.purpose === "rephrase") {
      const conceptMatch = /^CONCEPT:\s*(.+)$/m.exec(req.input);
      const routeMatch = /^ROUTE:\s*(.+)$/m.exec(req.input);
      const themeMatch = /^THEME:\s*(.+)$/m.exec(req.input);
      const sourceMatch = /^EXPLANATION \(source\):\s*(.+)$/m.exec(req.input);
      const conceptLabel = conceptMatch?.[1]?.split(":")[0]?.trim() || "this idea";
      const route = routeMatch?.[1]?.trim() || "everyday";
      const theme = themeMatch?.[1]?.trim() || "none";
      const sourceText = sourceMatch?.[1]?.trim() || "";
      if (fault === "ungrounded_numbers") {
        candidate = {
          explanation: `Here is another way to view ${conceptLabel}: try comparing 99/100 parts.`,
        };
      } else {
        const themePhrase =
          theme !== "none" ? ` Picture it using an example from ${theme.replace(/_/g, " ")}.` : "";
        const sourceLead = sourceText.split(".")[0]?.trim();
        const routePhrase =
          route === "simpler_words"
            ? "Look at one small piece at a time in simple words."
            : route === "step_by_step"
              ? "Walk through each step slowly in order."
              : "Connect the idea to something familiar you see every day.";
        const baseText = sourceLead
          ? `Think about ${conceptLabel} again. ${routePhrase}${themePhrase} Key point: ${sourceLead}.`
          : `Think about ${conceptLabel} again. ${routePhrase}${themePhrase}`;
        candidate = {
          explanation: tagMock ? `[mock] ${baseText}` : baseText,
        };
      }
    } else if (req.purpose === "solve_parse") {
      candidate = buildMockSolveRestate(req.input);
    } else if (req.purpose === "solve_step") {
      candidate = buildMockSolveTutorTurn(req.input);
    } else if (req.purpose === "plan" || req.purpose === "plan_repair") {
      const fixtureName: PlannerFaultFixtureName =
        fault && PLANNER_FIXTURE_SET.has(fault as PlannerFaultFixtureName)
          ? (fault as PlannerFaultFixtureName)
          : "valid_plan";
      const snap = parseSnapshotFromPlannerInput(req.input);
      const tagMock =
        this.options.tagMock ?? (process.env.NODE_ENV !== "test" && !process.env.VITEST);
      candidate = buildPlannerFixturePayload(fixtureName, snap, { tagMock });
    } else {
      // tutor
      const lowerInput = req.input.toLowerCase();
      if (
        lowerInput.includes("why do we cross zero") ||
        lowerInput.includes("cross zero") ||
        (lowerInput.includes("zero") && lowerInput.includes("negative")) ||
        (lowerInput.includes("negative") && lowerInput.includes("number line"))
      ) {
        candidate = {
          message:
            "Zero sits right between negative and positive numbers. When you start on the negative side and move right by enough steps, you cross zero to reach positive numbers.",
          actionType: "explain",
        };
      } else if (
        lowerInput.includes("cold glass") ||
        lowerInput.includes("water droplets") ||
        lowerInput.includes("condensation")
      ) {
        candidate = {
          message:
            "When warm air touches a cold glass, invisible water vapour in the air cools down and condenses into droplets on the outside.",
          actionType: "explain",
        };
      } else if (lowerInput.includes("photosynthesis")) {
        candidate = {
          message:
            "Plants use light energy, water, and carbon dioxide to make food and release oxygen.",
          actionType: "explain",
        };
      } else {
        candidate = {
          message:
            "Remember that the bottom number (denominator) tells us how many equal parts make the whole.",
          actionType: "hint",
          suggestedVisual: "fraction_bar",
        };
      }
    }

    const parsed = req.schema.safeParse(candidate);
    if (parsed.success) {
      return { ok: true, value: parsed.data, usage: { inTok: 45, outTok: 28 } };
    }

    return { ok: false, reason: "invalid_output" };
  }

  async moderate(text: string): Promise<ModerationResult> {
    this.recordedModerations.push(text);
    if (this.options.moderationResponse !== undefined) {
      return this.options.moderationResponse;
    }
    if (this.options.fault === "moderation_flagged") {
      return { ok: true, flagged: true, categories: ["violence"] };
    }
    return { ok: true, flagged: false, categories: [] };
  }
}

const MOCK_STUDENT_TEXT_RE = /<student_text>([\s\S]*?)<\/student_text>/;
const MOCK_EXPRESSION_RE = /[\d(][\d\s+\-*/×÷().]*[\d)]/g;

/** Solve With Me restate (E4.2): an arithmetic expression in the typed text, else a word problem. */
function buildMockSolveRestate(input: string): unknown {
  const text = (MOCK_STUDENT_TEXT_RE.exec(input)?.[1] ?? "").trim();
  const expressions = (text.match(MOCK_EXPRESSION_RE) ?? [])
    .map((e) => e.replace(/×/g, "*").replace(/÷/g, "/").replace(/\s+/g, " ").trim())
    .filter((e) => /[+\-*]|\d\s*\/\s*\d.*\d\s*\/\s*\d/.test(e));
  const isWordProblem = /[a-z]{3,}.*[a-z]{3,}.*[a-z]{3,}.*[a-z]{3,}/i.test(
    text.replace(/what is/i, ""),
  );
  if (expressions.length > 0 && !isWordProblem) {
    const expression = expressions.sort((a, b) => b.length - a.length)[0]!;
    return {
      isMath: true,
      inScope: true,
      problemType: "arithmetic",
      restated: `Work out ${expression}.`,
      expression,
      conceptGuess: null,
    };
  }
  if (/\d/.test(text)) {
    return {
      isMath: true,
      inScope: true,
      problemType: "word_problem",
      restated: text.slice(0, 200),
      expression: null,
      conceptGuess: null,
    };
  }
  return {
    isMath: false,
    inScope: false,
    problemType: "other",
    restated: "This does not look like a maths question.",
    expression: null,
    conceptGuess: null,
  };
}

/** Solve With Me tutoring turn (E4.2): recall first, then one checked step per turn. */
function buildMockSolveTutorTurn(input: string): unknown {
  const phase = /PHASE: steps/.test(input) ? "steps" : "recall";
  const latest = (MOCK_STUDENT_TEXT_RE.exec(input)?.[1] ?? "").trim();
  if (phase === "recall" && latest.length === 0) {
    return {
      message:
        "Which idea does this question need? Think about what the bottom number of a fraction tells you. What do you remember about adding fractions like these?",
      stepType: "recall",
      recalled: false,
    };
  }
  if (phase === "recall") {
    return {
      message:
        "Good thinking. Now try the first step on your own: what do you do with the top numbers?",
      stepType: "question",
      recalled: true,
    };
  }
  return {
    message:
      "Let's check your step. Does it keep the same bottom number? Try the next step and tell me what you get.",
    stepType: "check",
  };
}
