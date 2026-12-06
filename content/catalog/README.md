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
- `pnpm catalog:build` builds planned topics into `topics/<slug>.json`; `pnpm ops:migrate` loads
  those files into any database without regenerating.
