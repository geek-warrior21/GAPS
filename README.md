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
AI_ZDR_CONFIRMED=false
OPEN_TOPIC_STUDENT_ENTRY=false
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

To exercise first-run open-topic lessons and individual AI consent locally (with
`mock` or a configured key such as `GROQ_API_KEY` / `OPENAI_API_KEY`), run with:

```dotenv
LLM_PROVIDER=mock            # or groq / openai with matching *_API_KEY
AI_ZDR_CONFIRMED=true
OPEN_TOPIC_STUDENT_ENTRY=true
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

### Try the interactive preview without an API key

Start the development server with the mock provider:

```bash
DEV_TOOLS_ENABLED=true LLM_PROVIDER=mock pnpm dev
```

Stop an existing server for this checkout before restarting with these settings.
Open `http://localhost:3000` and sign in as the seeded staff admin. Until a staff
sign-in screen is available, run this in the browser's developer console:

```javascript
await fetch("/api/v1/auth/staff-login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "admin@demo.gaps",
    password: "AdminDemo2026!",
  }),
});
```

Open [the developer preview](http://localhost:3000/dev/open-topic). Confirm that
the provider is labelled **mock**, choose a school level, and try one of these:

| Topic | Experience |
| --- | --- |
| Water droplets on a cold glass | Predict, observe and follow a comparison or a new application |
| Moving right from -3 | Move along a number line and explore crossing zero |
| States of matter | Sort items into solid, liquid and gas |
| Subtracting integers on a number line | Explore a second configuration of the number-line component |

Mock responses are scripted demonstrations. They exercise the shared engine and
player without external model calls. Developer routes require a staff-admin
session and `DEV_TOOLS_ENABLED=true`, and are unavailable in production.

## AI providers and small checks

The provider layer supports `disabled`, `mock`, `openai` and `groq`.

| Setting | Purpose |
| --- | --- |
| `LLM_PROVIDER` | Selects the provider; defaults to `disabled` |
| `OPENAI_API_KEY` | Credential for the OpenAI provider |
| `GROQ_API_KEY` | Credential for the Groq provider |
| `LLM_MODEL_TUTOR` | Overrides the model used for teaching |
| `OPENAI_BASE_URL` / `GROQ_BASE_URL` | Optional provider-specific endpoint overrides |
| `DEV_TOOLS_ENABLED` | Enables protected developer tools outside production |
| `OPEN_TOPIC_STUDENT_ENTRY` | Controls the development-only student topic entry |
| `AI_ZDR_CONFIRMED` | Part of the student AI readiness gate; defaults to `false` |

Student model calls also require the applicable consent, class setting, budget
and kill-switch checks. The command-line demo uses synthetic learners.

Run a mock check:

```bash
pnpm demo:open-topic --dry-run-mock
```

For an explicitly requested live check, save the matching provider key in `.env`
and set `LLM_MODEL_TUTOR` to a model available to that account. For example, use
the Groq provider for a bounded synthetic run:

```bash
LLM_PROVIDER=groq pnpm demo:open-topic --topic="photosynthesis" --level=7 --profile=struggling --max-calls=2
```

The default one-topic mode caps external calls at two, including correction
retries. Defaults also bound each response to 2,200 output tokens and execution
to 60 seconds. Results include accepted activities, call counts and token usage.
A rejected response may consume the remaining budget before a follow-up is
generated. Rate limits or validation failures are reported rather than treated
as a completed lesson. Keep routine checks to this bounded mode.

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
