import { type LLMProvider, getLlmProvider, isAiRuntimeEnabled, scrubPii } from "@gaps/ai";
import {
  type ReasoningEvaluation,
  type ReasoningEvaluationRequest,
  ReasoningEvaluationRequestSchema,
  ReasoningEvaluationSchema,
} from "@gaps/contracts";

export interface EvaluateReasoningOptions {
  provider?: LLMProvider;
  bypassAiDisabled?: boolean;
}

const REASONING_EVALUATION_SYSTEM_PROMPT = `You are the Semantic Reasoning Evaluator for Gaps, an adaptive learning system for Class 6–8 maths and science in India.
Your job is to evaluate student explanations, predictions, and open conceptual reasoning against clear pedagogical rubrics.

Output ONLY valid JSON matching this structure:
{
  "isUnderstood": boolean (true if student demonstrates core conceptual grasp),
  "confidence": "high" | "medium" | "low",
  "detectedMisconceptionId": string | null (id of a known misconception if detected, else null),
  "feedback": string (encouraging, student-friendly feedback; NEVER say "wrong" or "failed"; use "not yet!" or "almost there!"),
  "keyStrengths": array of strings (what the student identified correctly or thought through well),
  "missingElements": array of strings (what critical conceptual link was omitted),
  "nextRecommendation": "advance" | "try_similar" | "explain_differently" | "pause"
}

Pedagogical Tone Rules (CRITICAL):
1. Invariant #9: NEVER say "wrong", "incorrect", "failed", or "mistake".
2. Use supportive Indian English tone ("Not yet!", "You noticed something important here!", "Almost there — let's look closer at...").
3. Praise genuine reasoning, not just memory.
4. If a misconception is detected, guide them gently to confront it with evidence.
5. Max feedback length: 350 characters. Plain text only (no markdown, no URLs).`;

export async function evaluateStudentReasoning(
  rawRequest: ReasoningEvaluationRequest,
  options: EvaluateReasoningOptions = {},
): Promise<ReasoningEvaluation> {
  const request = ReasoningEvaluationRequestSchema.parse(rawRequest);
  const cleanResponse = scrubPii(request.studentResponse).trim();
  const cleanPrompt = scrubPii(request.questionPrompt).trim();
  const cleanGoal = scrubPii(request.learningGoal).trim();

  const isEnabled = options.bypassAiDisabled || isAiRuntimeEnabled();
  const provider = options.provider ?? (isEnabled ? getLlmProvider() : undefined);

  if (!provider || provider.name === "disabled") {
    return getFallbackReasoningEvaluation(cleanResponse, request);
  }

  const promptInput = JSON.stringify({
    topic: request.topic,
    learningGoal: cleanGoal,
    questionPrompt: cleanPrompt,
    studentResponse: cleanResponse,
    rubric: request.rubric,
    knownMisconceptions: request.knownMisconceptions,
  });

  const result = await provider.generate<ReasoningEvaluation>({
    purpose: "curriculum_evaluate_reasoning",
    system: REASONING_EVALUATION_SYSTEM_PROMPT,
    input: `Evaluate this student's conceptual reasoning: ${promptInput}`,
    schema: ReasoningEvaluationSchema,
    maxOutputTokens: 600,
    timeoutMs: 10000,
  });

  if (result.ok) {
    const evalResult = result.value;
    // Sanitize feedback copy to ensure Invariant #9 compliance
    evalResult.feedback = sanitizeFeedbackTone(evalResult.feedback);
    return evalResult;
  }

  return getFallbackReasoningEvaluation(cleanResponse, request);
}

function sanitizeFeedbackTone(feedback: string): string {
  return feedback
    .replace(/\bwrong\b/gi, "not yet")
    .replace(/\bincorrect\b/gi, "not quite yet")
    .replace(/\bfailed\b/gi, "needs a second look")
    .replace(/\bmistake\b/gi, "tricky spot");
}

export function getFallbackReasoningEvaluation(
  studentResponse: string,
  request: ReasoningEvaluationRequest,
): ReasoningEvaluation {
  const lower = studentResponse.toLowerCase();

  // Check known misconceptions or anti-patterns
  const known = request.knownMisconceptions ?? [];
  for (const mc of known) {
    const pattern = mc.studentErrorPattern.toLowerCase();
    const tag = mc.tag.toLowerCase();
    if (lower.includes(pattern) || lower.includes(tag)) {
      return {
        isUnderstood: false,
        confidence: "high",
        detectedMisconceptionId: mc.id,
        feedback: `Not yet! You noticed something interesting, but look closer at what really happens: ${mc.remediationAdvice}`,
        keyStrengths: ["Attempted to explain the observed phenomenon"],
        missingElements: [mc.description],
        nextRecommendation: "explain_differently",
      };
    }
  }

  // Common science misconceptions
  if (
    lower.includes("leak") ||
    lower.includes("disappear") ||
    lower.includes("vanish") ||
    lower.includes("magic")
  ) {
    return {
      isUnderstood: false,
      confidence: "high",
      detectedMisconceptionId: "MC_SURFACE_INTUITION",
      feedback:
        "Not yet! Notice that the barrier is completely solid and nothing leaks through. The droplets actually form from invisible water vapour in the outside air cooling down.",
      keyStrengths: ["Observed that droplets appear on the surface"],
      missingElements: ["Condensation of invisible water vapour in the surrounding air"],
      nextRecommendation: "explain_differently",
    };
  }

  // Check positive keywords from required concepts
  const matchedRequired = request.rubric.requiredConcepts.filter((req) =>
    lower.includes(req.toLowerCase()),
  );

  if (
    matchedRequired.length >= Math.ceil(request.rubric.requiredConcepts.length / 2) ||
    lower.length >= 35
  ) {
    return {
      isUnderstood: true,
      confidence: "high",
      detectedMisconceptionId: null,
      feedback:
        "Great thinking! You clearly identified the core scientific reasoning and cause-and-effect relationship.",
      keyStrengths: [
        "Identified the underlying physical mechanism",
        ...matchedRequired.map((m) => `Applied concept: ${m}`),
      ],
      missingElements: [],
      nextRecommendation: "advance",
    };
  }

  return {
    isUnderstood: false,
    confidence: "medium",
    detectedMisconceptionId: null,
    feedback:
      "Not yet! You are on an interesting track, but think about the invisible matter and how conditions change it.",
    keyStrengths: ["Addressed the core question"],
    missingElements: request.rubric.requiredConcepts,
    nextRecommendation: "try_similar",
  };
}
