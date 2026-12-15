Agents working on the intelligence layer read docs/INTEL_AGENT_BRIEF.md and docs/INTEL_ORIENTATION.md first.

# AGENTS.md — Gaps

You are building Gaps, a dynamic learning engine for Classes 6–12 and beyond, plus open topics
outside school.
The full specification is docs/SPEC.md; Appendix F supersedes the original maths-only scope,
Appendix G (open-topic teaching) supersedes the requirement to author every topic by hand, and
Appendix H (Worlds) supersedes the single-focus layout. Read the specification before implementing
product changes.
Spec precedence when sections disagree:
invariants + safety (§10, §12) > build specs (§14–27) > design (§7–13) > narrative (§1–6)

## Agents

- **Gem and Clau** build Gaps and take turns; Gyan chooses the active agent.
- **One agent per folder.** Only the active agent edits a given checkout; any other agent works in
  its own `git worktree` and branch.
- **Node 22.23.5** (`.nvmrc`, `.node-version`). Run checks through `pnpm` (or switch the shell with
  `nvm use` / `fnm use`) so Node 22.23.5 is active.

## Agent coordination

Before editing at every session start or after a handoff, read
[the handoff](docs/AGENT_HANDOFF.md) and follow
[the coordination workflow](docs/AGENT_WORKFLOW.md). Verify the actual Git state
against the handoff before claiming ownership. Gem and Clau take turns; Gyan
chooses the active agent. Git transfers committed code and notes, not chat memory.
Update the handoff before yielding, including incomplete work and failed checks.
Existing no-push/no-deploy instructions remain in force until Gyan changes them.

## Commands (phased commit gates)

Every commit requires `pnpm verify` and all checks applicable to implemented functionality:

- Phase 0 onward: `pnpm install`, `pnpm verify` (typecheck, lint, format:check, tests, build), `pnpm db:up` + real PostgreSQL health check (`GET /api/v1/health` 200 `db: "ok"`).
- Phase 2 onward: `pnpm content:check` becomes mandatory inside `pnpm verify`.
- Phase 3 onward: `pnpm db:migrate && pnpm db:seed` checks become mandatory.
- Phase 6 onward: `pnpm test:e2e` (mobile and desktop Playwright) checks become mandatory.
- Add meaningful tests alongside earlier functionality when applicable. Unimplemented checks must remain explicitly unavailable (exit non-zero), never return a fake pass. No safety invariant or final release requirement is waived.

## Repository map

apps/web Next.js app: UI (app/), API route handlers (app/api/v1/), server modules (server/)
packages/registry Single UI component registry (ComponentSpec, schemas, knobs, fixtures, prompt menu)
packages/intelligence Pure TS core: snapshot builder, situations, referee, envelopes, caps, interpreter, validator, rules compiler
packages/domain Pure TS: Rational, parser, verifier, belief reducer, L1/L2/L3 policy, sparks. No I/O.
packages/content Concepts, edges, chapters, misconceptions, templates, explanations + content:check
packages/db Drizzle schema, migrations, seed, principal-scoped repositories
packages/ai LLM provider interface, openai/mock/disabled providers, prompts, guards, PII scrubber
packages/contracts Zod schemas for every API request/response, shared by server and client
docs/ SPEC.md, INTELLIGENCE.md, INTEL_PLAN.md, BUILD_PLAN.md, BUILD_LOG.md, AGENT_HANDOFF.md

## Non-negotiables

1. Beliefs change only via the belief reducer in packages/domain over stored evidence.
2. Never grade with floating point: use Rational (BigInt). Never use eval or new Function.
3. Assisted attempts, AI output, boss results and clicks never promote mastery.
4. Every retryable write is idempotent (unique clientAttemptId per session; unique (sourceId, kind) for Sparks).
5. Every DB access in a request is scoped by the authenticated principal. Each new endpoint gets an
   authorization test for every role.
6. No personal data to any model. Only packages/ai calls models, only through the AI gateway, only when
   the active provider's written no-retention terms are confirmed (PROVIDER_TERMS_*), the kill switch, daily budget, and the student's ai_free_text scope allow it —
   alongside class aiEnabled for class students, or feature_flags.individual_ai_enabled (plus
   self_online consent and non-adult_only minor policy) for learners without a class.
7. The app must work end to end with LLM_PROVIDER=disabled. Every AI feature has a pre-authored fallback.
8. Never send correct answers or misconception answers to the client before an item is resolved.
9. Student copy says "not yet", never "wrong" or "failed". No ranking, no streak loss, no timers.
10. Curated content is served in production only with a content_reviews approval for its current hash, made by staff in /console/review. Generated (T3) content is served only where docs/INTELLIGENCE.md §A5 allows, always with the AI label and the dispute button.
11. Build only what the spec asks for. No extra features, routes or dependencies without a logged reason.
12. Never call a model while handling an attempt or help request. The runtime reads only stored, validated plans.
13. Every model output goes through the validator before it is stored. Invalid → one repair → rules fallback.
14. Plans may name only registered components, in-envelope actions and eligible content. Never markup, styles, code, URLs or assessable text.
15. Only E1 evidence reaches the belief reducer.
16. Author, Solver and Critic inputs carry no learner data. The planner sees only the snapshot allowlist.
17. Rules mode must pass every V0.1 acceptance scenario at all times.
18. Assistance is computed from what was on screen with the item, never from what a plan claims.

## Conventions

- TypeScript strict; no `any` (use unknown + Zod). ESM, named exports, small pure functions in domain.
- Validate every input at the boundary with packages/contracts schemas.
- Errors: { "error": { "code": "...", "message": "..." } } with the right HTTP status; no stack traces.
- IDs: prefixed ULIDs (usr_, stu_, coh_, ses_, att_, evt_, dec_, itm_, qst_, bos_, slv_, flg_).
- Time: store UTC timestamptz. "Today" for quests and weekly rhythm uses Asia/Kolkata.
- Logging: structured JSON through apps/web/server/log.ts. Never log PINs, passwords, tokens,
  TOTP secrets or student free text.
- UI strings: student copy lives in apps/web/messages/en.json, staff-only copy in
  apps/web/messages/en.console.json. Student routes load only the groups they use: client code
  imports `@/messages/groups/<group>.json` (generated from en.json by `pnpm messages:groups`), never
  the whole en.json; server components translate on the server. copy:check enforces both.
- Learner text the server sends lives in en.json too: errors use `SERVER_ERRORS.<key>`
  (apps/web/server/server-errors.ts), the response carries `messageKey`, and screens render it with
  `serverErrorText` (components/common/server-error-text.ts). Contracts name learner validation
  copy by key (`"serverErrors.enterYourName"`). check:no-hardcoded-content refuses a sentence
  literal in a learner-facing server error.
- Tests sit next to code (*.test.ts). `packages/domain` and `packages/intelligence` need >= 90% line
  coverage (enforced in `vitest.config.ts`).
- Tests use their own database (TEST_DATABASE_URL, default: the DATABASE_URL name + `_test`;
  `pnpm test:db:prepare` recreates it), never the one used to try the app. Tests build a learner's
  beliefs from answers (apps/web/test/evidence.ts), never by writing concept_beliefs; `pnpm verify`
  ends with a replay audit of the test database.

## Workflow

- Follow SPEC §24 phase by phase. At each phase end: run the exit checks, commit
  "phase N: <summary>", and append to docs/BUILD_LOG.md: built / checks + results / assumptions / follow-ups.
- When the spec is silent:
  - **Engineering choices:** decide the simplest option consistent with the docs, log it under
    Assumptions in `docs/BUILD_LOG.md`, and carry on.
  - **Product choices:** take the safest default, log it in `docs/BUILD_LOG.md` as an open question,
    and carry on.
  - **Safety, privacy or evidence:** never guess — stop and ask.
- Stop and report only if: a check still fails after 3 genuine attempts; two sections conflict beyond the
  precedence rule; or a change would weaken a non-negotiable.
- Never weaken, skip or delete a test to make a check pass.
