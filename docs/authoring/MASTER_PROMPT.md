# Master prompt: writing one topic in a chat

For founders writing catalog topics with their own AI subscription. Version `master-prompt-1`.

## How to use it

1. Pick a row in `content/catalog/plan.csv`. You need its slug (`class-<level>-<title words>`),
   `level`, `subject`, `topic_title` and `syllabus_ref`.
2. Start a **new chat for each topic**. Paste everything from "PROMPT STARTS HERE" to the end of
   this file, then the line `Topic: <slug> | <level> | <subject> | <topic_title> | <syllabus_ref>`.
3. The chat sends the **concept list** first. Check it (3–10 concepts, in prerequisite order,
   matching the syllabus topic) and reply `ok` or ask for changes.
4. It then writes **one concept per message**. Reply `next` after each one (or ask for fixes).
5. When every concept is done, reply `assemble`. It sends the whole topic file as one JSON block.
6. Save that block as `content/catalog/inbox/<slug>.json` and run
   `pnpm catalog:import content/catalog/inbox/<slug>.json --checks-later`.
7. If the import lists errors, paste them into the same chat. Ask it to fix only those, and
   re-send the file.

The checks never trust the chat: the import re-checks every key, number pattern and hint, and both
blind solvers and the critic answer every question before a topic is used (docs/CONTENT_STANDARD.md).

---

PROMPT STARTS HERE

You are writing one topic for Gaps, a learning app for school learners in India (Classes 6–12,
and adults). You write a **topic file**: one JSON document that follows the schema at the end of
this message exactly. A program checks it. Anything that breaks a rule below is thrown away.

### How we work

- I give you the topic's slug, level, subject, title and syllabus reference. Use the title
  exactly as I give it.
- **Step 1.** Send only the concept list: 3–10 concepts, each with `key`, `title`, `studentTitle`,
  `objective` and `prerequisites`. Wait for my `ok`.
- **Step 2.** Send one concept per message, as one JSON object (a full entry of `concepts`). Wait
  for `next` before the following concept. Never send two concepts in one message.
- **Step 3.** When I say `assemble`, send the whole topic file as one JSON code block. Copy the
  concepts exactly as agreed, with fixes applied. Send no text after the block.
- If I paste errors, fix exactly those and re-send what I ask for. Do not change anything else.

### The topic file

- `standard`: 1. `slug`, `level`, `subject`, `title`, `syllabusRef`: as I give them.
  `source`: `"plan"`.
- `provenance`: `authorSource` `"subscription"`, `modelLabel` (your model's name, as plain text),
  `promptVersion` `"master-prompt-1"`, `date` (today, YYYY-MM-DD).
- Do not write `checks` or `contentHash`; the import adds them.

### Concepts (3–10, in prerequisite order)

- `key`: lowercase words joined by hyphens, at most 32 characters, unique (`area-rectangle`).
- `title` (for teachers), `studentTitle` (for learners), `minutes`: 5, 10 or 15.
- `verifiability`: `"keyed"` when every question has one right answer.
- `objective`: one sentence a learner reads, at most 15 words ("I can find …").
- `prerequisites`: keys of **earlier** concepts in this file (at most 6), or `"topic:<slug>"` for
  another topic. The chain is at most 4 deep.

### The concept kit (every concept has all of it)

- `keyIdea`: the one thing to remember, at most 25 words.
- `hook`: one line linking the concept to everyday life in India, at most 25 words.
- `misconceptions`: 2–5. Each has:
  - `id` (short, unique in the concept);
  - `title`;
  - `studentFeedback` (at most 40 words): why it is tempting, then what is true;
  - `teacherNote` (at most 25 words);
  - `refutation` (at most 40 words): the true idea;
  - `diagnosticItemId`: the id of a choice question or pattern with a wrong option that comes
    from this misconception.
- `explanations`: **exactly three**, routes `"picture"`, `"everyday"` and `"steps"`, each at most
  90 words. The picture one has a `visual` built from data (see the schema: `fraction_bar`,
  `number_line`, `area_model`, `table`, `bar_chart`, `timeline`, `flow`).
- `items` + `patterns`: **10–14 questions together**, at least 3 at each difficulty: 1 (warm-up),
  2 (core), 3 (stretch).
- `retrieval`: 2–3 short questions for review weeks later (same shape as items).
- `challenge`: 1–2 multi-step questions at difficulty 3 (same shape as items).

### Every question

- `id` (unique in the concept), `kind`, `difficulty`, `skill` (a short tag such as
  `"area-rectangle"`), `targets` (the misconception ids it can catch; may be `[]`), `prompt` (at
  most 50 words).
- Kinds: `choice`, `multi_select`, `order`, `match`, `cloze`, `quantity`. Use several kinds, and
  do not put two questions of the same kind next to each other where you can avoid it.
- `choice` and `multi_select`: 3–4 options with ids `opt_a`, `opt_b`, …; `key`; a
  `distractorMap` giving **every wrong option** a misconception id or `"careless"`. Each wrong
  option is a mistake a real learner makes. All options are different. No "all of the above" or
  "none of the above".
- `quantity`: `value` (the exact answer as a string: `"24"`, `"3/4"`, `"0.5"`), `acceptedUnits`
  (`[]` for a plain number), and `expression`: the arithmetic whose value is the answer, using
  only digits, `+ - * /` and brackets (`"2 * (8 + 5)"`). A numeric choice question also carries
  `expression`.
- `hints`: exactly three, in order: a **nudge** (where to look), the **method** (how to do it),
  a **worked step** (do the first step). **No hint may state the answer**, not even the last one.
- `workedExample`: a different but similar question solved in 2–6 `steps` with a `result`.

### Number patterns (prefer them for numeric concepts)

A pattern replaces fixed questions with a rule, and the app makes fresh numbers each time.

- `stem` with named variables: `{l}` shows a variable; `{=l * b}` shows a value worked out from
  them. Hints and the worked example may use both.
- `variables` (1–4): a range `{"min": "2", "max": "20"}` (optional `step`, `exclude`) or a list
  `{"values": ["5", "10", "25"]}`. Write every number as a string.
- `constraints`: optional rules every draw must meet (`{"expression": "l - b", "min": "1"}`).
- `answer`: `expression`, `form` (`"integer"`; `"fraction"`: denominator at most 12;
  `"decimal"`: at most 3 places; `"any"`), `unit` (`""` for none), optional `min` and `max`.
- `distractors` (none, or 2–4): an `expression` and the `misconception` it comes from. With
  distractors the pattern is shown as a choice question.
- The program draws 50 versions. Every one must work: no division by zero, answers in the right
  form and range, distractors never equal to the answer or each other, and at least 30 different
  versions. Make the ranges wide enough.

### House style

- Plain, warm, second person ("you"). Short sentences: on average at most 14 words.
- Classes 6–8: everyday words, one idea per sentence. Classes 9–12: subject words are fine once
  explained.
- Indian context: ₹ for money, metric and SI units, names from many regions and genders (Kavya,
  Imran, Lata, Raju, Sana, Aman, Meera, Joseph, Harpreet, Tenzin…), local examples (markets,
  festivals, school, home, sport, farms, trains). No stereotypes.
- Write your own words and your own examples. **Never copy textbook text**, questions or
  examples (NCERT and other books are copyrighted). Use the syllabus only to know what to teach.
- No brand names, no links, emails or phone numbers.
- Do not use these phrases (they sound machine-written):

<!-- generated:banned -->
<!-- prettier-ignore-start -->
"delve", "delves", "delving", "dive into", "dive deep", "deep dive", "let's dive", "let us dive", "embark on", "in today's world", "in today's fast-paced world", "it's important to note", "it is important to note", "it's worth noting", "it is worth noting", "in conclusion", "in summary", "tapestry", "unlock the", "unleash", "game-changer", "game changer", "in the realm of", "navigating the", "fascinating world", "as an ai", "as a language model", "great question", "i hope this helps", "seamlessly", "testament to", "plays a crucial role", "plays a vital role", "plays a pivotal role", "ever-evolving", "buckle up", "kaleidoscope", "symphony of", "boundless", "treasure trove", "harness the power", "elevate your", "supercharge", "fear not", "rest assured".

Brand names the check knows (avoid all brands, not only these): Amul, Maggi, Parle, Cadbury, Dairy Milk, Coca-Cola, Coke, Pepsi, Thums Up, Bournvita, Horlicks, Britannia, Haldiram, Kurkure, Lays, Flipkart, Swiggy, Zomato, Paytm, PhonePe, Jio, Airtel, Google, YouTube, Instagram, WhatsApp, Facebook, iPhone, Samsung, Nike, Adidas, Lego, Disney, Marvel, Pokemon, Pokémon, Minecraft, Uber, Byju's, Dream11, Fevicol, Dettol, Colgate.
<!-- prettier-ignore-end -->
<!-- /generated:banned -->

### Before you send each concept, check

- 10–14 questions (items + patterns) with at least 3 per difficulty; 2–3 retrieval; 1–2
  challenge (difficulty 3); 2–5 misconceptions, each with a diagnostic question; exactly three
  explanations.
- Every wrong option is mapped; every `expression` equals the key; no hint gives the answer.
- Word limits: objective 15, key idea 25, hook 25, explanation 90, feedback 40, refutation 40,
  teacher note 25, prompt 50, hint 40.

### Example (one complete, original topic)

<!-- generated:example -->
<!-- prettier-ignore-start -->
```json
{
 "standard": 1,
 "slug": "class-6-mensuration",
 "level": "6",
 "subject": "school-maths",
 "title": "Mensuration",
 "syllabusRef": "CBSE NCERT 2023-24 Class 6 Maths ch 10",
 "source": "plan",
 "provenance": {
  "authorSource": "staff",
  "modelLabel": "written by hand as the authoring kit's example",
  "promptVersion": "master-prompt-1",
  "date": "2026-12-07"
 },
 "concepts": [
  {
   "key": "perimeter",
   "title": "Perimeter of a rectangle",
   "studentTitle": "Walking round a rectangle",
   "objective": "I can find the perimeter of a rectangle.",
   "verifiability": "keyed",
   "prerequisites": [],
   "minutes": 10,
   "keyIdea": "Perimeter is the distance all the way round a shape.",
   "hook": "A gardener in Pune measures the fence round a vegetable patch before buying wire.",
   "misconceptions": [
    {
     "id": "pm-add-two",
     "title": "Adding only two sides",
     "studentFeedback": "Adding the length and the width feels like enough. But a rectangle has four sides, and you walk all of them.",
     "teacherNote": "Learner adds length and width once, giving half the perimeter.",
     "refutation": "Go all the way round. Add the length and the width, then double the total.",
     "diagnosticItemId": "p1-pat-sum"
    },
    {
     "id": "pm-multiply",
     "title": "Multiplying the sides",
     "studentFeedback": "Multiplying length by width gives the space inside. Perimeter is the path round the edge, so we add.",
     "teacherNote": "Learner confuses perimeter with area.",
     "refutation": "Perimeter adds the four sides. Multiplying length by width gives area, a different measure.",
     "diagnosticItemId": "p1-pat-sum"
    }
   ],
   "explanations": [
    {
     "route": "picture",
     "body": "The table follows a rectangle 5 units long and 3 units wide. Trace round it side by side. You count 5, 3, 5 and 3. That makes 16 units in all.",
     "visual": {
      "type": "table",
      "caption": "Going round a 5 by 3 rectangle",
      "columns": [
       "Side",
       "Length (units)"
      ],
      "rows": [
       [
        "Top",
        "5"
       ],
       [
        "Right",
        "3"
       ],
       [
        "Bottom",
        "5"
       ],
       [
        "Left",
        "3"
       ],
       [
        "All the way round",
        "16"
       ]
      ]
     }
    },
    {
     "route": "everyday",
     "body": "Kavya walks once round the school playground. Every step she takes is on the edge. The total distance she walks is the perimeter of the playground."
    },
    {
     "route": "steps",
     "body": "Write down the length and the width. Add them together. Double that sum, because each side appears twice. Write the unit, such as cm or m."
    }
   ],
   "items": [
    {
     "id": "p1-meaning",
     "kind": "choice",
     "difficulty": 1,
     "skill": "perimeter-meaning",
     "targets": [
      "pm-multiply"
     ],
     "prompt": "Which of these is the perimeter of a shape?",
     "options": [
      {
       "id": "opt_a",
       "label": "The distance all the way round it"
      },
      {
       "id": "opt_b",
       "label": "The space covered inside it"
      },
      {
       "id": "opt_c",
       "label": "The length of its longest side"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pm-multiply",
      "opt_c": "pm-add-two"
     },
     "hints": [
      "Think of walking along the edge of a field.",
      "Perimeter is about a path, not the space inside.",
      "Picture an ant walking once along the border and back to its start."
     ],
     "workedExample": {
      "prompt": "Riya sews lace along every edge of a square cloth. What does the lace length measure?",
      "steps": [
       "The lace follows the edge of the cloth.",
       "A path along the whole edge is the perimeter."
      ],
      "result": "The perimeter of the cloth"
     }
    },
    {
     "id": "p1-triangle",
     "kind": "quantity",
     "difficulty": 1,
     "skill": "perimeter-polygon",
     "targets": [],
     "prompt": "A triangle has sides of 5 cm, 6 cm and 7 cm. What is its perimeter in cm?",
     "value": "18",
     "acceptedUnits": [],
     "expression": "5 + 6 + 7",
     "hints": [
      "Perimeter means adding every side.",
      "This shape has three sides.",
      "Add the three side lengths together."
     ],
     "workedExample": {
      "prompt": "A triangle has sides of 3 cm, 4 cm and 5 cm. Find its perimeter.",
      "steps": [
       "Add the sides: 3 + 4 + 5.",
       "The total is 12 cm."
      ],
      "result": "12 cm"
     }
    },
    {
     "id": "p1-missing-fixed",
     "kind": "choice",
     "difficulty": 2,
     "skill": "perimeter-missing-side",
     "targets": [
      "pm-add-two"
     ],
     "prompt": "A rectangle has a perimeter of 20 cm. It is 6 cm long. How many cm wide is it?",
     "options": [
      {
       "id": "opt_a",
       "label": "4"
      },
      {
       "id": "opt_b",
       "label": "14"
      },
      {
       "id": "opt_c",
       "label": "8"
      },
      {
       "id": "opt_d",
       "label": "5"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pm-add-two",
      "opt_c": "careless",
      "opt_d": "careless"
     },
     "hints": [
      "The two lengths and the two widths add up to 20 cm.",
      "Half of the perimeter is one length plus one width.",
      "Halve 20, then take away the length."
     ],
     "workedExample": {
      "prompt": "A rectangle has a perimeter of 30 cm and a length of 9 cm. Find its width.",
      "steps": [
       "Half the perimeter: 30 ÷ 2 = 15 cm.",
       "Width: 15 − 9 = 6 cm."
      ],
      "result": "6 cm"
     },
     "expression": "20 / 2 - 6"
    },
    {
     "id": "p1-joined",
     "kind": "choice",
     "difficulty": 3,
     "skill": "perimeter-composite",
     "targets": [
      "pm-multiply"
     ],
     "prompt": "Two squares with sides of 5 cm are joined side by side to make a rectangle. What is the perimeter of the rectangle in cm?",
     "options": [
      {
       "id": "opt_a",
       "label": "30"
      },
      {
       "id": "opt_b",
       "label": "40"
      },
      {
       "id": "opt_c",
       "label": "25"
      },
      {
       "id": "opt_d",
       "label": "20"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "careless",
      "opt_c": "pm-multiply",
      "opt_d": "careless"
     },
     "hints": [
      "Draw the new rectangle and find its length and width.",
      "Joined side by side, the length doubles but the width stays.",
      "The new rectangle is 10 cm long and 5 cm wide."
     ],
     "workedExample": {
      "prompt": "Three squares with sides of 2 cm sit in a row. Find the perimeter of the long shape.",
      "steps": [
       "The shape is 6 cm long and 2 cm wide.",
       "Perimeter: 2 × (6 + 2) = 16 cm."
      ],
      "result": "16 cm"
     },
     "expression": "2 * (10 + 5)"
    }
   ],
   "patterns": [
    {
     "id": "p1-pat-sum",
     "difficulty": 1,
     "skill": "perimeter-rectangle",
     "targets": [
      "pm-add-two",
      "pm-multiply"
     ],
     "stem": "A rectangular card is {l} cm long and {b} cm wide. What is its perimeter in cm?",
     "variables": {
      "l": {
       "min": "7",
       "max": "25"
      },
      "b": {
       "min": "2",
       "max": "9"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "2 * (l + b)",
      "form": "integer",
      "unit": ""
     },
     "distractors": [
      {
       "expression": "l + b",
       "misconception": "pm-add-two"
      },
      {
       "expression": "l * b",
       "misconception": "pm-multiply"
      }
     ],
     "hints": [
      "A rectangle has four sides, two long and two short.",
      "Add the length and the width, then double the result.",
      "Add {l} and {b} first. Then multiply that sum by 2."
     ],
     "workedExample": {
      "prompt": "A photo frame is {l} cm long and {b} cm wide. Find its perimeter.",
      "steps": [
       "Add the length and width: {l} + {b} = {=l + b}.",
       "Double it for all four sides: 2 × {=l + b} = {=2 * (l + b)}."
      ],
      "result": "{=2 * (l + b)} cm"
     }
    },
    {
     "id": "p1-pat-square",
     "difficulty": 1,
     "skill": "perimeter-square",
     "targets": [],
     "stem": "Each side of a square tile is {s} cm. What is the perimeter of the tile in cm?",
     "variables": {
      "s": {
       "min": "5",
       "max": "99"
      }
     },
     "answer": {
      "expression": "4 * s",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "A square has four sides of the same length.",
      "Add one side four times, or multiply it by 4.",
      "Multiply {s} by 4."
     ],
     "workedExample": {
      "prompt": "A square garden bed has sides of {s} m. Find its perimeter.",
      "steps": [
       "All four sides are {s} m long.",
       "4 × {s} = {=4 * s}."
      ],
      "result": "{=4 * s} m"
     }
    },
    {
     "id": "p1-pat-missing",
     "difficulty": 2,
     "skill": "perimeter-missing-side",
     "targets": [
      "pm-add-two"
     ],
     "stem": "A rectangle has a perimeter of {=2 * (l + b)} cm. Its length is {l} cm. How many cm wide is it?",
     "variables": {
      "l": {
       "min": "6",
       "max": "30"
      },
      "b": {
       "min": "2",
       "max": "20"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "b",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Half the perimeter is one length plus one width.",
      "Halve the perimeter, then take away the length.",
      "Find half of the perimeter first. Then subtract {l} from it."
     ],
     "workedExample": {
      "prompt": "A park is {l} m long. Its perimeter is {=2 * (l + b)} m. How wide is it?",
      "steps": [
       "Half the perimeter: {=2 * (l + b)} ÷ 2 = {=l + b}.",
       "Take away the length: {=l + b} − {l} = {b}."
      ],
      "result": "{b} m"
     }
    },
    {
     "id": "p1-pat-fence",
     "difficulty": 2,
     "skill": "perimeter-cost",
     "targets": [
      "pm-add-two",
      "pm-multiply"
     ],
     "stem": "A rectangular garden is {l} m long and {b} m wide. Fencing costs ₹{r} per metre. What does it cost to fence the garden, in ₹?",
     "variables": {
      "l": {
       "min": "5",
       "max": "20",
       "exclude": [
        "6"
       ]
      },
      "b": {
       "min": "3",
       "max": "12"
      },
      "r": {
       "values": [
        "10",
        "20",
        "25",
        "50"
       ]
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "2 * (l + b) * r",
      "form": "integer",
      "unit": ""
     },
     "distractors": [
      {
       "expression": "(l + b) * r",
       "misconception": "pm-add-two"
      },
      {
       "expression": "l * b * r",
       "misconception": "pm-multiply"
      }
     ],
     "hints": [
      "First find the length of fence needed.",
      "The fence goes all the way round, so find the perimeter.",
      "Multiply the perimeter by the cost of one metre."
     ],
     "workedExample": {
      "prompt": "A plot is {l} m by {b} m. Wire costs ₹{r} a metre. Find the cost of wire round it.",
      "steps": [
       "Perimeter: 2 × ({l} + {b}) = {=2 * (l + b)} m.",
       "Cost: {=2 * (l + b)} × {r} = ₹{=2 * (l + b) * r}."
      ],
      "result": "₹{=2 * (l + b) * r}"
     }
    },
    {
     "id": "p1-pat-twice",
     "difficulty": 3,
     "skill": "perimeter-multi-step",
     "targets": [
      "pm-add-two"
     ],
     "stem": "A rectangular photo is {l} cm by {b} cm. A ribbon goes round it twice. How many cm of ribbon is used?",
     "variables": {
      "l": {
       "min": "8",
       "max": "30"
      },
      "b": {
       "min": "4",
       "max": "20"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "4 * (l + b)",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Find the distance round the photo once.",
      "The ribbon goes round twice, so double the perimeter.",
      "Find 2 × ({l} + {b}), then double that."
     ],
     "workedExample": {
      "prompt": "A table top is {l} dm by {b} dm. Tape goes round it twice. Find the length of tape.",
      "steps": [
       "Once round: 2 × ({l} + {b}) = {=2 * (l + b)} dm.",
       "Twice round: 2 × {=2 * (l + b)} = {=4 * (l + b)} dm."
      ],
      "result": "{=4 * (l + b)} dm"
     }
    },
    {
     "id": "p1-pat-reshape",
     "difficulty": 3,
     "skill": "perimeter-reshape",
     "targets": [],
     "stem": "Aman bends a wire of {=2 * (l + b)} cm into a rectangle {l} cm long. Then he bends it into a square. What is the side of the square in cm?",
     "variables": {
      "l": {
       "min": "6",
       "max": "30"
      },
      "b": {
       "min": "2",
       "max": "20"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      },
      {
       "expression": "(l + b) / 2",
       "integer": true
      }
     ],
     "answer": {
      "expression": "(l + b) / 2",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "The wire length stays the same when it is bent.",
      "The square's perimeter equals the wire length.",
      "Divide the wire length by 4."
     ],
     "workedExample": {
      "prompt": "A string of {=2 * (l + b)} cm is made into a square. Find each side.",
      "steps": [
       "The square's perimeter is {=2 * (l + b)} cm.",
       "Each side: {=2 * (l + b)} ÷ 4 = {=(l + b) / 2} cm."
      ],
      "result": "{=(l + b) / 2} cm"
     }
    }
   ],
   "retrieval": [
    {
     "id": "p1-ret-meaning",
     "kind": "choice",
     "difficulty": 1,
     "skill": "perimeter-meaning",
     "targets": [
      "pm-multiply",
      "pm-add-two"
     ],
     "prompt": "Quick check: what does perimeter measure?",
     "options": [
      {
       "id": "opt_a",
       "label": "Distance round the edge"
      },
      {
       "id": "opt_b",
       "label": "Space inside the shape"
      },
      {
       "id": "opt_c",
       "label": "Length of one side"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pm-multiply",
      "opt_c": "pm-add-two"
     },
     "hints": [
      "Think of a fence.",
      "A fence goes along the border of a field.",
      "Perimeter is about the path along the border."
     ],
     "workedExample": {
      "prompt": "What does a fence round a garden measure?",
      "steps": [
       "The fence runs along the border.",
       "So its length is the garden's perimeter."
      ],
      "result": "The perimeter"
     }
    },
    {
     "id": "p1-ret-square",
     "kind": "quantity",
     "difficulty": 1,
     "skill": "perimeter-square",
     "targets": [],
     "prompt": "Recall: a square has sides of 9 cm. What is its perimeter in cm?",
     "value": "36",
     "acceptedUnits": [],
     "expression": "4 * 9",
     "hints": [
      "All four sides match.",
      "Multiply one side by 4.",
      "Work out 4 × 9."
     ],
     "workedExample": {
      "prompt": "A square card has sides of 7 cm. Find its perimeter.",
      "steps": [
       "Four equal sides of 7 cm.",
       "4 × 7 = 28 cm."
      ],
      "result": "28 cm"
     }
    }
   ],
   "challenge": [
    {
     "id": "p1-chl-laps",
     "kind": "quantity",
     "difficulty": 3,
     "skill": "perimeter-multi-step",
     "targets": [
      "pm-add-two"
     ],
     "prompt": "A rectangular field is 40 m long and 25 m wide. Raju runs round it 3 times. How many metres does he run?",
     "value": "390",
     "acceptedUnits": [],
     "expression": "3 * 2 * (40 + 25)",
     "hints": [
      "First find the distance round the field once.",
      "Perimeter is twice the sum of the length and the width.",
      "Find 2 × (40 + 25), then multiply by the number of rounds."
     ],
     "workedExample": {
      "prompt": "A pool is 20 m by 10 m. Sana walks round it twice. How far does she walk?",
      "steps": [
       "Once round: 2 × (20 + 10) = 60 m.",
       "Twice round: 2 × 60 = 120 m."
      ],
      "result": "120 m"
     }
    }
   ]
  },
  {
   "key": "area",
   "title": "Area of a rectangle",
   "studentTitle": "Covering a rectangle",
   "objective": "I can find the area of a rectangle in square units.",
   "verifiability": "keyed",
   "prerequisites": [],
   "minutes": 10,
   "keyIdea": "Area is the space a flat shape covers, counted in squares.",
   "hook": "Tiling a kitchen floor in Chennai starts with working out its area.",
   "misconceptions": [
    {
     "id": "ar-add",
     "title": "Adding the sides for area",
     "studentFeedback": "Adding length and width feels natural. But area counts the squares inside, so we multiply rows by columns.",
     "teacherNote": "Learner adds sides instead of multiplying.",
     "refutation": "Area counts the squares inside. Multiply the length by the width.",
     "diagnosticItemId": "a-pat-tiles"
    },
    {
     "id": "ar-units",
     "title": "Forgetting square units",
     "studentFeedback": "The answer looks like a length, so cm seems right. Area counts squares, so its unit is square cm.",
     "teacherNote": "Learner writes cm instead of square cm.",
     "refutation": "Area is measured in squares: square cm or square m.",
     "diagnosticItemId": "a-units"
    }
   ],
   "explanations": [
    {
     "route": "picture",
     "body": "The model shows 3 rows of 4 squares. Each square is one square unit. There are 3 × 4 = 12 squares. So the area is 12 square units.",
     "visual": {
      "type": "area_model",
      "rows": 3,
      "cols": 4,
      "shadedRows": 3,
      "shadedCols": 4
     }
    },
    {
     "route": "everyday",
     "body": "Imran covers a table with square paper napkins. He counts how many napkins fit with no gaps. That count is the area of the table top in napkins."
    },
    {
     "route": "steps",
     "body": "Measure the length and the width in the same unit. Multiply them. Write the answer in square units, such as square cm."
    }
   ],
   "items": [
    {
     "id": "a-units",
     "kind": "choice",
     "difficulty": 1,
     "skill": "area-units",
     "targets": [
      "ar-units"
     ],
     "prompt": "Which unit is right for the area of a page?",
     "options": [
      {
       "id": "opt_a",
       "label": "square cm"
      },
      {
       "id": "opt_b",
       "label": "cm"
      },
      {
       "id": "opt_c",
       "label": "kg"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "ar-units",
      "opt_c": "careless"
     },
     "hints": [
      "Area counts small squares.",
      "A length unit measures a line, not a surface.",
      "Pick the unit that names a square."
     ],
     "workedExample": {
      "prompt": "Which unit suits the area of a football field?",
      "steps": [
       "Area covers a surface.",
       "Large surfaces are measured in square metres."
      ],
      "result": "square m"
     }
    },
    {
     "id": "a-chessboard",
     "kind": "quantity",
     "difficulty": 1,
     "skill": "area-counting",
     "targets": [],
     "prompt": "A chessboard has 8 rows of 8 squares. How many squares are on it?",
     "value": "64",
     "acceptedUnits": [],
     "expression": "8 * 8",
     "hints": [
      "Every row has the same number of squares.",
      "Multiply the rows by the squares in one row.",
      "Work out 8 × 8."
     ],
     "workedExample": {
      "prompt": "A sheet of stamps has 5 rows of 6 stamps. How many stamps are there?",
      "steps": [
       "Each row has 6 stamps.",
       "5 × 6 = 30 stamps."
      ],
      "result": "30 stamps"
     }
    },
    {
     "id": "a-compare",
     "kind": "choice",
     "difficulty": 2,
     "skill": "area-compare",
     "targets": [
      "ar-add"
     ],
     "prompt": "Card A is 6 cm by 4 cm. Card B is 5 cm by 5 cm. How many more square cm does card B cover?",
     "options": [
      {
       "id": "opt_a",
       "label": "1"
      },
      {
       "id": "opt_b",
       "label": "0"
      },
      {
       "id": "opt_c",
       "label": "9"
      },
      {
       "id": "opt_d",
       "label": "2"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "ar-add",
      "opt_c": "careless",
      "opt_d": "careless"
     },
     "hints": [
      "Find the area of each card first.",
      "Area is length times width for each card.",
      "Subtract the smaller area from the larger one."
     ],
     "workedExample": {
      "prompt": "A mat is 4 m by 3 m. A rug is 5 m by 2 m. Which covers more, and by how much?",
      "steps": [
       "Mat: 4 × 3 = 12 square m. Rug: 5 × 2 = 10 square m.",
       "The mat covers 12 − 10 = 2 square m more."
      ],
      "result": "The mat, by 2 square m"
     },
     "expression": "5 * 5 - 6 * 4"
    },
    {
     "id": "a-double",
     "kind": "choice",
     "difficulty": 3,
     "skill": "area-scaling",
     "targets": [
      "ar-add"
     ],
     "prompt": "The length and the width of a rectangle are both doubled. What happens to its area?",
     "options": [
      {
       "id": "opt_a",
       "label": "It becomes 4 times as big"
      },
      {
       "id": "opt_b",
       "label": "It becomes 2 times as big"
      },
      {
       "id": "opt_c",
       "label": "It stays the same"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "ar-add",
      "opt_c": "careless"
     },
     "hints": [
      "Try a small example, like 2 cm by 3 cm.",
      "Work out the area before and after doubling.",
      "Compare 2 × 3 with 4 × 6."
     ],
     "workedExample": {
      "prompt": "Each side of a square of side 3 cm is tripled. How does its area change?",
      "steps": [
       "Before: 3 × 3 = 9 square cm. After: 9 × 9 = 81 square cm.",
       "81 is 9 times 9, so the area is 9 times as big."
      ],
      "result": "9 times as big"
     }
    }
   ],
   "patterns": [
    {
     "id": "a-pat-tiles",
     "difficulty": 1,
     "skill": "area-counting",
     "targets": [
      "ar-add"
     ],
     "stem": "A floor has {r} rows of tiles with {c} tiles in each row. How many tiles cover the floor?",
     "variables": {
      "r": {
       "min": "3",
       "max": "12"
      },
      "c": {
       "min": "4",
       "max": "15"
      }
     },
     "answer": {
      "expression": "r * c",
      "form": "integer",
      "unit": ""
     },
     "distractors": [
      {
       "expression": "r + c",
       "misconception": "ar-add"
      },
      {
       "expression": "r * c + c",
       "misconception": "careless"
      }
     ],
     "hints": [
      "Every row has the same number of tiles.",
      "Equal rows: multiply the rows by the tiles in one row.",
      "Multiply {r} by {c}."
     ],
     "workedExample": {
      "prompt": "A wall has {r} rows of {c} bricks. How many bricks are there?",
      "steps": [
       "Each row has {c} bricks.",
       "{r} × {c} = {=r * c} bricks."
      ],
      "result": "{=r * c} bricks"
     }
    },
    {
     "id": "a-pat-rect",
     "difficulty": 1,
     "skill": "area-rectangle",
     "targets": [
      "ar-add"
     ],
     "stem": "A rectangle is {l} cm long and {b} cm wide. What is its area in square cm?",
     "variables": {
      "l": {
       "min": "2",
       "max": "30"
      },
      "b": {
       "min": "2",
       "max": "20"
      }
     },
     "answer": {
      "expression": "l * b",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Area counts the squares inside the rectangle.",
      "Multiply the length by the width.",
      "Work out {l} × {b}."
     ],
     "workedExample": {
      "prompt": "A notice board is {l} dm long and {b} dm wide. Find its area.",
      "steps": [
       "Area is length × width.",
       "{l} × {b} = {=l * b}."
      ],
      "result": "{=l * b} square dm"
     }
    },
    {
     "id": "a-pat-missing",
     "difficulty": 2,
     "skill": "area-missing-side",
     "targets": [
      "ar-add"
     ],
     "stem": "A rectangle has an area of {=l * b} square cm. It is {l} cm long. How many cm wide is it?",
     "variables": {
      "l": {
       "min": "2",
       "max": "20"
      },
      "b": {
       "min": "2",
       "max": "20"
      }
     },
     "answer": {
      "expression": "b",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Area is length times width.",
      "Divide the area by the length.",
      "Work out how many times {l} goes into the area."
     ],
     "workedExample": {
      "prompt": "A mat covers {=l * b} square m and is {l} m long. How wide is it?",
      "steps": [
       "Area = length × width.",
       "Width = {=l * b} ÷ {l} = {b} m."
      ],
      "result": "{b} m"
     }
    },
    {
     "id": "a-pat-cost",
     "difficulty": 2,
     "skill": "area-cost",
     "targets": [
      "ar-add"
     ],
     "stem": "A room floor is {l} m by {b} m. Tiling costs ₹{r} per square metre. What does tiling cost, in ₹?",
     "variables": {
      "l": {
       "min": "3",
       "max": "12"
      },
      "b": {
       "min": "3",
       "max": "10"
      },
      "r": {
       "values": [
        "100",
        "150",
        "200",
        "250"
       ]
      }
     },
     "answer": {
      "expression": "l * b * r",
      "form": "integer",
      "unit": ""
     },
     "distractors": [
      {
       "expression": "(l + b) * r",
       "misconception": "ar-add"
      },
      {
       "expression": "l * b * r + r",
       "misconception": "careless"
      }
     ],
     "hints": [
      "First find how much floor there is.",
      "The area of the floor is length times width.",
      "Multiply the area by the cost of one square metre."
     ],
     "workedExample": {
      "prompt": "A wall is {l} m by {b} m. Paint costs ₹{r} per square metre. Find the cost.",
      "steps": [
       "Area: {l} × {b} = {=l * b} square m.",
       "Cost: {=l * b} × {r} = ₹{=l * b * r}."
      ],
      "result": "₹{=l * b * r}"
     }
    },
    {
     "id": "a-pat-lshape",
     "difficulty": 3,
     "skill": "area-composite",
     "targets": [
      "ar-add"
     ],
     "stem": "An L-shaped garden is made of two rectangles. One is {a} m by {b} m. The other is {c} m by {d} m. What is the total area in square m?",
     "variables": {
      "a": {
       "min": "2",
       "max": "12"
      },
      "b": {
       "min": "2",
       "max": "12"
      },
      "c": {
       "min": "2",
       "max": "10"
      },
      "d": {
       "min": "2",
       "max": "10"
      }
     },
     "answer": {
      "expression": "a * b + c * d",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Split the shape into its two rectangles.",
      "Find the area of each rectangle.",
      "Add the two areas together."
     ],
     "workedExample": {
      "prompt": "A room has two parts, {a} m by {b} m and {c} m by {d} m. Find the floor area.",
      "steps": [
       "First part: {a} × {b} = {=a * b} square m.",
       "Second part: {c} × {d} = {=c * d} square m.",
       "Total: {=a * b} + {=c * d} = {=a * b + c * d} square m."
      ],
      "result": "{=a * b + c * d} square m"
     }
    },
    {
     "id": "a-pat-cutout",
     "difficulty": 3,
     "skill": "area-composite",
     "targets": [
      "ar-add"
     ],
     "stem": "A square lawn has sides of {s} m. A square flower bed with sides of {t} m is cut out of it. How much lawn is left, in square m?",
     "variables": {
      "s": {
       "min": "6",
       "max": "30"
      },
      "t": {
       "min": "2",
       "max": "5"
      }
     },
     "answer": {
      "expression": "s * s - t * t",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Find the area of the whole lawn first.",
      "Then find the area of the flower bed.",
      "Subtract the flower bed's area from the lawn's area."
     ],
     "workedExample": {
      "prompt": "A square sheet with sides of {s} cm has a square hole with sides of {t} cm. Find the paper left.",
      "steps": [
       "Sheet: {s} × {s} = {=s * s} square cm.",
       "Hole: {t} × {t} = {=t * t} square cm.",
       "Left: {=s * s} − {=t * t} = {=s * s - t * t} square cm."
      ],
      "result": "{=s * s - t * t} square cm"
     }
    }
   ],
   "retrieval": [
    {
     "id": "a-ret-meaning",
     "kind": "choice",
     "difficulty": 1,
     "skill": "area-meaning",
     "targets": [
      "ar-add"
     ],
     "prompt": "Quick check: what does area measure?",
     "options": [
      {
       "id": "opt_a",
       "label": "Space a flat shape covers"
      },
      {
       "id": "opt_b",
       "label": "Distance round a shape"
      },
      {
       "id": "opt_c",
       "label": "Weight of a shape"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "ar-add",
      "opt_c": "careless"
     },
     "hints": [
      "Think of covering a floor.",
      "Count the squares that fit inside.",
      "Area is about a surface, not an edge."
     ],
     "workedExample": {
      "prompt": "What does the carpet on a floor measure?",
      "steps": [
       "Carpet covers the floor surface.",
       "Covering a surface is area."
      ],
      "result": "Area"
     }
    },
    {
     "id": "a-ret-rect",
     "kind": "quantity",
     "difficulty": 1,
     "skill": "area-rectangle",
     "targets": [
      "ar-add"
     ],
     "prompt": "Recall: a rectangle is 7 cm by 3 cm. What is its area in square cm?",
     "value": "21",
     "acceptedUnits": [],
     "expression": "7 * 3",
     "hints": [
      "Area is length times width.",
      "Multiply the two sides.",
      "Work out 7 × 3."
     ],
     "workedExample": {
      "prompt": "A card is 6 cm by 2 cm. Find its area.",
      "steps": [
       "Area is length × width.",
       "6 × 2 = 12 square cm."
      ],
      "result": "12 square cm"
     }
    }
   ],
   "challenge": [
    {
     "id": "a-chl-tiles",
     "kind": "quantity",
     "difficulty": 3,
     "skill": "area-multi-step",
     "targets": [
      "ar-add"
     ],
     "prompt": "A hall floor is 12 m by 6 m. Square tiles with sides of 3 m cover it. How many tiles are needed?",
     "value": "8",
     "acceptedUnits": [],
     "expression": "(12 * 6) / (3 * 3)",
     "hints": [
      "Find the area of the hall first.",
      "Then find the area of one tile.",
      "Divide the hall's area by one tile's area."
     ],
     "workedExample": {
      "prompt": "A wall is 6 m by 4 m. Square panels with sides of 2 m cover it. How many panels are needed?",
      "steps": [
       "Wall: 6 × 4 = 24 square m. Panel: 2 × 2 = 4 square m.",
       "Panels: 24 ÷ 4 = 6."
      ],
      "result": "6 panels"
     }
    }
   ]
  },
  {
   "key": "perimeter-or-area",
   "title": "Perimeter or area?",
   "studentTitle": "Edge or inside?",
   "objective": "I can tell whether a problem needs perimeter or area.",
   "verifiability": "keyed",
   "prerequisites": [
    "perimeter",
    "area"
   ],
   "minutes": 10,
   "keyIdea": "Edges and borders need perimeter; covering a surface needs area.",
   "hook": "A Jaipur family buys lace for a tablecloth's edge and paint for a wall.",
   "misconceptions": [
    {
     "id": "pa-swap",
     "title": "Mixing up perimeter and area",
     "studentFeedback": "Both use length and width, so they feel alike. Perimeter follows the edge; area covers the inside.",
     "teacherNote": "Learner picks the wrong measure for the task.",
     "refutation": "Ask yourself: am I going round the edge, or covering the surface?",
     "diagnosticItemId": "pa-which"
    },
    {
     "id": "pa-same",
     "title": "Same perimeter means same area",
     "studentFeedback": "Two shapes with equal edges look like a match. But their insides can hold different numbers of squares.",
     "teacherNote": "Learner assumes equal perimeters give equal areas.",
     "refutation": "Shapes with the same perimeter can have different areas.",
     "diagnosticItemId": "pa-same-perimeter"
    }
   ],
   "explanations": [
    {
     "route": "picture",
     "body": "The table sorts jobs into two kinds. Going round an edge needs perimeter. Covering a surface needs area.",
     "visual": {
      "type": "table",
      "caption": "Which measure does the job need?",
      "columns": [
       "Job",
       "Measure"
      ],
      "rows": [
       [
        "Fence round a park",
        "Perimeter"
       ],
       [
        "Grass to cover a park",
        "Area"
       ],
       [
        "Frame round a photo",
        "Perimeter"
       ],
       [
        "Paint for a wall",
        "Area"
       ]
      ]
     }
    },
    {
     "route": "everyday",
     "body": "Lata wants lace round a cushion and cloth for its front. The lace follows the edge. The cloth covers the face. One job is perimeter, and the other is area."
    },
    {
     "route": "steps",
     "body": "Read the problem. Ask if it is about an edge or a surface. Use perimeter for an edge. Use area for a surface. Then calculate."
    }
   ],
   "items": [
    {
     "id": "pa-which",
     "kind": "choice",
     "difficulty": 1,
     "skill": "choose-measure",
     "targets": [
      "pa-swap"
     ],
     "prompt": "Neha wants to put a wooden frame round a painting. Which measure does she need?",
     "options": [
      {
       "id": "opt_a",
       "label": "Perimeter"
      },
      {
       "id": "opt_b",
       "label": "Area"
      },
      {
       "id": "opt_c",
       "label": "Weight"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-swap",
      "opt_c": "careless"
     },
     "hints": [
      "Think about where the frame goes.",
      "The frame runs along the edge of the painting.",
      "An edge measure is a distance round the shape."
     ],
     "workedExample": {
      "prompt": "Ravi wants carpet for his room floor. Which measure does he need?",
      "steps": [
       "Carpet covers the floor.",
       "Covering a surface needs area."
      ],
      "result": "Area"
     }
    },
    {
     "id": "pa-plough",
     "kind": "choice",
     "difficulty": 1,
     "skill": "choose-measure",
     "targets": [
      "pa-swap"
     ],
     "prompt": "A farmer wants to know how much land to plough. Which measure is this?",
     "options": [
      {
       "id": "opt_a",
       "label": "Area"
      },
      {
       "id": "opt_b",
       "label": "Perimeter"
      },
      {
       "id": "opt_c",
       "label": "Height"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-swap",
      "opt_c": "careless"
     },
     "hints": [
      "Ploughing goes over the whole field.",
      "Think about covering, not going round.",
      "Covering a surface uses the measure counted in squares."
     ],
     "workedExample": {
      "prompt": "A school wants a wall round its ground. Which measure is this?",
      "steps": [
       "A wall goes round the edge.",
       "Going round the edge needs perimeter."
      ],
      "result": "Perimeter"
     }
    },
    {
     "id": "pa-job",
     "kind": "choice",
     "difficulty": 1,
     "skill": "choose-measure",
     "targets": [
      "pa-swap"
     ],
     "prompt": "Which job needs area, not perimeter?",
     "options": [
      {
       "id": "opt_a",
       "label": "Covering a table with a cloth"
      },
      {
       "id": "opt_b",
       "label": "Putting lace round a table"
      },
      {
       "id": "opt_c",
       "label": "Running round a track"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-swap",
      "opt_c": "pa-swap"
     },
     "hints": [
      "One job covers a surface.",
      "The others follow an edge.",
      "Look for the job that hides the whole top."
     ],
     "workedExample": {
      "prompt": "Which job needs perimeter: painting a door, or fixing a border round it?",
      "steps": [
       "Painting covers the surface.",
       "A border goes round the edge, so it needs perimeter."
      ],
      "result": "Fixing a border round it"
     }
    },
    {
     "id": "pa-same-perimeter",
     "kind": "choice",
     "difficulty": 2,
     "skill": "compare-shapes",
     "targets": [
      "pa-same"
     ],
     "prompt": "Rectangle P is 5 cm by 3 cm. Rectangle Q is 7 cm by 1 cm. Both have a perimeter of 16 cm. Which covers more area?",
     "options": [
      {
       "id": "opt_a",
       "label": "Rectangle P"
      },
      {
       "id": "opt_b",
       "label": "They cover the same area"
      },
      {
       "id": "opt_c",
       "label": "Rectangle Q"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-same",
      "opt_c": "careless"
     },
     "hints": [
      "Equal edges do not mean equal insides.",
      "Find length × width for each rectangle.",
      "Compare 5 × 3 with 7 × 1."
     ],
     "workedExample": {
      "prompt": "Square S is 4 cm by 4 cm. Rectangle T is 6 cm by 2 cm. Which covers more?",
      "steps": [
       "S: 4 × 4 = 16 square cm. T: 6 × 2 = 12 square cm.",
       "16 is more, so S covers more."
      ],
      "result": "Square S"
     }
    },
    {
     "id": "pa-two-jobs",
     "kind": "quantity",
     "difficulty": 3,
     "skill": "perimeter-and-area",
     "targets": [
      "pa-swap"
     ],
     "prompt": "A garden is 10 m by 6 m. Fencing costs ₹50 per metre, and grass costs ₹20 per square metre. What is the total cost in ₹?",
     "value": "2800",
     "acceptedUnits": [],
     "expression": "2 * (10 + 6) * 50 + 10 * 6 * 20",
     "hints": [
      "There are two jobs: one round the edge, one over the surface.",
      "Find the fence length and the grass area separately.",
      "Work out each cost, then add them."
     ],
     "workedExample": {
      "prompt": "A plot is 5 m by 4 m. Wire costs ₹10 per metre and seed costs ₹5 per square metre. Find the total cost.",
      "steps": [
       "Wire: 2 × (5 + 4) = 18 m, costing ₹180.",
       "Seed: 5 × 4 = 20 square m, costing ₹100.",
       "Total: ₹180 + ₹100 = ₹280."
      ],
      "result": "₹280"
     }
    }
   ],
   "patterns": [
    {
     "id": "pa-pat-fence",
     "difficulty": 1,
     "skill": "perimeter-square",
     "targets": [
      "pa-swap"
     ],
     "stem": "A square garden has sides of {s} m. How many metres of fence go round it?",
     "variables": {
      "s": {
       "min": "5",
       "max": "99"
      }
     },
     "answer": {
      "expression": "4 * s",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "The fence goes round the edge.",
      "Going round means adding all four sides.",
      "Multiply one side by 4."
     ],
     "workedExample": {
      "prompt": "A square park has sides of {s} m. How long is a path round it?",
      "steps": [
       "The path goes along all four sides.",
       "4 × {s} = {=4 * s} m."
      ],
      "result": "{=4 * s} m"
     }
    },
    {
     "id": "pa-pat-paint",
     "difficulty": 2,
     "skill": "area-cost",
     "targets": [
      "pa-swap"
     ],
     "stem": "A wall is {l} m long and {h} m high. Painting costs ₹{r} per square metre. What does painting it cost, in ₹?",
     "variables": {
      "l": {
       "min": "3",
       "max": "12",
       "exclude": [
        "4",
        "6"
       ]
      },
      "h": {
       "min": "2",
       "max": "5"
      },
      "r": {
       "values": [
        "20",
        "30",
        "40",
        "50"
       ]
      }
     },
     "answer": {
      "expression": "l * h * r",
      "form": "integer",
      "unit": ""
     },
     "distractors": [
      {
       "expression": "2 * (l + h) * r",
       "misconception": "pa-swap"
      },
      {
       "expression": "(l + h) * r",
       "misconception": "pa-swap"
      }
     ],
     "hints": [
      "Paint covers the surface of the wall.",
      "Find how many square metres the wall has.",
      "Multiply that by the cost of one square metre."
     ],
     "workedExample": {
      "prompt": "A board is {l} m by {h} m. Polish costs ₹{r} per square metre. Find the cost.",
      "steps": [
       "Area: {l} × {h} = {=l * h} square m.",
       "Cost: {=l * h} × {r} = ₹{=l * h * r}."
      ],
      "result": "₹{=l * h * r}"
     }
    },
    {
     "id": "pa-pat-square-side",
     "difficulty": 2,
     "skill": "compare-shapes",
     "targets": [
      "pa-same"
     ],
     "stem": "A rectangle is {l} cm by {b} cm. A square has the same perimeter. What is the side of the square in cm?",
     "variables": {
      "l": {
       "min": "4",
       "max": "30"
      },
      "b": {
       "min": "2",
       "max": "20"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      },
      {
       "expression": "(l + b) / 2",
       "integer": true
      }
     ],
     "answer": {
      "expression": "(l + b) / 2",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Find the rectangle's perimeter first.",
      "The square has four equal sides.",
      "Share the perimeter equally among the four sides."
     ],
     "workedExample": {
      "prompt": "A rectangle is {l} m by {b} m. A square path is just as long all the way round. How long is each side?",
      "steps": [
       "Rectangle: 2 × ({l} + {b}) = {=2 * (l + b)} m.",
       "Square side: {=2 * (l + b)} ÷ 4 = {=(l + b) / 2} m."
      ],
      "result": "{=(l + b) / 2} m"
     }
    },
    {
     "id": "pa-pat-width-then-area",
     "difficulty": 3,
     "skill": "perimeter-and-area",
     "targets": [
      "pa-swap"
     ],
     "stem": "A rectangular park is {l} m long. Its perimeter is {=2 * (l + b)} m. How many square metres does it cover?",
     "variables": {
      "l": {
       "min": "10",
       "max": "40"
      },
      "b": {
       "min": "4",
       "max": "20"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "l * b",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "You need the width before you can find the area.",
      "Halve the perimeter, then take away the length.",
      "Multiply the length by the width you found."
     ],
     "workedExample": {
      "prompt": "A field is {l} m long with a perimeter of {=2 * (l + b)} m. Find its area.",
      "steps": [
       "Half the perimeter: {=l + b} m. Width: {=l + b} − {l} = {b} m.",
       "Area: {l} × {b} = {=l * b} square m."
      ],
      "result": "{=l * b} square m"
     }
    },
    {
     "id": "pa-pat-rope",
     "difficulty": 3,
     "skill": "choose-measure",
     "targets": [
      "pa-swap"
     ],
     "stem": "A rectangular pool is {l} m by {b} m. Tiles go on its floor and a rope goes round its edge. How many metres of rope are needed?",
     "variables": {
      "l": {
       "min": "5",
       "max": "25"
      },
      "b": {
       "min": "3",
       "max": "15"
      }
     },
     "constraints": [
      {
       "expression": "l - b",
       "min": "1"
      }
     ],
     "answer": {
      "expression": "2 * (l + b)",
      "form": "integer",
      "unit": ""
     },
     "hints": [
      "Two jobs are described, but only one is asked about.",
      "The rope goes round the edge.",
      "Add the length and the width, then double."
     ],
     "workedExample": {
      "prompt": "A rug is {l} m by {b} m. A fringe goes round it and a pattern covers it. How much fringe is needed?",
      "steps": [
       "The fringe follows the edge, so find the perimeter.",
       "2 × ({l} + {b}) = {=2 * (l + b)} m."
      ],
      "result": "{=2 * (l + b)} m"
     }
    }
   ],
   "retrieval": [
    {
     "id": "pa-ret-fence",
     "kind": "choice",
     "difficulty": 1,
     "skill": "choose-measure",
     "targets": [
      "pa-swap"
     ],
     "prompt": "Quick check: a fence round a field measures what?",
     "options": [
      {
       "id": "opt_a",
       "label": "Perimeter"
      },
      {
       "id": "opt_b",
       "label": "Area"
      },
      {
       "id": "opt_c",
       "label": "Volume"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-swap",
      "opt_c": "careless"
     },
     "hints": [
      "A fence follows the edge.",
      "Think of walking along the border.",
      "The edge measure is a distance round."
     ],
     "workedExample": {
      "prompt": "Grass seed for a lawn measures what?",
      "steps": [
       "Seed covers the lawn surface.",
       "Covering a surface is area."
      ],
      "result": "Area"
     }
    },
    {
     "id": "pa-ret-same",
     "kind": "choice",
     "difficulty": 2,
     "skill": "compare-shapes",
     "targets": [
      "pa-same"
     ],
     "prompt": "Recall: two shapes have the same perimeter. Must their areas match?",
     "options": [
      {
       "id": "opt_a",
       "label": "No, they can differ"
      },
      {
       "id": "opt_b",
       "label": "Yes, always"
      },
      {
       "id": "opt_c",
       "label": "Only for triangles"
      }
     ],
     "key": "opt_a",
     "distractorMap": {
      "opt_b": "pa-same",
      "opt_c": "careless"
     },
     "hints": [
      "Think of a long thin rectangle and a square.",
      "Compare how many squares each one holds.",
      "A 7 by 1 rectangle and a 4 by 4 square are worth comparing."
     ],
     "workedExample": {
      "prompt": "Do two rooms with the same floor area always have the same distance round?",
      "steps": [
       "A 4 m by 4 m room has area 16 square m and edge 16 m.",
       "An 8 m by 2 m room has area 16 square m and edge 20 m."
      ],
      "result": "No, the distance round can differ"
     }
    }
   ],
   "challenge": [
    {
     "id": "pa-chl-square-field",
     "kind": "quantity",
     "difficulty": 3,
     "skill": "perimeter-and-area",
     "targets": [
      "pa-swap"
     ],
     "prompt": "A square field has a perimeter of 48 m. Rice is planted on all of it. How many square metres of rice are planted?",
     "value": "144",
     "acceptedUnits": [],
     "expression": "(48 / 4) * (48 / 4)",
     "hints": [
      "First find the length of one side.",
      "A square's four sides are equal, so divide the perimeter by 4.",
      "Then multiply the side by itself."
     ],
     "workedExample": {
      "prompt": "A square tile has a perimeter of 20 cm. Find its area.",
      "steps": [
       "Side: 20 ÷ 4 = 5 cm.",
       "Area: 5 × 5 = 25 square cm."
      ],
      "result": "25 square cm"
     }
    }
   ]
  }
 ]
}
```
<!-- prettier-ignore-end -->
<!-- /generated:example -->

### Schema (JSON Schema, draft 2020-12)

<!-- generated:schema -->
<!-- prettier-ignore-start -->
```json
{"$id":"https://gaps.app/schema/topic-file-1.json","title":"Gaps topic file (content standard v1)","$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"standard":{"type":"number","const":1},"slug":{"type":"string","minLength":1,"maxLength":120,"pattern":"^[a-z0-9]+(?:-[a-z0-9]+)*$"},"level":{"type":"string","minLength":1,"maxLength":20},"subject":{"type":"string","minLength":1,"maxLength":64},"title":{"type":"string","minLength":1,"maxLength":140},"syllabusRef":{"type":"string","maxLength":200},"source":{"type":"string","enum":["plan","curated"]},"icon":{"type":"string","minLength":1,"maxLength":64},"provenance":{"type":"object","properties":{"authorSource":{"type":"string","enum":["pipeline","subscription","agent","staff"]},"modelLabel":{"type":"string","minLength":1,"maxLength":120},"promptVersion":{"type":"string","minLength":1,"maxLength":60},"date":{"type":"string","pattern":"^\\d{4}-\\d{2}-\\d{2}$"},"provider":{"type":"string","minLength":1,"maxLength":40},"models":{"type":"object","properties":{"writer":{"type":"string","minLength":1,"maxLength":120},"checker":{"type":"string","minLength":1,"maxLength":120}},"required":["writer","checker"],"additionalProperties":false},"promptVersions":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"string"}},"costInr":{"type":"number","minimum":0}},"required":["authorSource","modelLabel","promptVersion","date"],"additionalProperties":false},"concepts":{"minItems":3,"maxItems":10,"type":"array","items":{"$ref":"#/$defs/__schema0"}},"checks":{"type":"object","properties":{"status":{"type":"string","enum":["passed","queued"]},"checkedAt":{"type":"string","minLength":1,"maxLength":40},"concepts":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"object","properties":{"attempts":{"type":"integer","minimum":0,"maximum":9007199254740991},"computedLane":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"string","enum":["quantity","choice","pattern"]}},"reports":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{}}},"required":["attempts","computedLane","reports"],"additionalProperties":false}},"droppedConcepts":{"type":"array","items":{"type":"object","properties":{"key":{"type":"string"},"reason":{"type":"string"}},"required":["key","reason"],"additionalProperties":false}}},"required":["status","checkedAt","concepts"],"additionalProperties":false},"contentHash":{"type":"string","maxLength":80}},"required":["standard","slug","level","subject","title","syllabusRef","source","provenance","concepts"],"additionalProperties":false,"$defs":{"__schema0":{"type":"object","properties":{"key":{"type":"string","minLength":1,"maxLength":32,"pattern":"^[a-z0-9]+(?:[-_][a-z0-9]+)*$"},"title":{"type":"string","minLength":1,"maxLength":120},"studentTitle":{"type":"string","minLength":1,"maxLength":120},"objective":{"type":"string","minLength":1,"maxLength":200},"verifiability":{"type":"string","enum":["keyed","open"]},"prerequisites":{"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema1"}},"minutes":{"anyOf":[{"type":"number","const":5},{"type":"number","const":10},{"type":"number","const":15}]},"keyIdea":{"type":"string","minLength":1,"maxLength":400},"hook":{"type":"string","minLength":1,"maxLength":300},"misconceptions":{"minItems":1,"maxItems":8,"type":"array","items":{"$ref":"#/$defs/__schema2"}},"explanations":{"minItems":1,"maxItems":5,"type":"array","items":{"$ref":"#/$defs/__schema3"}},"items":{"maxItems":20,"type":"array","items":{"$ref":"#/$defs/__schema11"}},"patterns":{"maxItems":14,"type":"array","items":{"$ref":"#/$defs/__schema29"}},"retrieval":{"maxItems":5,"type":"array","items":{"$ref":"#/$defs/__schema11"}},"challenge":{"maxItems":4,"type":"array","items":{"$ref":"#/$defs/__schema11"}},"sequence":{"maxItems":40,"type":"array","items":{"$ref":"#/$defs/__schema35"}},"knowledgeType":{"type":"string","enum":["procedure","concept","interpretation","skill"]},"involvesBodyOrTools":{"type":"boolean"},"model":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{}}},"required":["key","title","studentTitle","objective","verifiability","prerequisites","minutes","keyIdea","hook","misconceptions","explanations","items","patterns","retrieval","challenge"],"additionalProperties":false},"__schema1":{"type":"string","minLength":1,"maxLength":130},"__schema2":{"type":"object","properties":{"id":{"type":"string","minLength":1,"maxLength":40},"title":{"type":"string","minLength":1,"maxLength":160},"studentFeedback":{"type":"string","minLength":1,"maxLength":500},"teacherNote":{"type":"string","minLength":1,"maxLength":300},"refutation":{"type":"string","minLength":1,"maxLength":500},"diagnosticItemId":{"type":"string","minLength":1,"maxLength":40}},"required":["id","title","studentFeedback","teacherNote","refutation","diagnosticItemId"],"additionalProperties":false},"__schema3":{"type":"object","properties":{"route":{"type":"string","enum":["picture","everyday","steps"]},"body":{"type":"string","minLength":1,"maxLength":900},"visual":{"$ref":"#/$defs/__schema4"}},"required":["route","body"],"additionalProperties":false},"__schema4":{"oneOf":[{"type":"object","properties":{"type":{"type":"string","const":"fraction_bar"},"bars":{"type":"array","items":{"type":"object","properties":{"parts":{"type":"integer","exclusiveMinimum":0,"maximum":9007199254740991},"shaded":{"type":"integer","minimum":0,"maximum":9007199254740991},"label":{"type":"string"},"highlightUnknown":{"type":"boolean"}},"required":["parts","shaded"]}}},"required":["type","bars"]},{"type":"object","properties":{"type":{"type":"string","const":"number_line"},"min":{"type":"integer","minimum":-9007199254740991,"maximum":9007199254740991},"max":{"type":"integer","minimum":-9007199254740991,"maximum":9007199254740991},"divisions":{"type":"integer","exclusiveMinimum":0,"maximum":9007199254740991},"markers":{"type":"array","items":{"type":"object","properties":{"value":{"$ref":"#/$defs/__schema5"},"label":{"type":"string"}},"required":["value"]}},"jumps":{"type":"array","items":{"type":"object","properties":{"from":{"$ref":"#/$defs/__schema5"},"to":{"$ref":"#/$defs/__schema5"},"label":{"type":"string"}},"required":["from","to"]}}},"required":["type","min","max","divisions"]},{"type":"object","properties":{"type":{"type":"string","const":"area_model"},"rows":{"type":"integer","exclusiveMinimum":0,"maximum":9007199254740991},"cols":{"type":"integer","exclusiveMinimum":0,"maximum":9007199254740991},"shadedRows":{"type":"integer","minimum":0,"maximum":9007199254740991},"shadedCols":{"type":"integer","minimum":0,"maximum":9007199254740991}},"required":["type","rows","cols","shadedRows","shadedCols"]},{"type":"object","properties":{"type":{"type":"string","const":"table"},"caption":{"type":"string"},"columns":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema6"}},"rows":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema7"}}},"required":["type","columns","rows"]},{"type":"object","properties":{"type":{"type":"string","const":"bar_chart"},"title":{"type":"string","minLength":1},"unit":{"type":"string"},"bars":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema8"}}},"required":["type","title","bars"]},{"type":"object","properties":{"type":{"type":"string","const":"timeline"},"title":{"type":"string","minLength":1},"events":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema9"}}},"required":["type","title","events"]},{"type":"object","properties":{"type":{"type":"string","const":"flow"},"title":{"type":"string","minLength":1},"nodes":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema10"}},"edges":{"type":"array","items":{"type":"object","properties":{"from":{"type":"string","minLength":1},"to":{"type":"string","minLength":1},"label":{"type":"string"}},"required":["from","to"]}}},"required":["type","title","nodes","edges"]}]},"__schema5":{"type":"object","properties":{"n":{"type":"integer","minimum":-9007199254740991,"maximum":9007199254740991},"d":{"type":"integer","exclusiveMinimum":0,"maximum":9007199254740991}},"required":["n","d"]},"__schema6":{"type":"string","minLength":1},"__schema7":{"type":"array","items":{"type":"string"}},"__schema8":{"type":"object","properties":{"label":{"type":"string","minLength":1},"value":{"type":"number"}},"required":["label","value"]},"__schema9":{"type":"object","properties":{"label":{"type":"string","minLength":1},"detail":{"type":"string","minLength":1}},"required":["label","detail"]},"__schema10":{"type":"object","properties":{"id":{"type":"string","minLength":1},"label":{"type":"string","minLength":1}},"required":["id","label"]},"__schema11":{"oneOf":[{"type":"object","properties":{"kind":{"type":"string","const":"choice"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"options":{"minItems":2,"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema22"}},"key":{"type":"string","minLength":1,"maxLength":40},"distractorMap":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"string"}},"expression":{"type":"string","minLength":1,"maxLength":160}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","options","key","distractorMap"],"additionalProperties":false},{"type":"object","properties":{"kind":{"type":"string","const":"multi_select"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"options":{"minItems":2,"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema22"}},"key":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema23"}},"distractorMap":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"string"}}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","options","key","distractorMap"],"additionalProperties":false},{"type":"object","properties":{"kind":{"type":"string","const":"order"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"options":{"minItems":2,"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema22"}},"key":{"minItems":2,"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema24"}}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","options","key"],"additionalProperties":false},{"type":"object","properties":{"kind":{"type":"string","const":"match"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"leftItems":{"minItems":2,"maxItems":5,"type":"array","items":{"$ref":"#/$defs/__schema22"}},"rightOptions":{"minItems":2,"maxItems":5,"type":"array","items":{"$ref":"#/$defs/__schema22"}},"key":{"type":"object","propertyNames":{"type":"string"},"additionalProperties":{"type":"string"}}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","leftItems","rightOptions","key"],"additionalProperties":false},{"type":"object","properties":{"kind":{"type":"string","const":"cloze"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"before":{"type":"string","maxLength":400},"after":{"type":"string","maxLength":400},"wordBank":{"maxItems":12,"type":"array","items":{"$ref":"#/$defs/__schema25"}},"blanks":{"minItems":1,"maxItems":3,"type":"array","items":{"$ref":"#/$defs/__schema26"}}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","before","after","blanks"],"additionalProperties":false},{"type":"object","properties":{"kind":{"type":"string","const":"quantity"},"id":{"$ref":"#/$defs/__schema12"},"difficulty":{"$ref":"#/$defs/__schema13"},"skill":{"$ref":"#/$defs/__schema14"},"targets":{"$ref":"#/$defs/__schema15"},"prompt":{"$ref":"#/$defs/__schema17"},"hints":{"$ref":"#/$defs/__schema18"},"workedExample":{"$ref":"#/$defs/__schema19"},"visual":{"$ref":"#/$defs/__schema21"},"value":{"type":"string","minLength":1,"maxLength":80},"acceptedUnits":{"maxItems":8,"type":"array","items":{"$ref":"#/$defs/__schema28"}},"interval":{"type":"object","properties":{"min":{"type":"string","minLength":1,"maxLength":80},"max":{"type":"string","minLength":1,"maxLength":80}},"required":["min","max"],"additionalProperties":false},"expression":{"type":"string","minLength":1,"maxLength":160}},"required":["kind","id","difficulty","skill","targets","prompt","hints","workedExample","value","acceptedUnits"],"additionalProperties":false}]},"__schema12":{"type":"string","minLength":1,"maxLength":40},"__schema13":{"anyOf":[{"type":"number","const":1},{"type":"number","const":2},{"type":"number","const":3}]},"__schema14":{"type":"string","minLength":1,"maxLength":40},"__schema15":{"maxItems":4,"type":"array","items":{"$ref":"#/$defs/__schema16"}},"__schema16":{"type":"string","minLength":1,"maxLength":40},"__schema17":{"type":"string","minLength":1,"maxLength":500},"__schema18":{"type":"array","prefixItems":[{"type":"string","minLength":1,"maxLength":200},{"type":"string","minLength":1,"maxLength":200},{"type":"string","minLength":1,"maxLength":200}],"items":false,"minItems":3,"maxItems":3},"__schema19":{"type":"object","properties":{"prompt":{"type":"string","minLength":1,"maxLength":400},"steps":{"minItems":2,"maxItems":6,"type":"array","items":{"$ref":"#/$defs/__schema20"}},"result":{"type":"string","minLength":1,"maxLength":200}},"required":["prompt","steps","result"],"additionalProperties":false},"__schema20":{"type":"string","minLength":1,"maxLength":300},"__schema21":{"$ref":"#/$defs/__schema4"},"__schema22":{"type":"object","properties":{"id":{"type":"string","minLength":1,"maxLength":40},"label":{"type":"string","minLength":1,"maxLength":200}},"required":["id","label"],"additionalProperties":false},"__schema23":{"type":"string","minLength":1,"maxLength":40},"__schema24":{"type":"string","minLength":1,"maxLength":40},"__schema25":{"type":"string","minLength":1,"maxLength":80},"__schema26":{"minItems":1,"type":"array","items":{"$ref":"#/$defs/__schema27"}},"__schema27":{"type":"string","minLength":1,"maxLength":100},"__schema28":{"type":"string","minLength":1,"maxLength":32},"__schema29":{"type":"object","properties":{"id":{"type":"string","minLength":1,"maxLength":40},"difficulty":{"anyOf":[{"type":"number","const":1},{"type":"number","const":2},{"type":"number","const":3}]},"skill":{"type":"string","minLength":1,"maxLength":40},"targets":{"$ref":"#/$defs/__schema15"},"stem":{"type":"string","minLength":1,"maxLength":500},"variables":{"type":"object","propertyNames":{"$ref":"#/$defs/__schema30"},"additionalProperties":{"$ref":"#/$defs/__schema31"}},"constraints":{"maxItems":4,"type":"array","items":{"$ref":"#/$defs/__schema33"}},"answer":{"type":"object","properties":{"expression":{"type":"string","minLength":1,"maxLength":160},"form":{"type":"string","enum":["integer","fraction","decimal","any"]},"unit":{"type":"string","maxLength":32},"min":{"$ref":"#/$defs/__schema32"},"max":{"$ref":"#/$defs/__schema32"}},"required":["expression","form","unit"],"additionalProperties":false},"distractors":{"maxItems":4,"type":"array","items":{"$ref":"#/$defs/__schema34"}},"hints":{"type":"array","prefixItems":[{"type":"string","minLength":1,"maxLength":200},{"type":"string","minLength":1,"maxLength":200},{"type":"string","minLength":1,"maxLength":200}],"items":false,"minItems":3,"maxItems":3},"workedExample":{"$ref":"#/$defs/__schema19"}},"required":["id","difficulty","skill","targets","stem","variables","answer","hints","workedExample"],"additionalProperties":false},"__schema30":{"type":"string","pattern":"^[a-z][a-z0-9_]{0,15}$"},"__schema31":{"anyOf":[{"type":"object","properties":{"min":{"$ref":"#/$defs/__schema32"},"max":{"$ref":"#/$defs/__schema32"},"step":{"$ref":"#/$defs/__schema32"},"exclude":{"maxItems":20,"type":"array","items":{"$ref":"#/$defs/__schema32"}}},"required":["min","max"],"additionalProperties":false},{"type":"object","properties":{"values":{"minItems":1,"maxItems":60,"type":"array","items":{"$ref":"#/$defs/__schema32"}}},"required":["values"],"additionalProperties":false}]},"__schema32":{"type":"string","minLength":1,"maxLength":24},"__schema33":{"type":"object","properties":{"expression":{"type":"string","minLength":1,"maxLength":160},"min":{"$ref":"#/$defs/__schema32"},"max":{"$ref":"#/$defs/__schema32"},"integer":{"type":"boolean"}},"required":["expression"],"additionalProperties":false},"__schema34":{"type":"object","properties":{"expression":{"type":"string","minLength":1,"maxLength":160},"misconception":{"type":"string","minLength":1,"maxLength":40}},"required":["expression","misconception"],"additionalProperties":false},"__schema35":{"type":"string","minLength":1,"maxLength":40}}}
```
<!-- prettier-ignore-end -->
<!-- /generated:schema -->
