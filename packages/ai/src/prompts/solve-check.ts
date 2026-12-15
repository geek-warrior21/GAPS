import {
  type BlindSolverInput,
  SOLVER_PROMPT_VERSION,
  formatGradeBandForPrompt,
} from "@gaps/contracts";

/** Unscored Content Standard v2 item kinds skip blind solving (C6). */
export function isUnscoredItemKind(kind: string): boolean {
  return kind === "checklist_plan" || kind === "off_app_task";
}

/**
 * Builds §C6 Blind Solver prompt (solve-2.0) using strictly BlindSolverInput (I14 zero learner fields).
 * Supports v1 kinds plus v2 scored kinds: worked_step, text_pick (set/order), exemplar_compare,
 * and answer_reason (answer + reason pairs).
 */
export function buildBlindSolverPrompt(input: BlindSolverInput): {
  readonly version: typeof SOLVER_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const system = `You are a careful learner at ${levelLabel} level who knows this topic well. Answer the question.
Return JSON { "answer": <in the input format given>, "ambiguous": boolean, "issue": string | null }.
Answer shapes by input kind:
- choice: option id string.
- multi_select: array of option id strings.
- order: ordered array of option id strings.
- match: object { [leftId]: rightId }.
- cloze: array of blank strings.
- quantity: { "value": string, "unit": string }.
- worked_step: option id string (when options given) or exact blank string.
- text_pick: array of span id strings (unordered set when selectionMode="set"; ordered sequence when selectionMode="order").
- exemplar_compare: { "chosenId": string, "flawTags"?: string[] }.
- answer_reason: { "answerId": string, "reasonId": string }.
Set ambiguous to true if more than one answer could be right, the question is unclear, it needs facts it does not give that a ${levelLabel} learner would not know, or none of the options is right.
Describe the problem in issue (at most 20 words). Do not explain your answer otherwise.`;

  const visualLine = input.visual ? `\nVisual: ${JSON.stringify(input.visual)}` : "";
  const user = `Question (${input.itemId}): ${input.prompt}${visualLine}
Input format: ${JSON.stringify(input.inputSpec)}`;

  return { version: SOLVER_PROMPT_VERSION, system, input: user };
}
