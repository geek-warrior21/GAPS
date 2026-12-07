# Content standard v1

One structure for every topic, whoever writes it: the API pipeline (C4–C7), a founder working in a
chat with their own AI subscription, a coding agent writing into the inbox, or staff. Every topic is
one **topic file** that passes one **gate**.

- Schema: `TopicFileSchema` in `packages/contracts/src/topic-file.ts`, published as JSON Schema in
  `packages/contracts/schema/topic-file.schema.json` (`pnpm content:schema` regenerates it; a test
  fails when it is stale).
- Gate: `pnpm catalog:import` for hand- and agent-written files (docs/authoring/), and the author
  pipeline for API-written ones. Both run the same `checkConceptKit` (`packages/ai`).
- Example: `content/catalog/examples/class-6-mensuration.json`, an original Class 6 topic that
  passes every code check.
- Authoring kits: `docs/authoring/MASTER_PROMPT.md` (a chat) and `docs/authoring/AGENT_AUTHORING.md`
  (a coding agent).

The standard is built from what the code already has: the curriculum model (subject → level →
course → concept), content tiers (T1/T3/T4), the component registry and its refs, the lesson-plan
beats (`ARC_ACTIONS`), the C5 pack contract (`PackAuthorOutputSchema`), §A4/§A12 of
docs/INTELLIGENCE.md and the computed lane (§A20.14). Where this document and the code disagree,
the code wins; the differences found while writing it are listed at the end.

## 1. Hierarchy and ids

**subject → level → topic → concept → pieces.**

| Level   | What it is                                                                   | Id rule                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| subject | An Explore category (`school-maths`, `school-science`, …)                    | the category id                                                                                                                                                    |
| level   | A class (`6`–`12`), `college` or `other`                                     | as in plan.csv                                                                                                                                                     |
| topic   | One plan.csv row; one file; becomes one course (world)                       | slug `class-<level>-<title words>`, lowercase, hyphens (`class-6-mensuration`). It must equal the plan's slug, and the file's `title` must equal the plan's title. |
| concept | 3–10 per topic (§A4)                                                         | `key`: lowercase letters and digits joined by `-` or `_`, at most 32 characters, unique in the file (`perimeter`, `c2`)                                            |
| piece   | A misconception, explanation, question, pattern, retrieval item or challenge | `id`: at most 40 characters, unique within its concept (`p1-pat-sum`, `GMC-1`)                                                                                     |

**Prerequisites** (per concept, at most 6):

- a concept `key` from **earlier** in the same file (so the file is in prerequisite order, which
  also makes the graph acyclic);
- a curated concept id (`MATH-FRAC-PART`);
- `topic:<slug>`, a link to another topic. It stays in the file; the course graph keeps only the
  topic's own concepts and curated ids.

The prerequisite chain inside a topic is at most 4 deep (§A4).

## 2. The concept kit

Every concept carries the map fields (`key`, `title`, `studentTitle`, `objective`, `verifiability`
(`keyed` or `open`), `prerequisites`, `minutes` (5, 10 or 15)) and its kit:

| Piece                | Required       | Limits and rules                                                                                                                                                                                                                              |
| -------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `objective`          | 1              | One learner-facing sentence, at most 15 words ("I can …").                                                                                                                                                                                    |
| `keyIdea`            | 1              | The one idea to remember, at most 25 words.                                                                                                                                                                                                   |
| `hook`               | 1              | One line linking the concept to everyday life in India, at most 25 words.                                                                                                                                                                     |
| `explanations`       | exactly 3      | Routes `picture` (with a visual built from data: `fraction_bar`, `number_line`, `area_model`, `table`, `bar_chart`, `timeline`, `flow`), `everyday` and `steps`; each at most 90 words. Every question also carries a worked example (below). |
| `misconceptions`     | 2–5            | `id`, `title`, `studentFeedback` (≤ 40 words: why it is tempting and what is true), `teacherNote` (≤ 25 words), `refutation` (≤ 40 words: the true idea), `diagnosticItemId` (a choice question or pattern with a wrong option mapped to it). |
| `items` + `patterns` | 10–14 together | Three tiers: `difficulty` 1 warm-up, 2 core, 3 stretch, at least 3 in each. Kinds: `choice`, `multi_select`, `order`, `match`, `cloze`, `quantity`.                                                                                           |
| `retrieval`          | 2–3            | Short questions for spaced review, same shape as items.                                                                                                                                                                                       |
| `challenge`          | 1–2            | Multi-step questions at difficulty 3, same shape as items.                                                                                                                                                                                    |

Every question (item, pattern, retrieval item, challenge) has:

- `skill`: a short tag for what it practises (`perimeter-rectangle`);
- `targets`: the misconception ids it can catch (may be empty);
- its key and input fields (see the schema); a number answer carries `expression` (digits,
  `+ - * /`, brackets), whose exact value is the answer;
- for choice and multi-select: a `distractorMap` giving every wrong option a misconception id, or
  `careless`;
- `hints`: exactly three rungs, **nudge → method → worked step**. No rung may state the answer (the
  leak guard checks all three, which is stricter than "hints 1 and 2");
- `workedExample`: a fully worked sibling question with different details (2–6 steps and a
  result).

Question prompts are at most 50 words; hints at most 40.

## 3. What to show when

The planner chooses among the pieces; the standard guarantees every beat has material. Beats are
`ARC_ACTIONS` in `packages/contracts/src/intel.ts`; refs are the component refs the planner names.

| Beat (code name)                  | Piece the screen uses                                                                                   | Ref / how it is drawn                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `PREVIEW`                         | objective (goal banner); hook and key idea are stored for it                                            | `goal.banner`. The hook and key idea are stored (`content_packs.kit`) but no registry component shows them yet (see differences). |
| `DIAGNOSE`                        | a question whose wrong options map to misconceptions; each misconception's `diagnosticItemId` names one | `$item`                                                                                                                           |
| `EXPLAIN`                         | `everyday` or `steps` explanation                                                                       | `$explanation.everyday`, `$explanation.steps`                                                                                     |
| `EXPLAIN` (refutation move)       | the misconception's `title`, `studentFeedback` and `refutation`                                         | `$misconception.<id>` → `explain.refutation` (tempting idea, why it slips, true idea)                                             |
| `VISUALIZE`                       | the `picture` explanation and its visual                                                                | `$explanation.picture`                                                                                                            |
| `WORKED_EXAMPLE`                  | the current question's `workedExample`                                                                  | `$workedExample`                                                                                                                  |
| `GUIDED_PRACTICE`                 | warm-up and core questions with the hint ladder                                                         | `$item`, `$hint.next`                                                                                                             |
| `INDEPENDENT_PRACTICE`            | core and stretch questions; patterns give fresh numbers each time                                       | `$item`                                                                                                                           |
| `RETRIEVAL_REVIEW`                | `retrieval` items                                                                                       | `$reviewItem`; the engine draws the kit's retrieval rows                                                                          |
| `CHALLENGE`                       | `challenge` items                                                                                       | `$challengeItem`; the engine draws the kit's challenge rows (they also join difficulty-3 practice)                                |
| `REVIEW_PREREQUISITE`             | the prerequisite concept's questions                                                                    | `$prereqItem`                                                                                                                     |
| `REFLECT`, `CELEBRATE`, `ADVANCE` | no kit piece (reflection prompts and the summary)                                                       | `$summary`                                                                                                                        |

## 4. Arrangement

- Concepts are in prerequisite order (checked).
- Questions are arranged by the checks, not the author: tiers in order (warm-up, core, stretch),
  and inside a tier no two neighbours of the same surface form (the answer kind) where the pack
  allows it. The order is stored as `sequence`. The planner still picks by difficulty and by what
  the learner needs; `sequence` is the authored order a reviewer reads.
- Every question is tagged with its tier (`difficulty`), `skill` and `targets`.

## 5. House style (every author)

- Plain, warm, second person ("you"). Average sentence at most 14 words. This is one level for
  every band in code today (the reading-level guidance below is for authors):
  - Classes 6–8: everyday words, one idea per sentence;
  - Classes 9–12: subject words are fine once explained;
  - college and adult: plain English, no jargon left unexplained.
- Indian context: ₹ for money, metric and SI units, names from many regions and genders (Kavya,
  Imran, Lata, Raju, Sana, Aman…), local examples (markets, festivals, school, home, sport,
  nature). No stereotypes.
- Neutral wording that does not sound like any particular AI. The banned-phrase list
  (`BANNED_PHRASES` in `packages/contracts/src/content-style.ts`: "delve", "dive into", "in
  today's world", "it is important to note", "tapestry", "unlock the", …) is checked in every
  learner-facing text; a hit drops the piece.
- No brand names (`BANNED_BRANDS`, matched with their capital letter, so "apple" the fruit is
  fine) and no copied textbook text: write your own words and your own examples.
- No links, emails or phone numbers; no "all of the above" / "none of the above"; no trick or
  negatively worded questions.
- Length limits: objective 15 words, key idea 25, hook 25, explanation 90, misconception feedback
  40, refutation 40, teacher note 25, question prompt 50, hint 40 (`CONTENT_WORD_LIMITS`).
- Learner-facing labels for AI-made content stay as decided (D-I4): AI-made content keeps the AI
  label and the dispute button.

## 6. Number patterns

For a numeric concept a pattern can replace fixed questions; the C5 prompt prefers them, and the
mock provider writes one for a numeric concept. A pattern has:

- one `stem` with named variables: `{rows}` shows a variable, `{=rows * per}` shows an exact value
  worked out from them (also allowed in hints and the worked example);
- `variables`, 1–4 of them, each a range (`min`, `max`, optional `step` and `exclude`) or a list
  of `values`. All numbers are written as strings ("2", "0.5", "3/4") and handled exactly;
- optional `constraints`: an expression with `min`, `max` or `integer: true` that every draw must
  meet;
- `answer`: an `expression` in the computed-lane language (digits, variable names, `+ - * /`,
  brackets), a `form` (`integer`; `fraction`: denominator at most 12; `decimal`: at most 3 places;
  `any`), a `unit` (`""` for a plain number) and optional `min`/`max`;
- optional `distractors` (2–4): an expression and the misconception it comes from. With
  distractors the pattern is served as a choice question with numeric options; without, as a
  number answer.

Rules (code, `checkPattern` in `packages/domain/src/pattern.ts`):

- 50 instances (seeds 1–50) must all work: finite answers within range, no division by zero, the
  stated form, distractors never equal to the answer or to each other;
- at least 30 different questions among the 50;
- every instance also passes the ordinary item checks (the leak guard, option uniqueness, word
  limits, house style);
- instances are served from the pattern plus a seed, and code computes the answer, so a pattern
  counts at once (computed lane, C1 = D) once its sample question (seed 1) passed both blind solvers
  and the critic;
- trust and disputes roll up to the pattern: it is one `pack_items` row, every served instance
  points at it;
- the review hash covers the stem, the allowed values, the expressions and the sample outputs of
  seeds 1–5.

## 7. Provenance (internal only)

`provenance` is never shown to learners: `authorSource` (`pipeline`, `subscription`, `agent` or
`staff`), `modelLabel` (free text), `promptVersion` (`author-1.2`, `master-prompt-1`) and `date`.
Pipeline exports add the provider, model ids, prompt versions and cost.

## 8. The gate

1. **Schema.** Errors come back as plain sentences that name the concept and piece, ready to paste
   into the chat that wrote the file ("concept 2 ("area") → misconception 1 ("ar-add") →
   "refutation" is missing.").
2. **Topic checks** (`topicFileProblems`): slug and title match the plan, keys unique,
   prerequisites known and earlier, depth ≤ 4, objective length, house style in titles.
3. **Code checks per concept** (`checkConceptKit`, no model): counts, word limits, reading level,
   house style, keys and computed keys, pattern validation, the hint leak guard, option
   uniqueness, distractor maps, targets, diagnostics.
4. **Model checks** (the same as the pipeline's): moderation, both blind solvers on every question
   and the critic, within `CATALOG_BUDGET_INR`. `--checks-later` queues them; a queued topic is
   never loaded, so it is never served.

Imported topics are AI-made content: they start as practice and earn trust (C1 = D; patterns and
computed answers count at once), and under-13s see them only after staff review the topic in
/console/review (A3).

## 9. Where the code differs from the Session 16 brief

- Misconceptions: the code requires 2–5 per concept (§A12); the brief said 2–4.
- Explanations: the code requires exactly three (picture, everyday, steps), not "at least two".
- Hints: the leak guard checks all three rungs, not only 1 and 2.
- Reading level: one limit (average sentence ≤ 14 words) for every band; per-band guidance is for
  authors only.
- Retrieval and challenge: the brief's counts (2–3, 1–2) are checked before drops; after the
  model checks at least one of each must survive.
- The hook and key idea are stored, but no registry component shows them yet; showing them on the
  preview screen needs a component change.
- The E-codes (E3–E6, E9) are not in the repository; this standard uses the code they map to
  (3–10 concepts, 10–14 questions, `PACK_ITEM_KINDS`, `PACK_VISUAL_TYPES`).
