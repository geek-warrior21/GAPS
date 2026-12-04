import {
  AUTHOR_PROMPT_VERSION,
  type AuthorPackInput,
  PACK_ITEM_KINDS,
  PACK_VISUAL_TYPES,
  formatGradeBandForPrompt,
} from "@gaps/contracts";

const PACK_SCHEMA_FOR_PROMPT = `{
  "misconceptions": [
    { "id": "GMC-1", "title": string, "studentFeedback": string (<= 40 words), "teacherNote": string (<= 25 words) }
  ],
  "explanations": [
    { "route": "picture", "body": string (<= 90 words), "visual": { "type": VisualType, ... } },
    { "route": "everyday", "body": string (<= 90 words) },
    { "route": "steps", "body": string (<= 90 words) }
  ],
  "items": [
    {
      "id": string,
      "kind": "choice" | "multi_select" | "order" | "match" | "cloze" | "quantity",
      "difficulty": 1 | 2 | 3,
      "prompt": string (<= 50 words),
      "hints": [nudge, targetedStep, nearCompleteStep],
      "workedExample": { "prompt": string, "steps": [string, string], "result": string },
      // choice: options (3..5), key (optionId), distractorMap ({ [wrongId]: misconceptionId | "careless" }), expression? (required when every option is a number)
      // multi_select: options (3..5), key (optionId[]), distractorMap ({ [wrongId]: misconceptionId | "careless" })
      // order: options (3..5), key (ordered optionId[])
      // match: leftItems (2..5), rightOptions (2..5), key ({ [leftId]: rightId })
      // cloze: before, after, wordBank?, blanks ([acceptedVariants[]])
      // quantity: value (string number), acceptedUnits (string[]; [] for a plain number), interval?, expression (required)
    }
  ]
}`;

/**
 * Builds §C5 Pack Author prompt (author-1.1) using strictly AuthorPackInput (I14 zero learner fields).
 */
export function buildAuthorPackPrompt(input: AuthorPackInput): {
  readonly version: typeof AUTHOR_PROMPT_VERSION;
  readonly system: string;
  readonly input: string;
} {
  const levelLabel = formatGradeBandForPrompt(input.gradeBand);
  const system = `You write learning material for ONE concept, for ${levelLabel} learners in India. Another model and the app's code will check everything you write; anything that fails is thrown away.
Return JSON matching SCHEMA:
- misconceptions: 2 to 5 common mistaken ideas students have about this concept. Each has an id (GMC-1, GMC-2, …), a title, studentFeedback (at most 40 words: kind, explains why the idea is tempting and what is true instead) and teacherNote (at most 25 words).
- explanations: exactly three, with routes "picture", "everyday" and "steps", each at most 90 words. The picture route includes one visual of a type in VISUAL_TYPES, with its data. No other images.
- items: 10 to 14 practice questions across difficulty 1 to 3 (at least 3 at each level), of kinds in ITEM_KINDS. Each item has: prompt (at most 50 words); the input fields for its kind; key; for choice and multi_select items, a distractor map { optionId: misconceptionId | "careless" } covering every wrong option; hints, exactly 3 rungs (a nudge, then a targeted step, then a near-complete step), none of which states the answer; and workedExample, a fully worked sibling question with different details. Every question whose answer is a number must carry "expression": digits, + - * / ( ) only, whose exact value is the answer. Ask for a plain number as a quantity item with "acceptedUnits": []. A choice item whose options are all numbers also carries "expression", and exactly one option (its key) must equal its value.
Rules:
- Exactly one correct answer per item, clear to a careful student at this level. No trick questions, no "all of the above" or "none of the above", no negatively worded stems, no answer given away in the stem.
- Every distractor is something a student holding one of your misconceptions would choose.
- Facts must be well-established, textbook-level knowledge. If you are not sure a fact is right, leave it out. No statistics, dates or records unless they are standard textbook facts.
- Simple English at a Class 6 reading level; average sentence at most 14 words.
- Everyday Indian contexts: school, home, markets, festivals, sports, nature. Names varied across regions and genders. No stereotypes, no brands, no real living private persons, no current events.
- No medical, legal or financial advice for anyone's own situation. No links.
VISUAL_TYPES: ${PACK_VISUAL_TYPES.join(", ")}
ITEM_KINDS: ${PACK_ITEM_KINDS.join(", ")}
SCHEMA: ${PACK_SCHEMA_FOR_PROMPT}`;

  const earlierSummary =
    input.earlierConcepts.length > 0
      ? input.earlierConcepts.map((c) => `${c.key}: ${c.title}`).join("; ")
      : "None";

  const user = `Topic: ${input.topicTitle}
Concept: ${input.conceptTitle} (objective: ${input.objective})
Concepts already taught earlier in this topic: ${earlierSummary}
Level: ${levelLabel}`;

  return { version: AUTHOR_PROMPT_VERSION, system, input: user };
}
