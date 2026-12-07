# Premade topic catalog

Gaps writes each topic in `plan.csv` once, ahead of time, and reuses it for every learner. New
content is generated only when no catalog topic fits a learner's typed topic.

**Status: draft, founders to check.** Every row in `plan.csv` is `draft` until the founders check
its title and syllabus reference and set it to `checked`.

- `plan.csv` holds titles only: syllabus topic names, never textbook text or questions (NCERT and
  other textbooks are copyrighted). The AI writes all content, through the same author, solver and
  critic checks as any AI-made topic.
- Columns: `level` (6–12), `subject` (a school category id: `school-maths`, `school-science`, …),
  `topic_title`, `aliases` (separated by `|`; other names learners type), `syllabus_ref` (board,
  edition and chapter number where known), `priority` (1 builds first), `status`
  (`draft` | `checked` | `retired`).
- References: chapters follow the CBSE NCERT 2023-24 rationalised books; Class 6 also lists the
  topics new in the 2024-25 books (Ganita Prakash, Curiosity), and a few topics the 2023-24
  rationalisation removed but many boards still teach. The 2025 Class 7 and 8 books are not
  reflected yet.
## Built topics

- `pnpm catalog:build` builds planned topics not yet built (topic map → author → blind solvers →
  critic, the checks every AI-made topic gets) and writes each to `topics/<slug>.json`: the topic
  map, every concept's questions with their keys, the checker reports, the prompt versions, the
  model ids and a content hash. `--dry-run` prints the worst-case cost and calls no model;
  `--limit N` builds at most N; `--retry-failed` retries failed topics. The cap is
  `CATALOG_BUDGET_INR` (default ₹1,500), counted inside the monthly AI budget.
- The files are committed. `pnpm ops:migrate` loads them into any database without regenerating;
  a file whose hash the database already has is skipped.
- A changed file (a new content hash) is new content: its questions get new ids, the old ones
  retire, and trust starts again. Reviews (under-13 use) are per content hash too.
- Builds with `LLM_PROVIDER=mock` go to `topics-mock/` (git-ignored). ops:migrate never loads a
  mock-built file.
- Catalog topics start as practice and earn trust like any AI-made question; computed questions
  count at once.

## Topics written outside the pipeline (Session 16)

Every topic follows one standard (docs/CONTENT_STANDARD.md), whoever writes it. Founders can write
topics in a chat (docs/authoring/MASTER_PROMPT.md) and coding agents in batches
(docs/authoring/AGENT_AUTHORING.md); both save to `inbox/<slug>.json`.

- `pnpm catalog:import <file> --checks-later`: the schema, plan, topic and code checks (no model,
  no database). A passing file moves to `queue/`; a rejected one stays in the inbox, with errors
  in plain words to paste back into the chat.
- `pnpm catalog:import --queued` (or `<file>`, or `--all` for the inbox): the same blind solvers
  and critic as the pipeline, within `CATALOG_BUDGET_INR`. Accepted files move to `topics/` and
  are loaded; questions that fail are dropped and listed.
- Files in `inbox/` and `queue/` are never loaded, so they are never served.
