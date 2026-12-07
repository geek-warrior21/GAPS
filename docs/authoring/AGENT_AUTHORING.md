# Writing topic files with a coding agent

For a coding agent (in this repository) asked to write catalog topics in batches. The rules are the
same as for a chat (docs/authoring/MASTER_PROMPT.md) and every author (docs/CONTENT_STANDARD.md);
only the workflow differs. Version `agent-authoring-1`.

## Inputs you read

- `content/catalog/plan.csv`: the topics. Write only rows with `source` `plan` (or no source
  column value) whose status is not `retired`, and that have no file yet in
  `content/catalog/topics/`, `content/catalog/queue/` or `content/catalog/inbox/`.
- `docs/CONTENT_STANDARD.md`: the standard (counts, limits, beats, patterns, house style).
- `packages/contracts/schema/topic-file.schema.json`: the JSON Schema every file must pass.
- `content/catalog/examples/class-6-mensuration.json`: one complete topic that passes every code
  check. Copy its shape, never its content.

## Rules

1. **Use the plan's titles.** `slug`, `level`, `subject` and `title` must equal the plan row
   exactly (the slug is `class-<level>-<title words>`, lowercase, hyphens; `syllabusRef` is the
   row's `syllabus_ref`). `source` is `"plan"`.
2. **Never copy textbook text.** Do not open, quote or paraphrase NCERT or any other book,
   website or question bank. Use the syllabus reference only to know what the topic covers, and
   write your own explanations, examples and questions.
3. One topic per file: `content/catalog/inbox/<slug>.json`. Never write to `topics/` or `queue/`
   and never edit plan.csv; the import moves files.
4. Provenance: `authorSource` `"agent"`, `modelLabel` (your model, as plain text), `promptVersion`
   `"agent-authoring-1"`, `date` today. Do not write `checks` or `contentHash`.
5. Follow the concept kit and house style in the standard: 3–10 concepts in prerequisite order;
   per concept a key idea, a hook, 2–5 misconceptions with refutations and diagnostic questions,
   exactly three explanations, 10–14 questions (items + patterns, at least 3 per difficulty), 2–3
   retrieval questions, 1–2 challenges; three hints per question that never give the answer;
   Indian context, ₹, SI units, names from many regions and genders; no brand names; no banned
   phrases (`BANNED_PHRASES` in `packages/contracts/src/content-style.ts`).
6. Prefer number patterns for numeric concepts. Give each pattern ranges wide enough for 30
   different versions and check every expression by hand for division by zero.
7. Never call a model API yourself and never run the model checks: the founders run them.

## Workflow per batch

1. Pick at most 5 topics (by `priority`, then level) and say which.
2. For each: write the file, then run the code checks (no model, no database, no cost):

   ```sh
   pnpm catalog:import content/catalog/inbox/<slug>.json --checks-later
   ```

   A file that passes moves to `content/catalog/queue/` with its model checks owed. A rejected
   file stays in the inbox with its errors listed. Fix exactly what is listed and run it again.
   Pieces listed as "dropped" are allowed but lost: fix them too, so the topic keeps every piece.

3. Report per topic: queued or still rejected (with the remaining errors), and the number of
   dropped pieces.

The founders then run `pnpm catalog:import --queued`: both blind solvers and the critic answer
every question within `CATALOG_BUDGET_INR`, and accepted topics move to `content/catalog/topics/`.
Imported topics are AI-made content: they start as practice and earn trust, and under-13s see them
only after staff review.
