# Gaps runbook

Operational notes for running Gaps. Agents never push, merge or deploy; these steps are for the
founder or whoever deploys.

## Deploy

### Database extensions

- Migration `0019` runs `CREATE EXTENSION IF NOT EXISTS pg_trgm` (catalog search and the guardrail
  recommendations use trigram matching). The production Postgres role that runs `pnpm db:migrate`
  must be allowed to create the `pg_trgm` extension. If it is not, an admin runs
  `CREATE EXTENSION IF NOT EXISTS pg_trgm;` on the production database before migrating.

### Hostinger India deploy (pilot: one VM, 4 vCPU / 16 GB, India region; SPEC §13)

> **Superseded (Session 10):** the ₹0 pilot deploys as in [DEPLOY.md](DEPLOY.md): Hostinger
> Business Node.js, a managed database, `pnpm ops:migrate` (which syncs curated content; the demo
> seed refuses to run in production), the hPanel cron tick and Mac backups. The VM notes below
> remain for a later move to a VM.

1. **Env.** Copy `.env.example` to the server's `.env.local` and fill in every value. Required:
   `DATABASE_URL`, `SESSION_SECRET` (32+ bytes), `APP_BASE_URL`, Google OAuth values, staff TOTP
   key, `LLM_PROVIDER` (`disabled` until the provider's terms are signed), the provider's
   `PROVIDER_TERMS_*` (only with signed no-retention and no-training terms), `ISOQUANT_BASE_URL` and
   `ISOQUANT_API_KEY` when the provider is ISOQUANT, `AI_MONTHLY_BUDGET_INR`. Database limits:
   `DB_LOCK_TIMEOUT_MS` (5000), `DB_STATEMENT_TIMEOUT_MS` (30000) and `DB_POOL_ACQUIRE_TIMEOUT_MS`
   (5000); `SESSION_IDLE_TIMEOUT_MINUTES` (120). Never set `LLM_PROVIDER=mock`, `GOOGLE_OIDC_MOCK` or `PLAYWRIGHT_TEST` in production.
2. **Postgres 16** on the VM or a managed instance in an India region; `pg_trgm` as above.
3. **Build and migrate:** `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm db:migrate`. Seed
   content with `pnpm db:seed` on a fresh database only. Once, on a database with learners from
   before Session 6: `pnpm settle:pending` (dry run, counts only), then `pnpm settle:pending --apply`
   folds first-try misses left open in ended sessions into beliefs (the pending-try rule).
4. **Run** the web server (`apps/web` standalone `server.js`) under a process manager (systemd or
   pm2) behind Caddy (automatic TLS, security headers, rate limits).
5. **Worker.** Background jobs (planner, authoring, trust runs, regrades, account erasure) run in
   `apps/web/server/intel/worker.ts` (`runIntelWorkerOnce`, one batch per run). Each run also ends
   sessions idle for `SESSION_IDLE_TIMEOUT_MINUTES` (default 120), which counts their pending tries. Schedule it every
   minute (systemd timer or cron), `INTEL_WORKER_CONCURRENCY` 4. The I9 load test (below) showed the
   answer path unaffected with the worker in or out of the web process.
6. **Backups:** nightly encrypted `pg_dump` to object storage, 14-day retention; test a restore
   before the pilot and monthly after.
7. **Check:** `GET /api/v1/health` returns 200 with `db: "ok"`; /console/intel shows the provider
   terms and the budget.

## Intelligence layer operations

### Moving a cohort from shadow to on (§A17 checklist)

1. The cohort has run in `shadow` (Pilot Console → Classes → intel mode) long enough to collect
   plans.
2. Run `pnpm intel:gate --cohort <cohortId>` (learners without a class: `pnpm intel:gate
--individuals`). It prints PASS or FAIL for each §A17 line, computed from data:
   1. ≥ 300 shadow plans from ≥ 30 learners (before the pilot: ≥ 2,000 simulator sessions);
   2. validity ≥ 95% first pass, ≥ 99% after repair, fallback ≤ 1%;
   3. zero violations (latest `pnpm intel:eval` report and stored plans; property tests run in
      `pnpm verify:intel`);
   4. staff ratings of ≥ 30 sampled plans: ≥ 90% "a teacher would do this or better", none harmful.
      In /console/plans pick the cohort (or "Learners without a class"), press "Sample 30 plans",
      open each plan and fill in "Rate this plan" (a 1–4 score per rubric line, the overall yes/no,
      the harmful flag, an optional note). Ratings are audit rows `staff.plan.review`; a staff
      member's latest rating of a plan replaces their earlier one;
   5. simulator plan arm not worse than the rules arm (steps to demonstrated, frustration exits);
   6. planner cost per verified session ≤ ₹2 (§A18).
3. Only if every line passes: set the cohort's intel mode to `on` in the Pilot Console. The
   same view is `GET /api/v1/admin/intel/gate?cohortId=`.
4. During the pilot: review 20 plans a week; compare on and off cohorts as directional signals
   only.

### One-click rollback

- **One cohort:** Pilot Console → Classes → intel mode `off` (`PATCH
/api/v1/admin/cohorts/<id>/intel`). Learners without a class: `individual_intel_mode` `off`
  (`/api/v1/admin/intel/individual`). Every active session continues on the rules plan from its
  next step.
- **Everyone:** set `feature_flags.intel_kill_switch` to `{"enabled": true}` (stops planner and
  author calls and forces rules mode on the next step for every session), or
  `llm_kill_switch` to stop every model call. Rules mode needs no model and passes every V0.1
  acceptance scenario.

### Quarantining a topic or items

- **Items:** two learner disputes quarantine an item automatically. Staff quarantine or retire
  items or a whole pack from the Console's pack view (`POST /api/v1/admin/packs/<id>/review`,
  action `quarantine` or `retire`, optional `itemIds`). Quarantined items are never served.
- **A whole topic:** a topic that fails a re-gate is set `unavailable` automatically. To take one
  down by hand, set its course `status` to `unavailable` and write an audit-log entry saying why.

### Promoting packs

Pack view → review → action `promote` (staff only, audit-logged). Promotion makes the items T1
and queues a regrade that replays affected learners' E1 beliefs. Sparks are never taken back.
Check /console/intel "regrades pending" until it reaches 0.

### Investigating a bad plan

1. Find it: /console/intel → plans (`GET /api/v1/admin/plans`, filter by cohort, status, mode or fallback), then
   the plan detail (`/api/v1/admin/plans/<id>`): the snapshot it was made from, the plan, its
   validation (first-pass errors, repair, fallback reason), the rendered screens and the decision
   traces.
2. Record the education lead's rating as an audit entry (`staff.plan.review`, `{ planId, rating,
note }`).
3. If it is harmful: roll the cohort back to `off`, note the prompt version
   (`lesson_plans.prompt_version`), add the case to `fixtures/intel-golden/` as a must-not
   property, and fix the prompt or validator before going back to shadow.

### Rotating the ISOQUANT key

1. Create the new key in the ISOQUANT console; keep the old one live.
2. Replace `ISOQUANT_API_KEY` in the server's env and restart the web server and the worker.
3. Confirm one call succeeds: /console/intel shows recent `llm_calls` with outcome `ok` (never run
   `pnpm ai:ping` from an agent session).
4. Revoke the old key. Keys never go into Git, logs or tickets.

### Budget actions

- **50% of the month's budget** (/console/intel warns): look at cost by purpose. If the planner
  is above ₹2 per verified session, apply §A18 in order: one replan per session, then a smaller
  planner model, then planning once per two sessions.
- **80%:** tell the founder. Either raise the cap (Console, audit-logged; it cannot be lowered)
  or let it run out. At the cap every model call refuses and every session goes on in rules
  mode, the catalog stays open, and Solve With Me runs guided. Learners see nothing broken.
- **Provider credit used up (ISOQUANT 402):** /console/intel shows an alert. Every model call
  refuses, as at the cap, for 30 minutes (`LLM_CREDIT_PAUSE_MINUTES`); then one call tries again.
  Add credit on ISOQUANT's Billing page, then press "Credit added, resume now" on the alert
  (`POST /api/v1/admin/intel/credit`, audit row `staff.ai_credit.resume`) to resume at once. If
  the credit is still short, the next call's 402 pauses again.

### Load test

`pnpm intel:load --learners 50 --seconds 90 --worker in|out`: synthetic class learners in an `on`
class, a mock planner taking 6–12 s, and the trust run and regrades running back to back. It
prints answer→next-step p50 and p95 (target p95 ≤ 800 ms) and removes everything it made.
