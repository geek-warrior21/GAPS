# Gaps

**Interactive maths and science learning that adapts as you learn.**

Gaps is being built for students in Classes 6–8. A learner enters a topic,
explores an idea, makes predictions, asks questions and practises applying it.
The teaching engine uses their responses to choose what comes next.

The aim is to make learning feel like discovery. A learner might move across
zero on a number line, investigate droplets on a cold glass, or sort materials
into groups before explaining what they noticed.

## What you can explore

- **Interactive activities** — fraction strips, simple circuits, number lines,
  sorting, predictions and practice questions.
- **Adaptive teaching** — different follow-ups based on predictions, answers and
  requests for help.
- **Learner choice** — “Let me try again” and “Show me another way.”
- **Contextual questions** — ask Gaps about the current activity and continue
  learning from the same place.
- **Session continuity** — persisted activities and responses support refresh,
  retry and resume.
- **Learning progress** — a learner model tracks eligible evidence of understanding.

## Project status

Gaps is in active development. Local authored lessons and mock-backed interactive
demos are available. Open-topic generation is a protected development preview.

Live Groq generation has produced accepted lesson openings, but a complete live
adaptive teaching journey has not yet been verified. Generated explanations and
practice questions need content review. Production serves reviewed content only,
so a successful production build does not imply that demo lessons are available.

See the [engineering handoff](docs/AGENT_HANDOFF.md) for the latest checkpoint and
the [build log](docs/BUILD_LOG.md) for recorded verification results.

## How it works

1. The learner supplies a topic and school level.
2. The planner receives the learning goal, relevant learner context, available
   sources and the supported activity catalogue.
3. The model returns structured activity configuration. Server validation checks
   it before delivery through the shared lesson player.
4. The server stores the activity and processes the learner's response.
5. The teaching policy and planner choose an appropriate next step.

The model configures tested components. Simulation behavior and assessment rules
are implemented in code. Where supported, numeric answers are checked with exact
rational arithmetic. Generated practice, participation and assisted answers do
not establish verified mastery. Eligible evidence updates the learner model
through the belief reducer.

Approved sources are used where available. Content generated from model knowledge
is labelled as a generated preview. Source grounding and educator review have
distinct statuses.

## Run locally

### Requirements

- Node.js **22.23.5**, matching `.node-version`.
- pnpm **10 or later**.
- Docker with Docker Compose for the included PostgreSQL **16** service, or an
  existing local PostgreSQL 16 instance.

Run the following from the repository root. Use a local development database.

```bash
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
```

Edit `.env` to match your local setup. The included Docker service uses:

```dotenv
DATABASE_URL=postgres://gaps:gaps@localhost:5432/gaps
APP_BASE_URL=http://localhost:3000
LLM_PROVIDER=disabled
INDIVIDUAL_LEARNER_AI=false
LEARNER_AGE_POLICY=open
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=
```

Set a private `SESSION_SECRET` using a random value, for example the output of
`openssl rand -hex 32`. Keep credentials in the ignored `.env` file.

### Run the local demo

Start PostgreSQL, apply migrations, seed demo accounts, and run the app:

```bash
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

To exercise Explore (typed topics), AI lesson planning and individual AI consent locally (with
`mock` or a configured key such as `GROQ_API_KEY` / `OPENAI_API_KEY`), run with:

```dotenv
LLM_PROVIDER=mock            # or groq / openai / isoquant with matching keys
# Written terms for the active provider (the mock needs them too); see .env.example.
PROVIDER_TERMS_PROVIDER=mock
PROVIDER_TERMS_NO_RETENTION=true
PROVIDER_TERMS_NO_TRAINING=true
PROVIDER_TERMS_CONFIRMED_ON=2026-12-01
INDIVIDUAL_LEARNER_AI=true   # seeded into feature_flags on pnpm db:seed
LEARNER_AGE_POLICY=open      # or adult_only (18+)
```

After changing `INDIVIDUAL_LEARNER_AI`, re-run `pnpm db:seed` so
`feature_flags.individual_ai_enabled` is updated in PostgreSQL.

If you already run PostgreSQL locally, set `DATABASE_URL` to that development
database and skip `pnpm db:up`.

Open [localhost:3000](http://localhost:3000). The seed command prints the demo
accounts and class join code. These accounts are for local development.
The health endpoint is available at `/api/v1/health`.

### Setting up Google sign-in

Google sign-in for adult learners (`18+`) is **off by default** and stays hidden
whenever `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is empty. To enable it locally:

1. Create a Google Cloud project for local development (use a separate project later for production).
2. Open **Google Auth Platform → Branding** and fill in your app name and support contact.
3. Open **Audience**, choose **External**, and keep the publishing status on **Testing** (add test Gmail addresses under **Test users** while testing).
4. Open **Data access** and include the scopes `openid`, `email`, and `profile`.
5. Open **Clients → Create client → Web application** and add the authorized redirect URI:
   `http://localhost:3000/api/v1/auth/google/callback`
6. Copy the generated Client ID and Client Secret into your ignored `.env` file as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
7. Make sure `SESSION_SECRET` in `.env` is at least 32 random bytes (for example `openssl rand -hex 32`); Gaps uses it to seal the short-lived `gaps_oauth` state cookie and treats Google sign-in as disabled if `SESSION_SECRET` is missing or shorter than 32 bytes.

### Try Explore and the Pilot Console without an API key

Start the development server with the mock provider:

```bash
LLM_PROVIDER=mock PROVIDER_TERMS_PROVIDER=mock PROVIDER_TERMS_NO_RETENTION=true \
  PROVIDER_TERMS_NO_TRAINING=true PROVIDER_TERMS_CONFIRMED_ON=2026-12-01 pnpm dev
```

Stop an existing server for this checkout before restarting with these settings.
As a learner, type a topic on `/worlds/new`: the mock provider builds a generated
world whose items carry the AI label and the dispute button.

To review plans and packs, sign in as the seeded staff admin at `/staff-login`
(`admin@demo.gaps`, password `AdminDemo2026!`). Staff admins also enter a 6-digit
code from an authenticator app: add the TOTP secret that `pnpm db:seed` prints
(development only). Teachers sign in at the same page without a code.

You land on `/console`, which links to the plans, packs and intelligence pages. Mock responses
are tagged `[mock]`; they prove the wiring, not that a real model can teach.

## AI providers and small checks

The provider layer supports `disabled`, `mock`, `openai`, `groq` and `isoquant` (the two models
ISOQUANT hosts for Gaps: a writer and a checker from different model families).

| Setting | Purpose |
| --- | --- |
| `LLM_PROVIDER` | Selects the provider; defaults to `disabled` |
| `OPENAI_API_KEY` | Credential for the OpenAI provider |
| `GROQ_API_KEY` | Credential for the Groq provider |
| `LLM_MODEL_TUTOR` | Overrides the model used for teaching |
| `OPENAI_BASE_URL` / `GROQ_BASE_URL` | Optional provider-specific endpoint overrides |
| `DEV_TOOLS_ENABLED` | Enables protected developer tools outside production |
| `ISOQUANT_BASE_URL` / `ISOQUANT_API_KEY` | The ISOQUANT endpoint and key (server only) |
| `LLM_MODEL_WRITER` / `LLM_MODEL_CHECKER` (+ `_FAMILY`) | The writer and checker models; families must differ |
| `PROVIDER_TERMS_*` | Written no-retention terms for the active provider; "ZDR confirmed" is derived from them (no separate switch) |
| `AI_MONTHLY_BUDGET_INR` | Monthly AI cap (default ₹2,000); at the cap every model call is refused |
| `LLM_PRICE_{WRITER,CHECKER}_{INPUT,CACHED_INPUT,OUTPUT}_USD_PER_MTOK`, `USD_INR` | Prices per model in USD per million tokens (default: ISOQUANT's published prices) and the rupee rate (default 95), for cost per call and the budget |

Student model calls also require the applicable consent, class setting, budget
and kill-switch checks.

**`pnpm ai:ping` (founder only, on key day).** With the ISOQUANT keys in `.env`, it makes one
harmless "Reply with OK" call per model, sent like a real call (the `Isoquant-ZDR: required`
header, the role's reasoning effort and allowance), and prints the model id, latency, whether
`response_format` json_object is accepted, whether usage (and any reasoning-token count) is
reported, the `finish_reason`, and the cost. It sends no learner data, refuses in CI and without keys, and is never run by agents
or tests. Set `ISOQUANT_JSON_MODE_WRITER` / `ISOQUANT_JSON_MODE_CHECKER` from its JSON mode column. Models are called only by background jobs (planning and
authoring) through the AI gateway, never while handling an answer or a help request.

**`pnpm ai:usage [--from YYYY-MM-DD] [--to YYYY-MM-DD]`.** Reads `llm_calls` (metadata only; no
model call) and prints, per purpose and model over those IST days (default: the last 30): calls;
p50, p95 and p99 reasoning tokens; p95 output tokens; truncation rate; cache hit rate; and average
and worst ₹ per call. The key-day checklist sizes each role's reasoning allowance from it.

## Development commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the web app in development mode |
| `pnpm typecheck` | Check TypeScript across the workspace |
| `pnpm lint` | Run lint checks |
| `pnpm format:check` | Check formatting |
| `pnpm test` | Run unit and integration tests |
| `pnpm content:check` | Validate authored practice templates |
| `pnpm test:e2e` | Run Playwright browser journeys |
| `pnpm build` | Build the production app |
| `pnpm verify` | Run the full repository verification gate |

Before browser tests, install Chromium:

```bash
pnpm --filter @gaps/web exec playwright install chromium
```

`pnpm verify` includes database migrations and demo seeding. Point it at a local
development/test database. Integration tests require PostgreSQL. The full gate
also runs type checks, lint, formatting, content checks, unit/integration tests,
the production build and browser tests.

## Repository structure

| Path | Responsibility |
| --- | --- |
| `apps/web` | Next.js app, lesson player, server services and API routes |
| `packages/contracts` | Shared Zod schemas and API contracts |
| `packages/domain` | Exact arithmetic, evidence rules, learner beliefs and policy |
| `packages/content` | Authored lessons, practice templates and content validation |
| `packages/db` | PostgreSQL, Drizzle schema, migrations and seed data |
| `packages/ai` | Providers, prompts, guards, mock fixtures and call budgeting |
| `docs` | Product specification, engineering handoff and build history |

The stack uses TypeScript, Next.js, React, Tailwind CSS, PostgreSQL, Drizzle,
Zod, Vitest and Playwright in a pnpm workspace.

## Working on Gaps

Start with [AGENTS.md](AGENTS.md), the [current handoff](docs/AGENT_HANDOFF.md)
and the [coordination workflow](docs/AGENT_WORKFLOW.md). Use the
[product specification](docs/SPEC.md), especially Appendices F and G, for the
current maths-and-science and open-topic scope.

Use the [build plan](docs/BUILD_PLAN.md) for implementation history and the
[UI changelog](docs/UI_CHANGELOG.md) for the current visual changes. Keep changes
scoped, preserve existing work, and complete the required checks before committing.
Pushes, merges and deployments follow the project's explicit authorization rules.
