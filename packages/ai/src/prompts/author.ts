import {
  AUTHOR_PROMPT_VERSION,
  type AuthorPackInput,
  type KnowledgeType,
  PACK_ITEM_KINDS,
  PACK_VISUAL_TYPES,
  REGISTERED_V2_ITEM_KINDS,
  formatGradeBandForPrompt,
} from "@gaps/contracts";

/**
 * C5 output split: a full Content Standard v2 concept (hook + 3 explanations + 2–6 misconceptions
 * with refutation/contrast + 4-instance model block A/B/C/spare + 17–24 items with 3-rung hints,
 * twins, and buggyAnswers) is ~6.5k–9k JSON output tokens, exceeding DeepSeek V4.1 Flash's safe
 * single-call budget (~6000 tokens). We split each v2 concept into 2 ordered calls:
 *   Call 1 (core): hook, keyIdea, explanations[3], misconceptions[2..6], model block (A/B/C/spare).
 *   Call 2 (items): 17–24 items by role, grounded in Call 1's output.
 */
export const AUTHOR_V2_SPLIT_CALLS = 2 as const;
export const AUTHOR_V2_CORE_MAX_OUTPUT_TOKENS = 4500 as const;
export const AUTHOR_V2_ITEMS_MAX_OUTPUT_TOKENS = 5500 as const;

const MODEL_SECTION_BY_TYPE: Readonly<Record<KnowledgeType, string>> = {
  procedure: `Model block ("type": "procedure"):
- workedExamples: exact 4-element tuple [A, B, C, spare], each { id, problem, steps (>=3 { action, reason, visual?, blankAnswer?, blankOptions? }), result }.
- A is complete; B leaves its last 1 step blankable (blankAnswer or 3–4 blankOptions with exactly 1 correct: true); C leaves its last 2 steps blankable; spare is complete for rule R3.`,
  concept: `Model block ("type": "concept"):
- phenomenon (optional): { visual: { type, alt }, caption (<=20 words) }.
- frames: { real: { text, visual? }, simplified: { text, visual? }, rule: { text, visual? } }.
- workedExplanation (Model A): >=3 { observation, reason }.
- practiceCases: exact 3-element tuple [B, C, spare], each { id, situation, steps (>=3 { observation, reason, blankAnswer?, options? }) }. B blanks last 1 step; C blanks last 2 steps; spare is complete.`,
  interpretation: `Model block ("type": "interpretation"):
- kind: "source" | "case" | "story" | "poem" | "data".
- texts: exact 4 texts with roles "main" (<=200 words, Model A), "practice" (<=150 words, Model B & R3 spare), "contrast" (<=120 words + sharedIdea, Model C), and "solo" (<=150 words, no walkthrough). Every text has rights: "original".
- walkthroughs: 4-move walkthroughs for main (complete), practice (move 4 blankable), contrast (moves 3 & 4 blankable) using the exact 4 moves for kind.
- claims ([{ claim, textId, sentenceIds }]), keyTerms ([{ term, meaning }]), openTask ({ prompt, modelAnswer, checklist[3] }).`,
  skill: `Model block ("type": "skill"):
- Set involvesBodyOrTools: boolean on the concept. If true, offAppTask.safetyNote is required.
- demoMoves (Model A): 3–5 { principle, visual?, caption, blankAnswer?, options? }. Last 2 moves must be blankable for B (last 1) and C (last 2); spare replays all moves.
- exemplars: exact 3 good-vs-weak pairs (pair 1 SHOW, pair 2 GUIDE, pair 3 SOLO) with flawTags pointing to misconception ids and rights: "original".
- offAppTask ({ steps, minutes | days, safetyNote? }), checklist (3–6 observable points), ifThenTemplates (>=3).`,
};

const SHARED_V2_RULES = `Rules (Content Standard v2):
- Original text only ("rights": "original"). Never copy or closely paraphrase NCERT or any textbook.
- Every visual anywhere carries a non-empty "alt" string for screen readers.
- Simple English at the target level (Class 6–10 Indian English); average sentence <= 14 words; warm "you" voice.
- Use ₹ for money and metric (SI) units; everyday Indian contexts; no stereotypes, no brands, no real living private persons, no links, no medical/legal/financial advice.
- Facts must be mainstream textbook-level knowledge. Avoid stock AI phrases ("delve", "dive into", "tapestry", "unlock").`;

/** Call 1 of split C5 (author-2.0): hook, keyIdea, 3 explanations, misconceptions, and model block. */
export function buildAuthorPackV2CorePrompt(input: AuthorPackInput): {
  readonly version: typeof AUTHOR_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const knowledgeType: KnowledgeType = input.knowledgeType ?? "concept";
  const system = `You write Part 1 (core teaching kit + model block) of ONE Content Standard v2 concept for ${levelLabel} learners in India.
Return JSON:
{
  "knowledgeType": "${knowledgeType}",
  "involvesBodyOrTools": boolean, // required for skill
  "keyIdea": string (<= 25 words),
  "hook": { "line": string (<= 20 words, Indian everyday context), "visual"?: { "type": VisualType, "alt": string } },
  "explanations": [
    { "route": "picture", "body": string (<= 90 words), "visual": { "type": VisualType, "alt": string } },
    { "route": "everyday", "body": string (<= 90 words) },
    { "route": "steps", "body": string (<= 90 words) }
  ],
  "misconceptions": [ // 2 to 6 items
    { "id": "MC-1", "title": string, "teacherNote": string (<= 25 words),
      "refutation": { "expect": string, "actually": string, "because": string }, // <= 50 words total
      "contrast": { "wrong": string (<= 30 words), "right": string (<= 30 words), "visual"?: { "type": VisualType, "alt": string } } }
  ],
  "model": { ... }
}
${MODEL_SECTION_BY_TYPE[knowledgeType]}
${SHARED_V2_RULES}
VISUAL_TYPES: ${PACK_VISUAL_TYPES.join(", ")}`;

  const earlierSummary =
    input.earlierConcepts.length > 0
      ? input.earlierConcepts.map((c) => `${c.key}: ${c.title}`).join("; ")
      : "None";

  const user = `Topic: ${input.topicTitle}
Concept: ${input.conceptTitle} (objective: ${input.objective})
Knowledge type: ${knowledgeType}
Concepts already taught earlier in this topic: ${earlierSummary}
Level: ${levelLabel}`;

  return { version: AUTHOR_PROMPT_VERSION, system, input: user };
}

/** Call 2 of split C5 (author-2.0): 17–24 items by role, twins, buggyAnswers, grounded in Call 1. */
export function buildAuthorPackV2ItemsPrompt(
  input: AuthorPackInput,
  coreSummary: {
    readonly keyIdea: string;
    readonly knowledgeType: KnowledgeType;
    readonly misconceptionIds: readonly string[];
    readonly modelSummary: string;
  },
): {
  readonly version: typeof AUTHOR_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const system = `You write Part 2 (items) of ONE Content Standard v2 concept for ${levelLabel} learners in India.
Return JSON: { "items": [ ...17 to 24 items... ] }.
Requirements:
- Total items: 17 to 24, with at least 3 at each difficulty (1 warm-up, 2 core, 3 stretch).
- Role minimums: probe (>=1), why (>=1), guided (>=2), solo (>=5, at least 1 with "transfer": true), errorSpot (>=1), review (>=2), challenge (>=1).
- Twins: every "guided" item and at least 2 "solo" items MUST share a "variantGroup" string with at least one other item in the same group (different numbers/context, same skill).
- Exact-checked items ("quantity", "cloze"): MUST include "buggyAnswers": [{ "value": string, "misconceptionId": one of the misconception ids }]; no buggy answer may equal the key. Every question whose answer is a number must carry "expression": digits, + - * / ( ) only, whose exact value is the answer. Ask for a plain number as a quantity item with "acceptedUnits": [].
- Hints: exact 3 rungs [goal/strategy, exact place, solved twin]. No rung may contain the answer/key.
- Allowed kinds: ${REGISTERED_V2_ITEM_KINDS.join(", ")}.
- Every item has "rights": "original" (when carrying texts/exemplars) and non-empty "alt" on any visual.
${SHARED_V2_RULES}`;

  const user = `Topic: ${input.topicTitle}
Concept: ${input.conceptTitle} (objective: ${input.objective})
Knowledge type: ${coreSummary.knowledgeType}
Key idea: ${coreSummary.keyIdea}
Misconception IDs: ${coreSummary.misconceptionIds.join(", ")}
Model summary: ${coreSummary.modelSummary}
Level: ${levelLabel}`;

  return { version: AUTHOR_PROMPT_VERSION, system, input: user };
}

const PACK_SCHEMA_FOR_PROMPT = `{
  "knowledgeType": "procedure" | "concept" | "interpretation" | "skill",
  "involvesBodyOrTools"?: boolean,
  "keyIdea": string (<= 25 words: the one idea to remember),
  "hook": string (<= 20 words: links the concept to everyday life in India),
  "misconceptions": [
    { "id": "GMC-1", "title": string, "studentFeedback": string (<= 40 words), "teacherNote": string (<= 25 words),
      "refutation": string (<= 50 words: the true idea that replaces it),
      "diagnosticItemId": string }
  ],
  "explanations": [
    { "route": "picture", "body": string (<= 90 words), "visual": { "type": VisualType, "alt": string, ... } },
    { "route": "everyday", "body": string (<= 90 words) },
    { "route": "steps", "body": string (<= 90 words) }
  ],
  "model": { "type": "procedure" | "concept" | "interpretation" | "skill", ... },
  "items": [ ... ],
  "patterns": [ ... ],
  "retrieval": [ 2 to 3 short items ],
  "challenge": [ 1 to 2 multi-step items at difficulty 3 ]
}`;

/**
 * Builds §C5 Pack Author prompt (author-2.0: Content Standard v2) using strictly AuthorPackInput (I14).
 */
export function buildAuthorPackPrompt(input: AuthorPackInput): {
  readonly version: typeof AUTHOR_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const knowledgeType: KnowledgeType = input.knowledgeType ?? "concept";
  const system = `You write learning material for ONE Content Standard v2 concept, for ${levelLabel} learners in India. Another model and the app's code will check everything you write; anything that fails is thrown away.
Return JSON matching SCHEMA:
- knowledgeType: "${knowledgeType}".
- misconceptions: 2 to 6 common mistaken ideas (id GMC-1..GMC-6, title, studentFeedback, teacherNote, refutation <= 50 words, contrast wrong/right <= 30 words each, diagnosticItemId).
- explanations: exactly three, with routes "picture", "everyday" and "steps", each at most 90 words. The picture route includes one visual of a type in VISUAL_TYPES with a non-empty alt string.
- keyIdea (<= 25 words) and hook (<= 20 words, Indian everyday context).
- ${MODEL_SECTION_BY_TYPE[knowledgeType]}
- items & patterns: cover roles probe (>=1), why (>=1), guided (>=2, each with a variantGroup twin), solo (>=5, at least 1 transfer: true, >=2 with variantGroup twins), errorSpot (>=1), review (>=2), challenge (>=1), across difficulties 1, 2, 3 (>=3 each). Exact-checked items carry buggyAnswers; every item has 3-rung hints (goal/strategy, exact place, solved twin) that never leak the key. Every question whose answer is a number must carry "expression": digits, + - * / ( ) only, whose exact value is the answer. Ask for a plain number as a quantity item with "acceptedUnits": [].
- patterns: when the concept is about numbers, prefer patterns with named variables and exact answer expressions (at least 30 distinct instances).
${SHARED_V2_RULES}
VISUAL_TYPES: ${PACK_VISUAL_TYPES.join(", ")}
ITEM_KINDS: ${PACK_ITEM_KINDS.join(", ")} (v2 also supports ${REGISTERED_V2_ITEM_KINDS.join(", ")})
SCHEMA: ${PACK_SCHEMA_FOR_PROMPT}`;

  const earlierSummary =
    input.earlierConcepts.length > 0
      ? input.earlierConcepts.map((c) => `${c.key}: ${c.title}`).join("; ")
      : "None";

  const user = `Topic: ${input.topicTitle}
Concept: ${input.conceptTitle} (objective: ${input.objective})
Knowledge type: ${knowledgeType}
Concepts already taught earlier in this topic: ${earlierSummary}
Level: ${levelLabel}`;

  return { version: AUTHOR_PROMPT_VERSION, system, input: user };
}
