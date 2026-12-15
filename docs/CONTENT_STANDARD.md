# Content standard v2 (Show–Guide–Solo)

One structure for every topic, whoever writes it: founders, staff, coding agents, or the API author pipeline.

- **Versioning:** v1 files (`"standard": 1`) continue to validate unchanged (`TopicFileSchema`). New Show–Guide–Solo files use `"standard": 2` (`TopicFileV2Schema` + `validateTopicFileV2` in `packages/contracts/src/topic-file-v2.ts`).
- **Checks:** `pnpm content:check` validates v1 and v2 files and prints how many files are at v1 and how many at v2.
- **Blank templates:** `docs/content-templates/{procedure,concept,interpretation,skill}.template.json`. Copy one and replace every `<<...>>` placeholder (unfilled placeholders fail `content:check`).
- **Fixtures (test-only, never seeded to learners):** `fixtures/content-v2/`.

---

## 1. The Show–Guide–Solo method and `knowledgeType`

Every v2 concept supplies material for the six-phase lesson arc:

1. **PREVIEW:** `hook` (`line` ≤ 20 words, optional `visual`), prerequisite check (≤ 2), and 1 `probe` item.
2. **SHOW:** All three `explanations` (`picture`, `everyday`, `steps` — rule R4 switches between them), complete worked **model A**, and 1 `why` item.
3. **GUIDE:** **Model B** (last 1 step/move blank), **Model C** (last 2 steps/moves blank), 2 `guided` items (with "peek at the model"), and **spare** complete model for rule R3.
4. **SOLO:** 5+ `solo` items (at least 1 with `transfer: true`), mixed with `review` items.
5. **REFLECT:** 1 `errorSpot` item plus unscored reflection (`checklist_plan` / `off_app_task` for skills).
6. **ADVANCE:** `review` items on spaced schedule + 1 `challenge` item.

### Tagging rule: choosing `knowledgeType`

1. Read the concept's `"I can …"` objective.
2. Carries out steps with one right result → **`procedure`**.
3. Explains how or why something happens, or what an idea means → **`concept`**.
4. Reads, judges, or argues from a text, source, case, or data → **`interpretation`**.
5. Does something off-screen → **`skill`**.
6. **Verb tie-breaker:** `calculate` → `procedure`; `explain` → `concept`; `evaluate` → `interpretation`; `make` or `practise` → `skill`.
7. **Generated-content fallback (when type is missing):** `procedure` if the items are numeric, otherwise `concept`.

---

## 2. The four `knowledgeType` model blocks

Every blankable step/move in B (last 1) and C (last 2) must carry either `blankAnswer` (exact-checked) or 3–4 `options` (`blankOptions` on procedure) with **exactly one** marked `"correct": true`.

### 2.1 `procedure`

- **A, B, C, spare:** `model.workedExamples` is an ordered array of **4** worked examples (`[A, B, C, spare]`), each with `problem`, `steps` (≥ 3 `{ action, reason, visual?, blankAnswer?, blankOptions? }`), and `result`. Optional `proofVariant` (`heuristicMoves`, `proofSteps`, `stepJustifications`, `flawedProof`).
- **Mini example:**

```json
{
  "type": "procedure",
  "workedExamples": [
    {
      "id": "we-a",
      "problem": "Solve x^2 + 5x + 6 = 0 by factorisation.",
      "steps": [
        {
          "action": "Find two numbers with product 6 and sum 5: 2 and 3.",
          "reason": "Factor pairs of the constant term give the middle term."
        },
        {
          "action": "Write (x + 2)(x + 3) = 0.",
          "reason": "Rewrite the quadratic as a product of two linear factors."
        },
        {
          "action": "Set each factor to zero: x = -2 or x = -3.",
          "reason": "If a product is zero, at least one factor is zero."
        }
      ],
      "result": "x = -2 or x = -3"
    }
  ]
}
```

### 2.2 `concept`

- **A:** `model.workedExplanation` (≥ 3 `{ observation, reason }`), plus `frames: { real, simplified, rule }` and optional `phenomenon: { visual, pauseAt?, caption ≤ 20 words }` (`visual` uses an existing registry visual id + `alt`; `animationPartId` is reserved and rejected for now).
- **B, C, spare:** `model.practiceCases` is an ordered array of **3** cases (`[B, C, spare]`), each with `situation` and `steps` (≥ 3 `{ observation, reason, blankAnswer?, options? }`). B leaves its last step blank; C leaves its last 2 blank; spare is complete.
- **Mini example:**

```json
{
  "type": "concept",
  "phenomenon": {
    "visual": {
      "type": "visual.flow",
      "alt": "Closed circuit showing steady charge flow through a bulb"
    },
    "caption": "Every point in a closed loop carries the same steady current."
  },
  "frames": {
    "real": { "text": "A torch bulb lights the instant you slide the switch closed." },
    "simplified": { "text": "Charges already sit all around the copper wire loop." },
    "rule": {
      "text": "A cell pushes charges around a closed path; current is equal everywhere in a single loop."
    }
  },
  "workedExplanation": [
    {
      "observation": "The switch closes the copper loop.",
      "reason": "Charges now have an unbroken path."
    },
    {
      "observation": "The cell pushes charges at once.",
      "reason": "Electric force acts throughout the wire."
    },
    {
      "observation": "The bulb filament glows.",
      "reason": "Moving charges transfer energy to the filament."
    }
  ],
  "practiceCases": []
}
```

### 2.3 `interpretation`

- **Texts (4):** `model.texts` has one text per role:
  - `main` (≤ 200 words) → **Model A** (full 4-move walkthrough).
  - `practice` (≤ 150 words) → **Model B** (4-move walkthrough, move 4 blankable; shown complete as **spare** for R3).
  - `contrast` (≤ 120 words, plus `sharedIdea`) → **Model C** (4-move walkthrough, moves 3 & 4 blankable).
  - `solo` (≤ 150 words) → no walkthrough; used by `solo` items.
- **Move sets (exact 4 moves by `kind`):**
  - `source`: `who made it, when and why` → `what was happening then` → `what it says and leaves out` → `does another source agree?`
  - `case`: `situation` → `problem` → `options` → `choice and result`
  - `story` / `poem`: `who is speaking` → `what happens` → `what it means` → `how it is said`
  - `data`: `what is measured` → `what changes` → `compared with what` → `what is the claim`
- Also includes `claims` (`[{ claim, textId, sentenceIds }]`), `keyTerms` (`[{ term, meaning }]`), and `openTask` (`{ prompt, modelAnswer, checklist[3] }`).

### 2.4 `skill`

- **`involvesBodyOrTools`:** required boolean on every skill concept. When `true`, `offAppTask.safetyNote` is required.
- **A, B, C, spare:** `model.demoMoves` (3–5 `{ principle, visual?, caption, blankAnswer?, options? }`) is **Model A**; B blanks the last move, C blanks the last 2 moves, and **spare** replays the demo step by step.
- **Exemplars:** `model.exemplars` has **3** good-vs-weak pairs (`pair 1` SHOW, `pair 2` GUIDE, `pair 3` SOLO), each with `flawTags` pointing to misconception ids and `rights` (+ `source` if not `original`).
- Also includes `offAppTask` (`{ steps, minutes | days, safetyNote? }`), `checklist` (3–6 observable points), and `ifThenTemplates` (≥ 3).

---

## 3. Misconceptions, items, visuals, and rights

- **Misconceptions (2–6 per concept):** each has `refutation: { expect, actually, because }` (≤ 50 words total) and `contrast: { wrong, right, visual? }` (≤ 30 words each).
- **Items (17–24 per concept, ≥ 3 per difficulty 1/2/3):**
  - Roles: `probe` (≥ 1), `why` (≥ 1), `guided` (≥ 2), `solo` (≥ 5, at least 1 with `transfer: true`), `errorSpot` (≥ 1), `review` (≥ 2), `challenge` (≥ 1).
  - Twins: every `guided` item and at least 2 `solo` items must share a `variantGroup` with at least one twin in the same group.
  - Exact-checked items (`quantity`, `cloze`): must include `buggyAnswers: [{ value, misconceptionId }]`; no buggy answer may equal the key.
  - Optional `pairWith` for answer + reason pairs.
  - Hints: 3 rungs (`goal/strategy` → `exact place` → `solved twin`); no rung may contain the key.
- **Visuals:** every visual anywhere carries a non-empty `alt` for screen readers.
- **Rights & sources:** every text and exemplar carries `rights: "original" | "public-domain" | "adapted"`; `source` is required unless `rights` is `"original"`. Never copy NCERT or copyrighted textbooks verbatim.

---

## 4. Before you run `content:check`

- [ ] `standard: 2` and `knowledgeType` set on every concept.
- [ ] Zero `<<...>>` placeholders remain anywhere in the file.
- [ ] All 3 explanations (`picture`, `everyday`, `steps`) + `hook` (≤ 20 words) present.
- [ ] Every misconception has `refutation` (≤ 50 words total) and `contrast` (≤ 30 words each).
- [ ] Model block has all 4 instances (A, B, C, spare) and every blankable step/move has `blankAnswer` or 3–4 options with 1 right.
- [ ] Role minimums met (`probe` 1, `why` 1, `guided` 2, `solo` 5 w/ 1 `transfer`, `errorSpot` 1, `review` 2, `challenge` 1), 17–24 items total, ≥ 3 per difficulty, twins on every `guided` and ≥ 2 `solo`.
- [ ] Every visual has `alt`; every non-original text/exemplar has `source`; `involvesBodyOrTools: true` skills have `offAppTask.safetyNote`.

---

## 5. Founder AI prompt (paste with a blank template and a topic)

> You are authoring one Gaps Content Standard v2 topic file in neutral, clear Class 7–10 Indian English.
> Use the attached JSON template from `docs/content-templates/<knowledgeType>.template.json` and fill every `<<...>>` slot for the topic **"<TOPIC TITLE>"** (level `<LEVEL>`, subject `<SUBJECT>`).
> Rules:
>
> 1. Original text only (`"rights": "original"`). Never copy or closely paraphrase NCERT or any textbook.
> 2. Keep `hook.line` ≤ 20 words, each misconception `refutation` ≤ 50 words total, and `contrast.wrong` / `contrast.right` ≤ 30 words each.
> 3. Include all 3 explanation routes (`picture`, `everyday`, `steps`), all 4 models (A, B with last 1 blank, C with last 2 blank, spare), and 17–20 items meeting the role minimums (`probe` 1, `why` 1, `guided` 2, `solo` 5 with 1 `transfer: true`, `errorSpot` 1, `review` 2, `challenge` 1) with ≥ 3 items per difficulty (1, 2, 3) and `variantGroup` twins for every `guided` item and at least 2 `solo` items.
> 4. Every exact-checked item needs `buggyAnswers` referencing existing misconception ids; no hint rung may contain the answer; every visual needs a descriptive `alt`.
> 5. Return valid JSON only, with zero `<<...>>` placeholders remaining.
