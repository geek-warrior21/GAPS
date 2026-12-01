import {
  formatGradeBandForPrompt,
  type InterestId,
  type SnapshotGradeBand,
} from "@gaps/contracts/intel";
import { z } from "zod";
import { checkAnswerLeak, checkNumericGrounding, countWords } from "../guards";

export const REPHRASE_PROMPT_VERSION = "rephrase-1.1";

export const RephraseRouteSchema = z.enum(["everyday", "simpler_words", "step_by_step"]);
export type RephraseRoute = z.infer<typeof RephraseRouteSchema>;

export const RephraseOutputSchema = z
  .object({
    explanation: z.string().max(900),
  })
  .strict();
export type RephraseOutput = z.infer<typeof RephraseOutputSchema>;

export interface RephrasePromptInput {
  readonly studentTitle: string;
  readonly objective: string;
  readonly route: RephraseRoute;
  readonly theme: InterestId | "none";
  readonly sourceExplanation: string;
  readonly currentQuestion: string;
  readonly gradeBand?: SnapshotGradeBand;
}

const URL_IN_REPHRASE_RE = /\bhttps?:\/\/|\bwww\./i;
const HEADING_RE = /^#{1,6}\s/m;

/**
 * Builds C8 (`rephrase-1.1`) prompt adapted for the learner's level (§A20.3).
 */
export function buildRephrasePrompt(params: RephrasePromptInput): {
  readonly promptVersion: string;
  readonly system: string;
  readonly input: string;
} {
  const audience = params.gradeBand ? formatGradeBandForPrompt(params.gradeBand) : "Classes 6–12";
  const system = `You are Gaps, a warm, patient tutor for learners (${audience}) in India.
Re-explain the EXPLANATION below in a fresh way using the ROUTE requested. If THEME is not "none", use examples from THEME.
Rules:
- Simple English, short sentences, at most 90 words. No headings.
- Use only numbers that appear in EXPLANATION. Do not add new numbers or new facts.
- Do NOT solve or give the answer to the CURRENT QUESTION.
- Never ask personal questions, never mention being an AI, never include links.
- If the request is not about this concept, return an empty explanation.
Return JSON { "explanation": string }.`;

  const input = `CONCEPT: ${params.studentTitle}: ${params.objective}
ROUTE: ${params.route}
THEME: ${params.theme}
EXPLANATION (source): ${params.sourceExplanation}
CURRENT QUESTION (do not solve): ${params.currentQuestion}`;

  return {
    promptVersion: REPHRASE_PROMPT_VERSION,
    system,
    input,
  };
}

export interface ValidateRephraseResult {
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

/**
 * Enforces all C8 post-generation rules: ≤ 90 words, no headings, no URLs,
 * zero ungrounded numbers relative to source explanation, and zero answer leaks.
 */
export function validateRephraseOutput(params: {
  readonly output: RephraseOutput;
  readonly sourceExplanation: string;
  readonly forbiddenAnswers?: readonly string[];
}): ValidateRephraseResult {
  const reasons: string[] = [];
  const text = params.output.explanation.trim();

  // Empty string is permitted when C8 rejects an off-topic request.
  if (text.length === 0) {
    return { ok: true, reasons: [] };
  }

  if (countWords(text) > 90) {
    reasons.push("exceeds_90_words");
  }
  if (HEADING_RE.test(text)) {
    reasons.push("contains_heading");
  }
  if (URL_IN_REPHRASE_RE.test(text)) {
    reasons.push("contains_url");
  }
  const grounding = checkNumericGrounding(text, params.sourceExplanation);
  if (!grounding.ok) {
    reasons.push(`ungrounded_numbers:${grounding.ungrounded.join(",")}`);
  }
  if (params.forbiddenAnswers && checkAnswerLeak(text, params.forbiddenAnswers)) {
    reasons.push("leaks_answer");
  }

  return { ok: reasons.length === 0, reasons };
}
