# Current engineering handoff

## Working rules

- **One agent per folder.** Only the active agent edits a given checkout. Any other agent works in
  its own `git worktree` on its own branch, never in a folder another agent is using.
- **Node 22.23.5** (`.nvmrc`, `.node-version`). `pnpm verify` starts with `pnpm check:node`, which
  stops when the Node major version differs. pnpm downloads the pinned runtime through
  `devEngines`, so run the gate through `pnpm`, never through a bare `npx`.
- **Staff sign-in (A4):** teachers and staff use `/staff-login`; staff admins also give a TOTP
  code. Secrets are encrypted with `TOTP_SECRET_KEY` (32 bytes, base64; see `.env.example`).
  Production without it fails closed for staff admins. Development uses a fixed dev key; the seeded
  admin's dev secret is printed by `pnpm db:seed`. Enrol a staff admin with
  `pnpm staff:totp -- --email <address>`.
- Record the active agent below before editing, and update it before yielding.

## Ownership and transfer status

- Updated: 2026-12-16, Asia/Kolkata.
- **Status: AVAILABLE — Gem completed QA-2 (live launch readiness checkpoint) in `/Users/gyan/Desktop/GAPS-Gem-wt` on branch `gem/work` (HEAD after docs commit).**
  - **QA-2 verified green (`pnpm verify` exit 0):** `vitest` (`170` files / `1,352` tests), `check:bundle` (`16` student routes <= 200.0 KB), Playwright E2E (`140` passed, including new `apps/web/e2e/landing-to-dashboard.spec.ts`), `test:db:audit` (`167` learners replay-clean), `content:undemonstrable`, and all static guards (`check:secrets`, `check:no-hardcoded-content`, `copy:check`, `check:no-mock-in-prod`).
  - **Production-config smoke (`11/11 PASS`):** Verified against fresh `gaps_qa2_prod_smoke` DB and `.next/standalone/apps/web/server.js` with `.env.production.example` settings (`SIGNUP_MODE=open`, `SCHOOL_FEATURES_ENABLED=false`, `CONTENT_SERVE_DRAFTS=false`, `SEED_DEMO=false`, `LLM_PROVIDER=disabled`, `METHOD_V2_FIXTURE_WORLD=true` ignored).
  - **Product bugs fixed during QA-2:** `apps/web/components/pwa/PwaManager.tsx` (avoid forced reload on initial SW `controllerchange`), `apps/web/lib/pwa/install.ts` (drain `logPwaEvent` fetch body), `apps/web/package.json` (copy `public/` into standalone outputs), `apps/web/app/{session,profile}/page.tsx` (code-split heavy cards under 200 KB), and 44px footer legal touch targets.
  - **Part C note:** Skipped — no approved, exported Class 6 Maths v2 topic files exist in `content/catalog/topics/` yet (pending key day).
  - **Next:** Founders run the Part F Wi-Fi phone check, run `pnpm ops:db-check` → `pnpm ops:migrate` → `pnpm ops:db-check` against Supabase before Hostinger deploy (per `docs/PILOT_LAUNCH.md`), and push/deploy when ready. Clau's `/Users/gyan/Desktop/GAPS-Gem` (`feat/intel`) and `.env.demo.local` were untouched.
- **Previous baseline (Launch Kit):** Gem completed the Open-Access Launch Kit (`3cf6a18`–`3625e4b`: `/privacy`, `/terms`, parent acknowledgment, rate limits, feedback, pilot metrics, PWA + `/offline`, `pnpm pilot:prepare`, `docs/PILOT_LAUNCH.md`).
- **Previous baseline (Session 4b & QA-1):** Gem finished Key-day prep (`docs/KEY_DAY.md`) and QA-1 (`pnpm verify` green at `7546284` + `9925d13`).
- **Previous baseline (Clau):** Clau finished Session 16 (Session 15 answers + content standard v1)
  on 2026-12-07 in `/Users/gyan/Desktop/GAPS-Gem` on `feat/intel`. Session 17 (personal layer:
  voice variants, themes) remains queued after the 15 Dec school demo.
- **Session 16 rules to keep:**
  - Every topic, whoever wrote it, is a topic file of content standard v1
    (docs/CONTENT_STANDARD.md, `TopicFileSchema`). Do not add a parallel structure; change the
    schema, then run `pnpm content:schema` (it also refills docs/authoring/MASTER_PROMPT.md; tests
    fail when either is stale).
  - Pipeline and import use one check function, `checkConceptKit` (packages/ai). Never check kits
    another way.
  - Hand- and agent-written topics enter only through `pnpm catalog:import`. Files in
    `content/catalog/inbox/` and `queue/` are never loaded or served.
  - Number patterns are served as pattern + seed with the answer computed by code
    (`patternItem`); never store an instance's answer as authored content.
  - Class learners who are, or may be, under 13 (no birth date counts) never generate typed
    topics unless their class has "Typed topics for under-13s" on. Test fixtures that need typed
    topics give the learner an age.
- **Session 15 rules to keep:**
  - `content/catalog/plan.csv` holds syllabus titles only, never textbook text. Every row is
    `draft` until the founders check it.
  - Catalog topics persist only through `loadCatalogTopicFile` (builder and ops:migrate alike),
    with ids seeded from slug + content hash. Never insert catalog packs another way.
  - Mock-built topic files go to `content/catalog/topics-mock/` (git-ignored). Never commit one
    to `content/catalog/topics/`; ops:migrate refuses them and a test checks the committed ones.
  - A typed topic is matched first (`server/catalog/match.ts`). Catalog-only learners (A3) see
    only catalog topics with a `content_reviews` approval (kind `catalog_topic`) for the
    current hash.
  - Browse lists curated and catalog topics only, never learners' generated topics.
  - Route folders must not be named `coverage` (git-ignored).
- **Session 14 rules to keep:**
  - Tests delete and read only rows they created (their own ids, or their own fake month or
    week). Test files run one at a time against one test database, so a wider cleanup deletes
    rows that earlier files left.
  - A provider-credit pause is cleared only through `resumeProviderCredit` (audit-logged).
- **Session 11 rules to keep:**
  - Prices are `LLM_PRICE_<WRITER|CHECKER>_<INPUT|CACHED_INPUT|OUTPUT>_USD_PER_MTOK` × `USD_INR`
    (defaults: the published prices, 95). Tests that need exact rupee figures set `USD_INR: "1"`.
    Mock calls now cost a little by default, so a test that reads spend must bound its queries
    to its own fake month.
  - Every ISOQUANT request: `Isoquant-ZDR`, `Tag`, `include_reasoning: false`, `stream: false`,
    `max_tokens` only (cap + reasoning allowance). JSON roles send `json_schema`
    (`LLM_JSON_SCHEMA_<PURPOSE>=false` falls back to `json_object`).
  - Retries live in the gateway (`packages/ai/src/retry.ts` decides). A 402 pauses all calls
    (`budget_credit`) and alerts on `/console/intel`.
  - New llm_calls columns are metadata only; the llm-accounting test pins the column list.
- **Session 13 rules to keep:**
  - After editing a template file, run `pnpm content:manifest` (content:check fails otherwise); the
    edit resets that template's approval.
  - A "reviewed" status in content files does not make anything servable; only `content_reviews`
    approvals do.
  - Content hashes are memoized; tests that change content in place call `resetContentHashCache()`.
- **Session 12 rules to keep:**
  - Curated servability is one rule: `server/content-review/servable.ts`
    (`isTemplateServable`, `isLessonServable`, `isBankItemServable`). Production serves content
    reviewed in the files or approved in `content_reviews` for its current hash.
  - Curated items are built only by `server/session/curated-items.ts`.
  - Code that checks servability must have awaited `ensureContentApprovals` (pass the transaction
    when inside one).
  - Staff authenticator resets go through `@gaps/db resetStaffTotp`.
- **Session 10 rules to keep:**
  - Production builds default to `DB_SSL=require`. Local production runs and the E2E harness set
    `DB_SSL=disable`.
  - Production refuses to start with a missing or placeholder secret
    (`server/ops/production-env.ts`).
  - `SIGNUP_MODE` is invite in production.
  - Curated content reaches production only through `pnpm ops:migrate` (`syncContent`); the demo
    seed refuses production.
  - `hostinger-bundle/` is local build output (gitignored, lint/format-ignored). Deploy only
    CI-built bundles (Linux native modules).
- **Verified code/test baseline:** `feat/intel` (branched from `feat/worlds` `d917d55`) with **Intelligence layer Phase I6 + follow-ups** (`0006_author_packs.sql`, `0007_evidence_grade_not_null.sql`, `keyed-1.0`/`quantity-1.0` verifiers, `C3–C7` author/solver/critic pipeline + mock fixtures, `server/intel/{author,disputes,promotion}.ts`, `POST /worlds { topicText }` + `/catalog/courses` + `/items/*/dispute` + `/admin/packs/*/review`, §A20.6 re-author on open, `E2` Explore sessions + `+5` Sparks, pack promotion + regrade + `"explore"` `E1` eligibility, self-hosted local fonts, bounded `10_000 ms` `/welcome/complete` fallback, strict `NOT NULL` no-default `attempts.evidence_grade`, deleted `server/dynamic-curriculum/*`) verified via `pnpm verify`.
- **Transfer lineage:** `main` (`e62b296`) → `05c1ecc` → `GAPS-clau-001/002/003` → `origin/codex/clau-teaching-engine` (`96588f7`) → `intel/prep` (`ce68b5d`) → `feat/worlds` (`d917d55`) → `feat/intel` (Phases I0–I6 follow-ups).
- **Release constraint:** Existing no-push / no-merge / no-deploy rules remain in force until Gyan explicitly authorizes otherwise.
- **AI provider (E2.3, H6):** ISOQUANT hosts both models; written no-retention terms pending; until confirmed, real learners' data never reaches a model. (`PROVIDER_TERMS_*` in `.env.example`; `/api/v1/health` `aiProviderTerms` and `/console/intel` show the state.)

## Phase I9 — hardening and go-live gate (2026-12-06)

- **What:** kill switches (`intel_kill_switch`, `llm_kill_switch`, monthly budget reached) force
  rules mode on the next step for every active session; atomic plan activation; clock-skew guard
  (plans > 5 min in the future unused); erasure re-checks under the learner lock; DB pool acquire
  timeout (`DB_POOL_ACQUIRE_TIMEOUT_MS`, 503 `DB_POOL_TIMEOUT`); `pnpm intel:gate --cohort <id> |
--individuals` (shared with `/api/v1/admin/intel/gate`, `server/intel/go-live-gate.ts`);
  `pnpm intel:load`; `docs/THREAT_MODEL.md`; `docs/RUNBOOK.md`.
- **Rules to keep:** fs reads in server code that Next bundles must stay statically scoped or carry
  `/*turbopackIgnore: true*/` (else the standalone build copies the whole app, tests included);
  the gate is computed from data only; plan reviews are audit rows `staff.plan.review`
  `{ planId, rating: better|good|not_good|harmful }` (no UI writes them yet).
- **Session 6 rules to keep:** one pending-try rule (`@gaps/db withoutLivePendingTries`) for the
  live write, regrades, the E2 practice sync and the replay audit, which accepts exact matches
  only; every path that ends a session calls `settlePendingTries`; the worker ends sessions idle for
  2 hours. Plan ratings: `/console/plans` ("Sample 30 plans", "Rate this plan"), audit rows
  `staff.plan.review` `{ planId, rubricVersion, scores, teacherWouldDo, harmful, note }`, latest per
  staff member per plan. Staff-only copy lives in `apps/web/messages/en.console.json` and staff-only
  contracts in subpaths (`@gaps/contracts/plan-ratings`): student routes bundle the whole `en.json`
  and `/login` sits near the 200 KB budget.
- **Session 7 rules to keep:** a learner has at most one open session (every start ends the open
  ones under the learner lock); `SESSION_IDLE_TIMEOUT_MINUTES` (default 120). Client code imports
  `@/messages/groups/<group>.json` (run `pnpm messages:groups` after editing `en.json`), never the
  whole `en.json`. Tests run on their own database (`*_test`, recreated by `pnpm test:db:prepare`)
  and build beliefs through `apps/web/test/evidence.ts`; `pnpm verify` ends with the replay audit.
- **Open:** see the Session 7 questions in BUILD_LOG.

## Phase I8 — simulator and evaluation harness (2026-12-05)

- **What:** `scripts/simulator/*` (seeded personas P1–P8 × four learner kinds driving the real
  engine in-process), `pnpm intel:eval`, 30 draft golden snapshots (`fixtures/intel-golden/`), the
  offline judge interface + rubric (`fixtures/intel-judge/rubric.json`) + mock judge, migration
  `0024` (index on `attempts(student_id, concept_id, created_at)`).
- **`pnpm verify:intel`** runs `intel:eval` on both arms, 2000 sessions each, mock provider,
  fault rate 0.1, golden set, 12 workers, then a fault-free plan-arm run (fault rate 0, written to
  `docs/eval/<date>-plan-clean.*`; gate line 2 reads only that) (exact flags in `package.json`). It needs `pnpm db:up` and a seeded database, takes about 5 minutes on
  the local Docker Postgres (2 CPUs), exits 1 if any of the 13 violation counts is not 0, and
  writes `docs/eval/<date>-both.{md,json}`. It is not part of `pnpm verify`. It saves and restores
  the AI flags it touches and deletes its learners, classes and generated courses afterwards.
- **Options:** `--keep` leaves a run's rows for inspection; `--purge` removes every simulator row
  (`stu_sim_*`, `org_sim_*`, `GEN-SIM-*`) left by `--keep` or an interrupted run. `--provider`
  accepts `mock` only: the real-provider run is a key-day item for the founders (INTEL_PLAN §4).
- **F1–F4 closed in Session 5:** on-screen answer guard; replay audit accepts exactly the live
  and the regrade replay of a pending first try; seeded item selection (`--seed` reproduces a run).
- **Rules to keep:** the report's first line is mandated and the results are never cited as a
  learning outcome; a new violation kind needs an injection test in `violations.test.ts`.

## Session 3 and E4.2 — Solve With Me chat (2026-12-05)

- **What:** `85ed19e` (eligibility for every class learner, homework hint, assignable catalog
  courses), `ef85881` (recall-first chat, migration `0023`).
- **Rules to keep:** chat code lives in `server/solve/chat.ts`; every model call goes through
  `createModelCaller`; the verified answer never leaves the server before `revealSolve`; the
  leak guard runs on every tutor turn; threads write no attempts.
- **Open:** founder review of `solve.chat.*` copy; S8 kept guided mode for class learners without
  consent (see BUILD_LOG assumptions).

## E4 and E5 — Solve eligibility, self-serve deletion, teachers assign worlds (2026-12-05)

- **What:** commits `3c9249a` (E3 follow-ups), `c7fc198` (deletion, migration `0021`), `51414c2`
  (assign worlds, migration `0022`), `ef479ed` (Solve eligibility). E4.2 (the Solve AI chat) is not
  built: the founder chose eligibility + guided mode only.
- **Rules to keep:** Solve eligibility lives only in `server/solve/eligibility.ts`; a
  `deletion_pending` account reaches only /me, restore and logout (`requirePrincipal`); the
  `account_erasure` job erases after 72 hours through `eraseLearner`; assigned worlds can't be put
  away, and assignments are scoped by `assertCanAccessCohort`.
- **Open:** founder review of new copy (COPY_REVIEW_I7.md); E4.2 needs a decision on the
  `solve-reveal.test.ts` "no AI Solve purpose" assertions.

## E3 — topic tiers, guardrails, under-13 catalog search, adult tone (2026-12-05)

- **What:** commits `978cd1b`, `63ed885` (E2 follow-ups, ISOQUANT settings), `4baa1ca`, `c8a483f`, `ba460d9`, `3fc7226`, `c953fdd`, `9e33816` and the closing log commit. Migrations `0017`–`0020` (`0019` needs `pg_trgm`).
- **Rules to keep:** provider terms (`PROVIDER_TERMS_*`) gate every provider, mock included; a learner without a class who may be under 13 never reaches a model (gateway `under_13`, spy test); adult-tier topics are never shown to under-18s; changing the gate prompt version re-gates live topics (`topic_regate`); the snapshot carries only the audience band, never the birth date.
- **Open:** founder review of new copy (COPY_REVIEW_I7.md) and the E3 assumptions in BUILD_LOG.
- **E2E cache (E3 follow-up):** `apps/web` `test:e2e` now deletes `apps/web/.next-e2e-dev` before every
  run, so the dev-server journeys never run on a stale Turbopack cache (the cause of the E3 `/signup`
  reload loop). Deployment notes live in `docs/RUNBOOK.md` (production needs `pg_trgm`).

## E1 — AI-made content earns trust automatically (2026-12-04)

- **What:** trust status on every AI-made item (I21), the computed lane, graduation by rule `trust-1.0`, automatic pulls and key re-checks, class approval, reports, console and timeline. Commits `2a5c333`, `764a786`, `50228c5`, `1a4abbc` and the class approval commit; details, numbers and assumptions in [BUILD_LOG](BUILD_LOG.md) and INTELLIGENCE §A20.14.
- **Rules to keep:** only `server/intel/trust-store.ts` writes `pack_items.trust_status` (guard test); every rule number lives in `packages/intelligence/src/trust-config.ts` and changing one means bumping `TRUST_RULE_VERSION` and the pinned fingerprint; regrades go through `regradeItemAttempts` / `replayStudentConceptsTx` (Sparks only through idempotent keys, never deducted); the engine only counts qualifying answers and enqueues `trust_eval`, never calls a model.
- **Migrations:** `0012` (trust status + history), `0013` (dispute status, reporter role), `0014` (class item approvals).
- **Open:** see the E1 follow-ups in BUILD_LOG; founder to review the assumptions in the STOP report.

## Class join follow-ups F1–F7 (2026-12-04)

- **What:** test switches off in production (`check:no-mock-in-prod`), scrubbing and scoping through the active class, teacher flag on escalation only where a teacher exists, AI-made label and dispute route by context, the class-join E2E through the real UI on the production server, erasure lock order and S16, and cleanups. Commits `4bf4733`, `48c770c`, `da129b5`, `9d089ab`, `471ba45`, `b8e37d9` and the F7 commit; details in [BUILD_LOG](BUILD_LOG.md).
- **Rules to keep:** every transaction that writes a learner's rows, erasure included, takes the learner lock first (`learnerLockStatement`); erase learners with `eraseLearner`, never a bare `DELETE FROM users`. Test-only switches go through `@gaps/contracts/runtime-switches`. E2E staff sign-ins use `ownAddressHeaders()` / `signInStaffViaUi` (each test its own address); production limits stay as they are.
- **`staff_added`:** removed from the membership source (migration `0011`), not kept: no code ever wrote it.
- **Open:** the dev-server reload loop (see BUILD_LOG follow-ups); DEMO7A leftover unit-test students; I8 not started.

## Class join with a class code (2026-12-04)

- **What:** learners who signed up with email or Google join a class with an invite code (at sign-up, on `/welcome`, from a `/join/<code>` link or in Profile) and can leave it; teachers and staff manage the invite code and remove learners. Spec: `docs/SPEC.md` "Class join amendment"; decisions D-C1–D-C5 (`docs/INTEL_PLAN.md` §5); details in [BUILD_LOG](BUILD_LOG.md). Commits `97d3522`, `41aab06`, `8dbffc0`, `d714f53`, then docs.
- **Config:** `CLASS_MAX_LEARNERS` (default 60, in `.env.example`). Browser tests only: `GOOGLE_OIDC_MOCK=1` (honoured on the loopback test harness or a dev server with dev tools on).
- **Endpoints:** `POST /api/v1/classes/{lookup,join,leave,notice/seen}`; `GET /api/v1/me` adds `user.class` and `user.classNotice`; `GET`/`POST /api/v1/teacher/cohorts/{id}/invite`; `POST /api/v1/teacher/cohorts/{id}/students/{studentId}/remove`; `GET /api/v1/admin/cohorts`; `GET`/`POST /api/v1/admin/cohorts/{id}/invite`; `POST /api/v1/admin/cohorts/{id}/students/{studentId}/remove`. Pages: `/join/[code]`, `/console/classes`.
- **Rules to keep:** only the membership service writes `users.cohort_id`; the teacher scope (`server/classes/teacher-scope.ts`) applies to every teacher surface; self-joined learners need both their own and the class's AI rules.
- **Open:** counsel to confirm `class_sharing` consent from a self-signed-up minor before 13 May 2027; teacher-assigned worlds; several classes per learner; CSV export not built.
- **E2E note:** the class-join journey signs staff in at `/staff-login` on the production test server; each test uses its own client address, so the 20-per-15-minutes limit is no longer shared (F5).

## I7 follow-ups, Prompt A (2026-12-01)

- **What:** A1 test reconciliation (`docs/I7_PORT_TABLE.md` §D), A2 one registry (item, feedback and play registries deleted; `help.row` added), A3 every student route ≤ 200 KB (`check:bundle` in `pnpm verify`; E2E build isolated in `.next-e2e` with a build guard), A4 `/staff-login` with staff TOTP and a `/console` home, A5 session start under the learner lock and an exact Sparks assertion, A6 `docs/COPY_REVIEW_I7.md`. Details in [BUILD_LOG](BUILD_LOG.md).
- **Gate:** `pnpm verify` now runs `build:e2e` (into `apps/web/.next-e2e`) then `check:bundle` then `test:e2e`. Playwright never reuses a running server; stop anything on ports 3100/3101 before a run.
- **Open:** one unexplained stalled A5 gate run (passed on re-run); rotate the Google OAuth secret that was in `.env.example`; staff TOTP recovery codes and re-enrolment.
- **Before I8 (done):** dev database reset and checked against migrations; every DB connection sets `lock_timeout` (`DB_LOCK_TIMEOUT_MS`, 5000) and `statement_timeout` (`DB_STATEMENT_TIMEOUT_MS`, 30000); a timeout is a 503 `DB_LOCK_TIMEOUT`/`DB_STATEMENT_TIMEOUT`; tests running over 60 s dump `pg_locks`/`pg_stat_activity`.
- **Next phase:** Phase **I8** (simulator and evaluation), from the founder's I8 prompt. The simulator must report every lock or statement timeout (`dbTimeoutKind`) as a violation.

## Intelligence layer Phase I7 rev 2 (2026-12-01)

- **Takeover:** I7 taken over from Gem on 2026-12-01 at Part 0; reviewed and kept/reverted as listed in [BUILD_LOG](BUILD_LOG.md) (test-edit review table, product review: TOTP reverted, fabricated quest summary statuses and server-side copy reworked, weakened `GIVE_HINT` matcher and a vacuous JSON assertion replaced).
- **What:** Parts 0A–0C (D-I1 explicit-E1 evidence + audit, per-learner lock, S1–S16 acceptance suite in both modes, guard tests, Sparks per SPEC §19.7, 404 out-of-scope access, D-I3 under-13 planning rule) and Part 1 (Explore, practice states, Profile "How I like to learn", teacher timeline + dispute queue, `/console/{plans,packs,intel}`, deletion of the legacy `Step` path, `server/{teaching,lesson}`, the open-topic loop and old routes after porting their tests). ★ journeys 1–5 on Desktop + Mobile.
- **Open:** `/session` and `/home` first-load JS over the 200 KB target; `item-`/`feedback-`/`play-registry` still beside `Screen` (§A20.5 by build end); staff TOTP; staff/teacher sign-in UI; session start outside the learner lock.
- **Next phase:** Phase **I8** (simulator and evaluation), when the founder starts it.

## Intelligence layer Phase I6 + follow-ups (2026-12-01)

- **What:** Added `keyed-1.0` & `quantity-1.0` verifiers (`packages/domain/src/verify/{keyed,quantity,expression}.ts`), migrations `0006_author_packs.sql` & `0007_evidence_grade_not_null.sql` (drops `attempts.evidence_grade` default + enforces `NOT NULL` with fail-on-NULL audit & repository guard), `C3–C7` author/solver/critic pipeline + mock fixtures in `@gaps/ai`, backend wiring (`server/intel/{author,disputes,promotion}.ts`, `worlds/service.ts`, `session/engine.ts`, `screen-resolver.ts`, `plan-store.ts`, `teaching/adaptive-session.ts`), `"explore"` `E1` belief eligibility with `mode === "explore" && evidenceGrade === undefined` safeguard, self-hosted WOFF2 fonts in `apps/web/app/fonts/` via `next/font/local`, bounded `10_000 ms` `/api/v1/welcome/complete` wait fallback, and property/regrade/Fallback-3/I14 exit-check proof tests; deleted `server/dynamic-curriculum/*` and `/api/v1/curriculum/dynamic/*`.
- **Next phase:** Phase **I7** (screen-first UI/client cutover, `/console/packs` review UI, Dispute/AI label rendering, Tutor/Ask simplification, removing `stepFormat: "legacy"` / `?legacy=1` and migrating the 7 legacy test files to screen format) using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I5 (2026-11-30)

- **What:** Wired `plan`/`plan_repair` into `@gaps/ai` (`C1`/`C2`, `AI_DPA_NO_RETENTION` `store: false`, `runPlannerPipeline`, 13 mock fixtures) and `apps/web/server/ai/gateway.ts` (`§A15`/`§A20.4` gate matrix, `llm_calls` `disabled`/`budget_blocked` accounting), built `apps/web/server/intel/{planner,shadow}.ts` + basis validation & `"ready"`->`"active"` promotion in `plan-store.ts` + real `plan_ahead`/`plan_refresh` job handlers in `jobs.ts`, integrated `shadow` dry runs (`decision_traces` `source='shadow'`) and beat-boundary `on` switching + 4 replan triggers (`<= 2`/session) into `session/engine.ts`, deleted `teaching/llm-engine.ts` and `lesson/planner*.ts`, and added `planner.test.ts`, `intel-planner.test.ts`, and `I10` E2E spy coverage.
- **Next phase:** Phase **I6** (`keyed-1.0` & `quantity-1.0` verifiers, `0006_author_packs.sql`, `C3–C7` author/solver/critic pipeline & Explore backend backing `POST /api/v1/worlds` and `/catalog/courses`, deleting `server/dynamic-curriculum/*`) using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I4 (2026-11-30)

- **What:** Added migration `0005_intel_runtime.sql` (`lesson_plans` with `world_id`, `pedagogy_stats`, `cohort_priors`, `practice_status`, `learner_prefs`, `jobs`, `cohorts.intel_mode`, `attempts.{evidence_grade,content_tier,assistance_source}`, `decision_traces` trace columns, `individual_intel_mode` + `intel_kill_switch`), restricted `beliefReducer`/`replay` strictly to `E1` evidence while backfilling generated-content attempts to `E2`/`T3` (`replay-e2.ts`), built `server/intel/{jobs,worker,plan-store,screen-resolver,pedagogy-sync,runtime-helper}` and wired `session/engine.ts` + `SessionPlayer.tsx` + `tutor` onto rules-compiled `Screen` plans with server-derived `I18` assistance, `REQUEST_REVIEW`/`REVIEW_PREREQUISITE` escalation handling, and `plan_ahead` stub queuing (`pnpm verify`: `98` Vitest files / `756` tests, `120` Playwright tests).
- **Next phase:** Phase **I5** (`plan`/`plan_repair` gateway purposes + `C1`/`C2`, mock fault fixtures, `server/intel/{planner,shadow}.ts` per `(student, world)`, shadow tracing, beat-boundary `on` switching, deleting `teaching/llm-engine.ts` and prototype `lesson/planner*.ts`) using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I3 (2026-11-30)

- **What:** Created `@gaps/registry` (all `39` `§A6` component modules with `.strict()` Zod props, `2–3` domain-neutral fixtures, and compact `registryForPrompt(mode)` `< 2,500` tokens), wired `scripts/export-plan-schema.ts`, added `visualRole: 'prompt' | 'scaffold'` across `@gaps/content`, built `apps/web/components/screen/` (`<Screen />`, static 39-component `registry-map`, `ScreenErrorBoundary` + fallback logging, `reducedMotion`/`screenReader` overrides, dynamic visuals), consolidated `play-registry`/`feedback-registry`, deleted orphaned `block`/`learn`/`gapmap` registries, and added `staff_admin`-gated `/console/components` + Playwright axe suite (`pnpm verify` `96` Vitest files / `748` tests, `120` E2E tests).
- **Next phase:** Phase **I4** (`0005_intel_runtime.sql`, `E1`/`E2` generated-content backfill + belief replay, `server/intel/{jobs,plan-store,screen-resolver,replay-e2}`, `session/engine.ts` rules-compiled `nextStep` + `Screen` runtime with `?legacy=1`, `beliefReducer`/`replay.ts` `E1`-only filter) using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I2 (2026-11-30)

- **What:** Built `@gaps/intelligence` (`snapshot.ts`, `situations.ts`, `referee.ts`, `envelopes.ts`, `caps.ts`, `assistance.ts`, `refs.ts`, `rules-compiler.ts`, `interpreter.ts`, `pedagogy-stats.ts`, `practice-reducer.ts`, `validate/{text,specs,structure,index}.ts`), refactored `packages/domain/src/verify/` (`exact.ts` + `keyed.ts`/`quantity.ts` I6 scaffolds), added `packages/intelligence` to `check:no-hardcoded-content` and `vitest` 90% coverage checks, and verified 40 golden parity scenarios, 10,000 random valid-plan event sequences, all `V01–V17` failure codes, and PII canary isolation.
- **Next phase:** Phase **I3** (`packages/registry` component specs, `registryForPrompt`, `components/screen/Screen.tsx` single renderer, registry consolidation/deletions, `visualRole`, `/console/components`) using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I1 (2026-11-30)

- **What:** Added `packages/contracts/src/intel.ts` (`SubjectId`, `ConceptSource`, `Verifiability`, `SafetyClass`, `ContentTier`, `EvidenceGrade`, `PracticeStatus`, all `16` situations + `SITUATION_CLASSES`, `MoveSituation`, `ArcAction`, `MoveFamily`, strict `LearnerSnapshotSchema` with recursive PII/ID/timestamp/email/phone rejection, `LessonPlanSchema`, `StoredPlanSchema` with `worldId`/`contentVersion` basis), extended `TeachingActionSchema` (`18` actions), `AttemptModeSchema`/`SessionModeSchema` (`explore`), `ConsentScopeSchema` (`ai_personalization` + `ai-notice-v2`), `StepSchema` (`screen` kind + I9 key guard), and `scripts/export-plan-schema.ts` emitting `packages/contracts/generated/plan.{learn,review,explore}.schema.json` (`15.7 KB`) plus `fixtures/intel/{snapshot,plan}.json` round-trip tests.
- **Next phase:** Phase **I2** (`packages/intelligence` pure core, `snapshot`, `situations`, `referee`, `envelopes`, `caps`, `assistance`, `refs`, `interpreter`, `rules-compiler`, `validate/V01–V17`, `pedagogy-stats`, `practice-reducer`) and `packages/domain/src/verify/` extensions using `LLM_PROVIDER=mock` / `disabled`.

## Intelligence layer Phase I0 (2026-11-30)

- **What:** Installed [docs/INTELLIGENCE.md](INTELLIGENCE.md) (`intel-1.0a`) from [docs/drafts/GAPS_INTELLIGENCE_LAYER.md](drafts/GAPS_INTELLIGENCE_LAYER.md) (marked `"Superseded by docs/INTELLIGENCE.md"`), added `§A20` (`A20.1–A20.9` + inline `Amended by §A20.n` notes across Parts A, B, and C), amended [docs/SPEC.md](SPEC.md) (`§28`, `§10` `I10–I18`, `§14` precedence, `Amended by intel-1.0` inline notes across all `§A2` rows) and [AGENTS.md](../AGENTS.md) (`packages/registry`, `packages/intelligence`, Non-negotiable `10` replacement, kept `6` first-run rules, added `12–18`), and authored [docs/INTEL_PLAN.md](INTEL_PLAN.md) (`I1–I9`, existing AI code inventory, conflicts/resolutions, Key-day checklist). Zero application runtime behaviour changed (also aligned `packages/db/src/seed.ts` Meera quest fixture to `Asia/Kolkata` IST date + 4 Worlds slots after UTC midnight surfaced the pre-existing `seed.ts` date bug in `session.test.ts`).
- **Next phase:** Phase **I1** (`packages/contracts` schemas, `Step` `'screen'`, `ai-notice-v2`, `worldId` basis, `LearnerLevel`, JSON Schema export & fixtures) using `LLM_PROVIDER=mock` / `disabled`.

## Worlds rebuilding (Audit + Parts A, B, C — 2026-11-30)

- **What:** Replaced single-strand Maths/Fractions assumptions across the student app with multi-subject **Worlds** backed by PostgreSQL courses/units/world slots while keeping belief state shared per `conceptId`.
- **Navigation & screens:** Student shell tabs are `Home`, `Worlds`, `Play`, `My Map` (`/home`, `/worlds`, `/worlds/new`, `/worlds/[worldId]`, `/map`, `/play`; `/learn` redirects to `/worlds`, `/gapmap` redirects to `/map`, `/lesson/[lessonId]` exits to `/worlds`). Open-topic entry on `/worlds/new` is gated by `openTopicEntryEnabled` (`NODE_ENV !== "production" && OPEN_TOPIC_STUDENT_ENTRY === "true"`).
- **Architecture & guards:** Migration `packages/db/migrations/0004_worlds_catalog_model.sql` (`categories`, `courses`, `chapters`, `concepts`, `worlds`), domain policies in `packages/domain`, API routes under `/api/v1/{catalog/*,worlds/*,map,bosses/[unitId]/start}`, Worlds showcase on `/dev/ui`, `docs/SPEC.md` `Appendix H`, plus `pnpm check:no-hardcoded-content` and `pnpm copy:check` wired into `pnpm verify`.
- **Intelligence layer note:** `docs/INTELLIGENCE.md` was NOT created (`I0–I9` not run); the design draft lives at `docs/drafts/GAPS_INTELLIGENCE_LAYER.md`.
- **Checks run:** `pnpm verify` passed on PostgreSQL 16 (89 Vitest files / 677 tests, 116 Playwright E2E tests across Desktop Chrome, Mobile Chrome, and Dev Server, `content:check`, `check:no-hardcoded-content`, `copy:check`) plus Mobile Lighthouse (`/home` Perf 92 / A11y 100, `/worlds/wld_05750CE1370F8DE8C0E2832450` Perf 92 / A11y 100).

## First run (/welcome), cohort-less AI opt-in, and topic safety check (2026-11-29)

- **What:** Self-signed-up learners (email or Google) start with `student_state.onboarded_at = null`, land on `/welcome` (`level -> first topic -> optional AI help -> lesson`, with `"Skip for now"`), and redirect back to `/welcome` from other student routes except `/profile` and sign-out until onboarded. Seeded students and staff-created students start with `onboarded_at` set and never see `/welcome`.
- **Cohort-less AI & C3 topic safety gate:** `checkStudentAiPermission` now supports cohort-less learners when `feature_flags.individual_ai_enabled` is true (default off; `INDIVIDUAL_LEARNER_AI=true` on `db:seed` enables it), active `self_online` `ai_free_text` consent exists (`ai-notice-v1+policy:<policy>`), and minors satisfy `LEARNER_AGE_POLICY === "open"`. `/profile` provides an on/off toggle; `POST /api/v1/open-lessons` (and tutor / dynamic-curriculum callers) always route through `checkStudentAiPermission` + `createModelCaller` and run `runTopicSafetyGate` (PII scrub -> moderation -> C3 `topic_gate`), logging aggregate `topic_checks` only and filing null-cohort `safety` flags to the staff queue (invisible to teachers).
- **Key files:** migration `packages/db/migrations/0003_wise_mimic.sql`, `packages/content/src/{first-run-suggestions,explore-policy}.ts`, `packages/ai/src/prompts/topic-gate.ts`, `apps/web/server/{ai/gateway,auth/welcome,open-topic/topic-gate,dynamic-curriculum/gateway,tutor/service}.ts`, `apps/web/app/api/v1/{welcome,welcome/level,welcome/complete,auth/ai-consent}/route.ts`, `apps/web/app/{welcome,profile}/page.tsx`, `apps/web/components/welcome/*`, `apps/web/server/first-run-and-ai.routes.test.ts`, `apps/web/e2e/{welcome,welcome-ai}.spec.ts`.
- **Checks run:** `pnpm verify` passed on PostgreSQL 16 (84 Vitest files / 648 tests, 110 Playwright E2E tests across Desktop Chrome, Mobile Chrome, and Dev Server with `@axe-core/playwright`).

## Learner self sign-up (2026-11-29)

Landed and verified on `intel/prep`:

- **What:** adults (18+) can create their own account at `/signup` and sign in with email + password at `/login` (new default tab; class code is the second tab, `/login?tab=class`). Under-18s get a "bring in a grown-up" screen; nothing they enter is sent or stored. Self-signed-up learners have no org or cohort, `status = active`, and a `core_learning` consent with `method = self_online` recorded by themselves.
- **Files:** `packages/contracts/src/auth.ts` (+test), `packages/db/src/{crypto.ts,crypto.test.ts,schema.ts,seed.ts}`, migration `packages/db/migrations/0001_learner_signup.sql` (+ `meta/0001_snapshot.json`, journal), `apps/web/server/auth/{learner,rate-limit,origin}.ts` (+tests), `apps/web/server/auth/service.ts` (exports `buildSessionCookie`; staff login verifies with `verifyPasswordHash`), routes `apps/web/app/api/v1/auth/{signup,login}/route.ts`, `apps/web/server/learner-auth.routes.test.ts`, `apps/web/app/{signup,login,profile}/page.tsx`, `apps/web/app/page.tsx`, `apps/web/components/common/{login-helpers,signup-helpers}.ts`, `apps/web/components/common/signup.test.ts`, refreshed `/login` snapshots and e2e specs on `/login?tab=class`.
- **Checks run:** `pnpm verify` passed in full on PostgreSQL 16 (77 Vitest files / 605 tests, 96 Playwright tests across Desktop Chrome, Mobile Chrome, and Dev Server).
- **Open follow-ups:** email verification and password reset (need an email provider), parent consent flow for under-18s, real terms/privacy pages behind the sign-up notice, AI and Solve With Me stay off for cohort-less learners (both are class-gated).

## Sign in with Google for adult learners (2026-11-29)

- **What:** adults (18+) can create accounts and sign in with Google via server-side OAuth 2.0 Authorization Code + PKCE (`S256`) + OIDC (`jose` JWKS verification). Off by default unless `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a `>= 32`-byte `SESSION_SECRET` are configured. Under-18s are refused on `/start` (`403 PARENT_CONSENT_REQUIRED`) before any cookie or Google redirect (`R1`), staff emails are refused (`R2`), identities bind by Google `sub` (`R3`), unknown accounts on sign-in go to `/signup?google=no_account` without creating rows (`R4`), only minimal data is stored (`R5`), and linking an unverified password learner clears `password_hash`, revokes active sessions, and logs `google_linked` in `audit_log` (`R6`).
- **Key files:** migration `packages/db/migrations/0002_young_vulture.sql`, `packages/db/src/schema.ts` (`users.emailVerifiedAt`, `userIdentities`), `packages/contracts/src/auth.ts`, `apps/web/server/auth/google/{config,oauth-state,oidc-client,service}.ts`, routes `apps/web/app/api/v1/auth/google/{status,start,callback}/route.ts`, `apps/web/components/common/{GoogleMark,GoogleSignInButton}.tsx`, `/login` Email tab and `/signup` details step, `.env.example`, `README.md`, `apps/web/server/google-auth.routes.test.ts`, `apps/web/e2e/google-auth.spec.ts`.
- **Checks run:** `pnpm verify` against PostgreSQL 16 (80 Vitest files / 626 tests, 102 Playwright E2E tests including stubbed Google consent navigation and `@axe-core/playwright`).

## Open learner sign-up age policy (2026-11-29)

- **What:** Both email self sign-up (`POST /api/v1/auth/signup`) and Google self sign-up (`POST /api/v1/auth/google/start`, `/callback`) now read `LEARNER_AGE_POLICY` (`"open"` default when unset/blank, or `"adult_only"`). Unknown/typo values fail closed to `"adult_only"` and log a single warning via `apps/web/server/auth/age-policy.ts`.
- **Policy behavior:** Under `"open"`, learners of any age can sign up without parental blocking while `/signup` still asks date of birth neutrally (`birth_year`/`birth_month` stored, zero `birth_day`/`is_minor` columns), shows the plain-language `SIGNUP_COPY.openNoticeBody`, and records `evidence_ref = signup-notice-v1+policy:open` (`adult_only` records `signup-notice-v1+policy:adult_only`). The `"under_18"` `"Let's bring in a grown-up"` screen and `PARENT_CONSENT_REQUIRED` backend enforcement stay intact for `"adult_only"`. Legal review is flagged for `SIGNUP_COPY.openNoticeBody` before public launch.
- **DPDP compliance deadline & minor reporting:** Before **May 14, 2027** (full India DPDP enforcement), review this policy, ship verifiable parental consent or set `LEARNER_AGE_POLICY=adult_only`, and run `pnpm --filter @gaps/db report:minor-learners` (prints count + `stu_...` user IDs only, omitting names/emails and excluding classroom students with `cohort_id`) to identify self-signed-up minor or birth-month-ambiguous accounts.
- **Key files:** `packages/contracts/src/auth.ts` (`SignupAgePolicySchema`, `SignupPolicyResponseSchema`, `formatSignupConsentRef`, `decideSignupAge`, `isMinorFromBirthMonthYear`), `packages/db/src/report-minor-learners.ts` (`packages/db/package.json` script `report:minor-learners`), `apps/web/server/auth/age-policy.ts`, `apps/web/app/api/v1/auth/signup/policy/route.ts`, `apps/web/server/auth/{learner,google/service}.ts`, `apps/web/components/common/signup-helpers.ts`, `apps/web/app/{signup,profile}/page.tsx`, `.env.example`, and tests across `packages/contracts`, `packages/db`, `apps/web/server`, and `apps/web/e2e/google-auth.spec.ts`.
- **Checks run:** `pnpm verify` against PostgreSQL 16 (82 Vitest files / 639 tests, 102 Playwright E2E tests across Desktop Chrome, Mobile Chrome, and Dev Server) plus `pnpm --filter @gaps/db report:minor-learners`.

## Product direction and invariants (preserve this)

**Open-topic teaching for Class 6–8 maths and science.** A learner enters any maths or science topic in their own words; the server resolves authored coverage or approved sources when available, plans an interactive opening using tested UI components (never generated widgets/code/markup), persists the session, and adapts step-by-step from learner responses and questions. See [docs/SPEC.md](SPEC.md) (Appendices F & G) and [AGENTS.md](../AGENTS.md). Spec precedence: `§10, §12 > §14–27 > §7–13 > §1–6`.

**Non-negotiables:**

1. **Beliefs:** Updated solely via `beliefReducer` in `packages/domain/src/belief.ts` over stored attempts in `ELIGIBLE_BELIEF_MODES` (`learn`, `review`, `quest`, `quick_check`, `solve_followup`, `lesson`).
2. **Exact arithmetic:** Grade numeric inputs with BigInt `Rational` (`packages/domain/src/rational.ts`). Never use floats, `eval`, or `new Function`.
3. **No unearned mastery:** Open-topic/generated lessons, assisted attempts, AI outputs, diagnostic probes, boss battles, and widget clicks never promote `concept_beliefs`.
4. **Idempotency & concurrency:** `clientAttemptId` deduplication and PostgreSQL transaction advisory locks serialize session/attempt mutations.
5. **Principal scoping & consent gates:** Every DB access is principal-scoped (`apps/web/server/auth/guard.ts`). Core consent gates learning routes; `ai_free_text` + class `aiEnabled` + `AI_ZDR_CONFIRMED` + kill switch + daily budget gate student model calls. App works end-to-end with `LLM_PROVIDER=disabled`.
6. **Zero answer leaks & gentle copy:** Never send unresolved answer keys or misconception keys to clients (`ItemViewSchema` / `redact.ts`, `serverGraded: true`). Copy uses `"not yet"`, never `"wrong"`, `"failed"`, or `"incorrect"`; no timers, ranks, or streak-loss warnings.
7. **Production boundaries:** Production serves only `review.status === "reviewed"` content (`apps/web/server/runtime-policy.ts`), hides `/dev/*` and `/api/v1/dev/*` (404), keeps `OPEN_TOPIC_STUDENT_ENTRY` disabled, and blocks `admin@demo.gaps` (`isDemoAdminAuthAllowed`).

## Current codebase context (at `b59aa39`)

- **`packages/domain`**: Pure deterministic domain core (`rational.ts`, `parse.ts`, `verify.ts`, `misconceptions.ts`, `misconception-tracker.ts`, `belief.ts`, `diagnostic.ts`, `quickcheck.ts`, `sparks.ts`, `comeback.ts`, `policy/{l1,l2,l3,adaptive-selector}.ts`). Zero I/O.
- **`packages/contracts`**: Shared Zod v4 contracts (`auth.ts`, `domain.ts`, `step.ts`, `session.ts`, `lesson.ts`, `tutor.ts`, `intel.ts`, `visuals.ts`, `health.ts`).
- **`packages/content`**: 42 practice templates, 14 maths + 2 science concepts, chapters, misconceptions, explanations, 4 fixed authored lessons (`lesson-maths-frac-part-1`, `lesson-sci-circuits-1`, `lesson-sci-circuits-mastery`, `lesson-sci-conductors-1`), 2 adaptive lesson definitions (`lesson-maths-frac-part-adaptive`, `lesson-sci-circuits-adaptive`). All lessons/templates currently carry draft review status (`0 reviewed`, `4 lessons awaiting educator review`).
- **`packages/db`**: PostgreSQL 16 + Drizzle ORM (`schema.ts`, migrations `0000_robust_zzzax.sql` through `0006_author_packs.sql`, `seed.ts`, `replay.ts`, `replay-e2.ts`, principal-scoped `repos/{student,teacher,content,admin}.ts`).
- **`packages/ai`**: Providers `disabled`, `mock` (`providers/mock.ts` + `providers/mock-demo-fixtures.ts` + `providers/mock-author-fixtures.ts`), `openai`, `groq` (`providers/groq.ts` with `parseRetryTime` for 429 headers); planner & author pipelines (`pipelines/author.ts`, `prompts/*`); `CallBudgetTracker` & `BudgetedProvider` (`budget.ts`); `env.ts` (`readAiEnv`, `resolveOpenAi*`, `resolveGroq*`); PII scrubber & guards.
- **`apps/web/server/`**:
  - Intelligence runtime & authoring (`server/intel/`): `jobs.ts`, `worker.ts`, `plan-store.ts`, `screen-resolver.ts`, `pedagogy-sync.ts`, `runtime-helper.ts`, `planner.ts`, `shadow.ts`, `author.ts`, `disputes.ts`, `promotion.ts`.
  - Practice & teaching: `session/engine.ts`, `teaching/adaptive-session.ts`, `lesson/service.ts`, `tutor/{service,context}.ts`, `auth/{service,guard,session}.ts`, `runtime-policy.ts`.
  - Open-topic legacy preview (`server/open-topic/`): `topics.ts`, `engine.ts`, `machine.ts`, `validation.ts`, `arithmetic.ts`, `session.ts`, `advance.ts`, `dev-preview.ts`, `learner-context.ts`, `simulate.ts` (scheduled for retirement check in I7 alongside `/api/v1/curriculum/dynamic/*` already removed in I6).
- **`apps/web` UI & Design Foundation**:
  - Interactive players/widgets: `LessonPlayer.tsx`, `LessonActivityRenderer.tsx`, `FractionStripWidget.tsx`, `CircuitSimulatorWidget.tsx`, `NumberLineWidget.tsx`, `SortingWidget.tsx`, `SessionPlayer.tsx`, `AnswerPad.tsx`, `VisualViewer.tsx`, `TutorPanel.tsx`.
  - Design foundation ([docs/DESIGN.md](DESIGN.md)), student screen registries & UI primitives (`apps/web/components/{ui,home,gapmap,learn,play,lesson,session,common}/`): Four-colour CSS tokens (Blue/Orange/Honey/Parrot Green; zero purple/pink and zero compatibility aliases), `Playfair_Display` + `Noto_Sans` with `display: "swap"`, `viewportFit: "cover"` + `env(safe-area-inset-bottom)`, slot registries (`home`, `gapmap`, `learn`, `play`, `sandbox`, `item`, `feedback`), focus-restoring Radix `Sheet` & Boss Exit modal, 44x44px touch targets, 42-template 390x844 above-the-fold Check fit, `prefers-reduced-motion` support, `< 200 KB` gzip First-Load JS across all student routes, and 70 desktop/mobile captures in `docs/screenshots/`.

## Completed changes since `96588f7` (summary; details in `docs/BUILD_LOG.md`)

1. **R1–R22 hardening (`61252e6`, `cab84e9`, `801a712`):** Fixed all critical/high runtime findings across belief evidence integrity (`R1–R4`), lesson/practice session continuity & locking (`R5–R9`), OpenAI empty env & error classification (`R10–R11`), consent/scoping/errors/disclosure (`R12–R17`), and AnswerPad/retry/quest/transaction races (`R18–R22`), including response-body-loss `clientAttemptId` preservation.
2. **Adaptive open-topic loop & contextual Q&A (`2200de6`, `dea1f42`, `5bcaaad`):** Added predict–observe–explain–transfer loop (`Water droplets on a cold glass` mock), persisted two-choice miss recovery (`Let me try again` vs `Show me another way`), contextual `Ask Gaps` endpoints (`/api/v1/lessons/[lessonId]/ask`, `/api/v1/dev/open-topic/[lessonId]/ask`), plus UI Polish Elements 1–3 (`docs/UI_CHANGELOG.md`).
3. **Reusable interactive widgets (`8d120a7`, `1e06695`, `e1b9b7a`):** Built shared configurable `NumberLineWidget` (`Moving right from -3`, `Subtracting integers on a number line`) and `SortingWidget` (Class 6 states of matter & integer positive/negative/zero grouping) with mouse/touch/keyboard access, reconsideration, refresh persistence, and server-side grading.
4. **Budgeted single-topic demo & Groq provider (`825005a`):** Added `CallBudgetTracker` / `BudgetedProvider` enforcing a 2-call request-boundary cap, 2,200 max output tokens, and 60s timeout for `pnpm demo:open-topic`; added first-class `GroqProvider` with credential isolation and HTTP 429 retry-time parsing.
5. **Planner catalogue & trace (`63e05e3`):** Gave planner structured activity capability metadata (`planner-source-pack.ts`), prevented repeating equivalent explanations after `"Show me another way"`, and recorded decision reasons in `PreviewTrace`.
6. **Session recovery & header identity (`1ed3e13`):** Updated `SessionPlayer.tsx`, `app/session/page.tsx`, and `processSessionAttempt` to redirect on `401`, display recoverable unavailable-session state without repeat POSTs on `404`/`SESSION_NOT_FOUND`/`SESSION_INACTIVE`, route Quest resume properly, and load header student identity on `/session`.
7. **Mission flow & production boundary fixes (`d298e3b`, `29650cb`):** Structured lessons into 3–5 min mission arc (curiosity question, goal, reduced-motion, non-mastery summary), replaced dry-ice sublimation transfer with water-freezing ice tray scenario, and restricted `demo-admin-login` (`admin@demo.gaps`) to non-production/Playwright loopback.
8. **Returning learner context (`aa104a8`):** Added `learner-context.ts` summarizing objective, prior questions, help requests, and stopping point scoped to `(studentId, objective)` without PII; preserves `verified_belief` / `practice_observation` / `model_hypothesis` provenance, supports `freshStart: true`, and preserves delivered activities on resume.
9. **Dynamic curriculum understanding layer (`9839ab0`):** Added `DynamicCurriculumEngine` (`decomposition.ts`, `item-generator.ts`, `reasoning-evaluator.ts`), Zod contracts, `MockProvider` support, and `/api/v1/curriculum/dynamic/{decompose,generate-item,evaluate}` APIs.
10. **Design system foundation V2, UI primitive library, and Prompt 0 + 1A fixes:** Rewrote `docs/DESIGN.md`, Tailwind v4 tokens in `globals.css`, and `layout.tsx` around the four-colour palette (Blue/Orange/Honey/Parrot Green — zero purple/pink), `Playfair_Display` + `Noto_Sans` (with `preload: false` Devanagari fallbacks), and tight `--radius-lg/md/sm/xs` corners; deleted all compatibility aliases (`--primary-ink`, `--teal`, `--teal-ink`, `--accent`, `--accent-ink`) and migrated every call site; enforced `font-display` exclusively on >=18px headings/titles/wordmark and `font-body tabular-nums` on numbers, fractions, keypad keys, and `SparksStar`; verified all 7 token contrast ratios >= 4.5:1; and verified responsive `<768px` / `>=768px` `Sheet` bounds with zero serious/critical `@axe-core/playwright` violations across mobile (390px) & desktop (1440px).

## Live-model demonstration status

On `2026-11-18` (prior to Groq provider & budget refactor `825005a`), an unbudgeted 6-scenario Groq run (`openai/gpt-oss-120b` via OpenAI endpoint) produced an accepted opening for photosynthesis (`explain → explore → independent_check`) before failing with `provider:error` / `invalid_output` (`4 of 12` checks passed, `0 of 6` completed; recorded in [docs/demos/open-topic-live-demo.md](demos/open-topic-live-demo.md)). That earlier run predates `GroqProvider` and `CallBudgetTracker` and has not yet been re-run live.

When Gyan supplies credentials and explicitly requests a budgeted check:

```sh
LLM_PROVIDER=groq pnpm demo:open-topic --topic="photosynthesis" --level=7 --profile=struggling --max-calls=2
# Zero-external wiring check only:
pnpm demo:open-topic --dry-run-mock
```

## Known runtime problems backlog

### Fixed & regression-tested (`R1–R22`)

- [x] **R1–R4** (evidence integrity: no misconceptions on correct answers, join `itemInstances` on replay, diagnostic keeps `concept_beliefs` clean, `ELIGIBLE_BELIEF_MODES` allowlist) — `packages/domain/src/evidence-integrity.test.ts`, `apps/web/server/evidence-integrity.test.ts`.
- [x] **R5–R9** (session continuity: exclude `lesson` from abandon, resume routing, `pg_advisory_xact_lock` on start, exact `lessonId` SQL lookup, `409 SESSION_ABANDONED`/`SESSION_COMPLETED` recovery) — `apps/web/server/session-continuity.test.ts`.
- [x] **R10–R11** (OpenAI blank env defaults, 400/422 error vs safety-refusal classification) — `packages/ai/src/providers.test.ts`.
- [x] **R12–R15, R17** (`AuthoredLessonPlanner` default & student guard on `LlmLessonPlanner`, `EngineError` HTTP mapping, 500 redaction, principal cohort/student guards, `requireCoreConsent` & Solve With Me flags) — `apps/web/server/access-consent-errors.test.ts`.
- [x] **R16, R18–R22** (`equiv.ts` unshaded unknown visual; `AnswerPad` keyboard target guard; `SessionPlayer` `pendingAttemptRef` + server idempotency lock across network/200-body loss; `unparseable`/`not_simplified` free format retries; Daily Quest home launch; transactional `counters` merge across answer/help/tutor) — `apps/web/server/practice-flow.test.ts`, `apps/web/e2e/practice-flow.spec.ts`.

### Remaining backlog (`R23–R41`)

- [ ] **R23 (traced, open).** Login lockout does not reset `failedLogins` when lock expires; parallel requests can bypass increment (`apps/web/server/auth/service.ts:94-135`).
- [ ] **R24 (traced, open).** Active auth sessions survive PIN reset/lock (`auth/session.ts` checks token expiry without `users.status`); staff login does not enforce TOTP (`auth/service.ts`).
- [ ] **R25 (reproduced, open).** `maths-frac-equiv` still points `defaultLessonId` to `"lesson-maths-frac-part-1"` (`packages/content/src/lessons/registry.ts:27`).
- [ ] **R26 (traced, open).** Re-seeding cleans `quests`/`bossBattles` only for Meera (`packages/db/src/seed.ts:94-108`), so other students starting quests/bosses can cause FK failures on `seed`.
- [ ] **R27 (traced, open).** `seedDatabase` and reset do not enforce `SEED_DEMO` or non-prod guard against target `DATABASE_URL`.
- [ ] **R28 (traced, open).** Unreduced improper fraction answers (e.g. `10/4`) can be marked `not_simplified` (`packages/content/src/templates/mixed.ts`, `packages/domain/src/verify.ts`).
- [ ] **R29 (traced, open).** Guided practice without a simulation cannot be completed interactively, yet `planner-validator.ts` permits it.
- [ ] **R30 (partially resolved).** Fixed in `1ed3e13` for the **practice player** (`SessionPlayer.tsx` + `/session` + `processSessionAttempt`: `401` redirects to `/login`, `404`/`SESSION_NOT_FOUND`/`SESSION_INACTIVE` shows recoverable return-to-learn state and blocks repeat submits). **Still open in `LessonPlayer.tsx`:** handles `409 SESSION_ABANDONED`/`SESSION_COMPLETED`, but does not yet redirect on `401` or enter unavailability recovery on `404`.
- [ ] **R31 (traced, open).** `/learn` silently hides lesson buttons with no retry banner when `/api/v1/curriculum/topics` fails (`apps/web/app/learn/page.tsx:132-135`).
- [ ] **R32 (traced, open).** Transient `pendingResult` verdict banner in `LessonPlayer.tsx` is client-only React state, lost on refresh before pressing Continue.
- [ ] **R33 (traced, open).** Check-then-insert races (today's quest creation on concurrent Home loads, first use of a fixed item ID, duplicate consent scope insert).
- [ ] **R34 (traced, open).** `verifyStudentReplay` (`packages/db/src/replay.ts:76-103`) still iterates all `CONCEPTS` and compares `independentN` without filtering `unparseable`/`not_simplified` edge cases cleanly or verifying science separately.
- [ ] **R35 (open).** `COOKIE_INSECURE=true` needed over plain HTTP production builds is undocumented in `.env.example`; `crypto.randomUUID` is unavailable in non-HTTPS browser contexts (affects Tutor / Lesson Ask).
- [ ] **R36 (open).** No CSRF Origin verification implemented on mutating API routes (`auth` / `api`).
- [ ] **R37 (open).** `OpenAiProvider`/`GroqProvider` `AbortSignal.timeout` stops applying once headers arrive; moderation errors fail open.
- [ ] **R38 (open).** `apps/web/server/tutor/context.ts` `extractForbiddenAnswerStrings` handles `rational`/`integer`/`choice`, leaving decimal/comparison answers unmasked; PII scrubbing does not scrub roster student names.
- [ ] **R39 (open).** `apps/web/app/dev/open-topic/OpenTopicPreviewClient.tsx` mounts with `initialLessonId` effect and can race/reload or hold stale URL state on Back navigation.
- [ ] **R40 (open).** `packages/db/src/client.ts:28-29` uses `connect_timeout: 2` and `idle_timeout: 20`, tight for hosted PostgreSQL.
- [ ] **R41 (environment, open).** Stale `apps/web/.next/dev` cache can trigger rapid HMR reload loops; deleting `.next/dev` clears it.

## Unfinished work & recommended next steps

1. **`Solve With Me` AI chat backend (`Prompt 6` deferred):** `/solve` guided mode (`app/solve/page.tsx`) is restyled and QA-verified; the AI chat flow (`solve.message`, `solve.confirm`, `solve.composer`, `solve.guided_picker`) needs backend endpoints (`/api/v1/solve/{id}/confirm`, `/messages`, `/follow-up`, server `canReveal`, and AI-allowed `GET /api/v1/me` flag) to be built under frozen server invariants.
2. **Budgeted live-model check & prompt tuning:** Once live Groq/OpenAI API quota is verified, run a 2-call budgeted check (`pnpm demo:open-topic`) and review prompt compliance & factual quality in `apps/web/server/open-topic/{engine,validation}.ts` and `docs/demos/open-topic-live-demo.md`.
3. **Architecture decision on parallel AI curriculum paths:** Consolidate or explicitly scope the relationship between `apps/web/server/open-topic/` (active UI/E2E preview path) and `apps/web/server/dynamic-curriculum/` (`9839ab0`, currently API/unit-tested only).
4. **Remaining security/reliability & production readiness:** Fix `R23–R41` (especially `R23–R25`, `R28–R33`, `R36`), gate Tutor/Solve With Me uniformly through AI consent, build educator content-review workflow/UI (`0` items reviewed currently), and add teacher/staff sign-in UI.

## Verification baseline (run on 2026-11-26 after UI Redesign & QA Audit)

Run against local PostgreSQL 16 (`gaps-postgres`) with `LLM_PROVIDER=disabled`, `AI_ZDR_CONFIRMED=false` (dev-server Playwright specs use mock overrides):

- `pnpm verify && pnpm content:check` — **passed (exit 0)**:
  - `pnpm typecheck`: 6/6 workspace projects passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm content:check`: 42 templates verified × 500 seeds each; 0 reviewed lessons, 4 awaiting educator review.
  - `pnpm db:migrate` & `pnpm db:seed`: passed cleanly.
  - `pnpm test`: **71 test files / 571 unit & integration tests passed**.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
  - `pnpm test:e2e`: **96/96 Playwright tests passed** across Desktop Chrome, Mobile Chrome (Pixel 7), and Dev Server (`student-journey.spec.ts`, `practice-flow.spec.ts`, `open-topic.spec.ts`, `dev-tools.spec.ts`, and `qa-audit.spec.ts` incl. `@axe-core/playwright` across all student screens/states, `>=44x44` targets, `320px` overflow, `200%` text zoom, `390x844` 42-template Check visibility, focus traps/restore, reduced motion, `4x` CPU throttling, and `toHaveScreenshot` visual regression).
- Contrast, performance & bundle verification: all token pairs `>= 4.5:1` (`4.56:1`–`14.22:1`); cold First-Load JS `136.3–184.7 KB` gzipped (`CLS=0.0000`, `65` CSS `@font-face` rules `font-display: swap`) across all student routes; Lighthouse Mobile scores **96** (`/lesson`, `/home`) and **95** (`/session`) performance with **100** accessibility.

## Setup, environment variables, and current local state

```sh
# Node 22.23.5 (.node-version), pnpm >= 10, PostgreSQL 16 on localhost:5432
pnpm install --frozen-lockfile
cp .env.example .env            # set SESSION_SECRET (>= 32 random bytes)
pnpm db:up                      # Docker/Colima Postgres 16
pnpm db:migrate && pnpm db:seed
pnpm --filter @gaps/web exec playwright install chromium
pnpm verify                     # full gate
pnpm dev                        # local server on :3000
```

- **Environment variables read in repo:**
  - Core/DB/Auth: `DATABASE_URL`, `SESSION_SECRET` (`>= 32` bytes required when Google sign-in is enabled), `APP_BASE_URL`, `LEARNER_AGE_POLICY` (`open` default | `adult_only`, unknown fails closed to `adult_only`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `COOKIE_INSECURE`, `NEXT_DIST_DIR`, `PLAYWRIGHT_TEST`.
  - AI/Providers: `LLM_PROVIDER` (`disabled`|`mock`|`openai`|`groq`), `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`, `LLM_MODEL_TUTOR`, `LLM_MODEL_PARSE`, `LLM_TIMEOUT_MS`, `LLM_DAILY_CALLS_PER_STUDENT`, `LLM_PRICE_IN_PER_MTOK_INR`, `LLM_PRICE_OUT_PER_MTOK_INR`, `AI_ZDR_CONFIRMED`.
  - Flags/Demo: `FEATURE_SOLVE_WITH_ME`, `CONTENT_SERVE_DRAFTS`, `SEED_DEMO`, `DEV_TOOLS_ENABLED`, `OPEN_TOPIC_STUDENT_ENTRY`, `INDIVIDUAL_LEARNER_AI`.
- **Database migrations:** `0000_robust_zzzax.sql`, `0001_learner_signup.sql` (`users.birth_year`, `users.birth_month`), `0002_young_vulture.sql` (`users.email_verified_at`, `user_identities`), `0003_wise_mimic.sql` (`student_state.learner_level`, `student_state.onboarded_at`, nullable `flags.cohort_id`, `topic_checks`), `0004_worlds_catalog_model.sql`, `0005_intel_runtime.sql`, `0006_author_packs.sql`.
- **Observed state on 2026-12-01:** PostgreSQL 16 container (`gaps-postgres`) running on port 5432 with `0000`–`0006_author_packs` applied; no persistent web servers left running on ports 3000/3100/3101; untracked `AAAI syllabus.pdf` kept out of commits.
