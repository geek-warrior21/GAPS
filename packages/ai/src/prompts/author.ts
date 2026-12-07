import {
  AUTHOR_PROMPT_VERSION,
  type AuthorPackInput,
  PACK_ITEM_KINDS,
  PACK_VISUAL_TYPES,
  formatGradeBandForPrompt,
} from "@gaps/contracts";

const PACK_SCHEMA_FOR_PROMPT = `{
  "keyIdea": string (<= 25 words: the one idea to remember),
  "hook": string (<= 25 words: links the concept to everyday life in India),
  "misconceptions": [
    { "id": "GMC-1", "title": string, "studentFeedback": string (<= 40 words), "teacherNote": string (<= 25 words),
      "refutation": string (<= 40 words: the true idea that replaces it),
      "diagnosticItemId": string (a choice question, or a pattern, with an option mapped to this misconception) }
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
      "difficulty": 1 | 2 | 3,          // 1 warm-up, 2 core, 3 stretch
      "skill": string (a short tag, e.g. "compare-fractions"),
      "targets": [misconceptionId, ...] (the misconceptions this question can catch; may be []),
      "prompt": string (<= 50 words),
      "hints": [nudge, method, workedStep],
      "workedExample": { "prompt": string, "steps": [string, string], "result": string },
      // choice: options (3..5), key (optionId), distractorMap ({ [wrongId]: misconceptionId | "careless" }), expression? (required when every option is a number)
      // multi_select: options (3..5), key (optionId[]), distractorMap ({ [wrongId]: misconceptionId | "careless" })
      // order: options (3..5), key (ordered optionId[])
      // match: leftItems (2..5), rightOptions (2..5), key ({ [leftId]: rightId })
      // cloze: before, after, wordBank?, blanks ([acceptedVariants[]])
      // quantity: value (string number), acceptedUnits (string[]; [] for a plain number), interval?, expression (required)
    }
  ],
  "patterns": [
    {
      "id": string, "difficulty": 1 | 2 | 3, "skill": string, "targets": [misconceptionId, ...],
      "stem": string with {name} for each variable, e.g. "A crate holds {rows} rows of {per} mangoes. How many mangoes?",
      "variables": { "rows": { "min": "2", "max": "9", "step"?: "1", "exclude"?: ["5"] }, "per": { "values": ["3", "4", "6"] } },
      "constraints"?: [ { "expression": "rows - per", "min"?: "1", "max"?: "20", "integer"?: true } ],
      "answer": { "expression": "rows * per", "form": "integer" | "fraction" | "decimal" | "any", "unit": "" , "min"?: "1", "max"?: "200" },
      "distractors"?: [ { "expression": "rows + per", "misconception": misconceptionId | "careless" } ],   // 2 to 4, or none
      "hints": [three rungs; may use {name} and {=expression}],
      "workedExample": { "prompt": string, "steps": [string, string], "result": string }   // may use {name} and {=expression}
    }
  ],
  "retrieval": [ 2 to 3 short items, same shape as "items" ],
  "challenge": [ 1 to 2 multi-step items at difficulty 3, same shape as "items" ]
}`;

/**
 * Builds §C5 Pack Author prompt (author-1.2: content standard v1) using strictly AuthorPackInput (I14 zero learner fields).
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
- keyIdea: the one idea to remember, at most 25 words. hook: one line linking the concept to everyday life in India, at most 25 words.
- Each misconception also has a refutation (the true idea, at most 40 words) and diagnosticItemId: the id of a choice question or pattern with a wrong option mapped to it.
- questions: 10 to 14 in all across "items" and "patterns", difficulty 1 (warm-up), 2 (core) and 3 (stretch), at least 3 at each level. Every question has a skill tag and the misconceptions it targets.
- patterns: when the concept is about numbers, prefer patterns to fixed number questions. A pattern is one stem with named variables, the values each may take, and an answer expression (digits, variable names, + - * / ( ) only). The app makes many questions from it and computes every answer, so check that no allowed values divide by zero, the answer always has the stated form, and distractors never equal the answer. Allow enough values for at least 30 different questions.
- retrieval: 2 to 3 short questions for spaced review. challenge: 1 to 2 multi-step questions at difficulty 3.
- items: fixed questions, of kinds in ITEM_KINDS. Each item has: prompt (at most 50 words); the input fields for its kind; key; for choice and multi_select items, a distractor map { optionId: misconceptionId | "careless" } covering every wrong option; hints, exactly 3 rungs (a nudge, then the method, then a worked step), none of which states the answer; and workedExample, a fully worked sibling question with different details. Every question whose answer is a number must carry "expression": digits, + - * / ( ) only, whose exact value is the answer. Ask for a plain number as a quantity item with "acceptedUnits": []. A choice item whose options are all numbers also carries "expression", and exactly one option (its key) must equal its value.
Rules:
- Exactly one correct answer per item, clear to a careful student at this level. No trick questions, no "all of the above" or "none of the above", no negatively worded stems, no answer given away in the stem.
- Every distractor is something a student holding one of your misconceptions would choose.
- Facts must be well-established, textbook-level knowledge. If you are not sure a fact is right, leave it out. No statistics, dates or records unless they are standard textbook facts.
- Simple English at a Class 6 reading level; average sentence at most 14 words. Plain and warm, speaking to the learner as "you".
- Use ₹ for money and metric (SI) units. Write your own words: never copy textbook text.
- Plain wording. Avoid stock phrases such as "delve", "dive into", "in today's world", "it is important to note", "unlock", "tapestry".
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
