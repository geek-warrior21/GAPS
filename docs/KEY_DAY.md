# Key-Day Runbook — Generating the Content Standard v2 Library

This runbook is for the founders on key day. It builds Content Standard v2 chapters locally on a
founder laptop against ISOQUANT, skims and approves them in `/console/review`, exports them as
committed topic files in `content/catalog/topics/`, and deploys them to production **without ever
putting an AI key or `LIBRARY_GENERATION_ENABLED` on Hostinger**.

## Safety rules

- **Laptop only:** the ISOQUANT API key goes in `.env.local` on the founder laptop only (gitignored).
  Never put `ISOQUANT_API_KEY` or `LIBRARY_GENERATION_ENABLED` in hPanel.
- **No learner-data gate needed:** catalog authoring takes only syllabus chapter titles (zero learner
  data, I14). Set `LIBRARY_GENERATION_ENABLED=true` and leave all `PROVIDER_TERMS_*` **unset**
  (that keeps planner and student typed-topic calls closed).
- **Budget cap:** `LIBRARY_BATCH_CAP_INR` (default `₹500`) applies to the **worst-case** estimate
  (full reasoning allowance + regenerate-once path). The monthly ceiling (`AI_MONTHLY_BUDGET_INR`,
  default `₹2,000`) also applies.

## Step-by-step

### 1. Configure `.env.local` on the laptop

Add these lines to `.env.local` (never commit `.env.local`):

```dotenv
LLM_PROVIDER=isoquant
ISOQUANT_BASE_URL=https://api.isoquant.example/v1
ISOQUANT_API_KEY=<paste your key>
LLM_MODEL_WRITER=deepseek-v4.1-flash
LLM_MODEL_CHECKER=glm-5.3-flash
LIBRARY_GENERATION_ENABLED=true
LIBRARY_BATCH_CAP_INR=500
# Leave PROVIDER_TERMS_* unset — learner-data paths stay closed.
```

Confirm connectivity with one tiny ping:

```bash
pnpm ai:ping
```

### 2. Dry run Class 6 Maths first (zero model calls)

```bash
pnpm library:generate --subject maths --class 6 --dry-run
```

Check both **expected** and **worst case** calls, tokens, and `₹` cost, and verify the worst case is
within `LIBRARY_BATCH_CAP_INR` and remaining monthly budget.

### 3. Generate ONE chapter first

Run a single chapter before running the full class:

```bash
pnpm library:generate --titles "Knowing Our Numbers" --class 6 --subject maths --confirm
```

Watch progress in the terminal (`library.batch.chapter_built`) and spend via `pnpm ai:usage` or
`/console/intel`.

### 4. Skim and approve that one chapter in `/console/review`

1. Start the local dev server (`pnpm dev`) and sign in as staff at `/staff-login`.
2. Open `/console/review` → **Generated v2 topics — skim & approve**.
3. Read the per-topic report (concepts, `knowledgeType`, kept/dropped items, measured tokens & `₹`,
   prompt versions) and expand the **2 random concepts in full**.
4. Click **Approve for production** (or **Reject** if quality needs prompt tuning).

### 5. Generate the rest of Class 6 Maths (resumable)

```bash
pnpm library:generate --subject maths --class 6 --confirm
```

Already-ready chapters are skipped automatically; if interrupted, re-run the same command to resume
from the last finished concept.

### 6. Skim and approve the remaining chapters in `/console/review`

Approve every chapter you are happy with in `/console/review`.

### 7. Export approved topics into git

```bash
pnpm library:export
pnpm content:check
```

`pnpm library:export` writes every approved v2 topic to `content/catalog/topics/<slug>.json` with
its review record, prompt versions, and `rights: "original"`. Re-running is idempotent.

### 8. Commit by explicit path (founder pushes & deploys)

```bash
git status --short content/catalog/topics/
git add content/catalog/topics/<slug-1>.json content/catalog/topics/<slug-2>.json
git commit -m "content: Class 6 Maths v2 library chapters"
```

When you push and deploy, `pnpm ops:migrate` loads the committed v2 topic files into the production
database with **no model key and no batch run in production**. Remove `LIBRARY_GENERATION_ENABLED`
from `.env.local` when done.
