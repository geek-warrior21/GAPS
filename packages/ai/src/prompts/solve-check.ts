import {
  type BlindSolverInput,
  SOLVER_PROMPT_VERSION,
  formatGradeBandForPrompt,
} from "@gaps/contracts";

/**
 * Builds §C6 Blind Solver prompt (solve-1.0) using strictly BlindSolverInput (I14 zero learner fields).
 */
export function buildBlindSolverPrompt(input: BlindSolverInput): {
  readonly version: typeof SOLVER_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const system = `You are a careful learner at ${levelLabel} level who knows this topic well. Answer the question.
Return JSON { "answer": <in the input format given>, "ambiguous": boolean, "issue": string | null }.
Set ambiguous to true if more than one answer could be right, the question is unclear, it needs facts it does not give that a ${levelLabel} learner would not know, or none of the options is right.
Describe the problem in issue (at most 20 words). Do not explain your answer otherwise.`;

  const visualLine = input.visual ? `\nVisual: ${JSON.stringify(input.visual)}` : "";
  const user = `Question (${input.itemId}): ${input.prompt}${visualLine}
Input format: ${JSON.stringify(input.inputSpec)}`;

  return { version: SOLVER_PROMPT_VERSION, system, input: user };
}
