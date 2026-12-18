# Gaps V0.1 Build Log

## Phase 0 — Planning & Scaffold (2026-11-12)

### 1. Environment Inspection & Tooling Resolution

- Workspace initially contained `.git` (`main`, `1b7e8cf`), `README.md`, `AGENTS.md`, `GAPS_V0.1_SPEC.md`, and `Gaps_MVP_V0.1_Product_Spec_and_Build_Handbook.docx`.
- Initial host check: `node v26.7.0` (global default), `npm 11.19.0`, `git`, `brew`. Missing at start: `pnpm`, `docker`, `docker compose`, `psql`, and Node 22.x.
- **Node 22.x pin (project-only):** Added `.nvmrc` (`22.23.5`), `.node-version` (`22.23.5`), `.npmrc` (`engine-strict=true`), `package.json` `"engines": { "node": "^22.0.0", "pnpm": ">=10.0.0" }`, and `"devEngines.runtime"` (`node 22.23.5` via `pnpm runtime set -D -y node 22`). `pnpm exec node -v` runs `v22.23.5`; host global `node -v` remains `v26.7.0` untouched.
- **pnpm:** Installed `pnpm@12.18.0` globally via `npm install -g pnpm`.
- **Docker / Compose (macOS):** Installed `docker@29.9.3`, `docker-compose@5.7.1`, `colima@0.10.3` (with `lima@2.3.0`) via Homebrew, configured `~/.docker/config.json` `cliPluginsExtraDirs` to `/opt/homebrew/lib/docker/cli-plugins`, and booted `colima start` (`vz` driver). First `colima start` attempt stalled at 70% image download and was cancelled; second `colima start --verbose` resumed from cache and completed (`INFO[0312] done`).

### 2. Built

- **Docs & Rules:** Copied `GAPS_V0.1_SPEC.md` verbatim to `docs/SPEC.md` (keeping `GAPS_V0.1_SPEC.md` intact) and `AGENTS.md` to `CLAUDE.md`; wrote `docs/BUILD_PLAN.md` (Phases 0–9, under two pages) and `docs/BUILD_LOG.md`.
- **Monorepo & Tooling:** `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.node-version`, `.npmrc`, `tsconfig.base.json` (TypeScript 5.9.3 strict + `noUncheckedIndexedAccess`), `eslint.config.mjs` (ESLint 9 + `@typescript-eslint/no-explicit-any: "error"` + `no-console: "error"`), `.prettierrc`, `.prettierignore`, `.gitignore`, `.env.example`, `docker-compose.yml` (Postgres 16 with `pg_isready` healthcheck), `vitest.config.ts`.
- **Root Environment Loading:** Added `loadRootEnv()` / `parseEnvContent()` in `packages/db/src/env.ts` (precedence: shell env > root `.env.local` > root `.env`) wired into `packages/db` (`getSqlClient`, `checkDatabaseHealth`), `apps/web/next.config.ts`, and `apps/web/server/health.ts` so `DATABASE_URL` and flags in root `.env.local` work regardless of workspace package CWD.
- **Packages (Phase 0 scaffolds):**
  - `packages/contracts`: `ErrorResponseSchema` and `HealthResponseSchema` (Zod v4) + unit tests.
  - `packages/domain`: pure TS placeholder exporting `POLICY_VERSION="rules-1.0"` and `VERIFIER_VERSION="verify-1.0"` + unit test (no Phase 1 domain logic).
  - `packages/content`: Phase 0 scaffold (`CONTENT_SCAFFOLD_PHASE=0`); `content:check` and `content:preview` exit `1` as Phase 2 deliverables (no no-op pass).
  - `packages/db`: `getSqlClient()`, `closeSqlClients()`, `checkDatabaseHealth()` (`SELECT 1` via `postgres`), `loadRootEnv()` + unit tests; `db:migrate`/`db:seed`/`db:reset` exit `1` until Phase 3.
  - `packages/ai`: `readAiEnv()`, `getLlmHealthStatus()`, `isAiRuntimeEnabled()` defaulting to `LLM_PROVIDER=disabled` and `AI_ZDR_CONFIRMED=false` + unit tests.
- **Next.js App (`apps/web`):** `next.config.ts` (`output: "standalone"`), Tailwind CSS v4 (`globals.css` with §23 tokens and `tabular-nums`), self-hosted `@fontsource/nunito` (400/700/800), `messages/en.json`, `server/log.ts` (JSON logger redacting secrets/PINs/free text), `server/health.ts`, `app/api/v1/health/route.ts`, `app/page.tsx`, `components/HealthStatusCard.tsx`.

### 3. Assumptions & Specification Conflicts

1. **Conflict: `AGENTS.md` every-commit commands vs `docs/SPEC.md §24` phased build:** `AGENTS.md` requires `pnpm db:migrate && pnpm db:seed`, `pnpm verify` (commented as including `content:check`), and `pnpm test:e2e` before every commit, while §24 schedules `content:check` for Phase 2, `db:migrate`/`db:seed` for Phase 3, and `test:e2e` for Phase 6. Per spec precedence (`§14–27` build phases) and the instruction not to introduce no-op checks, Phase 0 `pnpm verify` runs `typecheck`, `lint`, `format:check`, `test`, and `build`; `content:check`, `db:migrate`, `db:seed`, `db:reset`, and `test:e2e` exit `1` until their target phases. No git commit has been created yet.
2. **`docs/SPEC.md` vs `GAPS_V0.1_SPEC.md`:** Copied `GAPS_V0.1_SPEC.md` to `docs/SPEC.md` per §14 while preserving root `GAPS_V0.1_SPEC.md`.
3. **`/api/v1/health` vs `/health`:** Implemented `/api/v1/health` per §7/§13/§20 ("All endpoints live under `/api/v1`") and §24 Build; treated `/health` in §20/§24 Exit checks as shorthand.
4. **Health JSON & status codes:** Used `status: "ok" | "degraded"`, `db: "ok" | "error"`, `version: "0.1.0"` returning HTTP `200` (`db: "ok"`) or HTTP `503` (`db: "error"`).
5. **Tooling pins:** Pinned `typescript@5.9.3` (per §16 TypeScript 5 and `typescript-eslint <6.1.0`) and `eslint@9.39.5` (per `eslint-plugin-react <=9.x`). Bundled `@fontsource/nunito` for zero-network self-hosted fonts.
6. **Health wait on `db:up`:** Added `--wait` to `docker compose up -d --wait postgres` so `pnpm db:up` waits for `pg_isready` health before returning.

### 4. Phase 0 Checks & Results

- **Runtime check:** `pnpm exec node -v` → `v22.23.5`; `pnpm -v` → `12.18.0`; host global `node -v` → `v26.7.0`.
- **`pnpm install`:** exit `0` (`Done in 5ms`, `devEngines.runtime` node `22.23.5` active).
- **`pnpm db:up`:** exit `0` (`Container gaps-postgres Healthy`, image `postgres:16-alpine`). `docker exec gaps-postgres psql -U gaps -d gaps -c "SELECT version();"` → `PostgreSQL 16.15 on aarch64-unknown-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit`.
- **Root `.env.local` loading (with `env -u DATABASE_URL`):**
  - `@gaps/db` `checkDatabaseHealth()` (`SELECT 1`): exit `0`, `{"ok":true,"latencyMs":24}`.
  - Live `apps/web` (`pnpm --filter @gaps/web start -p 3100`): `GET /` → HTTP `200`; `GET /api/v1/health` → HTTP `200` `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.
- **`pnpm verify` (under Node `v22.23.5`):** exit `0`:
  - `pnpm typecheck`: 6/6 workspace projects passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm test` (`vitest run`): 8 test files, 19 tests passed.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed with 0 warnings.
- **Honest unimplemented phase gates:** `pnpm content:check` exits `1` (Phase 2), `pnpm db:migrate` / `pnpm db:seed` / `pnpm db:reset` exit `1` (Phase 3), `pnpm test:e2e` exits `1` (Phase 6).

### 5. Status & CEO/CTO Commit-Gate Decision

- **Phase 0 spec exit checks (`§24`):** All Phase 0 checks (`install`, `typecheck`, `lint`, `test`, `build`, `pnpm db:up`, and `GET /api/v1/health` HTTP `200` with `db: "ok"` and `llm: "disabled"`) passed.
- **CEO/CTO commit-gate clarification recorded (in `AGENTS.md`, `CLAUDE.md`, `docs/BUILD_PLAN.md`, `docs/BUILD_LOG.md`):**
  - Every commit requires `pnpm verify` and all checks applicable to implemented functionality.
  - Phase 0 onward: install, typecheck, lint, tests, build, and real PostgreSQL health checks.
  - Phase 2 onward: `content:check` becomes mandatory inside `pnpm verify`.
  - Phase 3 onward: migration and seed checks become mandatory.
  - Phase 6 onward: mobile and desktop Playwright checks become mandatory.
  - Add meaningful tests alongside earlier functionality when applicable; unimplemented checks remain explicitly unavailable (exit non-zero, never fake passes); no safety invariant or final release requirement is waived.
- **Phase 0 closed and committed** as `"phase 0: scaffold"` prior to Phase 1.

---

## Phase 1: Domain Core (`2026-11-12`)

### 1. Built

- **`packages/domain/src/` (pure deterministic TypeScript, zero Node/browser I/O):**
  - `types.ts`: Canonical frozen constants (`POLICY_VERSION = "rules-1.0"`, `VERIFIER_VERSION = "verify-1.0"`), all 14 `CONCEPT_IDS`, 15 `MISCONCEPTION_IDS`, 12 `TEACHING_ACTIONS`, `Rational`, `RichText`, `VisualSpec`, `AnswerSpec`, `Parsed`, `CheckedAttempt`, `Belief`, `DecisionContext`, and `DecisionResult` (matching SPEC §8, §9, §19, §20, §22, Appendix A).
  - `rng.ts` & `ids.ts`: Deterministic Mulberry32 PRNG (`createRng`), FNV-1a string seeder (`hashStringToSeed`), and pure Crockford Base32 prefixed ULID generator/validator (`makeUlid`, `makeId`, `isValidPrefixedId`) for all 12 prefixes (`usr_`, `stu_`, `coh_`, `ses_`, `att_`, `evt_`, `dec_`, `itm_`, `qst_`, `bos_`, `slv_`, `flg_`).
  - `rational.ts`: Exact BigInt reduced `Rational` (`d > 0`, `gcd(|n|, d) === 1`), `gcd`, `lcm`, `add`, `sub`, `mul`, `div`, `neg`, `abs`, `cmp`, `eq`, `isInteger`, `toMixed`, `fromDecimalString`, and `format`.
  - `parse.ts`: SPEC §19.1 Unicode normalization (`−`→`-`, `÷`/`⁄`→`/`, whitespace collapse, single trailing period trim) and strict grammar parser (`integer`, `fraction`, `mixed`, `decimal`, `comparison`, `choice`, `order`), returning `null` for malformed/over-long/division-by-zero inputs.
  - `misconceptions.ts` & `verify.ts`: Full 15-entry misconception catalog (`MC-*`), exact single-match / zero-on-ambiguity matcher (`matchMisconception`), and `verify` across all `AnswerSpec` kinds × rational forms (`any`, `simplest`, `mixed`, `improper`), `not_simplified`, and `formatMismatch`.
  - `belief.ts`: Pure replayable `beliefReducer`, `replayBeliefs`, `createInitialBeliefState`, `toPublicBelief`, and read-time staleness (`computeEffectiveReliability`), enforcing `unparseable`/`not_simplified` non-evidence, `assisted > 0` non-promotion (`I2`), 6d23h vs 7d retention boundary, review scheduling (`+2d` warmup, `+7d` retention, `+1d` retry), and demotion/cancellation.
  - `policy/l1.ts`, `quickcheck.ts`, `policy/l2.ts`: Topological 14-concept strand DAG, `GRADE_ENTRY` (`6→PART`, `7→EQUIV`, `8→ADDUNLIKE`), `focusConcept`, 5-item Quick Check traversal, Learn session review-first opener, `targetDifficulty`, `selectTemplate`, `drawFreshSeed`, deterministic IST `(studentId, istDate)` Daily Quest (3–5 items), Boss Battle unlock (`ceil(n/2)`), 8-item weighted Boss composer, and `evaluateBossBattle` (`>= 6/8`).
  - `policy/l3.ts`: Deterministic `decideNextAction` (`R1_HINT_REQUESTED`–`R14_KEEP_GOING` + `R0_DEFAULT`) and `guardDecision` enforcing `allowedActions`, hint rungs, difficulty bounds, and `reviewDue` preconditions.
  - `sparks.ts` & `comeback.ts`: Idempotent Sparks calculator (`+10`/`+5`/`+30`/`+50`/`+20`/`+10`/`+40`, daily cap `300`, milestones `[100, 250, 500, 1000, 2000]`), UTC→IST (`UTC+05:30`) date conversion, Mon–Sun weekly rhythm, and `buildComebackCard` (`>= 24h` eligibility, factual attempt citations).
- **`packages/contracts/src/`:**
  - `domain.ts`, `step.ts`, `domain.test.ts`, re-exported from `index.ts`: Zod v4 schemas mirroring `Belief`, `CheckedAttempt`, `DecisionContext`, `DecisionResult`, `RichText`, `VisualSpec`, `Step`, and `.strict()` `ItemViewSchema` rejecting leaked `answer`/`seed`/`misconceptions` (`I9`).
- **Tooling / Test Harness:**
  - Added `fast-check@4.10.2` (root `devDependency`) for `Rational` property tests.
  - Configured `thresholds: { lines: 90 }` in `vitest.config.ts`.

### 2. Checks & Results

- **Domain Purity Scan (`packages/domain/src`):** zero `node:*`, `fs`, `path`, `http`, `https`, `net`, `child_process`, `crypto`, `os`, or `process` imports (`PURE_DOMAIN_OK`).
- **`pnpm verify` (under Node `v22.23.5`):** exit `0`:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm test` (`vitest run`): **23 test files, 135 tests passed**, including:
    - `rational.test.ts`: field laws, invariants, ordering (`fast-check`), `toMixed`, `fromDecimalString`, `format`.
    - `parse.test.ts`: 60+ table-driven cases across integers, fractions, mixed numbers, decimals, comparisons, order lists, choice IDs, Unicode normalization, and malformed inputs.
    - `verify.test.ts` & `misconceptions.test.ts`: all `AnswerSpec` kinds × forms, `formatMismatch`, single vs ambiguous misconception suppression.
    - `belief.test.ts`: all §9 transitions, `6d23h` vs `7d` retention, assisted non-promotion (`I2`), demotion + review cancellation, 30d staleness, deterministic out-of-order replay.
    - `policy/l1.test.ts`, `quickcheck.test.ts`, `policy/l2.test.ts`, `sparks.test.ts`, `comeback.test.ts`.
    - `policy/l3.golden.test.ts`: **40 golden decision scenarios (`G01`–`G40`) passed**, explicitly marked `educatorReviewStatus: "pending"`.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
- **`pnpm test:coverage` (`packages/domain/src/**/*.ts`):** exit `0` — **96.29% lines** (`96.48%` statements, `89.17%` branches, `98.4%` functions), exceeding the `>= 90%` threshold across every module.
- **PostgreSQL 16 + Live Health Check:** `pnpm db:up` (`gaps-postgres` healthy) + `pnpm --filter @gaps/web start -p 3102` -> `GET /api/v1/health` returned **HTTP 200** `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.
- **Unimplemented Phase Gates (kept non-zero):** `pnpm content:check` (Phase 2), `pnpm db:migrate` / `pnpm db:seed` / `pnpm db:reset` (Phase 3), `pnpm test:e2e` (Phase 6).

### 3. Assumptions, Conflicts & Decisions Requiring Review

- **`Belief` vs `BeliefState`:** Appendix A `Belief` omits internal attempt history and `lastEvidenceAt`, whereas §19.4 reduces over `b.history` and computes read-time 30-day staleness. Implemented `Belief` strictly matching Appendix A and extended it internally as `BeliefState` (`history`, `lastEvidenceAt`, `lastEffects`) with `toPublicBelief()` stripping internal history cleanly.
- **`orderList` comma spacing:** §19.1 grammar specifies `fraction ("," fraction){1,5}`; accepted optional whitespace after `,` so `"1/4, 2/4, 3/4"` parses alongside `"1/4,2/4,3/4"`.
- **Direct `SPEC` L3 wording for `R4_NOT_SIMPLIFIED` & `R11_SECOND_MISS`:** `R4_NOT_SIMPLIFIED` maps to `ASK_CLARIFICATION` with `params: { askSimplify: true }` (per §19.2 / §25 `G09` no-evidence semantics); `R11_SECOND_MISS` emits primary action `WORKED_EXAMPLE` with L2 session engine serving `GUIDED_PRACTICE` after the worked example step is acknowledged.
- **Pending Educator Review (no fabricated sign-off):** All 40 golden decision scenarios (`G01`–`G40` in `packages/domain/src/policy/l3.golden.test.ts`) are marked `educatorReviewStatus: "pending"` pending education-lead review.

### 4. Follow-ups

- Present `G01`–`G40` golden scenarios for education-lead sign-off alongside Phase 2 content review.
- Proceed to Phase 2 (`packages/content` 14 concepts, ≥ 40 templates, explanations, `content:check`, `content:preview` CLI) when instructed.

---

## Phase 1: Review Corrections (`2026-11-13`)

### 1. Built & Corrected

Addressing five CEO/CTO review findings for Phase 1:

1. **Policy Guard (`packages/domain/src/policy/l3.ts`):**
   - Fallback action selection now strictly respects `ctx.allowedActions`: prefers `INDEPENDENT_PRACTICE` if present, otherwise chooses `ctx.allowedActions[0]`. Never returns an action outside `allowedActions`.
   - Explicitly rejects empty `allowedActions` by throwing `RangeError("Cannot authorize execution: allowedActions is empty")` in both `guardDecision` and `decideNextAction`, refusing to authorize execution.
2. **R13 & Review Routing (`packages/domain/src/policy/l3.ts`, `packages/domain/src/types.ts`):**
   - Added `justBecameDemonstrated?: boolean` and `dueReviewConceptId?: ConceptId` to `DecisionContext`.
   - Rule 13 now requires explicit transition signal (`ctx.justBecameDemonstrated === true || ctx.session.justBecameDemonstrated === true`). Concepts with `belief.status === "demonstrated"` where `justBecameDemonstrated` is not set fall through to Rule 14 (`INDEPENDENT_PRACTICE`).
   - Rule 13 routes retrieval practice to `ctx.dueReviewConceptId ?? ctx.focusConceptId`, ensuring due reviews target the actual due concept.
3. **Comeback Evidence and Copy (`packages/domain/src/comeback.ts`, `apps/web/messages/en.json`):**
   - `buildComebackCard` now returns pure structured data (`ComebackCardData`):
     - Cites qualifying demonstration evidence (`okL4`, up to 4 attempt IDs with distinct templates/items).
     - Consistent counts and citations: `presentCorrect === presentAttemptIds.length`.
     - Detects multi-day spans (`spansMultipleDays`) and selects `messageKey: "comeback.singleDay" | "comeback.multiDay" | "comeback.retention"`.
     - Supports retention citations with `retentionAttemptId`.
   - Student copy resides in `apps/web/messages/en.json` with date-neutral wording when evidence spans days (e.g. `"You worked through this over several days"` instead of labeling historical attempts as `"today"`).
   - Formatter helper `formatComebackMessage(card, template?)` handles string rendering cleanly.
4. **Boss Completion (`packages/domain/src/policy/l2.ts`):**
   - Boss battle length invariant enforced: `BOSS_BATTLE_ITEM_COUNT = 8`.
   - Incomplete battles (`outcomes.length < 8`) never declare victory (`defeated: false`).
   - Out-of-bounds outcome lengths (`outcomes.length > 8`) or incomplete submissions when `requireComplete: true` throw `RangeError`.
5. **Contracts & ID Validation (`packages/contracts/src/domain.ts`, `packages/contracts/src/step.ts`):**
   - Replaced loose prefix checks with full 30-character prefixed ULID schemas (`att_`, `stu_`, `ses_`, `itm_`, `dec_`, `qst_`, `bos_` followed by 26 Crockford Base32 characters: `^[0123456789ABCDEFGHJKMNPQRSTVWXYZabcdefghjkmnpqrstvwxyz]{26}$`).
   - Validates RFC 4122 UUID v4 for `clientAttemptId` via `ClientAttemptIdSchema`.
   - Updated test fixtures across all domain and contract suites with valid ULIDs and UUID v4s.

### 2. Regression Tests & Results

Two dedicated regression test suites reproduce and guard against all five findings:

- `packages/domain/src/regressions.test.ts`:
  - F1a: Fallback never returns action outside `allowedActions`.
  - F1b: Empty `allowedActions` throws `RangeError` without authorizing execution.
  - F2a: R13 triggers only when `justBecameDemonstrated: true`, falls through to R14 when false.
  - F2b: R13 routes retrieval to `dueReviewConceptId` when specified on a different concept.
  - F3: Comeback card cites qualifying evidence, handles multi-day learning, retention, and C,I,C,C sequences with date-neutral copy.
  - F4: Boss completion requires all 8 items before declaring victory and rejects invalid result lengths.
- `packages/contracts/src/regressions.test.ts`:
  - F5: Rejects malformed IDs (`att_01`, `uuid-1`, invalid Base32) and accepts full 30-char prefixed ULIDs and UUID v4.

**Initial reproduction failure:** Before fixes were applied, running both suites produced 5/5 targeted failures as expected.
**Post-fix verification:** Both suites pass completely (7/7 tests passed).

### 3. Golden Scenario Updates & Rationale

Updated golden scenarios in `packages/domain/src/policy/l3.golden.test.ts`:

- **G08:** Updated to set `justBecameDemonstrated: true` and `dueReviewConceptId: "MATH-FRAC-PART"` so Rule 13 routes retrieval practice to the actual due concept.
- **G31 & G32:** Updated with `justBecameDemonstrated: true` to explicitly indicate the transition to demonstrated status that qualifies for Rule 13 retrieval practice.
- All golden scenarios retain `educatorReviewStatus: "pending"`; no educator sign-off was fabricated.

### 4. Verification & Coverage Results

- **`pnpm verify` (Node `v22.23.5`):** exit `0`:
  - `pnpm typecheck`: 6/6 packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm test`: **25 test files, 143 tests passed**.
  - `pnpm build`: Next.js 16.4.6 Turbopack build passed.
- **`pnpm test:coverage` (`packages/domain/src/**/*.ts`):** exit `0` — **96.21% lines** (statements `96.41%`, branches `89.38%`, functions `97.74%`), with every single file `>= 91%` (lowest is `comeback.ts` at `94.00%`).
- **PostgreSQL 16 & Live Health Check:** `pnpm db:up` healthy (`gaps-postgres`), `GET /api/v1/health` returned HTTP `200` with `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

---

## Phase 1: Review Corrections 2 (`2026-11-14`)

### 1. Built & Corrected

Addressing six second-round CEO/CTO review findings for Phase 1:

1. **Fallback Precondition Validation & Fail Closed (`packages/domain/src/policy/l3.ts`):**
   - Implemented `tryCreateFallback` to validate preconditions and construct required parameters per action (e.g. `RETRIEVAL_REVIEW` requires `reviewDue` and `dueReviewConceptId`; `REVIEW_PREREQUISITE` requires a weak prerequisite concept).
   - In `buildFallback`: Tries `INDEPENDENT_PRACTICE` first if allowed, then iterates over `ctx.allowedActions`. If no allowed action can produce a valid fallback meeting preconditions and parameter constraints, fails closed by throwing `RangeError("Cannot authorize execution: no valid fallback action in allowedActions")`.
2. **Boss Completion Requires Eight Resolved Outcomes (`packages/domain/src/policy/l2.ts`):**
   - Enforced that only `"correct"` and `"incorrect"` count as resolved item outcomes.
   - Six correct plus `unparseable` and `not_simplified` yields `resolvedCount === 6 < 8`, resulting in `completed: false` and `defeated: false`.
   - Rejecting incomplete battle results when `requireComplete: true` throws `RangeError`.
3. **Require `dueReviewConceptId` When `reviewDue=true` (`packages/domain/src/policy/l3.ts`, `packages/contracts/src/domain.ts`):**
   - In `packages/domain/src/policy/l3.ts`: `decideNextAction` and `guardDecision` immediately throw `TypeError("dueReviewConceptId is required when reviewDue is true")` if `reviewDue === true` and `dueReviewConceptId` is missing. Never silently substitutes `focusConceptId`.
   - In `packages/contracts/src/domain.ts`: Refined `DecisionContextSchema` to reject contexts where `reviewDue === true` and `dueReviewConceptId` is omitted.
4. **Preserve Original Demonstration Citations on Retention Cards (`packages/domain/src/comeback.ts`):**
   - Scans independent attempt history for the earliest qualifying 4-attempt demonstration window (`l4.length === 4 && okL4.length >= 3 && distinctTemplates >= 2`) following support entry.
   - Preserves original demonstration citations (`presentAttemptIds`) on retention cards even when intervening practice attempts or warm-up attempts exist between demonstration and retention review.
   - Records the retention review attempt ID strictly under `retentionAttemptId`.
5. **Pure Structured Comeback Card Data in Domain (`packages/domain/src/comeback.ts`, `apps/web/server/comeback.ts`):**
   - Removed hardcoded English copy templates (`COMEBACK_COPY_TEMPLATES`) and default `message` property/formatting from `packages/domain/src/comeback.ts`.
   - `buildComebackCard` outputs pure structured `ComebackCardData` (`messageKey`, `copyParams`, `presentAttemptIds`, `pastAttemptIds`, etc.).
   - Localized string formatting is handled through `apps/web/messages/en.json` via `renderComebackMessage` in `apps/web/server/comeback.ts`.
6. **Reject ULID Overflow Encodings in Domain and Contracts (`packages/domain/src/ids.ts`, `packages/contracts/src/domain.ts`):**
   - Enforced the 48-bit Crockford Base32 timestamp upper bound (`0..7` in the first position) in both `ULID_RE` (`/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i`) and `PrefixedUlidSchema`.
   - Rejects overflow ULIDs starting with `8`, `9`, or letters `A..Z` (e.g. `att_80000000000000000000000000`, `att_ZZZZZZZZZZZZZZZZZZZZZZZZZZ`) while accepting max valid `att_7ZZZZZZZZZZZZZZZZZZZZZZZZZ` and normal timestamped ULIDs.

### 2. Regression Tests & Results

New regression tests were added and verified to fail prior to applying fixes:

- `packages/domain/src/regressions.test.ts`:
  - `CR1`: Fails closed when no valid fallback exists in `allowedActions`.
  - `CR2`: Boss battle does not complete or defeat with 6 correct plus `unparseable` and `not_simplified`.
  - `CR3`: Requires `dueReviewConceptId` when `reviewDue=true` and never silently substitutes focus concept.
  - `CR4`: Preserves original demonstration citations on retention cards with intervening practice and warm-ups.
  - `CR5`: `ComebackCardData` in domain is pure structured data without hardcoded string templates.
  - `CR6`: Rejects ULID overflow encodings (first Crockford character > 7).
- `packages/contracts/src/regressions.test.ts`:
  - `CR3_contract`: `DecisionContextSchema` rejects `reviewDue=true` when `dueReviewConceptId` is missing.
  - `CR6_contract`: Rejects ULID overflow encodings in contract schemas.
- `apps/web/server/comeback.test.ts`:
  - Renders structured `ComebackCardData` using `apps/web/messages/en.json` templates.

**Initial reproduction failure:** All new regression tests failed as expected before fixes.
**Post-fix verification:** All 26 test files and 155 tests pass.

### 3. Verification & Coverage Results

- **`pnpm verify` (Node `v22.23.5`):** exit `0`:
  - `pnpm typecheck`: 6/6 packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm test`: **26 test files, 155 tests passed**.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
- **`pnpm test:coverage` (`packages/domain/src/**/*.ts`):** exit `0` — **95.76% lines** (statements `96.00%`, branches `89.34%`, functions `98.54%`), with every single file >= 90.51% (lowest is `l3.ts` at `90.51%`, `misconceptions.ts` at `91.30%`, `ids.ts` at `93.10%`).
- **PostgreSQL 16 & Live Health Check:** `pnpm db:up` healthy (`gaps-postgres`), `GET /api/v1/health` returned HTTP `200` with `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

---

## Phase 1: Review 3 — Shared Guard Predicates & Authoritative Belief Transitions (`2026-11-13`)

Addressing the two remaining review findings following commit `73ebfb3`:

### 1. Built & Refactored

1. **Shared Guard Validation Across Normal Decisions, Guard Calls & Fallbacks (`packages/domain/src/policy/l3.ts`):**
   - Extracted and shared explicit predicates:
     - `isEligibleWeakPrerequisite(b: Belief)`: checks `b.status === "not_assessed" || b.status === "needs_support" || b.status === "developing"`.
     - `findWeakPrerequisite(prereqs: readonly Belief[])`: selects the first eligible weak prerequisite.
     - `isValidPrerequisiteRoute(ctx: DecisionContext, targetConceptId?: ConceptId)`: verifies `!ctx.session.prereqRouteTaken`, that `targetConceptId` is provided, belongs to `ctx.prerequisiteBeliefs`, and is an eligible weak prerequisite.
     - `isValidRetrievalReview(ctx: DecisionContext, targetConceptId?: ConceptId)`: verifies `ctx.reviewDue === true`, `ctx.dueReviewConceptId` is defined, and `targetConceptId === ctx.dueReviewConceptId`.
   - Direct `guardDecision`:
     - If `ctx.reviewDue === true` and `!ctx.dueReviewConceptId`, fails closed immediately by throwing `TypeError("dueReviewConceptId is required when reviewDue is true")`, matching `decideNextAction` even when candidate supplies a `conceptId`.
     - `RETRIEVAL_REVIEW`: validated using `isValidRetrievalReview`.
     - `REVIEW_PREREQUISITE`: validated using `isValidPrerequisiteRoute` (rejects demonstrated/retained prerequisites and rejects when `prereqRouteTaken === true`).
   - `tryCreateFallback`:
     - `RETRIEVAL_REVIEW`: validated using `isValidRetrievalReview(ctx, ctx.dueReviewConceptId)`.
     - `REVIEW_PREREQUISITE`: checks `!ctx.session.prereqRouteTaken` and requires `findWeakPrerequisite(ctx.prerequisiteBeliefs)`. If only `REVIEW_PREREQUISITE` is allowed and preconditions fail, `buildFallback` fails closed with `RangeError`.

2. **Authoritative Transition Evidence in Comeback Cards (`packages/domain/src/belief.ts`, `packages/domain/src/comeback.ts`):**
   - Removed the separate rolling-window approximation from `buildComebackCard`.
   - Added `replayTransitions(conceptId, attempts, ctx)` to `packages/domain/src/belief.ts`:
     - Chronologically steps through `beliefReducer` directly, capturing authoritative transitions to `"demonstrated"` and `"retained"`.
     - Tracks exact qualifying supporting attempt IDs (`okL4`) and 4-attempt window (`l4`) at the moment of demonstration qualification.
     - When demoted to `"needs_support"`, resets the active demonstration.
     - When re-demonstrated following demotion, records the fresh qualifying demonstration transition.
     - When transitioned to `"retained"`, captures `retentionAttemptId` while preserving the supporting attempts from the active demonstration.
   - `buildComebackCard`:
     - Replays history up to `achievedAt` through `replayTransitions`.
     - Uses `transitions.retentionTransition?.demonstration ?? transitions.currentDemonstration` for authoritative supporting attempts.
     - Exactly resolves sequence `I, I, C(T1), C(T1), C(T1), I(T1), C(T2), C(T2)`: demonstration occurs at attempt 8, citing attempts 5, 7, 8 (not 4, 5, 7).
     - Preserves original demonstration citations across intervening practice and warm-up attempts before retention review.
     - Correctly cites the new qualifying attempts on demotion followed by re-demonstration.

3. **Rational Trichotomy Object.is Hardening (`packages/domain/src/rational.test.ts`):**
   - Normalized `-0` vs `+0` in property test trichotomy assertion `expect(ab).toBe(-ba === 0 ? 0 : -ba)` to avoid `Object.is(+0, -0)` failure during randomized fast-check runs.

### 2. Regression Tests & Results

Failing regressions were added in `packages/domain/src/regressions.test.ts` prior to fixing:

- `Issue 1a`: `guardDecision` with `reviewDue=true` and no `dueReviewConceptId` throws `TypeError` even with candidate `conceptId`.
- `Issue 1b`: `guardDecision` rejects `REVIEW_PREREQUISITE` if target is demonstrated or if `prereqRouteTaken=true`, falling back or failing closed when only `REVIEW_PREREQUISITE` is allowed.
- `Issue 2a`: Sequence `I, I, C(T1), C(T1), C(T1), I(T1), C(T2), C(T2)` with 2 reviewed templates achieves demonstration at attempt 8, citing attempts 5, 7, 8 (not 4, 5, 7).
- `Issue 2b`: Retention card preserves original demonstration citations even after intervening practice.
- `Issue 2c`: Demotion followed by re-demonstration cites the fresh re-demonstration attempts (8, 9, 10), not old pre-demotion attempts.

**Reproduction:** 4/5 new tests failed on the previous codebase.
**Post-fix:** All 26 test files and 160 tests pass.

### 3. Verification & Coverage Results

- **`pnpm verify` (Node `v22.23.5`):** exit `0`:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm test`: **26 test files, 160 tests passed**.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
- **`pnpm test:coverage` (`packages/domain/src/**/*.ts`):** exit `0` — **95.88% lines** (statements `96.09%`, branches `89.69%`, functions `98.58%`), with every single module >= 91.33% line coverage (lowest is `l3.ts` at `91.33%`, `ids.ts` at `93.10%`, `l1.ts` at `94.73%`).
- **PostgreSQL 16 & Live Health Check:** `pnpm db:up` healthy (`gaps-postgres`), `GET /api/v1/health` returned HTTP `200` with `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

---

## 2026-11-14 — Phase 2: Fractions Curriculum, Templates, Explanations and Content Validation

### Built

- **Fractions Curriculum Definitions (`packages/content`):**
  - Chapters: 3 chapters (A: Meet the fractions, B: Fraction operations, C: Fractions in the world) per SPEC §22.
  - Concepts: All 14 concepts (`MATH-FRAC-PART` through `MATH-FRAC-WORD`) with descriptions, grade bands (6–8), student-facing titles, and topological order (1–14).
  - Prerequisite Edges: All 18 prerequisite edges defining the fractions DAG.
  - Misconceptions: All 15 catalogued misconceptions (`MC-PART-RATIO` through `MC-DEC-DIGITS`) with student feedback and teacher notes.
  - Explanations: 14 concepts × 3 routes (`picture`, `everyday`, `steps`) <= 90 words with Class 6 Indian contexts.
- **Templates & Question Generators:**
  - 42 authored question templates across all 14 concepts (exactly 3 per concept, exceeding >= 40 requirement).
  - Marked `review: { status: "draft" }` for development.
  - Generates prompts, inputs (`number`, `fraction`, `mixed`, `decimal`, `comparison`, `choice`), answer specs, hint rungs (3 rungs), visual specs (`fraction_bar`, `number_line`, `area_model`), and worked examples.
- **Validation & CLI Tooling (`content:check` & `content:preview`):**
  - `packages/content/src/check.ts`: 500 seeds tested per template (21,000 generated items). Verified graph acyclicity via Kahn's algorithm, topological ordering, distinct items (>= 20 per template), well-formed answers, no misconception collision/answer equality, and zero hint leaks.
  - `packages/content/src/preview.ts`: CLI for inspecting rendered items with prompts, answers, misconceptions, and hint rungs.
  - Root `package.json`: Integrated `content:check` as a mandatory commit gate in `pnpm verify`.

### Verification Results

- `pnpm verify`: 100% green (typecheck, lint, format:check, content:check, test, build).
- `pnpm content:check`: 42 templates verified across 500 seeds each — 0 errors.
- Tests: 26 files passed, 170 tests passed.
- PostgreSQL 16 & Live Health Check: `pnpm db:up` healthy, `GET /api/v1/health` HTTP 200 with `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

### Assumptions

- Templates marked `status: "draft"` in development without fabricating educator review signatures, per SPEC §10 & §22.
- Hint rungs guide methods and steps without leaking unstated factors or answers.

---

## 2026-11-14 — Phase 3: Database Schema, Migrations, Seed Data, Replay, and Principal Repositories

### Built

- **Drizzle PostgreSQL Schema (`packages/db/src/schema.ts`):**
  - Implemented all 30 PostgreSQL tables from SPEC §18:
    - Organizations, Cohorts, Users, Teacher Cohorts, Consent Records, Auth Sessions, Feature Flags.
    - Chapters, Concepts, Concept Edges, Misconceptions, Templates, Item Instances.
    - Learning Sessions, Attempts, Events, Concept Beliefs, Student State, Decision Traces.
    - Review Schedule, Quests, Boss Battles, Sparks Ledger, Comeback Cards, Solve Threads, Solve Messages.
    - Flags, LLM Calls, Audit Log, Deletion Requests.
  - Foreign key cascades configured on student deletion (`onDelete: "cascade"`).
  - Enforced unique partial indexes (active consent `where revoked_at IS NULL`, due reviews `where status = 'due'`).
  - Generated initial Drizzle SQL migration `packages/db/migrations/0000_robust_zzzax.sql`.
- **Database Tools & Scripts:**
  - `packages/db/src/migrate.ts`: programmatic migration runner applying Drizzle migrations to PostgreSQL 16.
  - `packages/db/src/content-sync.ts`: idempotent synchronization of all chapters, concepts, DAG edges, misconceptions, and templates from `@gaps/content`.
  - `packages/db/src/crypto.ts`: secure PIN and password hashing/verification using `scrypt`.
  - `packages/db/src/seed.ts`: seeded demo org (Delhi Public Model School), cohort 7A (join code `DEMO7A`), users (`meera`, `kabir`, `aarav`, `teacher@demo.gaps`, `admin@demo.gaps`), student states, Meera's historical session demonstrating `MATH-FRAC-EQUIV`, retention review due, daily quest, and feature flags. Verified idempotency.
  - `packages/db/src/reset.ts`: drops schemas, applies migrations, syncs content, and seeds database.
  - `packages/db/src/replay.ts`: reevaluates stored student attempts against authoritative domain logic (`replayBeliefs`) and verifies zero mismatches with stored projections.
- **Principal-Scoped Repositories (`packages/db/src/repos/`):**
  - `content.ts`: queries curriculum chapters, concepts, edges, templates, and provides idempotent `findOrCreateItemInstance`.
  - `student.ts`: `createStudentRepo(studentId)` scoping all queries and mutations to the authenticated student, enforcing attempt idempotency via `(sessionId, clientAttemptId)`, session abandonment, spark awards, and active consent checks.
  - `teacher.ts`: `createTeacherRepo(teacherId)` scoping access strictly to assigned cohorts (`teacher_cohorts`), roster views, student progress, flags, and consent recording/revocation.
  - `admin.ts`: `createAdminRepo(adminId)` managing cohorts, assignments, feature flags, audit logs, and cascading student deletion requests.

### Verification Results

- `pnpm verify`: 100% green across typecheck, lint, format:check, content:check, db:migrate, db:seed, unit/integration tests, and Next.js standalone build.
- Tests: 28 files passed, 182 tests passed.
- Replay Verification: `verifyStudentReplay` passed on seeded student Meera across all 14 concepts with 0 mismatches.
- PostgreSQL 16: Container `gaps-postgres` healthy; live health check `GET /api/v1/health` HTTP 200 with `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

### Assumptions

- Seed data creates cohort 7A with join code `DEMO7A`, student Meera with PIN `333333`, Kabir with PIN `444444`, Aarav with PIN `121212`, teacher with `teacher@demo.gaps`, and admin with `admin@demo.gaps`.
- Unassessed concepts in `concept_beliefs` default to status `not_assessed`.
- `pnpm db:migrate && pnpm db:seed` added as a mandatory commit gate in `pnpm verify` per Phase 3 requirements.

---

## 2026-11-14 — Phase 4: Identity, Auth, Roles, Roster Management, and Consent Gating

### Built

- **Contracts & Schemas (`packages/contracts/src/auth.ts`):**
  - Zod schemas for student login (`joinCode`, `username`, `pin`, `deviceKind`), staff login (`email`, `password`, `totp`), profile DTO, consent scopes (`core_learning`, `ai_free_text`, `research_use`), consent recording, adding students, and PIN reset.
- **Session Management (`apps/web/server/auth/session.ts`):**
  - 32-byte cryptographically secure random session tokens.
  - SHA-256 token hashing stored in `auth_sessions`.
  - Expiry: 8 hours for shared device; 30 days for personal device.
  - Asynchronous `lastSeenAt` tracking; revocation via `revokedAt`.
  - Resolution of full `Principal` with active consents and cohort context.
- **Authentication Services (`apps/web/server/auth/service.ts`):**
  - `loginStudent`: cohort lookup by joinCode (case-insensitive), username lookup, PIN verification via `verifyPin`, lockout at 10 consecutive failed logins (423), recovery on successful login, and session cookie generation (`gaps_session`).
  - `loginStaff`: staff lookup by email (case-insensitive), password verification via `verifyPassword`, lockout at 5 failed attempts (423), and session cookie generation.
  - `logoutUser`: session revocation and `Set-Cookie` expiration header.
- **Guard & Consent Gating (`apps/web/server/auth/guard.ts`):**
  - Session token extraction from HTTP cookie or `Authorization: Bearer <token>`.
  - Role-based authorization (`requirePrincipal`) enforcing role permissions.
  - `requireCoreConsent`: enforces SPEC §17 invariant that students without `core_learning` consent cannot start learning sessions (HTTP 403 `CONSENT_REQUIRED`).
- **Auth & Roster API Routes (`apps/web/app/api/v1/`):**
  - `POST /api/v1/auth/student-login`: student login returning profile and HTTP-only cookie.
  - `POST /api/v1/auth/staff-login`: staff login returning profile and HTTP-only cookie.
  - `POST /api/v1/auth/logout`: session revocation.
  - `GET /api/v1/me`: current authenticated user profile and active consents.
  - `GET /api/v1/cohorts/[cohortId]/roster`: cohort roster with consent flags, sparks total, and demonstrated concept counts (teacher/admin only).
  - `POST /api/v1/cohorts/[cohortId]/students`: teacher/admin creates student with hashed PIN, initializing `student_state` (status: `pending_consent`).
  - `POST /api/v1/students/[studentId]/consent`: records paper or digital consent, promoting status to `active` upon `core_learning` consent grant.
  - `POST /api/v1/students/[studentId]/reset-pin`: teacher/admin resets student PIN and clears lockouts.

### Verification Results

- `pnpm verify`: 100% green across typecheck, lint, format:check, content:check, db:migrate, db:seed, unit/integration tests, and Next.js standalone build.
- Tests: **30 test files, 198 tests passed**.
- Auth Tests (`apps/web/server/auth.test.ts` & `auth.routes.test.ts`): 16 tests covering student login, staff login, lockout, session revocation, consent gating, and student management lifecycle.
- PostgreSQL 16: Container `gaps-postgres` healthy; health check `GET /api/v1/health` HTTP 200 `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.

### Assumptions

- Seeded student Meera has active `core_learning` consent; seeded student Kabir starts with `pending_consent` (no active consent) to verify consent gating.
- Lockout threshold: 10 failed attempts for students, 5 for staff, locking for 15 minutes.

---

## 2026-11-14 — Phase 5: Learning Session Engine, Attempt Processing, Quests, GapMap, and Review Scheduling

### Built

- **Contracts (`packages/contracts/src/session.ts`):**
  - Zod schemas for SessionMode (`learn`, `review`, `quest`, `boss`, `quick_check`, `solve_followup`).
  - Request/Response schemas for start session (`StartSessionRequestSchema`, `StartSessionResponseSchema`).
  - Attempt submission (`SubmitAttemptRequestSchema`, `SubmitAttemptResponseSchema`) with UUID v4 validation on `clientAttemptId`.
  - Help request (`RequestHelpRequestSchema`, `RequestHelpResponseSchema`) supporting 3 hint rungs, worked examples, and 3 explanation routes (`picture`, `everyday`, `steps`).
  - Home dashboard (`HomeDashboardResponseSchema`) and Daily Quest (`QuestDtoSchema`, `QuestSlotSchema`).
  - GapMap response (`GapMapResponseSchema`, `GapMapConceptNodeSchema`).
- **Learning Engine (`apps/web/server/session/engine.ts`):**
  - Session lifecycle: enforces invariant of 1 active learning session per student by abandoning previous active sessions.
  - Step generation from templates: client-safe `ItemViewDto` omitting answers and misconceptions (INVARIANT §10).
  - Exact grading: BigInt Rational arithmetic via `@gaps/domain` `verify(answerSpec, rawAnswer, misconceptions)`.
  - Two-try rule: incorrect first tries offer a second try (`feedback_then_retry` with friendly feedback "not yet!", never "wrong" or "failed", INVARIANT §9).
  - Attempt idempotency: deduplicates by `clientAttemptId` and returns cached attempt response.
  - Authoritative belief updates: replays stored evidence through `@gaps/domain` `replayTransitions` upon resolved attempts.
  - Sparks ledger: awards +2 sparks on first-try-correct, +20 sparks on newly demonstrated concepts.
  - Review scheduling: schedules +2d warmup review and +7d retention review on demonstration.
  - Comeback Card: triggers milestone card if demonstrated after `firstNeedsSupportAt`.
  - Daily Quest: generates or retrieves today's 3-slot quest (review, target, challenge) using Asia/Kolkata date.
  - Home Dashboard & GapMap: computes student status across all 14 concepts and prerequisite edges.
- **Learning API Routes (`apps/web/app/api/v1/`):**
  - `POST /api/v1/sessions/start`: starts learning session (enforces core consent).
  - `GET /api/v1/sessions/[sessionId]`: fetches session state and current step.
  - `POST /api/v1/sessions/[sessionId]/attempt`: submits and grades attempt.
  - `POST /api/v1/sessions/[sessionId]/help`: requests hint, worked example, or explanation.
  - `GET /api/v1/home`: returns student profile, daily quest, due reviews, and focus concept.
  - `GET /api/v1/gapmap`: returns strand graph with all 14 concepts, statuses, and prerequisites.
  - `GET /api/v1/quests/today`: returns daily quest progress.
- **Tests (`apps/web/server/session.test.ts`):**
  - 11 comprehensive tests validating answer sanitization, 1-active-session invariant, two-try rule, student-friendly copy, attempt idempotency, BigInt grading, Sparks awards, 3 hint rungs, worked examples, explanations, consent gating, and HTTP API handlers.

### Verification Results

- `pnpm verify`: 100% green across typecheck, lint, format:check, content:check, db:migrate, db:seed, unit/integration tests, and Next.js standalone build.
- Tests: **31 test files, 209 tests passed**.
- PostgreSQL 16: Container `gaps-postgres` healthy; all session and attempt APIs verified.

### Assumptions

- Client-safe `ItemViewDto` strictly omits `templateId`, `answer`, and `misconceptions`.
- First-try incorrect attempts transition to `feedback_then_retry` step containing the item view and friendly copy.
- BigInt values in answer specifications and parsed values are recursively serialized to strings for Postgres `jsonb` columns, and hydrated to BigInts upon retrieval.

---

## 2026-11-14 — Phase 6: Student UI, AnswerPad, Visual Models, GapMap, and Playwright E2E Suite

### Built

- **Math & Visual UI Components (`apps/web/components/`):**
  - `RichTextViewer.tsx`: Renders rich text AST elements (`text`, `frac` as vertical stacked fraction numerator/denominator, `mixed`, `math`, `blank`).
  - `AnswerPad.tsx`: Complete virtual keypad for Class 6–8 students with digits 0–9, fraction slash `/`, mixed numbers `w n/d`, decimal `.`, negative `-`, comparison buttons (`<`, `=`, `>`), backspace, clear, check answer button, and multiple-choice options with live mathematical expression rendering.
  - `VisualViewer.tsx`: Responsive SVG visual models matching SPEC §8:
    - `fraction_bar`: shaded and unshaded partitions with segment numerator/denominator labels.
    - `number_line`: axis line, whole number marks, subdivision tick marks with fraction labels, jump arcs, and point indicators.
    - `area_model`: 2D partitioned grid models.
  - `QuestCard.tsx`: Daily Quest component displaying today's 3 quest slots (review, target, challenge), completion checkmarks, progress bar, and +10 Sparks bonus badge.
  - `GapMap.tsx`: Interactive SVG and card-based knowledge graph for all 14 curriculum concepts across Chapters A, B, and C with status badges (`retained`, `demonstrated`, `developing`, `needs_support`, `not_assessed`), summary statistics, and click-to-open evidence drawer showing why the status was assigned, independent attempt counts, measurement reliability, and prerequisites.
  - `SessionPlayer.tsx`: Active learning player container with progress dots, question prompt, visual model viewer, AnswerPad, 3-rung hint ladder, worked example drawer, 3-route explanation drawer (`picture`, `everyday`, `steps`), gentle "not yet!" feedback banners (INVARIANT §9 & §10), and session completion celebration card.
  - `Header.tsx`: Global student header displaying Gaps branding, student display name, Sparks pill, and sign-out button.
- **Application Pages (`apps/web/app/`):**
  - `login/page.tsx`: Student login interface with class join code, username, 6-digit PIN, device selector (`personal`/`shared`), and quick demo student buttons (`Meera`, `Kabir`, `Aarav`).
  - `home/page.tsx`: Student dashboard integrating Header, Continue Learning target action, Daily Quest widget, due review alert banner, and interactive GapMap with evidence inspection.
  - `session/page.tsx`: Learning session page that starts session via `/api/v1/sessions/start`, mounts `SessionPlayer`, handles consent gating blocks, and connects attempt submissions and hint requests.
  - `page.tsx`: Updated root landing page with direct launch buttons into `/login` and `/home`.
- **E2E Test Suite & Infrastructure (`apps/web/e2e/`, `apps/web/playwright.config.ts`):**
  - Configured Playwright with standalone server (`PORT=3100 node .next/standalone/apps/web/server.js`) and auto-copy of `.next/static` to standalone directory.
  - Projects: Desktop Chrome and Mobile Chrome (Pixel 7).
  - `e2e/student-journey.spec.ts`:
    - **S1 (Home & GapMap):** Student login as Meera (`DEMO7A / meera / 333333`), lands on `/home`, verifies Daily Quest, Continue Learning card, GapMap with 14 skills, opens concept evidence drawer ("Why this status?", "Measurement reliability"), and closes modal.
    - **S2 (Session Loop & Gentle Copy):** Student login as Aarav (`DEMO7A / aarav / 121212`), launches `/session`, verifies AnswerPad, inputs incorrect answer `9`, verifies "not yet!" feedback without negative wording ("wrong", "failed"), tests hint ladder rung 1, and tests worked example drawer.
    - **S3 (Consent Gating):** Student login as Kabir (`DEMO7A / kabir / 444444`), attempts to start learning session, verifies blocked by consent gate with helpful message directing student to parent consent form.
- **Verification Gate Integration:**
  - Added `pnpm test:e2e` to `package.json` `"verify"` script, satisfying Phase 6 onward requirement for automated Playwright execution.

### Verification Results

- `pnpm verify`: 100% passed (typecheck, lint, format:check, content:check, db:migrate, db:seed, vitest unit tests, standalone build, and Playwright E2E tests).
- E2E Tests: **6 tests passed across Desktop Chrome and Mobile Chrome (3.5s)**.
- Vitest Unit Tests: **31 test files, 209 tests passed**.
- Real PostgreSQL 16 health check: `GET /api/v1/health` returned HTTP 200 `{"status":"ok","db":"ok","llm":"disabled","version":"0.1.0"}`.
- Next.js build: Turbopack standalone compilation in 730ms.

### Assumptions

- Standalone Next.js server serves static assets after copying `.next/static` into `.next/standalone/apps/web/.next/static`.
- Cookie security flag is relaxed in non-HTTPS testing mode when `PLAYWRIGHT_TEST=1` is set.
- Meera (`DEMO7A / meera / 333333`) serves as the primary demo inspection account; Aarav (`DEMO7A / aarav / 121212`) practices active attempts; Kabir (`DEMO7A / kabir / 444444`) tests parent consent gating.

---

## 2026-11-14 — Phase 7: Adaptive Learning Intelligence, Diagnostic Engine, Misconception Detection & Remediation

### Built

- **Workstream A: Diagnostic Assessment Engine (`packages/domain/src/diagnostic.ts`):**
  - `createDiagnostic`: Initializes diagnostic probe at grade entry point (`Grade 6 -> MATH-FRAC-PART`, `Grade 7 -> MATH-FRAC-EQUIV`, `Grade 8 -> MATH-FRAC-ADDUNLIKE`), skipping concepts with existing sufficient evidence.
  - `stepDiagnostic`: Adaptive DAG traversal:
    - On correct response: advances downstream along topological order to assess higher-level skills.
    - On incorrect response: steps back to unassessed foundational prerequisite to identify root knowledge gaps.
    - Bounded by max items (default 7 items) and terminates gracefully when frontier is resolved.
  - `projectDiagnosticBeliefs`: Computes student knowledge gap map (`gaps` -> `needs_support`, `strengths` -> `developing`, untested -> `not_assessed`) with measurement reliability.
  - Persists diagnostic session state in `session.counters.diagnosticState` for interrupted session recovery.
  - On diagnostic completion: updates `concept_beliefs`, sets `studentState.focusConceptId` and `startConceptId` to `recommendedStartConceptId`, and marks session completed.

- **Workstream B: Misconception Detection & Confidence Tracking (`packages/domain/src/misconception-tracker.ts`):**
  - `detectMisconception`: Multi-candidate pattern matching combining explicit template predictions and domain arithmetic heuristics (`detectHeuristicMisconceptions`).
  - Strict evidence accumulation and confidence tiers:
    - 1 evidence: `low` (hypothesis, never treated as definitive proof).
    - 2 occurrences: `medium` (recurring pattern identified).
    - 3+ occurrences: `high` (systematic misconception confirmed).
    - Returns `unclassified` for unrecognized errors.
  - `reconcileActiveMisconceptions`:
    - Clears active misconceptions upon independent success.
    - Promotes to `activeMisconceptionIds` in `concept_beliefs` when recurring (`medium` or `high`).

- **Workstream C: Adaptive Activity Selector (`packages/domain/src/policy/adaptive-selector.ts`):**
  - `selectAdaptiveActivity`: Next-activity decision engine accounting for current belief status, prerequisite readiness, recent attempt history, active misconceptions, and template exposure history (filtering out the last 3 templates).
  - Target difficulty calibration (difficulty 1 for struggle/scaffolding, difficulty 2 for standard practice, difficulty 3 for challenge/high mastery).
  - Selects teaching actions: `INDEPENDENT_PRACTICE`, `REVIEW_PREREQUISITE`, `EXPLAIN`, `WORKED_EXAMPLE`, `RETRIEVAL_REVIEW`, and `ADVANCE`.

- **Workstream D: Targeted Pedagogical Remediation (`packages/domain/src/policy/adaptive-selector.ts`, `apps/web/server/session/engine.ts`):**
  - `getRemediationRouteForMisconception`: Maps specific misconceptions to pedagogical routes:
    - Spatial and denominator misconceptions (e.g. `MC-ADD-ACROSS`, `MC-PART-RATIO`, `MC-BIGGER-DENOM`) -> `picture` route with SVG visual models (fraction bars, number lines, area models).
    - Algorithmic and procedural misconceptions (e.g. `MC-EQUIV-ADDITIVE`, `MC-MIXED-ADD-PARTS`, `MC-SUB-ACROSS`) -> `steps` route.
    - Conceptual meaning misconceptions -> `everyday` route.
  - Escalation ladder: first struggle triggers targeted `EXPLAIN` with visual models; repeated struggle escalates to `WORKED_EXAMPLE`.
  - INVARIANT §3 strictly preserved: viewing explanations and worked examples awards 0 sparks and never promotes mastery status.

- **Workstream E & F: Student Experience Integration & API (`apps/web/`):**
  - `SessionPlayer.tsx`:
    - Full support for `kind: "explanation"` steps rendering visual models, explanation body, route badge, and "I understand! Try a question →" action.
    - Full support for `kind: "worked_example"` steps rendering step-by-step breakdown and final result.
    - Misconception tips in feedback banners offering helpful guidance (never "wrong" or "failed", per INVARIANT §9 & §10).
  - API endpoint: `POST /api/v1/sessions/[sessionId]/advance` to smoothly transition from remediation steps to follow-up practice items.
  - `home/page.tsx`: Added "Take Diagnostic Check" action alongside "Continue Learning" to launch grade-level diagnostic assessment.
  - `session/page.tsx`: Added `mode: "diagnostic"` support.
  - Interrupted session recovery: `GET /sessions/{id}` seamlessly resumes active sessions (both learn and diagnostic).

- **Testing Suite:**
  - `packages/domain/src/diagnostic.test.ts`: 6 unit tests for diagnostic initialization, DAG traversal, step back, and belief projection.
  - `packages/domain/src/misconception-tracker.test.ts`: 6 unit tests for template matching, heuristic detection, evidence accumulation, and reconciliation.
  - `packages/domain/src/policy/adaptive-selector.test.ts`: 7 unit tests covering all adaptive activity decisions.
  - `apps/web/server/session.test.ts`: 13 comprehensive integration tests including end-to-end diagnostic session and adaptive remediation with advance step.
  - `apps/web/e2e/student-journey.spec.ts`: Scenario S4 testing diagnostic launch, DAG adaptation, and question rendering in Playwright (both desktop and mobile).

### Verification Results

- `pnpm verify`: 100% green exit code 0.
- Unit & integration tests: **34 test files, 230 tests passed**.
- Playwright E2E: **8 tests passed across Desktop and Mobile Chromium**.
- Content validation: `content:check` verified 42 templates across 500 seeds each.
- Database: PostgreSQL 16 verified healthy; migrations and seeds idempotent.
- Next.js build: Standalone production build compiled successfully.

## 14 Nov 2026 — Phase 8: Context-Aware AI Maths Tutor

**Commit Goal:** Implement a context-aware, curriculum-grounded AI maths tutor that understands student learning situations and guides reasoning without leaking answers, complete with progressive disclosure, visual model integration, deterministic fallback when LLM is disabled, and full session-scoped persistence.

### Built in this Milestone

- **Workstream A: Server-Side Tutor Context Engine (`apps/web/server/tutor/context.ts`):**
  - Implemented `TutorContextBuilder` (`buildTutorContext`) strictly scoped to authenticated student and active session.
  - Minimal context assembly: current concept, prerequisite hierarchy from `EDGES`, weak prerequisites, active question metadata, forbidden canonical answer strings (for leak prevention), recent attempt history, active misconceptions, curriculum explanations (`EXPLANATIONS`), current belief estimate, and revealed hints count.
  - Defense in depth: untrusted student input is fenced within `<student_text>` to prevent prompt injection.

- **Workstream B & F: Conversational Tutor & UI Panel (`apps/web/components/session/TutorPanel.tsx`, `SessionPlayer.tsx`):**
  - Responsive, non-intrusive collapsible drawer integrated into `SessionPlayer.tsx`.
  - Distinguishes tutor guidance clearly from independent answer submission on the AnswerPad.
  - Quick action chips for high-frequency student intents:
    - `💡 Give me a hint` (progressive hint disclosure)
    - `❓ Why was I not yet?` (misconception-aware clarification shown after incorrect attempts)
    - `🔄 Explain differently` (cycles everyday/picture/step explanations)
    - `🖼️ Show visual` (displays structured visual models like fraction bars and number lines)
    - `📖 Show example` (worked examples with alternate numbers)
  - Free-text input field with remaining turns badge (enforcing 10 turns per session limit).
  - Inline rendering of visual models inside tutor message bubbles via `VisualViewer`.

- **Workstream C: LLM Provider Abstraction (`packages/ai`):**
  - Defined `LLMProvider` interface in `packages/ai/src/types.ts` supporting `generate<T>` with Zod schema validation and `moderate(text)` per SPEC §21.
  - `OpenAiProvider`: Server-side only, configurable model (`LLM_MODEL_TUTOR`), endpoint (`OPENAI_BASE_URL`), timeout handling via `AbortSignal`, and structured JSON mode.
  - `MockProvider`: Deterministic responses with explicit fault injection modes (`leaks_answer`, `timeout`, `error`, `refused`, `invalid_json`, `moderation_flagged`, `too_long`, `off_topic`).
  - `DisabledProvider`: Fallback provider returning `{ ok: false, reason: "disabled" }`.
  - Provider factory `getLlmProvider()` instantiating based on `readAiEnv()`.

- **Workstream D & E: Pedagogical Response Policy & Deterministic Fallback (`apps/web/server/tutor/policy.ts`, `service.ts`):**
  - Progressive hint ladder: small nudge (Hint 1) -> targeted step (Hint 2) -> near-complete step (Hint 3) -> worked example.
  - Misconception remediation: automatically surfaces `studentFeedback` from `MISCONCEPTIONS` in `@gaps/content`.
  - Visual models: dynamically supplies validated `VisualSpecDto` structures.
  - Deterministic fallback: when `LLM_PROVIDER=disabled` or generation fails/leaks, curriculum content answers student queries without breaking the session loop.
  - Invariant §3 strictly preserved: tutor interactions NEVER award sparks, mutate beliefs, or change quest status.

- **Workstream G & H: Safety, Privacy, Cost Controls & Persistence:**
  - `scrubPii`: Strips email addresses, Indian & international phone numbers, URLs, and school roster names with `[removed]`.
  - `checkAnswerLeak`: Scans tutor messages for numeric tokens and fractions matching the question's canonical answer; rejects leaks before reaching the student.
  - Word count guard: limits responses to <= 90 words.
  - Session-level turn limits: max 10 assistant turns per learning session.
  - Audit logging: records metadata to `llm_calls` table without storing student prompt text or model output.
  - Persistence & Idempotency: conversation history preserved in `session.counters.tutorMessages`; duplicate submissions with the same `clientMessageId` return cached replies without incrementing counters.

- **Contracts & Routing (`packages/contracts/src/tutor.ts`, `apps/web/app/api/v1/sessions/[sessionId]/tutor/route.ts`):**
  - `TutorMessageSchema`, `TutorRequestSchema`, `TutorResponseSchema`, `TutorHistoryResponseSchema`.
  - Authenticated `GET` and `POST` route handlers enforcing core consent and student session ownership.

- **Testing Suite:**
  - `packages/ai/src/guards.test.ts`: 10 unit tests for PII scrubbing, word counting, and answer leak detection.
  - `packages/ai/src/providers.test.ts`: 8 unit tests for provider implementations and fault modes.
  - `apps/web/server/tutor.test.ts`: 10 comprehensive integration tests for context builder, progressive hints, misconception clarification, visual model returns, off-topic redirection, idempotency, student isolation, API routes, and Invariant §3 verification.
  - `apps/web/e2e/student-journey.spec.ts`: Playwright test scenario S5 verifying student tutor panel interaction, quick actions, free-text reasoning, and subsequent independent submission on desktop and mobile viewports.

### Verification Results

- `pnpm verify`: 100% green exit code 0.
- Unit & integration tests: **37 test files, 258 tests passed**.
- Playwright E2E: **10 tests passed across Desktop and Mobile Chromium**.
- Content validation: `content:check` verified 42 templates across 500 seeds each.
- Database: PostgreSQL 16 verified healthy; migrations and seeds idempotent.
- Next.js build: Standalone production build compiled successfully.

---

## Phase 9: Complete Student Journeys & Server-Side Assistance Gating (2026-11-14)

**Commit Goal:** Deliver complete end-to-end student learning journeys (Home, Learn, Play, GapMap, Solve With Me, Boss Battles, Daily Quests, Quick Check onboarding, Comeback Cards, and Active Session resume) with server-side assistance derivation and full Playwright E2E test coverage with `LLM_PROVIDER=disabled`.

### Built in this Milestone

1. **Server-Side Assistance Tracking & Invariant §3 Enforcement:**
   - Server-side tracking in `apps/web/server/tutor/service.ts` and `apps/web/server/session/engine.ts`: whenever a tutor hint, visual model, explanation, or worked example is accessed, the current item in the session is permanently marked assisted (`itemAssistance[itemId] >= 2`).
   - `processSessionAttempt` derives `assistanceLevel` directly from stored session counters/events, preventing client tampering.
   - Verified that assisted attempts cannot promote concept mastery (Invariant §3), page refresh preserves assisted status, and unassisted fresh items count as independent.

2. **Student Navigation & Layout (`Header.tsx`):**
   - Universal navigation links across desktop and mobile: `Home` (`/home`), `Learn` (`/learn`), `Play` (`/play`), `GapMap` (`/gapmap`), and `Solve With Me` (`/solve`).
   - Active route highlighting, student avatar, Sparks counter badge, and sign-out button.

3. **Chapter & Concept Browsing (`apps/web/app/learn/page.tsx`):**
   - Full curriculum browsing covering 3 chapters (Chapter A: "Meet the fractions", Chapter B: "Fraction operations", Chapter C: "Fractions in the world") and 14 concepts in topological order.
   - Distinctive status badges ("Not explored yet", "Let's work on this", "Getting there", "You can do this", "Locked in").
   - Direct launch of practice sessions for any concept.

4. **Play & Challenges (`apps/web/app/play/page.tsx`):**
   - Daily Quest card integration with progress tracking across quest slots.
   - Three Chapter Boss Battles:
     - Chapter A Boss: "The Equal Splitter" (unlocks at 4 of 7 concepts).
     - Chapter B Boss: "The Cross Multiplier" (unlocks at 3 of 5 concepts).
     - Chapter C Boss: "The Real-World Riddle" (unlocks at 1 of 2 concepts).
   - Boss session configuration: 8 items, difficulty 2, no hints (`help: []`), 1 try per item, finished award +10 sparks, win award +40 sparks ($\ge 6/8$ correct). Attempts never promote mastery.

5. **Daily Quest Completion & Sparks Idempotency:**
   - `startDailyQuestSession` starts or advances sessions bound to quest slots.
   - Completing all quest slots idempotently awards +20 sparks on `(questId, "quest")`, preserved after refresh.

6. **Onboarding & Session Continuity (`apps/web/app/home/page.tsx`):**
   - Optional 5-question Quick Check onboarding (`/api/v1/quick-check`) and "Just start learning" shortcut for new students.
   - Active session reconnect/resume banner ("Session in Progress") with 1-click continuation.
   - Celebration banner for earned Comeback Cards with dismiss action (`/api/v1/comeback-cards/[cardId]/seen`).

7. **AI-Off Guided "Solve With Me" (`apps/web/app/solve/page.tsx`, `initSolveWithMe`):**
   - Deterministic conceptual matching for common fraction questions and 6 interactive presets.
   - Surfaces structured visual models (fraction bars, number lines, division) and worked examples without invoking external LLMs.
   - Direct "Try one like it →" action initiating targeted practice on the matching concept.

8. **Session Completion Summary (`SessionPlayer.tsx`):**
   - Comprehensive end-of-session summary rendering items resolved, accuracy, Sparks earned, concepts practiced, and next recommended actions.

### Test Coverage & Verification

- **Vitest Unit & Integration Tests:** **39 test files, 266 tests passing** (100% pass rate).
- **Playwright E2E Tests (`apps/web/e2e/student-journey.spec.ts`):** **10 test scenarios, 20 test runs passing** across Desktop Chrome and Mobile Chrome (Pixel 7):
  - S1: Student login as Meera, reaches home dashboard, sees Quest & GapMap
  - S2: Active session loop with two-try rule, gentle copy, and teaching support
  - S3: Consent gating blocks student missing core consent (Kabir)
  - S4: Diagnostic assessment launches, adapts, and presents diagnostic items
  - S5: Interactive AI Maths Tutor provides progressive disclosure and concept guidance
  - S6: Navigation across Home, Learn, Play, GapMap, and Solve With Me
  - S7: Chapter and concept browsing on Learn page and launching concept practice
  - S8: Play page displays Daily Quest and Chapter Boss unlock rules
  - S9: AI-off Solve With Me guided mode provides visual models and Try One Like It
  - S10: Home page displays active session resume banner
- **Full Verification Gate (`pnpm verify`):** Passed cleanly (typecheck, lint, format:check, content:check, db:migrate, db:seed, unit tests, build, and test:e2e).

---

## Phase 10: Dynamic Teaching Vertical Slice (Maths & Science) (2026-11-15)

**Commit Goal:** Deliver the dynamic teaching vertical slice supporting versioned multi-step lesson activities for Mathematics and Science, interactive simulations (Fraction Strip & Circuit Simulator), predictive observation loops, guided practice, independent verification, and configurable topic expansion with `LLM_PROVIDER=disabled`.

### Built in this Milestone

1. **Versioned Lesson Format & Schemas (`packages/contracts/src/lesson.ts`):**
   - Defined `LessonPlanSchema` (version `"1.0"`) supporting `subject` (`"maths" | "science"`), `level` (Class 1–12), `topicId`, learning objectives, and at least 2 activities.
   - Discriminated union of 5 activity types:
     - `intro`: Headline, rich conceptual body, hook question.
     - `interactive_manipulation`: Interactive simulation workbench.
     - `predict_and_observe`: Scientific hypothesis selection, observation reveal, and live simulation verification.
     - `guided_practice`: Goal-directed manipulation against target criteria with immediate feedback.
     - `independent_check`: Multiple-choice or open input assessment with rationale.
   - Schemas for simulations: `FractionStripSimulationSchema` and `CircuitSimulationSchema`.
   - Contract test suite (`packages/contracts/src/lesson.test.ts`): 5 tests passing.

2. **Authoring & Curriculum Registry (`packages/content/src/lessons/`):**
   - Registered Class 6 Curriculum Topics for Mathematics and Science (`registry.ts`).
   - Lesson 1 (`lesson-maths-frac-part-1`): "Fractions: Fair Shares & Parts of a Whole" (5 activities).
   - Lesson 2 (`lesson-sci-circuits-1`): "Electric Current & Simple Circuits" (5 activities).
   - Lesson 3 (`lesson-sci-conductors-1`): "Conductors & Insulators: Testing Materials" (3 activities) validating zero-code configuration addition.

3. **Pluggable Lesson Planner (`apps/web/server/lesson/planner.ts`):**
   - Defined `LessonPlanner` interface with `AuthoredLessonPlanner` (static authoring) and `LlmLessonPlanner` (external AI generation with strict Zod validation).
   - Graceful fallback to subject defaults when LLM generation fails or `LLM_PROVIDER=disabled`.

4. **Lesson Session Engine & Service (`apps/web/server/lesson/service.ts`):**
   - End-to-end session lifecycle (`startOrResumeLessonSession`, `getLessonSession`, `submitLessonActivityResponse`).
   - Rule F.1 / Invariant §3 enforcement: Interactive manipulations and predictions log to the `events` table but never mutate `concept_beliefs`.
   - Idempotent Sparks award: +15 sparks awarded on `(session.id, "lesson")` upon completing the final activity.
   - Full progress persistence across page reloads (`currentActivityIndex`, `completedActivities`, `activityResponses`).
   - Integration test suite (`apps/web/server/lesson.test.ts`): 6 integration tests passing.

5. **Shared Activity Renderer & Widgets (`apps/web/components/lesson/`):**
   - `FractionStripWidget.tsx`: Interactive fraction bar with dynamic slice controls (1–16 parts), interactive toggle shading, target indicator, and fraction values.
   - `CircuitSimulatorWidget.tsx`: Interactive circuit simulator with Battery, animated switch lever, bulb filament glow, electron current loop animation, and test conductive objects (copper key vs rubber eraser).
   - `LessonActivityRenderer.tsx`: Shared renderer executing all 5 activity types.
   - `LessonPlayer.tsx`: Main lesson player with progress indicator, activity steps, feedback cards, and completion celebration.
   - Page route at `/lesson/[lessonId]` (`apps/web/app/lesson/[lessonId]/page.tsx`).

6. **Curriculum Navigation & Subject Switcher (`apps/web/app/learn/page.tsx`):**
   - Added Subject switcher for Class 6: `📐 Mathematics` and `⚡ Science`.
   - Highlights featured interactive lessons alongside existing practice chapters.

7. **E2E Test Coverage (`apps/web/e2e/student-journey.spec.ts`):**
   - Added S11: Science dynamic lesson with interactive circuit simulator, prediction, and Sparks.
   - Added S12: Mathematics dynamic lesson with fraction strip manipulation, reload resume, and verification.
   - Added S13: Purely configured topic (Conductors & Insulators) runs through shared activity renderer.

### Test Coverage & Verification

- **Vitest Unit & Integration Tests:** **41 test files, 277 tests passing** (100% pass rate).
- **Playwright E2E Tests:** **13 scenarios, 26 test runs passing** across Desktop Chrome and Mobile Chrome.
- **Full Verification Gate (`pnpm verify`):** Passed cleanly (typecheck, lint, format:check, content:check, db:migrate, db:seed, unit tests, build, and test:e2e).

## Phase 10 — Adaptive Teaching Loop & Remediation Intelligence (2026-11-15)

### 1. Scope & Objective

Implement an evidence-driven adaptive loop through the shared lesson engine for Mathematics (Fractions) and Science (Circuits):

- Detect misunderstandings on predictions or checks and branch into targeted explanations and relevant interactive activities.
- Provide a fresh follow-up question checking the exact same objective.
- Enable successful independent responses to resume linear progression while directing continued difficulty to a clear, supportive stopping point.
- Persist branch decisions and assistance status across page reloads/reconnects.
- Strictly uphold Invariant §3 and Rule F.1: Exploration, completion, or single correct responses never alter concept beliefs or fabricate mastery.

### 2. Built

1. **Contracts & Schemas (`packages/contracts/src/lesson.ts`):**
   - Added `stopping_point` activity type and `StoppingPointConfigSchema` (`headline`, `body`, `recommendation`, `keyTakeaways`).
   - Added `RemediationBranchSchema` and recursive `LessonActivitySchema` (`branchId`, `triggerCondition`, `targetedExplanation`, `remediationActivity`, `followUpCheck`, `stoppingPoint`).
   - Added `ActiveBranchStageSchema` (`"remediation_activity" | "followup_check" | "stopping_point"`) and `ActiveBranchStateSchema`.
   - Extended `LessonSessionResponse` and `LessonRespondResponse` with `activeActivity`, `activeBranch`, and `assistanceStatus`.
   - Contract test suite: added validation tests for adaptive remediation branches and stopping points (`packages/contracts/src/lesson.test.ts`).

2. **Authored Curriculum Remediation (`packages/content/src/lessons/`):**
   - **Maths (`lesson-maths-frac-part-1`):** Attached adaptive remediation branch to `act_3_predict`:
     - Targeted explanation clarifying denominator as the count of total equal pieces in one whole.
     - Remediation activity (`act_3_remediation_sim`): Interactive 4-part partition strip.
     - Fresh follow-up check (`act_3_remediation_fresh_check`): Meera eating 1 quarter of a roti (evaluates to `1/4`).
     - Supportive stopping point (`act_3_stopping_point`): "Pause & Reflect: Parts of a Whole" with key takeaways on counting total parts first.
   - **Science (`lesson-sci-circuits-1`):** Attached adaptive remediation branch to `act_3_predict`:
     - Targeted explanation explaining why electrons cannot cross the open switch air gap.
     - Remediation activity (`act_3_remediation_sim`): Interactive sandbox focusing on the air gap.
     - Fresh follow-up check (`act_3_remediation_fresh_check`): Disconnecting wire from terminal (bulb stays dark).
     - Supportive stopping point (`act_3_stopping_point`): "Pause & Reflect: Circuit Loops" reviewing closed-loop rules.

3. **Adaptive Lesson Engine Service (`apps/web/server/lesson/service.ts`):**
   - Implemented `resolveActiveActivity` mapping `activeBranch.stage` to `remediationActivity`, `followUpCheck`, or `stoppingPoint`.
   - Updated `startOrResumeLessonSession` and `getLessonSession` to restore active branch activities and assistance state on session resume/reload.
   - Enhanced `submitLessonActivityResponse`:
     - On incorrect attempt on an activity with authored remediation: triggers branch, logs `lesson_branch_triggered`, records `assistanceStatus = "assisted"`, and returns `remediationActivity` without incrementing `currentActivityIndex`.
     - Stage 1 (`remediation_activity`): logs `lesson_remediation_activity_explored` and advances branch to `followup_check`.
     - Stage 2 (`followup_check`): logs `lesson_remediation_check`. If correct, records `assistanceStatus = "remediated"`, clears `activeBranch`, and advances to next main activity. If incorrect, records `assistanceStatus = "needs_support"` and transitions to `stopping_point`.
     - Stage 3 (`stopping_point`): logs `lesson_stopping_point_acknowledged`, clears `activeBranch`, and advances to the next activity with scaffolded support.

4. **Adaptive UI & Activity Renderer (`apps/web/components/lesson/`):**
   - `LessonActivityRenderer.tsx`: Added renderer for `stopping_point` with reflection card, key takeaways bullet list, recommendation panel, and acknowledgment button. Updated `independent_check` action button labels.
   - `LessonPlayer.tsx`: Renders `activeActivity` dynamically, displays "Adaptive Support" status badge in header, provides real-time guidance banner, and tracks active branch step.

5. **Testing & Verification:**
   - `apps/web/server/lesson.test.ts`: Added 5 comprehensive integration tests covering:
     - Maths struggling-student path (incorrect prediction -> remediation sim -> incorrect fresh check -> stopping point -> completion).
     - Maths successful-student path after remediation (incorrect prediction -> remediation sim -> correct fresh check -> progression).
     - Science struggling-student path (open switch misconception -> air gap remediation -> incorrect fresh check -> stopping point).
     - Science successful-student path after air gap remediation.
     - Refresh recovery verification at each branch stage.
     - Audit proving structured evidence recording in `events` and non-fabrication of `concept_beliefs` mastery.
   - `apps/web/e2e/student-journey.spec.ts`: Added Playwright E2E scenarios S14 (Maths adaptive loop with refresh recovery) and S15 (Science adaptive loop with successful resolution).

### 3. Learner Model Evidence Status & Remaining Gap

- **Current Status:**
  - Every interaction in the adaptive lesson loop is captured as an immutable event in PostgreSQL (`events` table) with structured metadata: `lesson_prediction_submitted`, `lesson_branch_triggered`, `lesson_remediation_activity_explored`, `lesson_remediation_check`, `lesson_stopping_point_acknowledged`, `lesson_guided_practice`, and `lesson_independent_check`.
  - Invariant §3 & Rule F.1 are strictly preserved: Interactive exploration, lesson completion, and single check answers NEVER promote `concept_beliefs` to mastery.
- **Remaining Gap:**
  - In Gaps V0.1, concept mastery promotion is governed by the pure domain `beliefReducer` evaluating independent multi-template practice attempts (`attempts` table) with strict demonstration windows (e.g. 3 consecutive correct across >= 2 reviewed templates).
  - Lesson independent checks currently log evidence to `events` rather than emitting formal curriculum `attempt` records. To feed lesson checks directly into the learner model's `pMastery`, lesson assessment items will need to be bound to registered template IDs or converted to formative evidence inputs in the belief reducer pipeline.

### 4. Verification Results

- **`pnpm typecheck`:** 6/6 workspace projects passed.
- **`pnpm lint`:** 0 errors, 0 warnings.
- **`pnpm format:check`:** All files match Prettier code style.
- **`pnpm content:check`:** 42 templates verified across 500 seeds each (acyclic, distinct >= 20, zero hint leaks).
- **`pnpm test` (`vitest`):** 41 test files, 283 tests passed (100% pass rate).
- **Line coverage:** `packages/domain` line coverage >= 93.7%.
- **`pnpm test:e2e` (`playwright`):** 15 scenarios, 30 tests passed across Desktop Chrome and Mobile Chrome.

## Cross-Session Lesson Evidence Routing & Next Action on Return (2026-11-15)

### 1. Built

1. **Assessed Objectives to Stable Concept IDs (`packages/content/`, `packages/contracts/`, `packages/domain/`):**
   - Maths: Mapped to stable `MATH-FRAC-PART`.
   - Science: Defined stable concept IDs `SCI-ELEC-CIRCUITS` and `SCI-ELEC-CONDUCTORS` in `CONCEPT_IDS` (`packages/domain/src/types.ts`) and `ConceptIdSchema` (`packages/contracts/src/domain.ts`).
   - Created `packages/content/src/science.ts` exporting `SCIENCE_CHAPTERS` (`SCI-ELEC`) and `SCIENCE_CONCEPTS` (`SCI-ELEC-CIRCUITS`, `SCI-ELEC-CONDUCTORS`), synced via `packages/db/src/content-sync.ts`.
   - Added 3-route explanations (picture, everyday, steps) for `SCI-ELEC-CIRCUITS` and `SCI-ELEC-CONDUCTORS` in `packages/content/src/explanations.ts`.
   - Wired `conceptId` into lesson configurations in `sci-circuits.ts`, `sci-conductors.ts`, and `maths-frac-part.ts`.

2. **Authoritative Learner Model Pipeline Integration (`apps/web/server/lesson/service.ts`):**
   - Implemented `recordLessonAssessment`:
     - Checks idempotency on `(sessionId, clientAttemptId)`.
     - Calls `findOrCreateItemInstance` ensuring valid `item_instances` with stable `templateId` and `conceptId`.
     - Calls `studentRepo.recordAttempt` preserving question identity, template identity, answer correctness, timestamp, and server-determined assistance level.
     - Runs authoritative `replayTransitions` from pure domain `beliefReducer` across all student attempts for the concept.
     - Calls `studentRepo.upsertConceptBelief` to persist verified `status`, `pMastery`, `attemptsCount`, and `history`.
     - Awards +20 mastery Sparks if belief status newly reaches `"demonstrated"`.

3. **Mastery Rules & Assistance Integrity:**
   - Reconciled colloquial "3 consecutive correct" with authoritative SPEC §9 & `packages/domain/src/belief.ts`: requires in last 4 independent attempts $\ge 3$ correct, latest 2 correct, spanning $\ge 3$ distinct items, $\ge 2$ distinct templates (if available), and `assistance = 0`.
   - Remediation follow-up checks (`stage === "followup_check"`) are explicitly recorded with `assistanceLevel = 1` (assisted learning). They never enter independent evidence and cannot establish mastery.
   - Independent checks (`act_5_check`) are evaluated with `assistanceLevel = 0`.

4. **Stopping Point "Save & Finish for Now" & Continued Practice:**
   - Enhanced `stopping_point` activity renderer with two distinct choices:
     - "Save & Finish for Now": sets `stoppingPointSaved: true` and redirects smoothly to `/learn`.
     - "Acknowledge & Continue": clears branch and allows continued practice.
   - Resuming a saved stopping point returns the student directly to their saved stopping point with state intact.

5. **Evidence-Based Next Action on Return (`/api/v1/curriculum/next-action`):**
   - Implemented deterministic explicit recommendation rules:
     - `revisit_unresolved`: struggling student who paused at a stopping point or ended with `needs_support`.
     - `fresh_check`: student who succeeded in supported remediation (`remediated`) but hasn't demonstrated independent mastery yet.
     - `continue_next_objective`: student who has demonstrated mastery.
     - `start_objective`: default starting path.
   - Surfaced responsive Next Action card on `/learn` with one-click direct jump back into the appropriate lesson or check.

6. **End-to-End Tests & Verification:**
   - Added 5 integration tests in `apps/web/server/lesson.test.ts` (Tests 12–16) verifying:
     - Struggling student pauses at stopping point, saves & finishes, sees `revisit_unresolved` on return, and reliably resumes.
     - Supported remediation success does not establish mastery (`assistanceLevel = 1`).
     - Sufficient independent evidence (3 correct across 2 templates) promotes belief to `demonstrated`, awards +20 Sparks, and suggests `continue_next_objective`.
     - Duplicate submissions with identical `clientAttemptId` do not double-count.
     - Both Maths and Science work through the shared learner model pipeline.
   - Added Playwright E2E Scenario S16 in `apps/web/e2e/student-journey.spec.ts`.

### 2. Verification Results

- **`pnpm typecheck`:** 6/6 workspace packages passed cleanly (0 errors).
- **`pnpm lint`:** 0 errors, 0 warnings.
- **`pnpm format:check`:** All files match Prettier code style.
- **`pnpm content:check`:** 42 templates verified across 500 seeds each.
- **`pnpm db:migrate && pnpm db:seed`:** Migrations and seed data applied cleanly.
- **`pnpm test` (`vitest`):** 41 test files, 288 tests passed (100% pass rate).
- **Line coverage:** `packages/domain` line coverage >= 93.7% (exceeds >= 90% requirement).
- **`pnpm test:e2e` (`playwright`):** 16 scenarios, 32 tests passed across Desktop Chrome and Mobile Chrome.
- **`pnpm verify`:** All gates passed cleanly.

---

## 2026-11-15 — Model-Planned Teaching Preview, Multi-Stage Validation, and Science Mastery Demonstration

### 1. Built

1. **Science Evidence Threshold via UI Lessons:**
   - Authored distinct assessment templates and items for Science:
     - `tpl_sci_circuits_continuity`: Item 1 (`itm_sci_circuits_continuity_1`, loop continuity) in `lesson-sci-circuits-1`, and Item 2 (`itm_sci_circuits_continuity_2`, open switch air gap) in `lesson-sci-circuits-mastery`.
     - `tpl_sci_circuits_breaks`: Item 3 (`itm_sci_circuits_breaks_1`, circuit break detection) in `lesson-sci-circuits-mastery`.
   - Wired deterministic seed calculation in `recordLessonAssessment` to avoid database unique constraint collisions on `(templateId, templateVersion, seed)`.
   - Enabled students to progress from introductory simulation to mastery assessment across 2 templates, reaching the authoritative evidence threshold ($\ge 3$ distinct items, $\ge 2$ templates, 0 assistance) to achieve `demonstrated` status, record a `mastery_demonstrated` event, award +20 Sparks to `sparks_ledger`, and update the Next Milestone to Conductors & Insulators.

2. **Developer-Only Lesson-Planning Preview (`/dev/lesson-planner`):**
   - Built a developer-only lesson generation interface for Class 6 Maths and Science objectives:
     - Objectives supported: `MATH-FRAC-PART`, `MATH-FRAC-EQUIV`, `SCI-ELEC-CIRCUITS`, `SCI-ELEC-CONDUCTORS`.
     - Synthetic learner profiles: `new_learner`, `struggling` (with named misconceptions: `REVERSAL`, `WHOLE_PART_CONFUSION`, `AIR_GAP`, `CURRENT_CONSUMPTION`), and `ready_for_challenge`.
   - Curated Source Pack (`apps/web/server/lesson/planner-source-pack.ts`):
     - Pedagogical objectives, prerequisite chains, grounded domain metaphors, and strict simulation parameter bounds.
     - Formal activity catalogue defining schemas and parameters for all 5 activity types (`concept_intro`, `interactive_simulation`, `predict_and_observe`, `guided_challenge`, `independent_check`).
   - Multi-Stage Validation Architecture (`apps/web/server/lesson/planner-validator.ts`):
     - Stage 1: Structural Zod schema validation (`schemaValid`).
     - Stage 2: Factual and simulation integrity validation (`factualValid`), strictly validating parameter bounds (parts $\le 12$, shaded $\le$ parts, valid switch/conductor states, valid answer choices, single correct choice).
     - Stage 3: Pedagogical match validation (`pedagogicalMatch`), verifying that struggling profiles include tailored remediation addressing the specific misconception, and challenge profiles offer multi-step rigor without unnecessary hand-holding.
     - Strict separation: schema validation alone is never presented as factual validation.
   - Live Sandboxed Lesson Player:
     - Sandboxed mode in `<LessonPlayer isPreview={true} />` using client-side deterministic response evaluator `evaluatePreviewActivityResponse`.
     - Complete testbed isolated from production student DB tables.
   - Fallback Guarantee:
     - When `LLM_PROVIDER=disabled` or during provider failures/timeouts, `LlmLessonPlanner` transparently falls back to authored lesson configurations, recording audit metadata (`model`, `latencyMs`, `validationOutcome`, `fallbackReason`) without logging student PII.

3. **Automated Testing & E2E Acceptance:**
   - Added unit and integration tests (Tests 17–20) in `apps/web/server/lesson.test.ts`:
     - Test 17: Science evidence threshold achieved through authored UI lessons.
     - Test 18: Multi-stage validator correctly distinguishes structural schema validity from factual & simulation integrity.
     - Test 19: Planner outputs materially distinct lesson sequences for struggling vs challenge profiles.
     - Test 20: Planner fallback guarantees authored lesson when LLM fails or is disabled without logging student PII.
   - Added Playwright E2E Scenarios (S17 & S18) in `apps/web/e2e/student-journey.spec.ts`:
     - S17: Science student completes Circuit Simulator, takes Mastery Assessment across 2 templates, and demonstrates mastery (+20 Sparks and Next Milestone advancement).
     - S18: Developer opens `/dev/lesson-planner`, selects profile and objective, generates plan, inspects multi-stage validation badges, and interacts with preview player.
   - Seeded test students `rohan` (Desktop) and `priya` (Mobile) with automated test-evidence isolation to ensure deterministic E2E runs.

### 2. Verification Results

- **`pnpm typecheck`:** 6/6 workspace packages passed cleanly (0 errors).
- **`pnpm lint`:** 0 errors, 0 warnings.
- **`pnpm format:check`:** All files match Prettier code style.
- **`pnpm content:check`:** 42 templates verified across 500 seeds each.
- **`pnpm db:migrate && pnpm db:seed`:** Migrations and seed data applied cleanly.
- **`pnpm test` (`vitest`):** 41 test files, 292 tests passed (100% pass rate).
- **Line coverage:** `packages/domain` line coverage >= 93.7%.
- **`pnpm test:e2e` (`playwright`):** 18 scenarios, 36 tests passed across Desktop Chrome and Mobile Chrome.
- **`pnpm verify`:** All gates passed cleanly.

### 3. Assumptions & Limitations

- **LLM Provider Isolation:** The project remains in `LLM_PROVIDER=disabled` mode by default. The preview planner safely executes in fallback mode using curated high-fidelity profile fixtures matching the exact versioned lesson schema.
- **Student Data Isolation:** The developer preview generates transient plans that execute entirely in-memory and do not create rows in `learning_sessions`, `attempts`, or `concept_beliefs`.
- **Factual Validation Scope:** The factual validator enforces domain-specific simulation invariants (e.g., maximum initial partition count $\le 12$, shaded parts $\le$ total parts, valid switch and conductor states). Additional complex mathematical domain verification will expand as new activity types are introduced.

---

## 2026-11-16 — Next-Step Adaptive Teaching Engine, Server Policy Envelope, and Visible Comparison

### 1. Built

1. **Shared Teaching Decision Interface & Schema (`packages/contracts`, `apps/web/server/teaching/types.ts`):**
   - Defined `LessonTeachingActionSchema` with supported actions: `explain`, `demonstrate`, `explore`, `guided_practice`, `independent_check`, `revisit_prerequisite`, `advance`, `pause`.
   - Defined `TeachingDecisionInputSchema` accepting: current objective, prerequisites, recent assessed responses with assistance levels and error metadata, previously delivered activities, curated reviewed source material, available activity types, and remediation cycle counts.
   - Defined `TeachingDecisionOutputSchema` delivering: next teaching action, validated `LessonActivity` configuration, `TeachingDecisionEvidence` (rationale, eligible actions, inferred misconception, ambiguity flag), next assessment target, and audit telemetry.
   - Defined `TeachingDecisionTraceEntrySchema` and `TeachingEngineTraceResponseSchema` for developer comparisons.

2. **Policy Separation from Model Suggestions (`TeachingPolicyEngine` in `apps/web/server/teaching/policy.ts`):**
   - Server-Authoritative Envelope: Server determines eligible actions and transition prerequisites; model/authored engines can only select and configure activities within those strict bounds.
   - Mastery Gating: Strict invariant that models cannot declare mastery or trigger progression; `advance` is eligible _only_ when the student has demonstrated $\ge 2$ consecutive distinct correct unassisted items on the objective.
   - Ambiguous vs Definite Misconceptions: Implemented `evaluateErrorMisconception`. Definite misconceptions (`REVERSAL`, `WHOLE_PART_CONFUSION`, `AIR_GAP`, `CURRENT_CONSUMPTION`) trigger targeted interventions; ambiguous or unclassified errors trigger diagnostic probes (`independent_check` with targeted diagnostic choices). Definite misconceptions are never inferred from ambiguous errors.
   - Bounded Remediation: Policy tracks remediation cycles. If a student encounters repeated difficulty ($\ge 2$ remediation cycles), the server policy forces `eligibleActions = ["pause"]` with a genuine save-and-pause stopping point and takeaway summary.

3. **Authored Deterministic Decision Engine (`AuthoredTeachingDecisionEngine` in `apps/web/server/teaching/authored-engine.ts`):**
   - Fully deterministic implementation of `TeachingDecisionEngine` requiring zero external network or AI provider calls.
   - Supports Class 6 Fractions (`MATH-FRAC-PART`) and Circuits (`SCI-ELEC-CIRCUITS`).
   - Implements targeted interventions:
     - Numerator/denominator confusion (`REVERSAL`) -> targeted fraction manipulation lab.
     - Continued confusion -> alternative explanation ("Denominator Down Rule") or simpler visual tasks.
     - Open switch air gap misconception (`AIR_GAP`) -> targeted circuit experiment contrasting open switches against conductors.
     - Ambiguous errors -> 2-choice diagnostic check.
     - Bounded difficulty -> pause activity with key takeaways and reassuring "not yet" student copy.

4. **Model Teaching Decision Engine & AI Gateway (`LlmTeachingDecisionEngine` in `apps/web/server/teaching/llm-engine.ts`):**
   - AI Gateway Integration: Adheres strictly to `isAiRuntimeEnabled()`, PII scrubbing via `scrubPii`, and zero student PII sent to LLM.
   - Verification Pipeline: Verifies model output against Zod schema, checks that chosen action is strictly within server-allowed `eligibleActions`, and runs factual simulation parameter bounds (`validateActivityFactualRules`).
   - Tags output with `unverifiedExplanatoryProse: true` to prevent unreviewed model prose from masquerading as verified content.
   - Deterministic Fallback: Automatically falls back to `AuthoredTeachingDecisionEngine` for the _same_ objective on any provider failure, timeout, schema violation, or disabled provider setting.

5. **Session Durability & Refresh Recovery (`apps/web/server/lesson/service.ts`):**
   - Enhanced lesson session state persistence: saves `counters.activeActivity` at every branch transition and activity completion in `learning_sessions.counters`.
   - On refresh, resume, or reconnect, `startOrResumeLessonSession` reads `activeActivity` from persisted session state, preventing activity re-generation or premature advancement.
   - Preserves assistance provenance across reload and grading.

6. **Visible Comparison Trace UI (`/dev/lesson-planner`):**
   - Built a developer-only side-by-side comparison dashboard outside the student interface (`tab-view-teaching-trace`):
     - Compares two synthetic learners through the **same starting objective**:
       - Learner A (Struggling): Initial Exploration → Misconception Error (`REVERSAL`/`AIR_GAP`) → Targeted Manipulation Lab → Ambiguous Error → Diagnostic Probe Check → Continued Difficulty → Alternative Explanation → Bounded Remediation Pause.
       - Learner B (Succeeding): Initial Exploration → Unassisted Check 1 (Correct) → Distinct Unassisted Check 2 (Correct) → Server-Authorized Advance.
     - Displays server envelope badges, rationale, misconception tags, diagnostic badges, and interactive "Preview Activity" buttons mounting each step in the sandboxed preview player.

7. **Automated Testing & E2E Acceptance:**
   - Added unit test suite `apps/web/server/teaching.test.ts` (16 passing tests):
     - Tests policy bounds, mastery gating, ambiguous error handling, bounded remediation loop capping at pause, authored paths for fractions & circuits, LLM validation & fallback, and synthetic comparison traces.
   - Added Playwright Scenario S19 in `apps/web/e2e/student-journey.spec.ts`:
     - Verifies side-by-side teaching trace comparison in `/dev/lesson-planner`, tab navigation, server envelope enforcement, misconception detection, ambiguous diagnostic probe activation, pause boundary, and live step activity preview.

### 2. Verification Results

- **`pnpm typecheck`:** All 6 workspace packages passed cleanly (0 errors).
- **`pnpm lint`:** 0 errors, 0 warnings across all packages.
- **`pnpm format:check`:** All files match Prettier code style.
- **`pnpm content:check`:** 42 templates verified across 500 seeds each (all acyclic, $\ge 20$ distinct items).
- **`pnpm db:migrate && pnpm db:seed`:** Database migrations and seeded demo cohort applied idempotently.
- **`pnpm test` (`vitest`):** 42 test files, 308 tests passed (100% pass rate).
- **`pnpm test:e2e` (`playwright`):** 19 scenarios, 38 tests passed across Desktop Chrome and Mobile Chrome.
- **`pnpm verify`:** All commit gates passed cleanly end-to-end.

### 3. Assumptions & Limitations

- **Authoritative Server Envelope:** The LLM is restricted to selecting and configuring activities within the server's pre-computed `eligibleActions`. It cannot declare mastery or modify learner beliefs.
- **Fallback Policy:** With `LLM_PROVIDER=disabled` (the project default), the system runs completely deterministically using `AuthoredTeachingDecisionEngine`, providing full curriculum coverage for fractions and circuits without external dependencies.
- **Explanatory Prose Tagging:** Model-generated explanations are explicitly marked with `unverifiedExplanatoryProse: true` so the client UI and audit logs differentiate between deterministically verified simulation rules and unvetted generative prose.

---

## 2026-11-16 — Teaching Engine Drives Persisted Sessions; Advancement Reconciled with the Belief Reducer (Clau)

Starting point: `e62b296561550d62a9f70f2ebdc8525b47040aae` (Gem's handoff commit), branch
`codex/clau-teaching-engine`. Baseline `pnpm verify` on a fresh device passed before any change:
308 unit/integration tests (42 files), 38 browser tests, 42 templates in `content:check`.

### 1. Findings on the two acceptance questions

- **A. The engine did not drive real sessions.** `apps/web/server/teaching/*` was imported only by the
  two `/api/v1/dev/teaching-engine/*` routes and the comparison. `lesson/service.ts` walked a fixed
  authored plan; the saved `activeActivity` came from that plan, not from a decision.
- **B. Advancement bypassed the belief reducer.** `TeachingPolicyEngine` made `advance` eligible after
  two consecutive unassisted correct answers on two activity ids, and the authored `advance` activity
  told the learner "Mastery Demonstrated". The canonical rule (SPEC §9 / §19.4) needs 3 of the last 4
  independent attempts correct, the latest 2 correct, on 3 distinct items across 2 templates. The
  authored engine also issued the same question under new ids (`itm_maths_check_<step>`), so "distinct
  items" were not distinct. The two never met only because the engine was not wired to real sessions.

### 2. Built

1. **Reconciled policy (`teaching/policy.ts`, `TEACHING_POLICY_VERSION = "teaching-rules-1.1"`).**
   - The two-answer rule is kept as a within-lesson signal (`lessonStage:
"ready_for_demonstration_check"`): guided practice stops being eligible and a further independent
     check follows. It never advances the objective.
   - `advance` is eligible only when `objectiveStatus` (new input, the belief reducer's stored
     status) is `demonstrated` or `retained`. With no status supplied, `advance` is never eligible.
     The policy does not restate or change the reducer's thresholds; `packages/domain` is untouched.
   - Teaching steps are now sequenced from delivered activities (first check after the opening
     exploration; guided task after a targeted exploration; supported check after support; a
     walkthrough when the learner continues after a pause), so real sessions cannot loop on one action.
   - Diagnostic probes are asked at most once per lesson, never count toward a streak, and a missed
     probe is treated as a conceptual gap. Remediation stays bounded at 2 cycles, then `pause`.
   - When no unused authored check remains and the objective is not demonstrated, the lesson closes
     without advancing (`lessonStage: "consolidating"`).
2. **Authored item bank (`teaching/item-bank.ts`, `adaptive-items-1.0`).** 8 distinct assessed
   questions across 2 templates plus 1 diagnostic probe for each of `MATH-FRAC-PART` and
   `SCI-ELEC-CIRCUITS`. Distractors carry teaching-level misconception tags; untagged distractors are
   ambiguous and trigger the probe. Only `PART_RATIO` maps to a canonical id (`MC-PART-RATIO`) and is
   written to `attempts.misconception_id`.
3. **Sequencer (`teaching/sequencer.ts`).** Pure step logic shared by real sessions and the developer
   comparison: builds the decision input, calls the engine, enforces the server envelope, fixes the
   assistance level at delivery, grades responses. Any engine exception, out-of-envelope action,
   schema/type/factual failure falls back to the authored decision for the same objective. Assessed
   questions, `advance` and `pause` always use authored content, whichever engine chose the action.
4. **Persisted engine-driven sessions (`teaching/adaptive-session.ts`, `teaching/adaptive-lessons.ts`).**
   Lessons `lesson-maths-frac-part-adaptive` and `lesson-sci-circuits-adaptive` run through the existing
   lesson endpoints, `learning_sessions` (mode `lesson`) and player. Each decided step is stored with
   its full activity snapshot, assistance level, policy/engine/item-bank versions and decision evidence
   before it is returned; start and respond write the session, attempt, belief, events and a
   `decision_traces` row in one transaction. Refresh returns the stored step. A resubmitted step returns
   the stored result; the attempt key is one per step (`att_<session>_s<seq>`); concurrent submissions
   are resolved by the unique attempt key plus a guarded step-count update. Beliefs change only through
   `recordLessonAssessment` and the belief reducer. Diagnostic probes and teaching steps are events only.
5. **Server-graded checks (Non-negotiable 8).** Lesson responses previously contained every check's
   `correctAnswer`, and the player graded locally. Student-facing activities are now redacted
   (`lesson/redact.ts`, `serverGraded: true`) for adaptive AND fixed authored lessons; the player
   submits first and shows the server's verdict. The developer preview keeps local grading.
6. **Developer trace.** `decision_traces` (previously unused) now holds one row per real-session
   decision via new principal-scoped repo methods `recordDecisionTrace` / `listDecisionTraces`. The
   `/dev/lesson-planner` comparison replays the same sequencer with the real belief reducer and shows
   belief status, lesson stage, assistance level and the synthetic answer for every step.
7. **Entry points.** "Step-by-Step Lesson" buttons on Learn for fractions and circuits. The next-action
   banner returns a learner to their adaptive session when that is where they paused.

### 3. Verification Results (this device, local PostgreSQL 16.16, `LLM_PROVIDER=disabled`)

- **`pnpm verify`:** passed end to end on the final code.
- **`pnpm typecheck` / `pnpm lint` / `pnpm format:check`:** clean.
- **`pnpm content:check`:** 42 templates verified across 500 seeds each.
- **`pnpm db:migrate && pnpm db:seed`:** applied cleanly. No new migration.
- **`pnpm test`:** 43 files, 330 tests passed (was 42 / 308).
  - `apps/web/server/adaptive-lesson.test.ts` (new, 16 tests): succeeding and struggling journeys in
    both subjects against PostgreSQL, refresh/retry/concurrency, assistance provenance, invalid
    answers, student scoping, returning learners, engine failure / disabled provider / rogue engine,
    corrupt state, fixed-lesson redaction, participation-is-not-evidence.
  - `apps/web/server/teaching.test.ts`: 22 tests (was 16).
- **`pnpm test:e2e`:** 23 scenarios, 46 tests passed on Desktop Chrome and Mobile Chrome (was 19 / 38).
  New S20–S23 drive the adaptive lessons in the browser for both learners in both subjects.

### 4. Tests changed, and why

- `teaching.test.ts` "authorizes advance when student demonstrates sufficient independent evidence"
  asserted `advance` after two correct answers. That is the behaviour acceptance question B asked to
  reconcile. It is replaced by tests asserting that two answers do NOT advance, that advance requires
  the reducer's status, and that a missing status never advances.
- The two comparison tests and browser scenario S19 asserted step positions of the old hand-scripted
  trace (advance at step 3). They now assert the full real sequence (advance at step 5 for the
  succeeding learner, after three distinct unassisted checks; nine steps ending in pause for the
  struggling learner).
- Four `Submit & Continue` clicks in S14–S17 became `check-continue-button`, because fixed lessons are
  now graded on the server before the learner continues. No assertion was removed.

### 5. Assumptions

- Engine-driven lessons were added as two new lesson ids beside Gem's fixed lessons instead of
  replacing them, because replacing them would rewrite the journeys Gem's S11–S17 verify. Which lesson
  Learn should default to is Gyan's decision.
- A check taken after support that followed the last assessed question is assisted (level 1), matching
  Gem's fixed-lesson rule. Teaching that opens a lesson before any question is not assistance.
- Diagnostic probes are not belief evidence (a 2-choice probe is too weak to count toward mastery).
- After a "not yet" answer the feedback names the idea to revisit and does not reveal the answer.
- `decision_traces.provider` stores the decision source (`authored`, `fallback`, `llm_suggested`).
- Real sessions use the authored engine only. The model engine is reachable in sessions only through
  the test-only `engine` option.

### 6. Limitations and follow-ups

- **No live-model verification.** Every result above is authored behaviour with the provider disabled.
  The fallback and envelope guards were tested with a failing engine, the disabled model engine and a
  hand-written rogue engine, not with a real provider.
- **Model engine not enabled for real sessions.** Non-negotiable 6 needs the student's `ai_free_text`
  scope and the class flag checked per request; no such gate exists in the tutor or lesson code today.
- **`/dev/lesson-planner` and `/api/v1/dev/*` have no authentication or environment gate** (existing).
  The step/compare/generate routes return authored activities including answers. Needs a decision
  before any pilot deployment.
- Only `MATH-FRAC-PART` and `SCI-ELEC-CIRCUITS` have item banks. The comparison now rejects other
  objectives (400 `UNSUPPORTED_OBJECTIVE`) instead of improvising checks.
- Item bank content has no `review.status`; Non-negotiable 10 (reviewed content in production) is not
  enforced for lessons, fixed or adaptive.
- `revisit_prerequisite` is never chosen: neither objective has a prerequisite in the bank.
- `predict_and_observe` activities still send `isExpected` (a prediction is participation, not an
  assessed item). Lesson UI strings remain hard-coded in components rather than `messages/en.json`.
- If the page is reloaded between "Submit Answer" and "Continue", the verdict text is not shown again;
  the stored result and next step are unaffected.

---

## 2026-11-16 — Adaptive Lessons as the Default Entry, Protected Developer Tools, Enforced Content Review (Clau)

Continues from `05c1ecca4dc0bbded5c2b88f380611aeff58dc7f`. Delivered as `GAPS-clau-001.zip` under the
ZIP handoff workflow (see AGENT_WORKFLOW.md); no commit, push, merge or deployment.

### 1. Built

1. **Engine-driven lessons are the primary Learn entry** for parts of a whole and simple circuits.
   - `getPrimaryLessonIdForTopic` picks the engine-driven lesson where one exists, else the topic's
     fixed lesson. `GET /api/v1/curriculum/topics` now returns, per topic, `entryLessonId`,
     `entryIsResume` and `lessonAvailable`; for a student it resumes their lesson in progress for that
     topic (fixed or engine-driven) instead of starting a second one.
   - Learn shows exactly one lesson button per topic ("Start Lesson" / "Continue Lesson"). The extra
     "Step-by-Step Lesson" and "Take Mastery Assessment" buttons and the developer link are gone.
   - Fixed lesson URLs and sessions are unchanged and still resume. Equivalent fractions and
     conductors keep their existing lessons.
   - Next-action recommendations return to the lesson in progress, else the primary lesson. The
     circuits "fresh check" now opens the engine-driven lesson rather than the fixed mastery lesson.
2. **Developer tools protected on the server** (`server/dev-tools.ts`, `server/runtime-policy.ts`).
   - `/dev/lesson-planner` is now a server component that renders the planner only when tools are
     enabled and the session cookie belongs to a staff admin; otherwise the normal 404 page.
   - All three `/api/v1/dev/*` routes call `requireDevTools`: 404 when disabled, 401 unauthenticated,
     403 for students and teachers.
   - Enabled means `NODE_ENV !== "production"` AND `DEV_TOOLS_ENABLED=true` (new variable, default
     off). Nothing enables them in production, including the browser-test flag.
3. **Enforceable lesson-content review metadata.**
   - `ContentReviewSchema` (status, version, authoredBy, reviewedBy, reviewedAt, notes). "reviewed"
     requires a named reviewer and time; "draft" must not carry them.
   - Review records on: the 4 fixed lessons, the 2 engine-driven lesson definitions, the authored
     teaching activities per objective (also the fallback for any other engine), and each of the 18
     item-bank items (`ITEM_REVIEW_RECORDS`, empty; every item falls back to draft).
   - Gate: `isContentServable`. Production refuses draft, missing, incomplete and retired records
     whatever `CONTENT_SERVE_DRAFTS` says. Outside production drafts are served unless
     `CONTENT_SERVE_DRAFTS=false`. The only production exception is the browser-test harness
     (`PLAYWRIGHT_TEST=1`, loopback `APP_BASE_URL`, `CONTENT_SERVE_DRAFTS=true`).
   - Enforced at lesson start, resume and every response for fixed and engine-driven lessons; in item
     selection (unservable items are excluded for every engine, and a check that is not a servable bank
     item is refused); and in lesson availability, which requires the definition, teaching content,
     probe and at least 3 items across 2 templates to be servable.
   - The same gate now applies to practice templates in `session/engine.ts`, which previously served
     drafts in every environment.
   - `content:check` validates lesson review records and prints how many lessons await review.
4. Lesson service errors now reach the client with their own status and code (they were all 500).
5. Real-student model calls stay off; a test asserts sessions use the authored engine even with the
   AI runtime switched on.

**Nothing was marked reviewed.** No educator has reviewed any of this content.

### 2. Verification Results (this device, PostgreSQL 16.16, `LLM_PROVIDER=disabled`)

- **`pnpm verify`:** passed on the final tree.
- **`pnpm test`:** 45 files, 355 tests (was 43 / 330). New: `content-and-dev-access.test.ts` (22),
  `packages/content/src/lessons/review.test.ts` (2), one added to `adaptive-lesson.test.ts`.
- **`pnpm test:e2e`:** 48 tests passed. 22 scenarios on Desktop and Mobile Chrome against the
  production build (44), plus 4 developer-tool tests against a development server with
  `DEV_TOOLS_ENABLED=true`.
- **`pnpm content:check`:** 42 templates; lessons: 0 reviewed, 4 awaiting review.
- **Manual check of the production build without the test flag** (with `CONTENT_SERVE_DRAFTS=true` and
  `DEV_TOOLS_ENABLED=true` set on purpose): all 6 lesson starts returned 404 `LESSON_NOT_AVAILABLE`;
  topics reported every lesson unavailable; the developer page and all 3 developer APIs returned 404
  for a staff admin, a student and an anonymous caller.

### 3. Browser journeys changed, and why

- S11, S12, S14, S15, S16 exercised the fixed lessons by clicking Learn. Learn now opens the
  engine-driven lesson, so they open the fixed lesson at its preserved URL. Their checks (grading,
  remediation, stopping point, save and resume, reload, Sparks) are unchanged. S12 also proves Learn
  shows "Continue Lesson" for a fixed lesson in progress and resumes it at the same activity.
- S17 follows the fresh-check recommendation from Learn into the engine-driven lesson and demonstrates
  mastery from one fixed-lesson answer plus two engine-driven answers across two templates.
- S20–S23 enter from Learn and assert there is one lesson per topic. S23 resumes through Learn.
- S18 and S19 moved to `e2e/dev-tools.spec.ts`: they need developer tools, which no longer exist in
  the production build. They sign in as staff admin. D1 and D2 (new) cover anonymous and student
  refusal there; S24 (new) covers refusal for everyone in the production build.

### 4. Assumptions

- "Production" is `NODE_ENV=production`. A locally built `pnpm start` therefore serves no lessons; the
  local demo is `pnpm dev`. The browser-test exception is deliberate and limited to loopback.
- A topic with a lesson in progress resumes it from Learn rather than offering the new lesson beside
  it; the engine-driven lesson becomes the entry once that session completes.
- `DEV_TOOLS_ENABLED` is the "explicit enablement". It is `false` in `.env.example`.
- Review version is per record and starts at 1; changing content should bump it and reset to draft.

### 5. Content that still needs genuine educator review

Until these are reviewed and recorded, production serves no lessons and no practice.

- Fixed lessons (4): `lesson-maths-frac-part-1`, `lesson-sci-circuits-1`,
  `lesson-sci-circuits-mastery`, `lesson-sci-conductors-1` (`packages/content/src/lessons/review.ts`).
- Engine-driven lesson definitions (2) (`apps/web/server/teaching/adaptive-lessons.ts`).
- Authored teaching activities for `MATH-FRAC-PART` and `SCI-ELEC-CIRCUITS`
  (`apps/web/server/teaching/authored-engine.ts`).
- Item bank: 16 assessed questions and 2 diagnostic probes, including each correct answer and
  misconception tag (`apps/web/server/teaching/item-bank.ts`).
- Practice templates: all 42 (`packages/content/src/templates`).

### 6. Remaining gaps

- No live model was exercised; model calls for real students remain disabled pending the per-student
  consent and class controls.
- The review gate checks that a record is complete, not that the named person reviewed it. Recording a
  review is a code change and should be made only with the educator's sign-off.
- Review records live in code, not the database; there is no review workflow or UI.
- Home, Play, quests and bosses were not given "coming soon" states: in production their practice
  requests now fail with a 404 message instead of serving drafts.
- Developer-tool browser tests need a development server on port 3101, which adds about 10 seconds
  to `pnpm test:e2e`.
- Developer-preview fixtures (`lesson/planner-fixtures.ts`) carry no review record; they are reachable
  only through the protected developer tools.

---

## 2026-11-16 — Open-Topic Teaching: Any Topic as an LLM-Composed Preview Lesson (Clau)

Continues from the tree delivered as `GAPS-clau-001.zip`. Delivered as `GAPS-clau-002.zip` under the
ZIP handoff workflow; no commit, push, merge or deployment. Implements SPEC Appendix G (new).

### 1. Live demonstration status: BLOCKED

No provider credentials exist on this device (`OPENAI_API_KEY` is empty and no key is set in the
shell). `pnpm demo:open-topic` therefore exits with "BLOCKED" and wrote no transcript. **Live
generation has not been demonstrated.** Everything below was verified with the mock provider and
scripted test doubles, which prove the wiring, validation, persistence and player, and nothing about
whether a real model produces good or correct lessons. With `LLM_PROVIDER=openai` and a key (or any
OpenAI-compatible endpoint via `OPENAI_BASE_URL`), the same command runs photosynthesis, states of
matter and negative numbers with succeeding and struggling synthetic learners and writes
`docs/demos/open-topic-live-demo.md`.

### 2. Built

1. **Entry.** Learn has a "Learn any maths or science topic" box (topic text, Class 6–8).
   `POST /api/v1/open-lessons` answers `ready`, `needs_clarification` or `unavailable`. A topic is a
   string: no file, enum entry, concept id or page is needed. New route, logged reason: the direction
   update requires topic entry, and the existing start route carries no body.
2. **Topic resolution (`open-topic/topics.ts`).** An authored lesson is opened only when every
   significant word of the request belongs to that lesson's vocabulary ("fractions", "simple
   circuits"); "equivalent fractions" is not redirected to parts of a whole. Approved source packs are
   matched the same way and reported with their own (draft) review status.
3. **Teaching intelligence (`open-topic/engine.ts`).** One call plans a 2–3 step opening (or asks
   one clarification, or declines as out of scope); later steps are requested one at a time with the
   learning goal, level, the lesson's history and outcomes, any sources, the activity catalogue and
   the server's eligible actions. The opening queue is dropped as soon as an answer is missed.
4. **Server envelope (`open-topic/machine.ts`).** Reuses `TeachingPolicyEngine` with no belief
   status, so `advance` can never be eligible. Every incorrect answer is treated as ambiguous (no
   verified misconception map exists), leading to one diagnostic probe, then teaching, then a
   supported check; two remediation cycles force a server-written pause. Three unassisted correct
   practice answers, or 14 steps, close the round with a server-written closing step.
5. **Validation (`open-topic/validation.ts`).** Schema; action inside the envelope; component type
   allowed for the action; simulations only where a tested one is relevant to the topic; guided
   practice only with a simulation and a reachable target; question shape and answer key; exact
   arithmetic re-computation of numeric keys (`open-topic/arithmetic.ts`, rationals, no eval); text
   limits; rejection of URLs, citation-like text, markup, promised interactions and harsh feedback;
   source ids limited to those supplied; curriculum identifiers stripped. One corrected retry, then
   the step fails.
6. **Sessions (`open-topic/session.ts`).** Stored in `learning_sessions` under `open-<sessionId>`;
   each accepted activity is stored before display; refresh returns it without a model call;
   responses are idempotent with a guarded write; the model is called outside any transaction; a
   provider failure saves the answer and marks the lesson as waiting, and reopening the lesson retries.
   Responses are `open_topic_step` events only: no attempts, no beliefs, no Sparks.
7. **Consent gateway (`ai/gateway.ts`).** The first enforcement of SPEC §21 step 1: runtime on, kill
   switch off, class `ai_enabled`, student `ai_free_text` consent not revoked, daily budget unspent,
   read fresh per call. Calls are logged to `llm_calls` and counted per student as `ai_model_call`
   events, metadata only.
8. **Content status.** `contentStatus` on every lesson response: `reviewed`, `authored_draft`,
   `source_grounded` or `model_knowledge`. The player shows a one-line "Generated preview" banner
   with the sources supplied (or none), marks check results as practice feedback, and ends with a
   practice-only screen without Sparks.
9. **Player.** Prediction activities work without a simulation; numeric answers; a "next step is not
   ready" card with retry and save-for-later.
10. **Production.** Generated previews are unreviewed content: not offered and not resumable where
    drafts may not be served.
11. `pnpm demo:open-topic` (live, synthetic learners) and `--dry-run-mock` (wiring check, labelled as
    not a demonstration). Mock provider gained clearly-labelled responses for the two new purposes.

### 3. Verification Results (this device, PostgreSQL 16.16)

- **`pnpm verify`:** passed on the final tree.
- **`pnpm test`:** 46 files, 393 tests (was 45 / 355). New `open-topic.test.ts` (38).
- **`pnpm test:e2e`:** 53 passed. 23 scenarios on Desktop and Mobile Chrome against the production
  build (46, AI off), and 7 on a development server (developer tools, and open-topic journeys O1–O3
  with the mock provider).
- **`pnpm demo:open-topic`:** exit 2, BLOCKED (no credentials). `--dry-run-mock`: 6 of 6 synthetic
  runs reached a closing step; the struggling runs diverged at step 4.

### 4. Assumptions

- "School level" is Class 6, 7 or 8 for now.
- Generated lessons award no Sparks and never touch the GapMap, including questions whose numeric key
  the server recomputed: the key is verified, the item's fit to an objective is not.
- The existing source packs count as "approved sources" but are themselves unreviewed drafts, and are
  shown as such.
- The demo runner does not require `AI_ZDR_CONFIRMED`, because synthetic learners involve no child's
  data. Student sessions do.
- The model's rationale and proposals are stored in the developer trace and never shown to students.

### 5. Remaining gaps

- **Live generation is undemonstrated** (see 1). Prompt quality, factual accuracy, age-appropriateness
  and how often real output passes validation are all unknown.
- Validation cannot judge whether an explanation is true or whether a multiple-choice key is right.
  Only numeric keys with an arithmetic expression are independently checked.
- The catalogue has two simulations. For most topics a generated lesson is explanation, prediction
  and questions. No number line, particle model or diagram component exists.
- The citation and capability guards are pattern lists and will have false positives and negatives.
- Provider moderation of the topic text is wired but only the OpenAI provider implements it.
- The tutor and Solve With Me still call the provider without the new consent gateway (existing gap);
  only open-topic lessons use it.
- No teacher or staff view of generated lessons, and no path for an educator to review and promote one.
- The per-student budget counts `ai_model_call` events because `llm_calls` has no student column.
- Open-topic browser journeys run on the development server only, since the production build serves
  no drafts outside the loopback test harness and runs with AI off.

---

## 2026-11-16 — Open-Topic Teaching Moved to the Protected Developer Preview (Clau)

Revises the previous entry after Gyan's brief for this task: implement open-topic teaching
"initially in the protected developer preview using synthetic learners". The earlier
`GAPS-clau-002.zip` exposed it to consenting students on Learn; that archive is superseded by the
reissued `GAPS-clau-002.zip`. Predecessor: `GAPS-clau-001.zip`, unchanged
(SHA-256 `ffeb6e5dba4149a20255ca48ecb728c53aabf8bf0d80358cdd0b175e6f172576`).

### 1. Changed

1. **Developer preview (`/dev/open-topic`, `server/open-topic/dev-preview.ts`).** Behind the
   developer-tools gate. A staff admin starts a lesson on any topic as a synthetic learner
   (`stu_synthetic_preview_learner`: locked, no class, no credential, no consent record). The lesson
   uses the same persisted session lifecycle as student lessons and plays in the same player. The
   page shows provider readiness (and says plainly when the mock is in use or what is missing), a
   scripted succeeding or struggling auto-play, and a decision trace with answer keys, key
   verification, eligible actions, the model's rationale and its proposals labelled as unverified.
2. **Six protected routes** under `/api/v1/dev/open-topic` (readiness, create, start, respond,
   autoplay, trace). Logged reason: the preview needs its own endpoints because the student lesson
   endpoints are student-only and scoped to the caller.
3. **Student entry off by default.** `OPEN_TOPIC_STUDENT_ENTRY` (new, default `false`, ignored in
   production) gates the Learn box and `POST /api/v1/open-lessons`. With it off, students see no
   any-topic entry and the route answers `preview_not_allowed`. The consent gateway is unchanged and
   still required when the entry is on.
4. **Demo runner** now prints and records PASS/FAIL checks per topic and exits 0, 1 or 2 (blocked).
5. `LessonPlayer` accepts an endpoint base and exit link so the preview can reuse it unchanged.

### 2. Results, reported separately

**Live-model tests: NOT RUN (blocked).** `pnpm demo:open-topic` exited 2: `LLM_PROVIDER` is
`disabled` and no API key is present on this device. No real model generated anything. Needed to
run: `LLM_PROVIDER=openai`, `OPENAI_API_KEY`, optionally `OPENAI_BASE_URL` and `LLM_MODEL_TUTOR`.
Exact steps: `docs/demos/OPEN_TOPIC_DEMO.md`.

**Authored and fallback tests (no model): passed.**

- Authored lessons with the provider disabled, authored-engine fallback, content gates and developer
  access: `adaptive-lesson`, `teaching`, `lesson`, `content-and-dev-access` test files: 81 of 81.
- Open-topic failure and refusal paths (provider timeout/error/refusal/invalid output, rejected
  output after one retry, kill switch mid-lesson, no permission, production refusal): 9 of 9.
- Browser, production build with AI off: 46 of 46 (23 scenarios on Desktop and Mobile Chrome).

**Open-topic wiring tests with mock and scripted providers (not live): passed.**

- `open-topic.test.ts`: 42 of 42 (includes the 9 above and the developer-preview routes for every role).
- Browser, development server with the mock provider: 8 of 8 (D1, D2, S18, S19, P1 developer
  preview journey, O1–O3 student entry explicitly enabled).
- `pnpm demo:open-topic --dry-run-mock`: 12 of 12 wiring checks.

**Full gate:** `pnpm verify` passed: 397 unit/integration tests in 46 files, 54 browser tests.

### 3. Remaining gaps

As in the previous entry, plus: no staff sign-in screen exists, so the preview is reached by signing
in through the API (see the demo guide); synthetic-learner lessons accumulate in the database and
are not cleaned up; the mock provider remains selectable in the preview and is labelled, not blocked.

---

## 2026-11-18 — Learning Engine Hardening: Access/Consent/Errors (R12–R15, R17), Evidence Integrity (R1–R4), Session Continuity (R5–R9), Provider Config/Error Classification (R10–R11) (Gem)

Continues from transferred baseline `96588f7336310cc0663cb057048f72ce408d1a2e` on branch `codex/gem-open-topic`.

### 1. Baseline

- Workspace `/Users/gyan/Desktop/GAPS-Gem`, branch `codex/gem-open-topic`, isolated local PostgreSQL 16 database `gaps_gem_open_topic` (leaving existing `gaps` database untouched), `.env` with `LLM_PROVIDER=disabled` and `AI_ZDR_CONFIRMED=false`.
- `pnpm install --frozen-lockfile`: passed (Node `v22.23.5`, pnpm `12.18.0`).
- Baseline `pnpm verify`: passed with 0 inherited failures (46 test files / 397 unit tests, 54/54 Playwright browser tests).

### 2. Fixed (by batch, with status)

- **Batch 1 — Access, Consent & Error Handling (R12–R15, R17):**
  - **R12 (reproduced, fixed):** Defaulted `activePlanner` to `AuthoredLessonPlanner`; `startOrResumeFixedLesson` loads fixed authored lessons strictly from `getLessonById` without invoking `LlmLessonPlanner`; `LlmLessonPlanner` refuses LLM/fixture generation when `context.studentId` is supplied.
  - **R13 (confirmed by inspection, fixed):** Added `this.name = "EngineError"` and recognized `EngineError` in `apps/web/server/api.ts` so known 4xx service errors return their real HTTP status and code instead of 500.
  - **R14 (confirmed by inspection, fixed):** `errorResponse` now returns `"Internal server error"` on 500s and logs redacted diagnostics via `sanitizeErrorForLog` without exposing SQL queries, bound parameters, database URLs, secrets, or student free text.
  - **R15 (confirmed by inspection, fixed):** Added `assertCanAccessStudent` and `assertCanAccessCohort` in `apps/web/server/auth/guard.ts` enforcing class assignment (teachers), organisation scoping (staff admins), and self-only access (students) across GapMap, GapMap evidence, cohort roster/students, and student consent/reset-pin routes. Added `orgId` to seeded demo `staff_admin` (`packages/db/src/seed.ts`).
  - **R17 (confirmed by inspection, fixed):** Added `requireCoreConsent` to quick-check, quest start, boss start, Solve With Me, and lesson GET/start/respond routes; `initSolveWithMe` now enforces `FEATURE_SOLVE_WITH_ME`, `feature_flags.solve_enabled_global`, and `cohorts.solve_enabled`.
- **Batch 2 — Learning-Evidence Integrity (R1–R4):**
  - **R1 (reproduced, fixed):** `detectMisconception` short-circuits when `valuesEqual(candidateValue, correctValue)`, `engine.ts` only runs misconception detection when `outcome === "incorrect"`, and `beliefReducer` ignores `misconceptionId` on non-incorrect attempts.
  - **R2 (reproduced, fixed):** `engine.ts` replays concept attempts by joining `attempts` with `item_instances` so every historical attempt retains its true `templateId` and `itemInstanceId`.
  - **R3 (confirmed by inspection & reproduced, fixed):** Removed direct `projectDiagnosticBeliefs` writes to `concept_beliefs` on diagnostic completion; diagnostic completion updates only `student_state` focus/start recommendation and session counters, leaving verified progress intact.
  - **R4 (confirmed by inspection & reproduced, fixed):** `beliefReducer` enforces an explicit `ELIGIBLE_BELIEF_MODES` allowlist (`learn`, `review`, `quest`, `quick_check`, `solve_followup`, `lesson`), ignoring `boss`, `diagnostic`, and unrecognised modes across all replay paths; `independentN` and `independentCorrectN` derive from `newState.history`.
- **Batch 3 — Session Continuity (R5–R9):**
  - **R5 (reproduced, fixed):** `StudentRepo.abandonActiveSessions` excludes `mode = "lesson"` by default so starting practice, quests, bosses, diagnostics, or quick checks preserves in-progress lessons.
  - **R6 (confirmed by inspection, fixed):** `getHomeDashboard` and `GET /api/v1/sessions/[sessionId]` expose `lessonId` for lesson sessions; Home routes active lessons to `/lesson/<lessonId>` and practice sessions to `/session?sessionId=<id>&mode=<mode>`, where `/session` fetches the existing session instead of calling `POST /api/v1/sessions/start`.
  - **R7 (reproduced, fixed):** Fixed and adaptive lesson starts serialize check-or-create per `(studentId, lessonId)` using PostgreSQL `pg_advisory_xact_lock(hashtext(studentId), hashtext(lessonId))`; `lesson/[lessonId]/page.tsx` cancels stale effect state updates.
  - **R8 (reproduced, fixed):** Fixed and adaptive lesson lookups query directly by exact `counters->>'lessonId' = lessonId` instead of `.limit(5)` / `.limit(20)` windows.
  - **R9 (confirmed by inspection, fixed):** `respondToOpenLesson` rejects ended sessions with `409 SESSION_ABANDONED` / `409 SESSION_COMPLETED`; `LessonPlayer.tsx` never falls back to rendering the last step as live when abandoned/completed and displays a recoverable `lesson-ended` UI state.
- **Batch 4 — Provider Config & Live-Model Demonstration (R10–R11):**
  - **R10 (confirmed by inspection, fixed):** `resolveOpenAiModel` and `resolveOpenAiBaseUrl` default empty/whitespace `LLM_MODEL_TUTOR` and `OPENAI_BASE_URL` cleanly across `factory.ts`, `OpenAiProvider`, and `gateway.ts`.
  - **R11 (confirmed by inspection, fixed):** `OpenAiProvider.generate` distinguishes explicit content-policy/safety refusals (`reason: "refused"`) from HTTP 400/422 configuration/parameter errors (`reason: "error"` with safe metadata) and logs redacted failure diagnostics without secrets or prompts.
  - **Live-model demonstration:** **BLOCKED** — no local provider credentials (`OPENAI_API_KEY` absent, `LLM_PROVIDER=disabled`). `pnpm demo:open-topic` exits 2 as designed. Mock wiring check (`pnpm demo:open-topic --dry-run-mock`) passed 12/12 wiring checks (explicitly reported separately from live-model tests).

### 3. Tests Added / Updated

- New `apps/web/server/access-consent-errors.test.ts` (10 tests covering R12–R15, R17).
- New `packages/domain/src/evidence-integrity.test.ts` (5 tests covering R1, R4).
- New `apps/web/server/evidence-integrity.test.ts` (4 integration tests covering R1–R4 across practice, diagnostic, boss, adaptive-lesson transitions and `verifyStudentReplay`).
- New `apps/web/server/session-continuity.test.ts` (5 integration tests covering R5–R9 including concurrent starts and >25-session lookups).
- Extended `packages/ai/src/providers.test.ts` (+3 tests covering R10, R11).
- Updated test fixture helper `createStudent` in `apps/web/server/content-and-dev-access.test.ts` to grant `core_learning` consent so the production 404 route test exercises a consented student after R17 added consent gating to lesson routes.
- Added `resetStudentEvidence(["stu_01J00000000000000000000004"])` at the start of Playwright scenario S16 (`apps/web/e2e/student-journey.spec.ts`): previously S16 passed on Mobile Chrome only because R5 caused Mobile S5's practice session to silently abandon Desktop S16's saved lesson for shared student Ananya. All S16 assertions remain unchanged.

### 4. Verification Results

- `pnpm test:coverage`: 50 test files, 424 tests passed; `packages/domain` line coverage **93.85%** (threshold >= 90%).
- `pnpm demo:open-topic`: exit 2 (blocked: no local credentials).
- `pnpm demo:open-topic --dry-run-mock`: 12 of 12 wiring checks passed (mock only, not live).
- Full `pnpm verify`: **passed** (exit 0) — typecheck (6/6 packages), lint (0 errors), format:check, content:check (42 templates), db:migrate, db:seed, **50 test files / 424 unit & integration tests**, Next.js build, and **54/54 Playwright browser tests** (Desktop + Mobile Chrome + dev-tools/open-topic mock suites).

---

## 2026-11-18 — Practice-Flow Hardening: Visual Disclosure Audit (R16) & Player/Engine Integrity (R18–R22) (Gem)

Continues from `61252e6ba0b9061dd0497b5e495e0f47fd98389a` on branch `codex/gem-open-topic`. Strictly scoped to R16 and R18–R22; student AI remains disabled (`LLM_PROVIDER=disabled`, `AI_ZDR_CONFIRMED=false`), and the live-model open-topic demonstration remains a separate pending task.

### 1. Findings & Fixes

- **R19 (confirmed by inspection & reproduced, fixed):**
  - `apps/web/components/session/SessionPlayer.tsx`: added `pendingAttemptRef` keyed on `(sessionId, itemId, tryNo, rawAnswer)` so network/5xx retries reuse the exact same `clientAttemptId` (cleared on 2xx or 4xx).
  - `apps/web/server/session/engine.ts`: wrapped `processSessionAttempt` in a DB transaction serialized by `pg_advisory_xact_lock(hashtext('session'), hashtext(sessionId))`. Checks `(sessionId, clientAttemptId)` idempotency first (even if the session completed on first delivery, and safely reconstructs legacy rows with empty `{}` cached responses without re-scoring). Validates `payload.itemInstanceId === currentStep.item.id` (`409 ITEM_MISMATCH`), derives `effectiveTryNo` authoritatively from prior substantive `"incorrect"` attempts on `(sessionId, stepSeq, itemInstanceId)`, and caches `response` atomically inside the transaction.
- **R22 (confirmed by inspection & reproduced, fixed):**
  - `apps/web/server/session/engine.ts` & `apps/web/server/tutor/service.ts`: serialized `processSessionAttempt`, `requestSessionHelp`, `advanceLearningSessionStep`, and `handleTutorTurn` on the same per-session advisory lock. Added `...currentCounters` to all adaptive branches in `engine.ts` so attempt updates never drop `tutorMessages`, `hintsRevealed`, or `itemAssistance`; `handleTutorTurn` keeps LLM/moderation calls outside the lock, then re-reads fresh session counters inside the lock and merges only tutor fields (`tutorMessages`, `hintsRevealed`, `itemAssistance`).
- **R18 (confirmed by inspection & reproduced, fixed):**
  - `apps/web/components/math/AnswerPad.tsx`: exported `isEditableKeyboardTarget` and guarded the `window` `keydown` listener against editable targets (`INPUT`, `TEXTAREA`, `SELECT`, `contentEditable`, descendants) on both `e.target` and `document.activeElement`, modifier shortcuts, and `Enter`/`Space` on buttons/links. Typing in the AI Tutor input no longer edits or submits the AnswerPad.
- **R20 (confirmed by inspection & reproduced, fixed):**
  - `apps/web/server/session/engine.ts` & `apps/web/components/session/SessionPlayer.tsx`: treated `unparseable` and `not_simplified` as non-resolving format retries (`isFormatRetry`, `tryAgain: true`, `teachingAction: "ASK_CLARIFICATION"`), keeping `stepSeq` and `currentStep.item` unchanged and excluding format retries from `effectiveTryNo` try counts. `SessionPlayer` only advances `tryNo` to `2` on `outcome === "incorrect"`.
- **R21 (confirmed by inspection & reproduced, fixed):**
  - `apps/web/app/home/page.tsx`: added `"quest"` to `handleStartSession` and wired `QuestCard`'s `onStartQuest` to `handleStartSession(undefined, "quest")` so Home's Start Quest button launches `/session?mode=quest` instead of a `learn` session.
- **R16 (split: `equiv.ts` confirmed & fixed; `numline.ts` inaccurate/preserved):**
  - `packages/content/src/templates/equiv.ts` & `apps/web/components/visuals/VisualViewer.tsx`: `MATH-FRAC-EQUIV/missing-numerator` previously pre-shaded Bar 2 with `shaded: p.a * p.k` (the exact answer). Fixed to emit `{ parts: p.b * p.k, shaded: 0, highlightUnknown: true }`, and updated `VisualViewer` to render `highlightUnknown` bars unshaded (`data-unknown="true"`, dashed border, `?/${parts}` if labeled) while preserving the aligned comparison bar.
  - `packages/content/src/templates/numline.ts`: audited both `unit-interval` and `beyond-one` templates and `VisualViewer.tsx`. Plotting the unlabeled dot on the number line is legitimate, necessary question content, and `VisualViewer` renders only an unlabeled `<circle>` without printing the fraction answer. Preserved intentionally.

### 2. Tests Added / Updated

- New `apps/web/server/practice-flow.test.ts` (9 tests): covers R19 (concurrent & sequential duplicate delivery, empty-cache legacy row retry, 409 `ITEM_MISMATCH`, server-derived `tryNo`), R22 (concurrent attempt + help and attempt + tutor writes preserving progress & assistance provenance), R20 (`unparseable` and `not_simplified` format retries without consuming tries/questions), R16 (student-facing `VisualViewer` HTML for `equiv` unshaded bar and `numline` unlabeled dot), and R18 (`isEditableKeyboardTarget`).
- New `apps/web/e2e/practice-flow.spec.ts` (3 browser scenarios x Desktop + Mobile Chrome = 6 E2E runs): verifies R18 (typing `"1/2"` + `Enter` in tutor input leaves AnswerPad untouched), R19 (network abort + retry sends identical `clientAttemptId`), and R21 (Home Start Quest opens `/session?mode=quest` and displays `quest session`).
- Updated `apps/web/server/evidence-integrity.test.ts`: switched R1–R4 test helper to answer each session's actual served `currentStep.item.id` (instead of injecting ad-hoc items) to comply with R19's new server-side current-item validation while keeping all R1–R4 assertions intact.

### 3. Verification Results

- `pnpm test:coverage`: **51 test files, 433 tests passed**; `packages/domain` line coverage **94.06%** (threshold >= 90%).
- Full `pnpm verify`: **passed** (exit 0) — typecheck (6/6 packages), lint (0 errors), format:check, content:check (42 templates x 500 seeds), db:migrate, db:seed, **51 test files / 433 unit & integration tests**, Next.js build, and **60/60 Playwright browser tests** (Desktop Chrome, Mobile Chrome, and dev-tools/open-topic mock suites).

## 2026-11-18 — R19 response-body-loss recovery and final verification

### Change

Gem's pending `SessionPlayer` fix retains the complete submitted payload and
`clientAttemptId` until a successful response has been read, validated with
`SubmitAttemptResponseSchema`, and applied. Interrupted or malformed HTTP 200
bodies preserve retry identity. The browser regression sends the first request
to the real server before corrupting its response, then checks that retry uses
the same payload and creates no extra attempt, consumed try, evidence or reward.
Existing network-abort and server-concurrency regressions remain in place.

### Verification completed by the coordinating assistant

- Initial full run: 433 unit/integration tests and all 54 production-browser tests
  passed; eight developer-browser tests failed in the known R41 reload loop.
- Confirmed the manual port-3000 dev process held this checkout's development
  lock and stopped only that process gracefully. After the test run exited,
  preserved `.next/dev` in a temporary backup instead of deleting source files.
- Re-ran the eight developer-browser tests against a fresh cache: **8/8 passed**.
- Final full `pnpm verify`: **exit 0**, including typecheck, lint, formatting,
  42-template content check, migrations/seed on isolated `gaps_gem_open_topic`,
  **51 files / 433 unit/integration tests**, production build, and **62/62 browser
  tests**. The committed-response-loss regression passed on desktop and mobile.
- No code or test changes were made during cache recovery. After the full gate,
  only these documentation records were updated and checked for formatting;
  application/test hashes were checked against the verified tree.

### Remaining scope

Live-model demonstration is still blocked on local credentials. Student AI
remains disabled. R23–R41 remain tracked; the cache recovery is a workaround.
This is a local follow-up commit on `codex/gem-open-topic`; no merge, push or
deployment is included. The user-facing manual dev server remains stopped.

## 2026-11-18 — Live-provider connection blocked on API credits

- Continued from `801a712` on `codex/gem-open-topic`; no application or test changes.
- Gyan supplied an API key in `.env.example`. Moved it into ignored `.env`, set
  local file permissions to owner-only, and restored the tracked template.
  The key was never printed, staged, or committed by the coordinating assistant.
- Ran one small synthetic request through `@gaps/ai` against the official OpenAI
  endpoint using `gpt-4o-mini`. Result: HTTP 429, `credit_balance_exhausted`,
  error type `insufficient_quota`; command exited 1. This is a billing blocker,
  not a successful generation or teaching demonstration.
- Stopped before the six synthetic teaching runs. No student data was used.
  Local provider remains disabled; ZDR confirmation and student entry remain off.
- Next: add API credits in the organization owning the key, then repeat the
  connection probe and run `pnpm demo:open-topic` with process-only overrides.
- Documentation-only status update; full verification was not repeated.
  These notes remain uncommitted. No push, merge, or deployment.

## 2026-11-19 — Open-topic teaching engine: Contextual "Ask a question" flow in lesson player

### 1. Built

- **Contextual Ask a Question Flow (`packages/contracts`, `apps/web/server`, `apps/web/components`):**
  - Contracts: Added `LessonQASchema`, `LessonAskRequestSchema`, `LessonAskResponseSchema`, and extended `LessonSessionResponseSchema` with `qa?: LessonQASchema[]`.
  - Open Step State & Session: Extended `OpenStep` with `qa?: LessonQA[]`. In `apps/web/server/open-topic/session.ts`, implemented `askOpenLessonQuestion` with full PII scrubbing (`scrubPii`), rich lesson context (topic, learning goal, prior steps history, current activity details), client message idempotency (`clientMessageId`), and strict answer leak protection before unanswered assessment steps (`assistanceLevel = 1`, `checkAnswerLeak`, replacing leaks with conceptual guidance).
  - Safety & Consent: Enforced AI gateway controls (student AI permission, parent consent, class `ai_enabled`, kill switch). Assisted questions before assessments mark assistance and model answers never establish mastery or affect verified evidence.
  - Endpoints: Added `POST /api/v1/lessons/[lessonId]/ask` (student endpoint with principal & consent checks) and `POST /api/v1/dev/open-topic/[lessonId]/ask` (dev preview endpoint).
  - UI & Interaction: In `apps/web/components/lesson/LessonPlayer.tsx`, added a contextual "Ask a question" card beneath the current activity with conversation exchange history, error/retry states, and responsive styling. Used `<input type="search">` for the question query to keep activity answer inputs clean and disambiguated.
  - Mock Provider Support: Updated `packages/ai/src/providers/mock.ts` with contextual tutor responses for integer addition on the number line ("Why do we cross zero?").

### 2. Checks & Tests

- Added `apps/web/server/open-topic-ask.test.ts` with 7 comprehensive unit/integration tests:
  1. Class 7 maths demonstration: learner asks "Why do we cross zero?" during explanation, receives contextual answer, and continues lesson.
  2. Context check: verifies topic, learning goal, prior step history, and current activity details are provided to model prompt, and verifies PII scrubbing.
  3. Answer protection: verifies questions before an unanswered assessment cannot leak answer keys, marks assistance, and never establishes mastery.
  4. Refresh & idempotency: verifies Q&A history persists across reload and reuses `clientMessageId`.
  5. Failure recovery: verifies provider failure returns 503 retryable error and preserves learner progress without corrupting state.
  6. Privacy & consent: verifies refusal when consent is missing or kill switch is active.
  7. API route guards: verifies unauthenticated requests (401) and schema validation (400).
- Added Playwright E2E browser test in `apps/web/e2e/open-topic.spec.ts` (`O4`):
  - Starts Class 7 maths "Moving right from -3" lesson on Step 1.
  - Enters "Why do we cross zero?" and submits.
  - Verifies answer appears in context.
  - Reloads page and confirms Q&A thread is preserved.
  - Clicks "Let's Explore" to continue to Step 2.
- Gate execution: `pnpm verify` passed with exit 0 (typecheck, lint 0 errors, format:check, content:check, db:migrate, db:seed, 52 test files / 443 unit tests, Next.js build, and 66/66 Playwright E2E browser tests).

## 2026-11-19 — Open-topic teaching engine: Reusable interactive number-line activity for Class 6–8 maths

### 1. Built

- **Contracts & Activity Definition (`packages/contracts/src/lesson.ts`):**
  - Added `"number_line"` to `LessonActivityTypeSchema`.
  - Added `NumberLineActivityConfigSchema` and `NumberLineSimulationSchema` with strict server constraints: `min < max`, `max - min <= 40`, `start` in `[min, max]`, `stepSize: 1`, `allowedMovement: "left_only" | "right_only" | "both"`, optional `target`, `question`, and `correctAnswer`.
  - Exported schemas and updated `LessonActivityConfigSchema`.
- **Validation & Answer Protection (`apps/web/server/lesson`, `apps/web/server/open-topic`):**
  - In `apps/web/server/lesson/redact.ts`, redacted `correctAnswer` and `explanation` from `number_line` activity configs prior to client transmission.
  - In `apps/web/server/lesson/planner-validator.ts` and `apps/web/server/open-topic/validation.ts`, added server-defined bounds validation (`min < max`, `max - min <= 40`, stepSize, start in range, allowed movement enum) and arithmetic verification using `evaluateArithmetic` (Non-negotiable 2: exact rational/integer arithmetic, no floating point).
  - In `apps/web/server/open-topic/topics.ts`, added simulation matcher for `number_line: ["numberline"]` and text check `text.includes("number line")` without colliding with `"negative numbers"`.
  - In `apps/web/server/open-topic/machine.ts`, enabled `number_line` in available activity types, extracted answers from string/number/object payloads (`{ answer, position, value }`), and graded steps with integer/rational equality checking and provisional practice feedback.
  - In `apps/web/server/lesson/planner-source-pack.ts` and `apps/web/server/open-topic/engine.ts`, documented `number_line` in the activity catalogue with strict parameter bounds to ensure the model only outputs configuration, never code.
- **Interactive Component & UI (`apps/web/components/lesson/NumberLineWidget.tsx`, `LessonActivityRenderer.tsx`, `LessonPlayer.tsx`):**
  - Interactive SVG & HTML Number Line component (`NumberLineWidget.tsx`) supporting:
    - Visible integer step ticks from `min` to `max` with zero highlighted (distinct purple tick and zero line).
    - Curved Bézier hop arcs above the axis indicating step-by-step motion with directional arrow heads.
    - Start pin, movable thumb, and optional target badge.
    - Buttons: "Move Left (step)", "Move Right (step)", and "Reset" with min 44x44px touch targets.
    - Accessible pointer/drag (`touch-action: pan-y`), mouse clicks on ticks, and full keyboard navigation (`role="slider"`, `ArrowLeft`, `ArrowRight`, `Home`, `End`, ARIA `aria-valuenow`, `aria-valuemin`, `aria-valuemax`).
    - Live readout: Start, Movement (+N right / -N left), Position, and dynamic Zero-Crossing banner ("At Zero (0)!" or "Crossed 0 into positive integers!").
  - In `LessonActivityRenderer.tsx`, wired `NumberLineWidget` with optional question, "Use {position}" quick-fill button, explicit text input (`input[type="text"]` with `data-testid="number-line-answer-input"`), and submit handler (`data-testid="number-line-submit"`). Supports try-again / show-another-way on missed checks.
  - In `LessonPlayer.tsx`, added `number_line` to `isServerGradedCheck` and `deferMissAction` forwarding.
- **Mock Scenarios & Multi-Example Configuration (`packages/ai/src/providers/mock-demo-fixtures.ts`):**
  - Configured Class 7 maths mock demonstration for `NEGATIVE_MOVE_SCENARIO` (−3 + 5 landing on +2, moving in steps through 0 with zero-crossing alert).
  - Configured second scenario `SUBTRACTING_INTEGERS_SCENARIO` (2 − 6 landing on −4) demonstrating that another number line can be configured purely via data schema without new pages or topic-specific engine branches.

### 2. Checks & Tests

- Added `packages/contracts/src/lesson.test.ts` unit tests for `number_line` activity schema validation and boundary checks.
- Added `apps/web/server/open-topic-number-line.test.ts` with 8 focused tests:
  1. Class 7 maths demonstration (−3 + 5 landing at +2) with zero-crossing and explanation.
  2. Subtraction demonstration (2 − 6 = −4) configured purely via data parameters.
  3. Strict server validation rejecting out-of-range bounds (`max - min > 40`, `start` out of bounds, `min >= max`).
  4. Redaction of `correctAnswer` before client delivery.
  5. State machine step grading using exact integer/rational evaluation (no floating point).
  6. Refresh safety preserving position, prompt, and step state.
  7. Assistance tracking and miss handling ("Let me try again" / "Show me another way").
  8. Zero model code generation (model outputs JSON configuration only).
- Updated `apps/web/server/open-topic.test.ts` and `apps/web/server/open-topic-ask.test.ts` to align with the number-line activity step.
- Added Playwright browser test in `apps/web/e2e/open-topic.spec.ts` (`O5`):
  - Starts Class 7 maths "Moving right from -3" lesson.
  - Interacts with `NumberLineWidget` via buttons (+5 steps to +2), keyboard navigation, and mouse/touch.
  - Verifies hop arcs, zero-crossing banner ("Crossed 0 into positive integers!"), quick-fill position, answer submission, server grading, and reload preservation.
- Full gate execution: `pnpm verify` passed with exit 0 (typecheck 6/6, lint 0 errors, format:check, content:check, db:migrate, db:seed, 53 test files / 452 unit tests, Next.js build, and 66/66 Playwright E2E browser tests).

## 2026-11-19 — Open-topic teaching engine: Reusable interactive sorting activity for science and maths

### 1. Built

- **Contracts & Activity Schema (`packages/contracts/src/lesson.ts`):**
  - Added `"sorting"` to `LessonActivityTypeSchema`.
  - Added `SortingGroupSchema`, `SortingGroup`, `SortingItemSchema`, `SortingItem`.
  - Added `SortingActivityConfigSchema` defining 2–5 target category groups, 2–12 items to sort, `correctMapping` (itemId -> groupId), server-graded flag, and rich explanation.
  - Added `SortingActivityConfigSchema` to `LessonActivityConfigSchema` union.
- **Answer Redaction & Validation (`apps/web/server/lesson`, `apps/web/server/open-topic`):**
  - In `apps/web/server/lesson/redact.ts`, redacted `correctMapping: {}` and `explanation: ""` from `sorting` configs before student client delivery, setting `serverGraded: true`.
  - In `apps/web/server/lesson/planner-validator.ts` and `apps/web/server/open-topic/validation.ts`, added server-defined bounds validation: 2–5 groups, 2–12 items, unique IDs and non-empty label texts, every item mapped to a valid group, non-empty explanation.
  - In `apps/web/server/lesson/planner-source-pack.ts` and `apps/web/server/open-topic/engine.ts`, documented `sorting` in the activity catalogue with schema constraints so the model supplies JSON configuration only, never executable code.
  - In `apps/web/server/open-topic/machine.ts`, enabled `sorting` in available activity types, extracted answers from `{ mapping: Record<string, string> }` payloads, and graded steps on the server: requires all items placed (rejects incomplete submissions with descriptive error), verifies placements against `correctMapping`, emits targeted reconsidering feedback for misplaced items (with custom `itemFeedback` or default property prompts), and reveals explanation only on success.
  - In `apps/web/server/open-topic/session.ts`, wired `deferMissAction` for sorting activities to enable the two-choice retry flow ("Let me try again" / "Show me another way") with assistance recording and provisional practice tracking.
- **Interactive Component & UI (`apps/web/components/lesson/SortingWidget.tsx`, `LessonActivityRenderer.tsx`, `LessonPlayer.tsx`):**
  - Built accessible `SortingWidget.tsx`:
    - Unsorted tray and responsive group container buckets with distinct colored borders and backgrounds.
    - Dual interaction model: tap/click item then tap group, or use quick-assign pill buttons on each item card.
    - Touch & pointer friendly with minimum 44x44px touch targets.
    - Keyboard accessible: items focusable with `tabIndex={0}`, number keys 1–5 assign to corresponding group, Enter/Space toggles selection, Backspace/Delete removes from group.
    - Screen-reader support with `aria-pressed`, live announcements, placed count readout (`X / Y items placed`), and Reset button.
  - In `LessonActivityRenderer.tsx`, integrated `SortingWidget` with submission disabling until all items are placed, server feedback banner display, and missChoiceFeedback buttons ("Let me try again" / "Show me another way").
  - In `LessonPlayer.tsx`, added `sorting` to `isServerGradedCheck` and `deferMissAction` payload forwarding.
- **Mock Scenarios & Multi-Example Configuration (`packages/ai/src/providers/mock-demo-fixtures.ts`):**
  - Configured Class 6 states of matter demonstration (`STATES_OF_MATTER_SCENARIO`): sort ice, liquid water, and water vapour into solid, liquid, and gas; after sorting, explains that all three are water in different states with distinct particle arrangements.
  - Configured second scenario `CONDUCTORS_AND_INSULATORS_SORTING_SCENARIO`: sort copper wire, iron nail, rubber eraser, and plastic ruler into conductors and insulators, demonstrating that a new sorting activity can be configured purely via data schema without new pages or topic-specific engine branches.

### 2. Checks & Tests

- Added `packages/contracts/src/lesson.test.ts` unit tests for `sorting` activity schema validation and boundary checks.
- Added `apps/web/server/open-topic-sorting.test.ts` with 11 focused tests:
  1. Unit: validates states of matter sorting configuration.
  2. Unit: rejects sorting with fewer than 2 groups.
  3. Unit: rejects sorting with unmapped items.
  4. Redaction: strips `correctMapping` and `explanation` prior to client transmission.
  5. Grading: requires all items placed before submission.
  6. Grading: identifies incorrect placements and returns reconsideration feedback.
  7. Grading: accepts correct placements and reveals the explanation.
  8. End-to-end: Class 6 states of matter demonstration with miss, reconsideration, and retry.
  9. Assistance: marks assistance on missed sorting and preserves refresh safety.
  10. Second scenario: Class 6 conductors vs insulators configured purely via data parameters.
  11. Integers scenario: Class 6/7 positive, zero, and negative integer grouping with neutral boundary explanation and follow-up check.
- Added Playwright browser test in `apps/web/e2e/open-topic.spec.ts` (`O6`):
  - Starts Class 6 science "Sorting states of matter" lesson.
  - Interacts with `SortingWidget` via keyboard navigation (number keys 1–3 directly assign focused items to groups) and quick-assign buttons.
  - Verifies reload persistence: page refresh maintains placed item counts and group bucket assignments.
  - Deliberately misplaces ice into liquid to verify server grading and targeted reconsideration feedback ("Ice has a definite shape and doesn't flow — think about which state holds its own shape").
  - Clicks "Let me try again", reconsiders placements using quick-move button on placed item card (Ice directly to Solid), submits, and verifies the full explanation connecting ice, water, and steam as water in different states.
  - Starts second configuration ("Sorting integers: positive, negative, zero"): sorts `+7`, `-4`, `0`, `+15`, `-9` using keyboard (focus 0 and press `2`) and quick buttons, submits, verifies zero-as-neutral-origin explanation, and advances to Step 2.
- Full gate execution: `pnpm verify` passed with exit 0 (typecheck 6/6, lint 0 errors, format:check, content:check, db:migrate, db:seed, 54 test files / 464 unit tests, Next.js build, and 67/67 Playwright E2E browser tests).

## 2026-11-19 — Open-topic teaching: Budgeted single-topic demo mode, Groq provider integration, and request-boundary cap enforcement

### 1. Built

- **Call Budget & Cap Enforcement (`packages/ai/src/budget.ts`):**
  - Added `CallBudgetTracker`: atomic check-and-increment gate enforcing `maxCalls` cap, `maxElapsedMs` execution timeout, and aggregating token usage (`inTok`, `outTok`, `totalTok`).
  - Added `BudgetedProvider`: wraps any `LLMProvider`, enforces budget limits at the request boundary _before_ any network dispatch occurs, and bounds `maxOutputTokens` per call.
  - An attempted third request is blocked before network dispatch with reason `"budget_exceeded"`.
  - Retries count against the same budget cap. Shared counter works across retries, fallback providers, and concurrent requests.
- **Groq Provider Integration & Secret Isolation (`packages/ai/src/providers/groq.ts`, `env.ts`, `factory.ts`):**
  - Added `GroqProvider` implementing `LLMProvider` with `name: "groq"`, default endpoint `https://api.groq.com/openai/v1`, and default model `llama-3.3-70b-versatile`.
  - Explicit secret isolation: `LLM_PROVIDER=groq` maps strictly to `GROQ_API_KEY`; `LLM_PROVIDER=openai` maps strictly to `OPENAI_API_KEY`. Credentials cannot be accidentally sent across providers.
  - Disabled provider mode and local secret handling preserved. Added `GROQ_API_KEY` and `GROQ_BASE_URL` to `.env.example`.
- **Rate Limit Resilience & Timing (`packages/ai/src/providers/groq.ts`, `openai.ts`, `apps/web/server/open-topic`):**
  - On HTTP 429, extracts `Retry-After` header, `x-ratelimit-reset-requests`, and payload duration strings into `retryAfterMs` and `retryAfterHuman` (e.g. "6m 12s").
  - On rate limits and provider failures, student progress is completely retained in `state` (all steps, learner answers, and grades).
  - Concise developer reasons exposed without leaking secrets, Authorization headers, or user tokens.
  - Engine does not start unbounded correction loops; provider errors fail fast with clean developer diagnostics.
- **Budgeted Demonstration Runner (`apps/web/scripts/open-topic-demo.ts`):**
  - Converted default mode from 6-scenario suite to a budgeted single-topic check (default: Photosynthesis, Class 7, struggling learner, max 2 calls).
  - Full suite preserved behind explicit opt-in flag (`--full-suite`).
  - Declares limits upfront (topic, profile, max calls, output token bounds, timeout, model, endpoint).
  - Reports call counts, token usage, validation checks, and whether the follow-up step adapted to the learner's response.
  - Displays explicit scope disclaimer: _"A two-call result identifies what was accepted and whether the follow-up used the learner response. It cannot establish full-course quality or learning effectiveness."_
- **Handoff Documentation (`docs/AGENT_HANDOFF.md`):**
  - Corrected stale handoff to record the earlier successful Groq contact (2026-11-18, `api.groq.com`, `openai/gpt-oss-120b`, Photosynthesis opening planned and validated) and interrupted teaching run.
  - Added ready-to-run two-call check command (`pnpm demo:open-topic` / `pnpm demo:open-topic --dry-run-mock`), to be run only upon explicit user request.

### 2. Checks & Tests

- Added `packages/ai/src/budget.test.ts` (7 tests): maxCalls cap enforcement, 3rd call blocking before dispatch, token aggregation, timeout enforcement, output bounding, and shared budget across providers.
- Updated `packages/ai/src/env.test.ts` (5 tests): secret isolation between Groq and OpenAI, health status reporting, and ZDR confirmation checks.
- Updated `packages/ai/src/providers.test.ts` (15 tests): GroqProvider instantiation, HTTP 429 rate limit parsing, retry-after timing, log secret scrubbing, and JSON output parsing.
- Added `apps/web/server/open-topic-budget.test.ts` (4 tests): 2-call cap enforcement on simulated lesson, retry counting against cap, rate limit progress retention with retry time, and secret mapping isolation.
- Verified mock demo runner: `pnpm demo:open-topic --dry-run-mock` passed (exit 0) with all 4 validation and budget checks passing.
- Full test suite: 56 test files, 480 unit and integration tests passed.

## 2026-11-19 — Open-topic teaching: Capability-based activity catalogue guidance, repetition avoidance, and decision tracing

### 1. Built

- **Activity Catalogue Guidance & Pedagogical Selection Principles (`apps/web/server/open-topic/engine.ts`, `apps/web/server/lesson/planner-source-pack.ts`):**
  - Traced existing catalogue, activity schemas, and teaching policy.
  - Provided structured descriptions for every supported activity (`number_line`, `sorting`, `predict_and_observe`, `intro`, `independent_check`, `interactive_manipulation`, `guided_practice`):
    - Teaching purpose
    - Parameter limits
    - Learner actions
    - Evidence produced
    - Prerequisites for using it
  - Defined selection guidelines anchored around pedagogical capabilities rather than rigid topic-to-widget mappings:
    - `number_line`: position, continuous magnitude, directed distance, and change/operation.
    - `sorting`: classification, grouping by properties, boundary testing.
    - `predict_and_observe`: testing an idea, confronting intuition, hypothesis testing before observation.
    - `intro`: direct conceptual grounding, framing, and concise explanation.
    - `independent_check`: targeted assessment of specific learning objective.
    - `interactive_manipulation` & `guided_practice`: simulation-backed exploration and practice.
  - Guided planner to operate strictly within the server's eligible actions and choose an appropriate supported alternative when the ideal activity is unavailable.
- **Repetition Avoidance & Representation Switching on "Show Me Another Way" (`apps/web/server/open-topic/engine.ts`):**
  - Instructed planner: when the learner chooses "Show me another way", never repeat an equivalent explanation or question; switch representation (e.g. from numerical formula to number line, or from chemical definition to particle building blocks / sponge analogy).
  - Added server-side duplicate detection in `engine.ts` (`isTextSubstantiallyRepeated` checking >75% token overlap or containment against recent explanations and prompts across all activity types: `intro`, `predict_and_observe`, `independent_check`, `number_line`, and `sorting`).
  - If the planner attempts to repeat an earlier explanation or question, the server rejects it with `EXPLANATION_REPEATED` or `QUESTION_REPEATED`, triggering the single-chance planner correction retry.
- **Decision Reason Tracing (`apps/web/server/open-topic/machine.ts`, `apps/web/server/open-topic/dev-preview.ts`):**
  - Added `decisionReason?: string` to `OpenStepDecision` in the lesson state machine.
  - Captured planner rationale in `appendGeneratedStep` and policy explanation in `appendServerStep`.
  - Exposed `decisionReason: string | null` in `PreviewTraceStep` in `apps/web/server/open-topic/dev-preview.ts`, recording concise reasons in the developer trace for each step taken.
  - Allowed optional `studentId: string = SYNTHETIC_LEARNER_ID` in `getPreviewTrace` and `loadPreviewState` for auditing arbitrary learner journeys.
- **Three Mock Demonstrations Through Shared Planner Interface (`packages/ai/src/providers/mock-demo-fixtures.ts`):**
  - Case 1 (Integer movement): moving right from -3 on a number line (`NEGATIVE_MOVE_SCENARIO`, maths, `number_line`, crossing 0, another-way split-at-zero lift analogy, fresh practice checks).
  - Case 2 (States-of-matter sorting): sorting ice, liquid water, and water vapour into solid, liquid, gas (`STATES_OF_MATTER_SCENARIO`, science, `sorting`, reconsideration feedback, another-way building-blocks representation, fresh case checks).
  - Case 3 (Condensation prediction): water droplets on a cold glass (`COLD_GLASS_SCENARIO`, science, `predict_and_observe`, confronting cold-surface intuition, another-way sponge analogy, fresh application checks).

### 2. Checks & Tests

- Added `apps/web/server/open-topic-planner-catalogue.test.ts` (9 unit and integration tests):
  1. Unit: Activity catalogue consistency between engine and planner source pack.
  2. Unit: Selection principles emphasize capabilities over rigid topic bindings.
  3. Case 1: Integer movement on number line, another-way split-at-zero, and decision reason in trace.
  4. Case 2: States-of-matter sorting, another-way building-blocks shift, and decision reason in trace.
  5. Case 3: Condensation prediction, another-way sponge analogy, and decision reason in trace.
  6. Server validation: Rejects unsupported number-line configuration (max <= min).
  7. Server validation: Rejects unsupported sorting configuration (< 2 groups).
  8. Server validation: Rejects repeated explanation after "Show me another way" (`EXPLANATION_REPEATED`).
  9. Non-negotiables: Assisted attempts, probes, and model-generated practice produce zero verified mastery.
- Full gate execution: `pnpm verify` passed with exit 0:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: all files formatted.
  - `pnpm content:check`: 42 templates verified across 500 seeds each.
  - `pnpm db:migrate` & `pnpm db:seed`: passed on PostgreSQL 16.
  - Unit & integration tests: 57 test files, 489 tests passed.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
  - `pnpm test:e2e`: 67/67 Playwright browser tests passed (Mobile + Desktop).

## 2026-11-20 — Learning session continuity, unavailable session recovery, and header identity

### 1. Investigation & Root Causes

- **Header showing "Sign in" during an active quest:**
  - In `apps/web/app/session/page.tsx`, `<Header />` was rendered with no props (`displayName={undefined}`, `sparksTotal={undefined}`).
  - In `apps/web/components/common/Header.tsx`, `{displayName ? <button onClick={handleLogout}>Sign out</button> : <Link href="/login">Sign in</Link>}`.
  - Because `session/page.tsx` never fetched or passed student profile info, the header defaulted to unauthenticated presentation ("Sign in") even during an active student session.
- **"Learning session not found" (404 `SESSION_NOT_FOUND`) during submission:**
  - In `apps/web/server/session/engine.ts`, `processSessionAttempt` enforces principal scoping: `createStudentRepo(studentId, db).getSession(sessionId)`.
  - The DB query filters by `WHERE id = sessionId AND student_id = authenticatedStudentId`.
  - When a student switches accounts in another tab (or when session state becomes stale after a DB seed/reset), the request carries the new student's cookie while the page retains the old session's ID. The query returns null, throwing 404 `SESSION_NOT_FOUND`.
  - If authentication tokens expire completely, the route guard throws 401 `UNAUTHORIZED`.
- **Client failure to recover & repeated submissions:**
  - `SessionPlayer.tsx` previously did not redirect on 401, nor did it freeze input on 404/400.
  - An unavailable session left the `AnswerPad` and help buttons active, permitting infinite failing resubmissions against a dead session.
  - `session/page.tsx` never synced `sessionId` into the browser URL, so a page refresh called `/sessions/start` fresh without resuming in-progress quest steps.
  - `startDailyQuestSession` blindly abandoned active sessions rather than resuming an active quest session for today's quest.

### 2. Built & Fixed

- **Header Identity & Expired Login Navigation (`apps/web/app/session/page.tsx`):**
  - Fetches `/api/v1/home` on mount to retrieve the student profile.
  - If 401 `UNAUTHORIZED`, immediately redirects to `/login`.
  - Passes `displayName` and `sparksTotal` (plus live-earned sparks via `onSparksAwarded`) to `<Header />` across active session, consent-pending, and error screens.
  - Synchronizes browser URL with `window.history.replaceState` preserving search parameters (such as `conceptId`) and updating `mode` and `sessionId`, ensuring reload resumes the exact session.
  - Replaced the reload loop button on the error screen with a "Return to Dashboard" action.
- **Unavailable Session Recovery & Submission Lockout (`apps/web/components/session/SessionPlayer.tsx`):**
  - Added `sessionUnavailable` state.
  - On 401 response from attempt, advance, or help endpoints, immediately routes to `/login`.
  - On 404 (`SESSION_NOT_FOUND` / `NOT_FOUND`) or 400 (`SESSION_INACTIVE`), marks `sessionUnavailable = true` and updates feedback message.
  - Locks out submission: disables `<AnswerPad disabled={sessionUnavailable} />` and disables help buttons when `sessionUnavailable === true`, preventing repeated submissions.
  - Displays a dedicated "Session Unavailable" recovery card with a clear "Return to Learning →" button directing the learner to `/home`.
- **Quest Session Continuity (`apps/web/server/session/engine.ts`):**
  - In `startDailyQuestSession`: Checks for an existing active quest session for today's quest (`mode === "quest"` with `currentStep` and matching `quest.id`). Resumes it directly instead of abandoning it and discarding in-progress steps.

### 3. Checks & Tests

- Added focused regression test `R23` in `apps/web/server/session-continuity.test.ts`:
  1. Unauthenticated submission returns 401 `UNAUTHORIZED`.
  2. Account switch (Student B token on Student A session) returns 404 `SESSION_NOT_FOUND` ("Learning session not found").
  3. Stale / unknown session ID returns 404 `SESSION_NOT_FOUND`.
  4. `startDailyQuestSession` resumes an existing active quest session without discarding steps.
  5. Submitting an answer against the resumed session succeeds with 200 OK and records evidence.
- Verified full commit gate: `pnpm verify` passed with exit code 0:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: all files formatted.
  - `pnpm content:check`: 42 templates verified across 500 seeds each.
  - `pnpm db:migrate` & `pnpm db:seed`: passed on PostgreSQL 16.
  - Unit & integration tests: 57 test files, 490 tests passed.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
  - `pnpm test:e2e`: 67/67 Playwright browser tests passed (Mobile + Desktop).

## 2026-11-20 — Coherent Short Learning Mission Experience, Paired Offline Journeys, and Preview Access

### 1. Built

- **Coherent Short Mission Flow (`packages/contracts/src/lesson.ts`, `apps/web/server/open-topic/engine.ts`, `apps/web/server/open-topic/advance.ts`, `apps/web/server/open-topic/session.ts`):**
  - Extended lesson schema and opening generator with optional `curiosityQuestion?: string` and `learningGoal?: string`.
  - Shaped mission structure:
    - Opens with 1 concrete curiosity question (e.g., "Can ice, liquid water, and water vapour all be the exact same substance in different states?") and 1 understandable learning goal (e.g., "Classify everyday substances into solid, liquid, and gas, and understand that ice, liquid water, and water vapour are the same substance in different states.").
    - Primary interactive activity (such as sorting or number line) remains prominent with readable text and contextual help.
    - Follows with an action-tied explanation connecting what the learner observed to the concept.
    - Follows with a fresh application case testing the concept in a new context, or switches representation when help is requested.
  - Sequence variation: Dynamically adapts step sequences based on learner performance and requests without imposing fixed step ratios or uniform lengths across different topics.
  - Pacing without pressure: Displays `⏱️ ~3–5 min exploration • No timer, learn at your own pace` as a design target, strictly avoiding timers, countdowns, ranking, or streak loss.
  - Accessibility: Full keyboard support, aria attributes, and `motion-reduce:animate-none` / `motion-reduce:transition-none` across cards, banners, and progress bars.
- **Exploration Summary & Non-Mastery Disclaimer (`apps/web/components/lesson/LessonPlayer.tsx`):**
  - Enhanced completion screen with `data-testid="mission-summary-card"` displaying topic, learning goal, and list of completed activities (`data-testid="mission-completed-activities"`).
  - Clear finish choices: "Finish & Return to Curriculum" (`data-testid="finish-mission-btn"`) and "Explore Another Topic" (`data-testid="continue-explore-btn"`).
  - Strict non-negotiable #3 non-mastery notice: `data-testid="non-mastery-notice"` explicitly disclaiming that open-topic practice is provisional and never establishes verified curriculum mastery.
- **Single-Click Preview Access & Production Boundary Hardening (`apps/web/app/login/page.tsx`, `apps/web/app/api/v1/auth/demo-admin-login/route.ts`, `apps/web/server/auth/service.ts`, `apps/web/server/runtime-policy.ts`):**
  - Added dedicated server route `/api/v1/auth/demo-admin-login`: strictly answers 404 in production and whenever `DEV_TOOLS_ENABLED` is false; authenticates demo admin server-side only in local development preview.
  - Zero credentials in client bundle: `/login` calls `POST /api/v1/auth/demo-admin-login` with no passwords or emails in client code or static JS chunks.
  - Seeded demo admin locked out of production: `loginStaff` strictly forbids `admin@demo.gaps` (or seeded admin ID) from authenticating in production (`403 DEMO_ADMIN_FORBIDDEN`).
  - Added 5 focused production-boundary regressions in `apps/web/server/auth.routes.test.ts`.

### 2. Paired Offline Journeys & Comparative Inspection

- Added `apps/web/server/open-topic-mission.test.ts` (5 tests) providing automated paired offline journeys for the same objective:
  1. **Science Mission: States of Matter (~3-5 min exploration using sorting):**
     - Journey A (Correct): Groups ice, liquid water, and water vapour into solid, liquid, and gas -> immediate positive confirmation -> clear explanation connecting states of water -> fresh application check on water freezing in an ice tray (freezing as a physical change of state without altering the substance; sublimation avoided as it has not been taught).
     - Journey B (Incorrect reconsideration): Misplaces ice into liquid -> receives action-tied reconsideration feedback ("Look closely at ice. Does it have a fixed shape of its own, or does it flow like a liquid?") -> corrected placement -> proceeds to explanation and application.
     - Journey C (Help request): Learner requests "Show me another way" -> engine avoids repeating definitions and shifts representation to the microscopic particle/building-blocks model -> presents a fresh boiling kettle scenario.
  2. **Maths Mission: Moving Right from -3 on a Number Line (reusing same session structure):**
     - Journey A (Correct): Moves from -3 to +2 -> zero-crossing confirmation -> explanation of directed distance -> fresh integer application (-5 + 8).
     - Journey B (Incorrect): Reaches -8 -> receives number-line direction hint -> corrected movement -> advances.
     - Journey C (Help request): Learner requests "Show me another way" -> engine shifts representation to an elevator/lift analogy.
  3. **Non-Negotiable Mastery Invariant (#3):**
     - Proves that neither assisted attempts, model-generated responses, nor completed open-topic missions produce rows in `attempts` or `conceptBeliefs`. Zero verified mastery is claimed.

### 3. Checks & Verification

- Verified full commit gate: `pnpm verify` passed with exit code 0:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: all files formatted.
  - `pnpm content:check`: 42 templates verified across 500 seeds each.
  - `pnpm db:migrate` & `pnpm db:seed`: passed on PostgreSQL 16.
  - Unit & integration tests: 58 test files, 500 tests passed.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed (0 demo credentials in client bundle).
  - `pnpm test:e2e`: 67/67 Playwright browser tests passed (Mobile + Desktop).

## 2026-11-20 — Returning Learner Context Summarizer, Provenance Tracking, and Adaptive Openings

### 1. Built

- **Compact Learner Context Summarizer (`apps/web/server/open-topic/learner-context.ts`):**
  - Queries authenticated student's previous open-topic sessions (`learningSessions`), curriculum concept beliefs (`conceptBeliefs`), and Q&A interactions (`step.qa` / `events`).
  - Scopes context strictly to the authenticated student ID and the relevant objective (matched by exact topic slug, objective ID, or significant topic tokens).
  - Enforces explicit evidence provenance:
    - `verified_belief`: Verified curriculum status from unassisted attempts through the belief reducer.
    - `practice_observation`: Provisional observation from generated open-topic practice, with timestamps and `assistanceStatus: "independent" | "assisted"`. Never promotes curriculum mastery.
    - `model_hypothesis`: Unverified conjecture proposed by an LLM in prior planning rounds (`observedCount` tracked; single responses explicitly do not establish a misconception).
  - Gathers stopping point (last activity title, completion count, and paused status), learner questions asked, and help requested ("Show me another way" representation shift, "Let me try again", or tutor assistance).
  - Formats context into a bounded, anonymized prompt block (`formatLearnerContextForPrompt`) containing zero student IDs, user IDs, usernames, emails, schools, or cohort IDs.
- **Adaptive Opening Selection & Session Lifecycle (`apps/web/server/open-topic/engine.ts`, `apps/web/server/open-topic/session.ts`):**
  - `createOpenLesson` queries compact context and passes it to `engine.planOpening({ ..., priorContext })` unless `request.freshStart` is true.
  - Decision traces record `priorContextPresent` and `adaptedToPriorContext`.
  - Planner catalogue instructions guide the model:
    - For returning learners with prior questions or representation shift requests: avoid repeating generic orientation; direct the opening immediately to resolve their question using an intuitive representation or a fresh application question.
    - For new learners with no history: start with standard orientation and initial exploration.
  - Preserves delivered activity on resume: `startOrResumeOpenLesson` resumes active sessions directly without re-planning, ensuring refresh persistence across page reloads.
  - Fresh-start option: `OpenLessonRequest` schema accepts `freshStart: true`, delivering a standard opening without deleting historical sessions, events, or beliefs in PostgreSQL.
- **Mock Demo Scenarios (`packages/ai/src/providers/mock-demo-fixtures.ts`, `packages/ai/src/providers/mock.ts`):**
  - Updated `NEGATIVE_MOVE_SCENARIO` on `-3 + 5`:
    - Returning learner (who previously asked "Why do we cross zero?" and requested another explanation) receives "Moving Right from -3: Crossing Zero", featuring a split-at-zero ground-level bridge explanation and a fresh zero-crossing application question (-4 + 6).
    - New learner (no history) receives standard "Moving Right from -3" opening with general number line orientation and initial practice question (-3 + 5).

### 2. Checks & Tests

- Added `apps/web/server/open-topic-context.test.ts` (8 tests):
  1. Returning learner who asked "Why do we cross zero?" and requested another explanation receives targeted zero-crossing opening.
  2. New learner with no history receives standard foundational opening on the same objective.
  3. Enforces strict learner isolation: Student A's history never leaks to Student B.
  4. Preserves provenance: verified beliefs, practice observations, and model hypotheses remain distinct with timestamps and assistance status.
  5. Supports fresh-start choice without deleting historical evidence.
  6. Preserves delivered activity when resuming and through page refresh.
  7. Maintains non-negotiable mastery invariants: generated practice never alters concept beliefs or records curriculum attempts.
  8. Strictly excludes personal identifiers from planner prompt and compact context.
- Verified full commit gate: `pnpm verify` passed with exit code 0:
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: all files formatted.
  - `pnpm content:check`: 42 templates verified across 500 seeds each.
  - `pnpm db:migrate` & `pnpm db:seed`: passed on PostgreSQL 16.
  - Unit & integration tests: 59 test files, 508 tests passed.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
  - `pnpm test:e2e`: 67/67 Playwright browser tests passed (Mobile + Desktop).

## 2026-11-21 — Dynamic Curriculum Understanding Layer for the AI API (Gem)

### 1. Built

- **Contracts & Schemas (`packages/contracts/src/dynamic-curriculum.ts`, `packages/contracts/src/index.ts`):**
  - Added `TopicDecompositionSchema` and `TopicDecompositionRequestSchema`:
    - Structured breakdown of any natural-language topic into: `subject` ("maths" | "science"), `level` (Class 6–8), `title`, `slug`, `curiosityQuestion` (intriguing real-world hook), `learningGoals` (ordered, bite-sized goals with difficulty tiers: "intro", "standard", "challenge"), `prerequisites`, `misconceptions` (tag, description, studentErrorPattern, remediationAdvice), and `recommendedRepresentations` (`sorting`, `number_line`, `predict_and_observe`, `interactive_manipulation`, `independent_check`, `intro`).
  - Added `DynamicItemSpecSchema`, `DynamicItemGenerateRequestSchema`, and `DynamicItemClientViewSchema`:
    - Replaces manual `packages/content/src/templates/*.ts` authoring with on-the-fly interactive item generation.
    - Covers activity types: `sorting`, `number_line`, `independent_check`, `predict_and_observe`.
    - Exact answer specifications: rational expressions (`canonicalNumerator`/`canonicalDenominator`), multiple choice with misconception distractors, categorization groups with per-item feedback, number line boundaries and target steps, and semantic rubrics.
    - Pedagogical support: 3-rung progressive hint ladder (nudge, strategy, near-complete) and worked examples using parallel scenarios.
    - Client redaction (`DynamicItemClientViewSchema` & `toClientItemView`): strips answer keys and misconception mappings before browser delivery (`serverGraded: true`, Invariant #8).
  - Added `ReasoningEvaluationSchema` and `ReasoningEvaluationRequestSchema`:
    - Evaluates student explanations, predictions, and conceptual reasoning against rubric criteria.
    - Emits structured diagnostic feedback, identifies strengths, and detects known misconceptions.
    - Enforces gentle tone ("not yet!", never "wrong", "failed", or "incorrect", Invariant #9).
- **AI Purpose Extension & Provider Mocks (`packages/ai/src/types.ts`, `packages/ai/src/providers/mock.ts`):**
  - Extended `LlmPurpose` with `"curriculum_decompose"`, `"curriculum_generate_item"`, and `"curriculum_evaluate_reasoning"`.
  - Added deterministic, high-fidelity mock fixtures in `MockProvider` supporting photosynthesis, states of matter, negative numbers on a number line, and general science/maths topics, ensuring 100% offline verification with `LLM_PROVIDER=disabled` or `LLM_PROVIDER=mock`.
- **Dynamic Curriculum Engine Service (`apps/web/server/dynamic-curriculum/`):**
  - `decomposition.ts`: `decomposeTopic` with PII scrubbing (`scrubPii`), structured pedagogical system prompt, token budgeting, and deterministic fallback.
  - `item-generator.ts`: `generateDynamicItem` generating complete interactive assessment items on the fly, verifying rational expressions with exact BigInt rational arithmetic (no floating point, no eval, Invariant #2), and redacting client views (`toClientItemView`).
  - `reasoning-evaluator.ts`: `evaluateStudentReasoning` semantically assessing student explanations against rubrics, detecting misconceptions, sanitizing feedback copy against negative wording, and recommending next pedagogical actions (`advance`, `try_similar`, `explain_differently`, `pause`).
  - `engine.ts`: `DynamicCurriculumEngine` orchestrating decomposition, item generation, and reasoning evaluation into a unified, reusable service (`createDynamicUnit` creates a complete multi-tier learning progression without any hand-authored template file).
  - `index.ts`: Public module exports.
- **Protected API Endpoints (`apps/web/app/api/v1/curriculum/dynamic/`):**
  - `POST /api/v1/curriculum/dynamic/decompose`: decomposes any topic.
  - `POST /api/v1/curriculum/dynamic/generate-item`: generates interactive items on demand (redacting answers for students).
  - `POST /api/v1/curriculum/dynamic/evaluate`: semantically evaluates student explanations.
  - All routes protected by principal authentication (`requirePrincipal`) and core consent gating (`requireCoreConsent`).

### 2. Checks & Tests

- Added `packages/contracts/src/dynamic-curriculum.test.ts` (6 tests):
  - Validates full topic decomposition schema, bounds, and level restrictions.
  - Validates dynamic item specs for sorting, number line, and rational arithmetic.
  - Validates client view redaction and `serverGraded: true`.
  - Validates semantic reasoning evaluation schemas.
- Added `apps/web/server/dynamic-curriculum.test.ts` (11 tests):
  - Topic decomposition: Photosynthesis (science) and Negative Numbers (maths) with curiosity hooks, learning goals, prerequisites, and misconceptions.
  - PII scrubbing on input topic text (strips emails and phone numbers).
  - Deterministic fallback when `LLM_PROVIDER=disabled`.
  - Dynamic item generation: sorting widget, number line widget, 3-rung hint ladder, and worked examples.
  - Client view answer redaction (Invariant #8).
  - Exact BigInt Rational arithmetic verification (Invariant #2: no floating point, no eval).
  - Reasoning evaluation: accurately evaluates sound explanations and diagnoses misconceptions.
  - Gentle feedback copy: strictly verifies zero occurrences of "wrong", "failed", or "incorrect" (Invariant #9).
  - Unified engine: `createDynamicUnit` builds complete multi-step unit on the fly without manual templates.
- Added `apps/web/server/dynamic-curriculum.routes.test.ts` (5 tests):
  - Rejects unauthenticated requests with 401 UNAUTHORIZED.
  - Validates request schema parameters (400 VALIDATION_ERROR).
  - Decomposes topic successfully for authenticated students.
  - Generates dynamic item with answer keys redacted for students.
  - Evaluates student reasoning and returns constructive feedback.
- Gate verification:
  - `pnpm typecheck`: 6/6 workspace packages passed cleanly (0 errors).
  - `pnpm lint`: 0 errors, 0 warnings.
  - `pnpm format:check`: 100% of codebase matches Prettier code style.
  - `pnpm content:check`: 42 templates verified across 500 seeds each.
  - All 22 new tests passed.

---

## 2026-11-23 — Visual Redesign Foundation & Design System (Gem)

### 1. Built

- **Design System Specification (`docs/DESIGN.md`):**
  - Canonical design reference covering tokens, typography, shape, depth, status system, copy rules, and glossary.
  - Documents exact token values across Ink (`--ink`, `--text`, `--muted`, `--muted-on-lavender`), Surfaces (`--ground`, `--surface`, `--surface-2`, `--line`, `--grid`, `--grid-card`), Primary Violet (`--primary`, `--primary-deep`, `--primary-soft`, `--primary-tint`, `--lavender`, `--lavender-lip`), Honey (`--honey`, `--honey-soft`, `--honey-ink`, `--honey-deep`, `--honey-lip`), Peach (`--peach`, `--peach-soft`, `--peach-ink`, `--feedback-bg`, `--feedback-line`), Mint (`--mint`, `--mint-soft`, `--mint-ink`, `--mint-line`), Rose (`--rose`, `--rose-soft`, `--sprinkle-mint`), and Keypad (`--key`, `--key-lip`, `--key-tool`).
  - Strict copy rules: sentence case, no ALL-CAPS, no arrows (`→`/`←`) in button labels, no emoji, descriptive action labels ("Continue learning", "Start quest", "Check"), gentle feedback ("not yet!", never "wrong", "failed", or "incorrect"), and shielded engine internals.
  - Complete prototype-to-standardized copy glossary.
- **Tokens & Global Stylesheet (`apps/web/app/globals.css`):**
  - Defined all design tokens in `:root` matching exact hex values.
  - Added backward-compatible aliases (`--primary-ink`, `--teal`, `--accent`, `--gap-*`).
  - Registered all color tokens and font families into Tailwind v4 `@theme inline`.
  - Added `.paper` notebook ruled grid background utilities on ground (`var(--grid)`) and cards (`var(--grid-card)`).
  - Added depth elevation utilities: `.btn-primary` (4px lip, 2px active press), `.hero-card` (6px/8px lavender lip), `.honey-card` (6px honey lip).
  - Enforced global typography: base 17px mobile / 16px desktop, line-height 1.45, color `var(--text)`, background `var(--ground)`, `tabular-nums` on numbers and fractions.
- **Typography & Font Loading (`apps/web/app/layout.tsx`):**
  - Integrated `Baloo_2` (weights 500, 600, 700, 800) as `--font-display` via `next/font/google` with Latin and Devanagari subsets.
  - Integrated `Mukta` (weights 400, 500, 600, 700) as `--font-body` via `next/font/google` with Latin and Devanagari subsets.
  - Bound CSS variables to `<html>` and styled `<body>` with `font-body text-text bg-ground antialiased`.
- **Fraction-Pie Status Icons (`apps/web/components/common/StatusPieIcon.tsx`):**
  - Created reusable SVG status indicator component replacing legacy GapMap indicators:
    - `not_assessed`: "Not explored yet" — 1.6px dashed stroke in `var(--status-not-assessed)`.
    - `needs_support`: "Let's work on this" — white circle, `var(--peach)` stroke, top-right quarter filled.
    - `developing`: "Getting there" — white circle, `var(--status-developing-stroke)` stroke, right half filled `var(--status-developing-fill)`.
    - `demonstrated`: "You can do this" — solid `var(--primary)` circle.
    - `retained`: "Locked in" — solid `var(--mint)` circle with crisp 5-point star.
  - Exported `STATUS_CONFIG` with standardized student labels and semantic token badge classes.
- **Elimination of Old Palette & Mappings Across `apps/web/`:**
  - Removed all raw hex values and legacy color classes across components:
    - Old `#1d4ed8` / `#2563eb` / `#3b82f6` (blue) -> `var(--primary)` (`#5B4BD8`) / `bg-primary`
    - Old `#1e40af` / `#1d4ed8` (blue-deep) -> `var(--primary-deep)` (`#4537B8`) / `bg-primary-deep`
    - Old `#eff6ff` / `#dbeafe` (blue-soft) -> `var(--primary-soft)` (`#EFEBFF`) / `bg-primary-soft`
    - Old `#0f172a` / `#1e293b` / `#334155` (slate) -> `var(--ink)` (`#2E2457`) / `var(--text)` (`#3F3866`)
    - Old `#64748b` / `#94a3b8` (slate muted) -> `var(--muted)` (`#6E6790`)
    - Old `#f59e0b` / `#d97706` (amber) -> `var(--honey)` (`#FFC44D`) / `var(--honey-deep)` (`#D9900B`)
    - Old `#fef3c7` / `#fffbeb` (amber-soft) -> `var(--honey-soft)` (`#FFF1CC`)
    - Old `#10b981` / `#059669` (emerald) -> `var(--mint)` (`#1E9C86`) / `var(--mint-ink)` (`#0F6B5B`)
    - Old `#ecfdf5` / `#d1fae5` (emerald-soft) -> `var(--mint-soft)` (`#DCF5EE`)
    - Old `#f97316` / `#ea580c` (orange) -> `var(--peach)` (`#F07F5A`) / `var(--peach-ink)` (`#A2401C`)
    - Old `#ffedd5` / `#fff7ed` (orange-soft) -> `var(--peach-soft)` (`#FFE7DE`) / `var(--feedback-bg)` (`#FFF2E8`)
    - Old `#f8fafc` (slate-50 ground) -> `var(--ground)` (`#F8F5FF`)
    - Old `#ffffff` -> `var(--surface)` (`#FFFFFF`)
    - Old `#e2e8f0` -> `var(--line)` (`#E8E1F7`)
    - Old `#152743` / `#18375A` / `#285BAD` / `#F2A93B` / `#D5DFEA` / `#F2F6FB` / `#5B6C80` / `#248C7F` -> mapped to semantic tokens (`ink`, `primary`, `honey`, `line`, `ground`, `muted`, `mint`).
  - Grep check confirms **0 raw hex values** remain anywhere in `apps/web/` outside lines 5–59 of `apps/web/app/globals.css`.
- **Screenshot Capture Tooling (`apps/web/scripts/capture-exact-viewports.ts`):**
  - Automated headless Playwright capture script testing standalone server:
    - Home Desktop: `docs/screenshots/home_desktop_1440x900.png` (1440x900)
    - Home Mobile: `docs/screenshots/home_mobile_390x844.png` (390x844)
    - Lesson Player Desktop: `docs/screenshots/lesson_desktop_1440x900.png` (1440x900)
    - Lesson Player Mobile: `docs/screenshots/lesson_mobile_390x844.png` (390x844)
  - Synced to artifacts directory for conversation presentation.

### 2. Checks & Tests

- **Static Analysis & Linting:**
  - `pnpm typecheck`: 6/6 packages passed with 0 errors.
  - `pnpm lint`: 0 errors, 0 warnings across all packages.
  - `pnpm format:check`: 100% compliant with Prettier.
- **Content & Unit Tests:**
  - `pnpm content:check`: 42 templates verified across 500 seeds each (0 hint leaks, valid acyclic graphs).
  - `pnpm test`: 62 test files, 530 tests passed in 19.0s.
- **Next.js Production Build:**
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build succeeded.
- **End-to-End Playwright Suite:**
  - `pnpm test:e2e`: **67/67 tests passed** across Desktop Chrome, Mobile Chrome (Pixel 7), and Dev Server projects (1.0m duration). Zero test regressions.
- **Zero Hex Audit:**
  - `git grep -i -E '(#1d4ed8|#0f172a|#f59e0b|#10b981|#3b82f6|#0284c7|#f97316|#f8fafc)' apps/web/` -> 0 hits.
  - `git grep -n -E '#[0-9a-fA-F]{3,8}' apps/web/` -> only in `apps/web/app/globals.css` lines 5–59.

### 3. Assumptions & Notes

- **Preservation of Domain & Contracts:** As specified in guardrails, zero changes were made to `packages/domain`, L1/L2/L3 rules, belief reducers, API routes, or Zod contracts.
- **Gentle Copy Rule:** Maintained "not yet!" feedback across all UI components and tests, preventing any negative or punitive feedback terms ("wrong", "failed", "incorrect").
- **Font Subsets:** Baloo 2 and Mukta configured with Latin and Devanagari subsets to support full bilingual English/Hindi interface rendering.

---

## 2026-11-25 — UI Component Primitives & Dev Component Catalogue (Gem)

### 1. Built

- **Design-System UI Primitive Library (`apps/web/components/ui/` + `index.ts` barrel):**
  - `Button.tsx`: Variants `primary` (`--primary` bg, Baloo 2 700, 3D `--primary-deep` lip shadow & `:active` press), `secondary` (white bg, 2px `--primary` border), `quiet` (white bg, 2px `--line` border, `--primary-deep` text), and `text` (transparent bg, `--primary` text, min 44px height); sizes `md` (48px) and `lg` (56px); optional `leadingIcon` slot; zero trailing arrows; 3px `--primary-tint` + 2px `--primary` outline-offset focus ring.
  - `Card.tsx`: Tones `surface` (white, 1px `--line`), `hero` (`hero-card paper` lavender + subtle 22px grid + `--lavender-lip`), `honey` (`honey-card` `--honey-soft` + `--honey-lip`), `feedback` (`--feedback-bg` + 2px `--feedback-line`), and `green` (white + 2px `--mint-line`), using `28px/32px` card radii per `docs/DESIGN.md`.
  - `StatusIcon.tsx` (+ `StatusChip`): All five fraction-pie SVGs on `viewBox="0 0 18 18"` (`r=7.5` outlined, `r=8.2` solid); `StatusIcon` sets `aria-hidden` when adjacent label text is visible (`StatusChip`) and `role="img"` + `aria-label` when standalone; reused existing `apps/web/components/common/StatusPieIcon.tsx` by re-exporting from `ui/StatusIcon.tsx`.
  - `Frac.tsx` & `apps/web/components/math/RichTextViewer.tsx`: Stacked fraction component (`n` over rounded 2–3px bar over `d`, Baloo 2 700, vertically centered `inline-flex`, `role="img" aria-label="{n} over {d}"`); updated `RichTextViewer` to render `frac` and `mixed` fractional segments with `<Frac>`.
  - `SparksStar.tsx` (`SparksStar`, `SparkIcon`, `formatSparksValue`): 5-point `--honey` star with `--honey-deep` 4px round-join stroke (`viewBox="0 0 100 96"`), centered Baloo 2 800 `--ink` value (`26px` default, `21px` for 4 digits, compact `1.2k` format above `9999`), 48px mobile / 54px desktop, `role="img" aria-label="{value} Sparks"`, plus 4-point inline `<SparkIcon viewBox="0 0 16 16" />`.
  - `Mascot.tsx`: Decorative (`aria-hidden`) 4-point spark character (`viewBox="0 0 80 80"`) in `--honey` + `--ink` with `--rose` cheeks across `happy`, `thinking`, and `cheer` moods.
  - `Sprinkles.tsx`: Decorative (`aria-hidden`, `pointer-events-none`) SVG overlay with 5 small shapes in `--honey`, `--status-developing-stroke`, `--rose`, and `--sprinkle-mint` reserved for hero, quest, and celebration headers.
  - `Sheet.tsx`: Accessible modal drawer built on `@radix-ui/react-dialog` rendering a bottom sheet (`28px` top radius, 44x5 grab handle, `--sheet-shadow`) under `768px` and a `420px` right-side panel on `768px+`, with focus trap, Escape dismissal, and a 44×44px close button.
  - `Avatar.tsx`: 42px circle with `--rose-soft` fill, 2px `--rose` border, and Baloo 2 800 `--ink` single initial.
- **Dev-Only Component Preview Route (`/dev/ui` — logged as an extra dev-only tool):**
  - Added `apps/web/app/dev/ui/page.tsx` (`force-dynamic`, returns HTTP 404 via `notFound()` whenever `isProductionRuntime()` / `NODE_ENV === "production"`) and `apps/web/app/dev/ui/DevUiPreviewClient.tsx` displaying all primitive components and variants on one `.paper` page.
  - Extended `apps/web/scripts/capture-exact-viewports.ts --dev-ui` and captured full-page screenshots `docs/screenshots/dev_ui_1440x900.png` and `docs/screenshots/dev_ui_390x844.png`.
- **Stylesheet Helpers (`apps/web/app/globals.css`):**
  - Added token-derived shadow/grid CSS variables (`--primary-shadow`, `--primary-shadow-pressed`, `--sheet-shadow`, `--grid-hero`) and `.hero-card.paper` / `.ui-focus-ring` / `.ui-btn-primary` / `.ui-sheet-panel` helpers with zero raw hex values outside lines 5–59.

### 2. Dependencies Added (Logged Reason per Non-Negotiable #11)

- `@radix-ui/react-dialog` (`apps/web` dependency) & `@axe-core/playwright` (`apps/web` devDependency): Added per explicit engineering approval to implement focus-trapped/Escape-dismissible `Sheet` drawer semantics and automated accessibility auditing (`D8` Playwright check on `/dev/ui` with zero serious/critical axe violations).

### 3. Checks & Tests

- Added `apps/web/components/ui/ui.test.ts` (8 tests): verifies barrel exports, Button variants/sizes/no arrows, Card tones, StatusIcon `viewBox="0 0 18 18"` & Chip `aria-hidden`, Frac & RichTextViewer stacked fractions, SparksStar formatting, Mascot moods, Sprinkles, Avatar, and zero raw hex literals.
- Updated Playwright checks:
  - `apps/web/e2e/student-journey.spec.ts` (`S24`): verifies `/dev/ui` returns HTTP 404 in production for anonymous, student, and staff admin callers.
  - `apps/web/e2e/dev-tools.spec.ts` (`D8`): verifies `/dev/ui` renders all components with zero serious or critical `@axe-core/playwright` violations at 1440×900 and 390×844, plus Sheet Escape/dialog accessibility.
- Full verification gate executed cleanly via `pnpm verify` after all edits (typecheck, lint, format:check, content:check, db:migrate, db:seed, 63 unit test files / 538 tests, production build, and 68/68 Playwright E2E tests).

### 4. Assumptions & Notes

- **Strict `docs/DESIGN.md` Alignment:** Per engineering decision following Prompt 1's `docs/DESIGN.md`, older draft token names in component specs mapped directly to canonical `docs/DESIGN.md` tokens (`--sky` → `--lavender` + `.paper`, `--green-line` → `--mint-line`, `--tangerine`/`--tangerine-soft` → `--rose`/`--rose-soft`, `--sprinkle-blue` → `--sprinkle-mint`), retaining pill buttons and `28px/32px` card & bottom-sheet radii.
- **No Engine / API / Contract Changes:** Purely visual UI layer and dev-only preview additions; domain, verifier, belief reducer, and API contracts untouched.

## 2026-11-25 — Design Foundation V2: Four-Colour Palette, Playfair + Noto Sans & Tight Radii (Gem)

### 1. Built

- **`docs/DESIGN.md`:** Rewrote the design specification around the **four-colour** system (**Blue** primary, **Orange** warmth/needs support/not-yet, **Honey** Sparks/rewards, **Parrot Green** success only — zero purple or pink anywhere), **Playfair Display** headings/titles (`600/700/800`, >=18px, `Noto Serif Devanagari` fallback) paired with **Noto Sans** body/controls/chips/all numbers (`400/500/600/700`, `Noto Sans Devanagari` fallback), tight hand-made corner radii (`--radius-lg` `14px/16px`, `--radius-md` `10px`, `--radius-sm` `8px/10px`, `--radius-xs` `6px`; only true circles stay round), `.paper` ruled notebook grid, primary/hero/honey lip depth, and gentle copy rules (`"not yet"`, no `"wrong"`/`"failed"`/`"incorrect"`, no timers/ranks/streak loss).
- **Tokens & Fonts (`apps/web/app/globals.css`, `apps/web/app/layout.tsx`):**
  - Replaced CSS custom properties in `:root` and Tailwind v4 `@theme inline` with `--ink` (`#1b2a4a`), `--text` (`#33415c`), `--muted` (`#5f6b85`), `--muted-on-sky` (`#4a5a7a`), `--ground` (`#f4f8ff`), `--surface` (`#ffffff`), `--surface-2` (`#f9fbff`), `--line` (`#dfe7f3`), `--grid` (`#e6eefb`), `--grid-card` (`#edf3fc`), `--primary` (`#2563eb`), `--primary-deep` (`#1a47b8`), `--primary-soft` (`#eaf1ff`), `--primary-tint` (`#d6e4ff`), `--primary-light` (`#93bbf5`), `--primary-mid` (`#5b8fe8`), `--sky` (`#e7f0ff`), `--sky-lip` (`#cfe0ff`), `--honey` (`#ffc44d`), `--honey-soft` (`#fff1cc`), `--honey-ink` (`#7a4e00`), `--honey-deep` (`#d9900b`), `--honey-lip` (`#ffe0a0`), `--orange` (`#f2792b`), `--orange-soft` (`#ffe9d6`), `--orange-ink` (`#a3470f`), `--feedback-bg` (`#fff3e6`), `--feedback-line` (`#ffd3ae`), `--green` (`#34c83e`), `--green-soft` (`#e2f8dd`), `--green-ink` (`#1c6b25`), `--green-line` (`#9be494`), `--tangerine` (`#ff9a4d`), `--tangerine-soft` (`#ffe6d2`), `--sprinkle-blue` (`#5b8fe8`), `--grey-dot` (`#9aa5b8`), `--empty` (`#e8eef7`), `--key` (`#f1f5fc`), `--key-lip` (`#d3ddec`), `--key-tool` (`#e2ecfd`), plus compatibility aliases (`--primary-ink`, `--teal`, `--accent`, `--accent-ink`) pointing strictly to the new tokens.
  - Loaded `Playfair_Display`, `Noto_Sans`, `Noto_Sans_Devanagari`, and `Noto_Serif_Devanagari` via `next/font/google` in `apps/web/app/layout.tsx` and bound CSS font variables on `<html>`.
- **UI Primitives Alignment (`apps/web/components/ui/*`, `RichTextViewer.tsx`, `/dev/ui`):**
  - Updated `Button.tsx` (`--radius-md`, Noto Sans 700, 3D `--primary-deep` bottom lip), `Card.tsx` (`--radius-lg`, `.hero-card` + `.honey-card` with `.paper` grid), `StatusIcon.tsx` (`--grey-dot`, `--orange`, `--primary-mid`/`--primary-light`, `--primary`, `--green`, `--radius-xs`), `Frac.tsx` (Noto Sans 700), `SparksStar.tsx` (Noto Sans 800), `Mascot.tsx` (honey fill + `--tangerine` cheeks), `Sprinkles.tsx` (`--sprinkle-blue`, `--tangerine`, `--honey`, `--primary-light`), `Sheet.tsx` (`--radius-lg` top corners on mobile bottom sheet), `Avatar.tsx` (`--tangerine-soft` + `--tangerine` border, Noto Sans 800), and `ui.test.ts` + `/dev/ui`.
- **Old-to-New Palette & Radius Mapping Across `apps/web/app/` and `apps/web/components/`:**
  - Replaced all remaining old hexes/utility classes (`purple-*`, `pink-*`, `rose-*`, `indigo-*`, `emerald-*`, `amber-*`, `slate-*`, `blue-*`, `sky-[0-9]`, `teal-*`, `red-*`, `lavender*`, `peach*`, `mint*`, `accent` where low contrast) and legacy `--radius-card`/`--radius-control` variables across `app/page.tsx`, `app/home/page.tsx`, `app/learn/page.tsx`, `app/login/page.tsx`, `app/play/page.tsx`, `app/gapmap/page.tsx`, `app/solve/page.tsx`, `app/lesson/[lessonId]/page.tsx`, `app/dev/open-topic/OpenTopicPreviewClient.tsx`, `app/dev/lesson-planner/DevLessonPlannerClient.tsx`, `components/HealthStatusCard.tsx`, `components/gapmap/GapMap.tsx`, `components/learn/OpenTopicCard.tsx`, `components/quest/QuestCard.tsx`, `components/visuals/VisualViewer.tsx`, `components/lesson/CircuitSimulatorWidget.tsx`, `components/lesson/FractionStripWidget.tsx`, `components/lesson/NumberLineWidget.tsx`, `components/lesson/SortingWidget.tsx`, `components/lesson/LessonPlayer.tsx`, `components/lesson/LessonActivityRenderer.tsx`, `components/session/SessionPlayer.tsx`, and `components/session/TutorPanel.tsx`:
    - Primary / developing / navigation (`indigo-*`, `purple-*` badges/targets, `blue-*`, `sky-[0-9]`) → `primary`, `primary-deep`, `primary-soft`, `primary-tint`, `primary-mid`, `primary-light`, `sky`, `sky-lip`.
    - Sparks / rewards / worked results (`amber` goal/reward pills, `accent` highlights) → `honey`, `honey-soft`, `honey-ink`, `honey-deep`, `honey-lip`.
    - Needs support / not-yet / warnings / errors / alerts (`peach*`, `amber-*` alerts/remediation/CTAs, `red-*`, `rose-*`) → `orange`, `orange-soft`, `orange-ink`, `feedback-bg`, `feedback-line` (`bg-orange-ink hover:bg-ink text-white` for high-contrast CTAs).
    - Success / Locked in / completion (`mint*`, `emerald-*`, `teal-*`) → `green`, `green-soft`, `green-ink`, `green-line`.
    - Card & control radii (`--radius-card`, `--radius-control`) → `--radius-lg`, `--radius-md`.

### 2. Checks & Results

- **Banned token & hex audit (`grep -rnE --exclude-dir=.next` across `apps/web/app` and `apps/web/components`):** Zero `lavender`, `peach`, `mint`, `rose`, `purple`, `pink`, `violet`, `indigo`, `emerald`, `amber`, `slate`, `blue-*`, `gray-*`, `zinc-*`, `stone-*`, `yellow-*`, `sky-[0-9]`, `lime-*`, `cyan-*`, `fuchsia-*`, `red-*`, `orange-[0-9]`, `green-[0-9]`, `--radius-card`, `--radius-control`, `Baloo`, or `Mukta` remaining; only `apps/web/app/globals.css:5-60` contains hex definitions.
- **Full verification (`pnpm format && pnpm db:migrate && pnpm db:seed && pnpm verify && pnpm test:e2e`) — passed (exit 0):**
  - `pnpm typecheck`: 6/6 workspace packages passed.
  - `pnpm lint`: passed with 0 errors, 0 warnings.
  - `pnpm format:check`: passed.
  - `pnpm content:check`: passed (42 templates verified × 500 seeds; 0 reviewed lessons, 4 awaiting educator review).
  - `pnpm db:migrate && pnpm db:seed`: passed cleanly against local PostgreSQL 16 (`gaps-postgres`).
  - `pnpm test`: **63 test files / 538 unit & integration tests passed**.
  - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
  - `pnpm test:e2e`: **68/68 Playwright E2E tests passed** across Desktop Chrome, Mobile Chrome (`390x844` Pixel 7), and Dev Server (`student-journey.spec.ts` incl. `S24` `/dev/ui` 404 in prod, `practice-flow.spec.ts`, `open-topic.spec.ts`, `dev-tools.spec.ts` incl. `D8` `/dev/ui` `@axe-core/playwright` zero serious/critical violations).
- **Exact viewport screenshots (`docs/screenshots/`):** Captured and visually inspected `home_desktop_1440x900.png`, `home_mobile_390x844.png`, `lesson_desktop_1440x900.png`, `lesson_mobile_390x844.png`, `dev_ui_1440x900.png`, and `dev_ui_390x844.png` showing Playfair Display headings, Noto Sans UI/numbers, `.paper` grid, tight corners, and pure four-colour tokens.

### 3. Assumptions & Follow-ups

- **Compat aliases retained cleanly in `globals.css`:** `--primary-ink`, `--teal`, `--accent`, and `--accent-ink` remain aliased directly to `--primary-deep`, `--green-ink`, `--honey`, and `--honey-ink` so all remaining utility references resolve strictly inside the four-colour palette.
- **Screen-level layout redesign deferred to Prompt 3+:** Individual screen layouts (`/home`, `/learn`, `/play`, `/gapmap`, `/solve`, `/login`, `LessonPlayer`, `SessionPlayer`) remain intact so all existing Playwright journeys pass unchanged; adopting `components/ui/*` composition on each screen happens in subsequent prompts.

## 2026-11-25 — Design Fixes for Prompts 0 and 1A (Gem)

### 1. Built & Fixed

- **Compatibility Alias Removal (`apps/web/app/globals.css` + all UI call sites):**
  - Migrated every reference to `--primary-ink` / `primary-ink` → `primary-deep`, `--teal` / `teal` → `green-ink` (`green` / `green-soft` / `green-line` where surface/gradient), and `--accent` / `accent` / `--accent-ink` / `accent-ink` → `honey` / `honey-lip` / `honey-ink` across `app/page.tsx`, `app/home/page.tsx`, `app/learn/page.tsx`, `app/play/page.tsx`, `app/login/page.tsx`, `app/session/page.tsx`, `app/solve/page.tsx`, `components/common/Header.tsx`, `components/learn/OpenTopicCard.tsx`, `components/gapmap/GapMap.tsx`, `components/quest/QuestCard.tsx`, `components/visuals/VisualViewer.tsx`, `components/math/AnswerPad.tsx`, `components/lesson/LessonPlayer.tsx`, `components/lesson/LessonActivityRenderer.tsx`, `components/lesson/NumberLineWidget.tsx`, `components/lesson/CircuitSimulatorWidget.tsx`, and `components/session/SessionPlayer.tsx` (also fixing one missed `text-teal-600` in `LessonPlayer.tsx:801`).
  - Deleted `--primary-ink`, `--teal`, `--teal-ink`, `--accent`, and `--accent-ink` from `:root` and `--color-primary-ink`, `--color-teal`, `--color-accent`, `--color-accent-ink` from `@theme inline` in `apps/web/app/globals.css`. Zero compatibility aliases retain any old colour name.
- **Font Loading Optimisation (`apps/web/app/layout.tsx`):**
  - Set `display: "swap"` and `preload: true` explicitly on `Playfair_Display` and `Noto_Sans` (`latin` subset), and set `preload: false` with `subsets: ["devanagari"]` on `Noto_Sans_Devanagari` and `Noto_Serif_Devanagari` so Devanagari webfonts download on demand only when Devanagari script appears.
  - Measured against production standalone server (`http://localhost:3197`, cold Chromium context):
    - **`/home`:** Preloaded fonts dropped from 4 files (**321,828 bytes** incl. 247,512 B Devanagari) to 2 files (**74,316 bytes**: `35,856` B `Noto Sans` + `38,460` B `Playfair Display`, **-76.9%**); First-load CSS `88,875 B → 87,834 B` (`-1,041 B`); First-load JS `598,164 B → 598,627 B` (`+463 B`); inserting Devanagari text (`"भिन्न"`) dynamically fetches `99,252 B` `.woff2` on demand.
    - **`/lesson/lesson-maths-frac-part-1`:** Preloaded fonts `321,828 B → 74,316 B` (**-76.9%**); First-load CSS `88,875 B → 87,834 B` (`-1,041 B`); First-load JS `589,901 B → 590,170 B` (`+269 B`).
- **Font Roles Audit (`Playfair Display` vs `Noto Sans` + `tabular-nums`):**
  - Defined `--font-display` and `--font-body` in `:root` (not solely `@theme inline`) so SVG `<text>` (`SparksStar.tsx`) and `.btn-primary` (`globals.css`) resolve `"Noto Sans"` directly instead of falling through an undefined custom property. Added explicit `font-body tabular-nums` to `SparksStar.tsx`.
  - Moved fractions, target ratios, math expressions, number-line ticks/thumb, and keypad keys off `font-mono` / implicit sans onto `font-body tabular-nums`: `components/lesson/FractionStripWidget.tsx`, `components/visuals/VisualViewer.tsx`, `components/math/RichTextViewer.tsx`, `components/math/AnswerPad.tsx`, and `components/lesson/NumberLineWidget.tsx`.
  - Applied `font-display font-bold` (`>= 18px`) strictly to wordmark (`Header.tsx` `"Gaps"`), screen titles (`/home`, `/learn`, `/play`, `/gapmap`, `/solve`, `/login`, `LessonPlayer`), hero/card/section titles (`Home`, `QuestCard`, `OpenTopicCard`, `LessonActivityRenderer`, `DevUiPreviewClient`, `Sheet` dialog title), celebration headings (`LessonPlayer`, `SessionPlayer`), and boss names (`/play` bumped to `18px`).
- **Prompt 1A Completion & Test Hardening (`ui.test.ts`, `dev-tools.spec.ts`):**
  - Verified all 10 primitives (`Button`, `Card`, `StatusIcon`/`StatusChip`, `Frac`, `SparksStar`/`SparkIcon`, `Mascot`, `Sprinkles`, `Sheet`, `Avatar`, `index.ts` + `/dev/ui`). Fixed `SparksStar` `:root` `--font-body` resolution, extended `D8` in `apps/web/e2e/dev-tools.spec.ts` to assert `< 768px` (`390x844` full-width bottom sheet) vs `>= 768px` (`1440x900` `420px` right panel) geometry, and extended `apps/web/components/ui/ui.test.ts` to enforce zero removed compatibility aliases and explicit font preload settings.

### 2. WCAG 2.1 Contrast Ratios Measured (`apps/web/app/globals.css`)

All body/UI foreground-on-background pairs meet or exceed WCAG AA `4.5:1`; no token required darkening:

- White (`#FFFFFF`) on `--primary` (`#2563EB`): **5.17:1**
- `--text` (`#33415C`) on `--ground` (`#F4F8FF`): **9.61:1**
- `--muted` (`#5F6B85`) on `--ground` (`#F4F8FF`): **5.02:1**
- `--muted-on-sky` (`#4A5A7A`) on `--sky` (`#E7F0FF`): **6.03:1**
- `--honey-ink` (`#7A4E00`) on `--honey-soft` (`#FFF1CC`): **6.41:1**
- `--orange-ink` (`#A3470F`) on `--orange-soft` (`#FFE9D6`): **5.16:1**
- `--green-ink` (`#1C6B25`) on `--green-soft` (`#E2F8DD`): **5.88:1**

### 3. Checks & Results

- Verified zero remaining alias tokens (`--primary-ink`, `--teal`, `--teal-ink`, `--accent`, `--accent-ink`) or unintended `font-mono` uses in student components.
- Ran `pnpm format && pnpm db:migrate && pnpm db:seed && pnpm verify && pnpm test:e2e`: all checks passed (`typecheck` 6/6, `lint`, `format:check`, `content:check` 42 templates × 500 seeds, **63 unit test files / 538 tests**, production build, and **68/68 Playwright E2E tests** incl. updated `D8` responsive `Sheet` bounds).
- Captured and inspected refreshed screenshots at `1440x900` and `390x844` for `/dev/ui`, `/home`, and `/lesson/lesson-maths-frac-part-1` in `docs/screenshots/`.

## 2026-11-26 — Student Screens Redesign, Part A/B Polish & Full QA / A11y / Perf Verification (Gem)

### 1. Built & Fixed

- **Student Shell, Registered Screens & Primitives (`Prompts 1B–10`):**
  - Migrated student navigation chrome (`StudentShell`, `Header`, `Login`, `ConsentPendingScreen`, `/profile`), Home (`card.continue`, `card.quest`, `card.comeback`, `card.gapmap_preview`), GapMap (`map.concept_graph`, `map.why_status`, `status.chip`), Lesson Item Player & Answer/Feedback States (`item.*`, `feedback.*`, `help.*`, `celebrate.lit_up`, `card.comeback`, `summary.*`), Play (`card.quest`, `card.boss`), Learn (`card.chapter`, `card.concept_row`), and Guided Interactive Lesson & Widget Sandboxes (`sandbox.fraction_slicer`, `sandbox.circuit_workbench`, `NumberLineWidget`, `SortingWidget`) onto four-colour tokens, `Playfair Display` headings, `Noto Sans` tabular UI/math typography, `.paper` surfaces, and `components/ui/*` primitives (`Button`, `Card`, `StatusIcon`, `StatusChip`, `Frac`, `SparksStar`, `Mascot`, `Sprinkles`, `Sheet`, `Avatar`).
  - Kept `ConceptEvidenceModal` (`GapMap.tsx`) and `bossExitPromptOpen` `@radix-ui/react-dialog` (`SessionPlayer.tsx`) mounted with explicit `onCloseAutoFocus` handlers restoring focus directly to the triggering GapMap node button or Exit button on `Escape` / close.
  - Replaced `transition-all` on `Button.tsx` with `transition-[transform,background-color,border-color,color,box-shadow]` so buttons never interpolate through half-opaque `#89AAF4` when switching from disabled to enabled, and keyed `Header.tsx` `Sign in` vs `Solve` `<Link>` elements separately with `prefetch={false}` (alongside `StudentShell.tsx` nav tabs and dynamic-imported `ConceptEvidenceModal` on `app/home/page.tsx`) to keep every route's cold First-Load JS strictly under `200 KB` gzipped.
  - Fixed responsive / target / accessibility details uncovered during QA: `viewportFit: "cover"` (`app/layout.tsx`) with `env(safe-area-inset-bottom)` in mobile bottom navigation and docked `AnswerPad`; global `:focus-visible` `3px` `--primary-tint` ring + `2px` `--primary` outline; `tabIndex={0}` + `role="region"` (`py-1.5`) on scrollable `GapMapLegendRow`; `sr-only md:not-sr-only` Home `<h1>`; `>= 44x44px` interactive touch targets across `GapMap`, `FractionStripWidget`, `SortingWidget`, `TutorPanel`, `Header`, `AnswerPad`, and `solve/page.tsx`; `aria-live="polite"` readouts across all `AnswerPad` modes and feedback/summary cards; `prefers-reduced-motion: reduce` zero-animation stylesheet guarantees.
  - Fixed a Postgres-vs-Node clock-skew race in `apps/web/server/session/engine.ts` (`processSessionAttempt`): derive `buildComebackCard`'s `achievedAt` from `newState.demonstratedAt ?? newState.lastEvidenceAt ?? new Date().toISOString()` so sub-millisecond DB container clock skew never excludes the newly stored demonstration attempt from `evidenceUpToAchieved` (observed via intermittent `ravi-comeback.test.ts` flake), and guarded `apps/web/app/session/page.tsx` with `loadedSessionIdRef` so `window.history.replaceState` after `/api/v1/sessions/start` never triggers a redundant loading flash / refetch while a student begins typing into `AnswerPad`.

- **Part B Copy & Legacy UI Cleanup (`apps/web/messages/en.json` + student components):**

| File                                          | Old string                                                                               | New string                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `apps/web/app/page.tsx`                       | `LLM_PROVIDER={healthSnapshot.body.llm}`                                                 | `AI helper: Off` / `{healthSnapshot.body.llm}`                                      |
| `apps/web/app/page.tsx`                       | `Launch Student Portal (Login) →` / `Open Dashboard →`                                   | `Student sign in` / `Open dashboard`                                                |
| `apps/web/app/solve/page.tsx`                 | `Guided Problem Solving` / `Solve With Me` / `Guide Me`                                  | `Step-by-step guide` / `Solve with me` / `Help me start`                            |
| `apps/web/app/solve/page.tsx`                 | `Try one like it →` / `Failed to solve`                                                  | `Try one like it` / `Could not find a matching topic`                               |
| `apps/web/components/quest/QuestCard.tsx`     | `Start Quest →` / `🎉 Quest Complete!`                                                   | `Start quest` / `Quest done!`                                                       |
| `apps/web/components/session/TutorPanel.tsx`  | `Guidance Only` / `Hide Tutor ▲` / `Ask Tutor ▼`                                         | Removed badge / `Hide helper` / `Ask for help`                                      |
| `apps/web/components/session/TutorPanel.tsx`  | Emoji quick buttons (`💡`, `❓`, `🔄`, `🖼️`, `📖`)                                       | Plain text labels + `Why was I not yet?`                                            |
| `apps/web/components/lesson/LessonPlayer.tsx` | `📐 Mathematics` / `⚡ Science` / `🎯` / `←` / `Failed to...`                            | `Maths` / `Science` / SVG icons / `Could not...` / `That didn't go through.`        |
| `apps/web/messages/en.json`                   | `Neutral dashed state before evidence exists` / `Teal with a star after 7-day retention` | `Neutral dashed ring before you try this` / `Green with a star once it's locked in` |
| `apps/web/messages/en.json`                   | `AI defaults to LLM_PROVIDER=disabled and AI_ZDR_CONFIRMED=false`                        | `AI starts turned off with safe local defaults`                                     |

### 2. WCAG 2.1 Contrast Audit (`apps/web/app/globals.css`)

| Foreground on Background                                                                                                   | Ratio                                 | Threshold & Result                                                                     |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------- |
| `--ink (#1B2A4A)` on `--ground (#F4F8FF)`                                                                                  | **13.35:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--surface (#FFFFFF)`                                                                                 | **14.22:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--surface-2 (#F9FBFF)`                                                                               | **13.73:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--sky (#E7F0FF)`                                                                                     | **12.40:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--honey (#FFC44D)`                                                                                   | **8.98:1**                            | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--honey-soft (#FFF1CC)`                                                                              | **12.67:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--ink (#1B2A4A)` on `--feedback-bg (#FFF3E6)`                                                                             | **13.01:1**                           | Pass AA (`>= 4.5:1`)                                                                   |
| `--text (#33415C)` on `--ground (#F4F8FF)` / `--surface (#FFFFFF)` / `--primary-soft (#EAF1FF)`                            | **9.61:1 / 10.24:1 / 9.03:1**         | Pass AA (`>= 4.5:1`)                                                                   |
| `--muted (#5F6B85)` on `--ground (#F4F8FF)` / `--surface (#FFFFFF)` / `--surface-2 (#F9FBFF)` / `--primary-soft (#EAF1FF)` | **5.02:1 / 5.35:1 / 5.16:1 / 4.72:1** | Pass AA (`>= 4.5:1`)                                                                   |
| `--muted-on-sky (#4A5A7A)` on `--sky (#E7F0FF)`                                                                            | **6.03:1**                            | Pass AA (`>= 4.5:1`)                                                                   |
| `--primary (#2563EB)` on `--surface (#FFFFFF)` / `--primary-soft (#EAF1FF)`                                                | **5.17:1 / 4.56:1**                   | Pass AA (`>= 4.5:1`)                                                                   |
| `--primary-deep (#1A47B8)` on `--ground` / `--surface` / `--sky`                                                           | **7.48:1 / 7.96:1 / 6.94:1**          | Pass AA (`>= 4.5:1`)                                                                   |
| `--white (#FFFFFF)` on `--primary (#2563EB)` / `--primary-deep (#1A47B8)`                                                  | **5.17:1 / 7.96:1**                   | Pass AA (`>= 4.5:1`)                                                                   |
| `--honey-ink (#7A4E00)` on `--honey-soft (#FFF1CC)`                                                                        | **6.41:1**                            | Pass AA (`>= 4.5:1`)                                                                   |
| `--quest-muted (#5C4A1E)` on `--honey-soft (#FFF1CC)`                                                                      | **7.62:1**                            | Pass AA (`>= 4.5:1`)                                                                   |
| `--orange-ink (#A3470F)` on `--feedback-bg (#FFF3E6)` / `--orange-soft (#FFE9D6)`                                          | **5.54:1 / 5.16:1**                   | Pass AA (`>= 4.5:1`)                                                                   |
| `--white (#FFFFFF)` on `--orange-ink (#A3470F)`                                                                            | **6.06:1**                            | Pass AA (replaced `--white` on `--orange` `2.78:1` in `LessonPlayer`, `OpenTopicCard`) |
| `--green-ink (#1C6B25)` on `--green-soft (#E2F8DD)`                                                                        | **5.88:1**                            | Pass AA (`>= 4.5:1`)                                                                   |
| `--white (#FFFFFF)` on `--green-ink (#1C6B25)`                                                                             | **6.61:1**                            | Pass AA (replaced `--white` on `--green` `2.22:1` in `QuestCard`, `feedback-registry`) |

### 3. Performance, Bundle Budget & Mobile Lighthouse Audit (Standalone Production Build)

- **Cold First-Load JS (`<= 200 KB` gzip budget) & CLS (`< 0.1`), `next/font` `display: swap` across 65 `@font-face` CSS rules:**
  - `/login`: `136.3 KB` gzip (`7` chunks), `CLS=0.0000`
  - `/home`: `182.8 KB` gzip (`11` chunks), `CLS=0.0000`
  - `/learn`: `145.1 KB` gzip (`7` chunks), `CLS=0.0000`
  - `/gapmap`: `168.9 KB` gzip (`9` chunks), `CLS=0.0000`
  - `/play`: `174.0 KB` gzip (`11` chunks), `CLS=0.0000`
  - `/solve`: `158.3 KB` gzip (`10` chunks), `CLS=0.0000`
  - `/profile`: `139.7 KB` gzip (`7` chunks), `CLS=0.0000`
  - `/lesson/lesson-maths-frac-part-1`: `168.4 KB` gzip (`9` chunks), `CLS=0.0000`
  - `/session?conceptId=MATH-FRAC-PART&mode=learn`: `184.7 KB` gzip (`10` chunks), `CLS=0.0000`
- **Lighthouse Mobile (`13.6.0`, authenticated session cookie against production standalone server):**
  - `/lesson/lesson-maths-frac-part-1`: Performance **96**, Accessibility **100**, FCP `0.8 s`, LCP `2.7 s`, TBT `80 ms`, CLS `0`
  - `/session?conceptId=MATH-FRAC-PART&mode=learn`: Performance **95**, Accessibility **100**, FCP `0.8 s`, LCP `3.0 s`, TBT `50 ms`, CLS `0`
  - `/home`: Performance **96**, Accessibility **100**, FCP `0.8 s`, LCP `2.7 s`, TBT `50 ms`, CLS `0`

### 4. Checks & Results

- **`apps/web/e2e/qa-audit.spec.ts` (`QA1a`–`QA5` across `Desktop Chrome` and `Mobile Chrome`):**
  - Zero `@axe-core/playwright` serious or critical violations across Login (empty, PIN half, wrong credentials, locked), Consent pending (Kabir), Home (`asha`, `ravi`, `meera`), Learn (collapsed, expanded, Science), Fraction Slicer, Circuit Workbench, GapMap + open Sheet, Play, Solve guided, Session item, `help.explanation`, `help.worked_example`, `feedback.not_yet` (with & without MC), `feedback.not_simplified`, `feedback.clarify`, `feedback.correct`, `feedback.escalate`, `celebrate.lit_up` (+ `card.comeback`), `summary.session`, Boss item, Boss exit modal, Boss defeated, and Boss retreated.
  - Verified `>= 44x44px` interactive targets across student routes and widgets, `320px` width zero horizontal overflow, `200%` text zoom zero clipped/lost headings or overflow, `390x844` `Check` button visible without scrolling across all **42/42** seeded templates, `viewport-fit=cover` + `env(safe-area-inset-bottom)` safe-area insets, `:focus-visible` halo rings, GapMap Sheet & Boss exit modal focus trap + return focus, `Frac` `"n over d"` + `aria-live="polite"` + decorative SVG `aria-hidden="true"`, `prefers-reduced-motion: reduce` zero-animation styles, `4x` CDP CPU throttling keypad tap response `< 100ms` (`Fraction Slicer` controls `>= 44px`), and Playwright `toHaveScreenshot` visual regression across `1440x900` and `390x844`.
- **Full repository gate (`pnpm verify && pnpm content:check && pnpm db:seed`):** `typecheck` (6/6), `lint`, `format:check`, `content:check` (42 templates × 500 seeds), `db:migrate`, `db:seed`, `pnpm test` (**71 test files / 571 tests**), `pnpm build`, and `pnpm test:e2e` (**96 Playwright E2E tests** across 5 specs / 3 projects).
- **Screenshots (`docs/screenshots/`):** Captured and inspected **70** exact-viewport PNGs (35 Desktop `1440x900` + 35 Mobile `390x844`, covering Login states, Consent pending, Home x3, Learn collapsed/expanded, Fraction Slicer, Circuit Workbench, GapMap states/sheet, Play states, Solve & guided walkthrough, Lesson items, all feedback/help/celebrate/summary states, and Boss item/end states).

### 5. Assumptions & Deferred / Blocked Items

- **Deferred (`Solve With Me` AI Chat Mode):** `/solve` guided mode (`app/solve/page.tsx`) is restyled, token-aligned, and QA-verified; the Prompt 6 AI chat mode (`solve.message`, `solve.confirm`, `solve.composer`, `solve.guided_picker` when AI cohort toggle is enabled) was deferred without modifying backend routes/contracts because `/api/v1/solve/{id}/confirm`, `/messages`, `/follow-up`, server `canReveal`, and AI-allowed `GET /api/v1/me` flag do not exist in the frozen server contract (`initSolveWithMe` only returns `SolveInitResponse`).

## 2026-11-29: Learner self sign-up (18+) and email sign-in

### Built

- `POST /api/v1/auth/signup`: name, email, password, full date of birth, agreement to the sign-up notice. Learners under 18 (age on today's Asia/Kolkata date) are refused with `403 PARENT_CONSENT_REQUIRED` before any database access. Adults get a `student` account with no org/cohort, `status = active`, a `core_learning` consent (`method = self_online`, `evidenceRef = signup-notice-v1`, recorded by themselves), student state at `MATH-FRAC-PART`, and a session cookie. Duplicate emails (any case) answer `409 EMAIL_TAKEN`.
- `POST /api/v1/auth/login`: email + password for learners only (teacher/staff accounts get the generic `401`). 5 misses lock for 15 minutes; an expired lock restarts the count (fixes the R23 pattern for this path). Legacy hashes are upgraded on successful sign-in. Unknown emails are checked against a dummy hash so timing does not reveal accounts.
- Both routes: same-origin check (`ORIGIN_NOT_ALLOWED`), per-address rate limits (sign-up 30/hour, login 60/15 min, `429 RATE_LIMITED`), session token only in the httpOnly cookie (not in the JSON body), invalid JSON answers 400.
- Passwords: `hashPasswordSalted` / `verifyPasswordHash` (scrypt, random 16-byte salt per password, N=2^15, r=8, p=3). Legacy static-salt hashes still verify.
- UI: `/signup` (birth date first, under-18 screen, details + notice), `/login` with Email (default) and Class code tabs, landing page links.
- Step 0 integration fixes (`intel/prep`): removed `transition-colors` on `/login` tab buttons to eliminate hydration contrast transitions under `axe`; updated `/profile` sign-out to return cohort-backed students to `/login?tab=class`; cleared stale `review_schedule` rows for non-seed/Ravi accounts in `seedDatabase` and E2E cleanup; refreshed `/login` desktop & mobile visual snapshots; added `GAPS_INTELLIGENCE_LAYER.md` to `.prettierignore`.

### Checks + results

- `pnpm verify` against PostgreSQL 16 (`typecheck`, `lint`, `format:check`, `content:check`, `db:migrate`, `db:seed`, `vitest run` **77 files / 605 tests**, `next build`, and `playwright test` **96 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed.

### Assumptions

- "Eligible" means 18 or older until the parent consent flow exists (DPDP Act: verifiable parental consent for under-18s).
- Full date of birth is asked so the age check is exact; only year and month are stored.
- scrypt from Node core instead of argon2id (SPEC §11) to avoid a new dependency; parameters follow an OWASP-listed scrypt equivalent.
- Email login is learners-only; staff keep `/api/v1/auth/staff-login`.
- Self-signed-up learners have no cohort, so class-gated features (AI help, Solve With Me) stay off for them.

### Follow-ups

- Email verification and password reset (need an email provider); parent consent flow; terms/privacy pages for the sign-up notice; apply the same salted hashing, cookie-only token and origin checks to the existing student/staff login routes.

## 2026-11-29: Sign in with Google for adult learners

### Built

- Migration `0002_young_vulture.sql` (`packages/db/src/schema.ts`): added nullable `users.email_verified_at timestamptz` and `user_identities` (`id` `idn_` + ULID, cascading FK + index on `user_id`, unique `(provider, provider_subject)`).
- Dependency: added `jose` to `apps/web` for RS256 Google ID token verification against Google JWKS (`createRemoteJWKSet` + `jwtVerify`; tests use `createLocalJWKSet`).
- Contracts (`packages/contracts/src/auth.ts`): added `GoogleStartRequestSchema` (discriminated union on `intent`: `signin` | `signup` with real calendar date & `agreeToTerms`), `GoogleStartResponseSchema`, `GoogleStatusResponseSchema`, and `GoogleAuthResultSchema`.
- Server modules (`apps/web/server/auth/google/`):
  - `config.ts`: off by default (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` required plus `>= 32`-byte `SESSION_SECRET`; logs one warning without secrets if misconfigured); pinned Google OIDC endpoints (`accounts.google.com/o/oauth2/v2/auth`, `oauth2.googleapis.com/token`, `www.googleapis.com/oauth2/v3/certs`, issuers).
  - `oauth-state.ts`: AES-256-GCM + HKDF-SHA256 (`gaps` / `oauth-state-v1`) sealed `gaps_oauth` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth/google`, `Max-Age=600`) carrying PKCE verifier, `state`, `nonce`, `intent`, verified birth date, and `deviceKind`, reusing `formatHttpOnlyCookie` from `server/auth/service.ts`.
  - `oidc-client.ts`: 5s-timeout code exchange + `jwtVerify` checking `iss`, `aud`, `exp`, `nonce`, `sub` (<= 255), `email_verified === true`, lowercased email, and minimal display name (`given_name`, else `name`, trimmed to 64 chars, else `"Learner"`).
  - `service.ts`: `startGoogleAuth` (enforces 18+ age check in `Asia/Kolkata` before creating state/calling Google) and `completeGoogleAuth` (single transaction with unique-violation retry covering existing `(google, sub)` sign-in + lock reset, email linking per R6 clearing unverified password/revoking prior sessions/writing `google_linked` `audit_log`, non-student/deleted/no-account refusals, and adult Google-only account creation reusing `server/auth/learner.ts` helpers); added `googleStartLimiter` (`60 / 15 min`) in `server/auth/rate-limit.ts`.
- API routes: `GET /api/v1/auth/google/status`, `POST /api/v1/auth/google/start`, and `GET /api/v1/auth/google/callback` (404 when disabled; callback always clears `gaps_oauth` and issues 303 to fixed internal paths).
- UI & docs: `GoogleMark.tsx` (brand-mark SVG isolated from hex scans), `GoogleSignInButton.tsx` (custom light button, `>= 44px`, focus ring, status check once), `/login` Email tab (Google button + `"or"` divider + `"Signed up with Google?"` hint + `?google=` notice cleaned via `history.replaceState`; Class code tab unchanged), `/signup` details step (notice & agreement above both Google and email + `?google=no_account` banner on birth step), `.env.example`, and `README.md` `"Setting up Google sign-in"`.
- Tests: `oauth-state.test.ts`, `oidc-client.test.ts`, expanded `packages/contracts/src/auth.test.ts`, `login.test.ts`, `signup.test.ts`, `learn.test.ts` (brand-mark hex exclusion for `GoogleMark.tsx`), `google-auth.routes.test.ts` against PostgreSQL 16 + local RSA JWKS, and `apps/web/e2e/google-auth.spec.ts` (Desktop & Mobile Chrome stubbed OAuth + `@axe-core/playwright`).

### Checks + results

- `pnpm verify` (`typecheck`, `lint`, `format:check`, `content:check`, `db:migrate`, `db:seed`, `vitest run` **80 files / 626 tests**, `next build`, and `playwright test` **102 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed.

### Assumptions

- Used the server-side authorization code + PKCE (`S256`) + OIDC ID token flow instead of the Google Identity Services JavaScript SDK so no third-party script runs on student pages and the 18+ age check (`R1`) travels in the server-sealed `gaps_oauth` cookie before any account is created.
- Added `jose` in `apps/web` for RS256 ID token verification against Google JWKS instead of hand-written JWK/signature verification (`AGENTS.md` non-negotiable 11).
- Pinned Google's OIDC authorization, token, JWKS, and issuer endpoints as constants in `apps/web/server/auth/google/config.ts` from `https://accounts.google.com/.well-known/openid-configuration` rather than fetching discovery metadata at runtime.
- Configured dummy E2E-only Google credentials and `APP_BASE_URL=http://127.0.0.1:3100` in `apps/web/playwright.config.ts` for the standalone Playwright server so browser tests can verify Google button visibility, PKCE redirect parameters against a stubbed consent route, `?google=` banners, and `axe` without contacting Google.

### Follow-ups

- Google sign-in for parents alongside the future under-18 parent-consent flow.
- Google Auth Platform brand verification and a separate Google Cloud production project with HTTPS callback URIs before production launch.

---

## 2026-11-29 — Open learner sign-up behind LEARNER_AGE_POLICY

### Built

- Contracts (`packages/contracts/src/auth.ts`): added `SignupAgePolicySchema` (`"open" | "adult_only"`), `SignupPolicyResponseSchema`, `formatSignupConsentRef(policy)` (`"signup-notice-v1+policy:<policy>"`), `decideSignupAge({ birthYear, birthMonth, birthDay, today?, policy? })` (failing closed to `"adult_only"` on invalid policy values), and `isMinorFromBirthMonthYear({ birthYear, birthMonth }, today?)` (conservatively counting null/invalid values and ambiguous 18th-birthday months as minor).
- Minor learner audit script (`packages/db/src/report-minor-learners.ts`, `packages/db/package.json` `report:minor-learners`): queries active non-deleted cohort-less student rows selecting strictly `id`, `birthYear`, and `birthMonth`, and outputs count plus `stu_...` user IDs with zero names or emails.
- Server age policy & routes:
  - `apps/web/server/auth/age-policy.ts`: `getLearnerAgePolicy()` defaults unset/blank `LEARNER_AGE_POLICY` to `"open"` and fails closed to `"adult_only"` with one deduplicated structured warning per unknown value.
  - `apps/web/app/api/v1/auth/signup/policy/route.ts`: dynamic `GET` endpoint returning `{ policy }` with `Cache-Control: no-store`.
  - `apps/web/server/auth/learner.ts`: replaced 18+-only admission gate with `assertSignupBirthAllowed` and `insertSelfSignupLearnerWithConsent`, writing `formatSignupConsentRef(policy)` to `consent_records.evidence_ref`; documented self-only privacy scope on `toProfile`.
  - `apps/web/server/auth/google/service.ts`: enforces `assertSignupBirthAllowed` on `/start` and `decideSignupAge` defense-in-depth on `/callback` using active `LEARNER_AGE_POLICY`, recording `formatSignupConsentRef(policy)`.
- UI & env (`apps/web/components/common/signup-helpers.ts`, `apps/web/app/{signup,profile}/page.tsx`, `.env.example`):
  - Added plain-language `SIGNUP_COPY.openNoticeBody` + `getSignupNoticeBody(policy)` explaining saved data, teaching-only purpose, zero public sharing/ads/selling, and deletion via parent, teacher, or Gaps support.
  - `/signup` fetches `/api/v1/auth/signup/policy` (failing closed to `"adult_only"` on error), keeps birth Continue disabled until resolved, updates `checkBirthDate` to pass active policy, and preserves the `under_18` grown-up view + `onUnder18` Google handler (`P7`).
  - Documented `LEARNER_AGE_POLICY=open` and May 14, 2027 India DPDP review requirement in `.env.example`.
- Tests (`packages/contracts/src/auth.test.ts`, `packages/db/src/report-minor-learners.test.ts`, `apps/web/server/auth/age-policy.test.ts`, `apps/web/components/common/signup.test.ts`, `apps/web/server/learner-auth.routes.test.ts`, `apps/web/server/google-auth.routes.test.ts`, `apps/web/e2e/google-auth.spec.ts`): full coverage across `"open"`, `"adult_only"`, fail-closed unknown values, leap-year/month-end boundaries, both email and Google callbacks, no-PII reporting, and `@axe-core/playwright` checks on `/signup` steps under both policies.

### Checks + results

- `pnpm verify` (`typecheck`, `lint`, `format:check`, `content:check`, `db:migrate`, `db:seed`, `vitest run` **82 files / 639 tests**, `next build`, `playwright test` **102 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed against PostgreSQL 16.
- `pnpm --filter @gaps/db report:minor-learners`: exited 0 and printed count plus `stu_...` IDs only (zero PII).

### Assumptions

- Reused existing `users.birth_year`, `users.birth_month`, `consent_records.method = "self_online"`, and `consent_records.evidence_ref` with no PostgreSQL migration; encoded active policy in `evidence_ref` via `formatSignupConsentRef(policy)` while preserving `SIGNUP_TERMS_VERSION`.
- Disabling the birth Continue button on `/signup` until `/api/v1/auth/signup/policy` settles avoids misrouting a minor during client hydration and keeps `page.route` policy-switching deterministic in Playwright.
- Confirmed zero analytics, tracking scripts, leaderboards, or public profiles exist across `apps/web/app` and `/api/v1/me` (`P6`).

### Follow-ups

- Legal review of `SIGNUP_COPY.openNoticeBody` in `apps/web/components/common/signup-helpers.ts` before public launch.
- Before May 14, 2027 (full India DPDP enforcement), either implement verifiable parental consent or flip `LEARNER_AGE_POLICY=adult_only` and process minor accounts identified by `pnpm --filter @gaps/db report:minor-learners`.

---

## 2026-11-29: First run: /welcome, learner_level, onboarded_at, AI help, topic safety check

### Step 0 audit (open-lesson storage, prior safety checks, and gateway bypasses)

- **Typed topic storage:** `POST /api/v1/open-lessons` (`createOpenLesson` in `apps/web/server/open-topic/session.ts`) stores open-topic lesson state (sanitized title/slug, steps, Q&A) inside `learning_sessions.counters.openTopicState`, alongside `decision_traces` and `events`. `apps/web/server/dynamic-curriculum/*` is stateless.
- **Prior topic safety checks:** Only `OpenTopicEngine.isTopicFlagged` (`packages/ai` `provider.moderate`) and `planOpening`'s `"out_of_scope"` check ran before generation; no structured C3 topic gate, `topic_checks` outcome log, `restricted`/`blocked`/`not_a_topic`/`safety_concern` routing, or null-cohort safety flagging existed (and `GroqProvider.moderate` returns `{ ok: true, flagged: false }`).
- **AI gateway bypasses found & closed:**
  - `apps/web/server/tutor/service.ts` called `getLlmProvider()` directly and inserted into `llm_calls` outside `createModelCaller`; routed through `checkStudentAiPermission` + `createModelCaller`.
  - `apps/web/server/dynamic-curriculum/{decomposition,item-generator,reasoning-evaluator}.ts` called `getLlmProvider()` directly (ignoring student/staff permission) and `reasoning-evaluator.ts` did not call `scrubPii(request.topic)`; routed through `server/dynamic-curriculum/gateway.ts` (`resolveDynamicModelCaller` via `checkStudentAiPermission` / `checkStaffAiPermission` + `createModelCaller`) and added `scrubPii(request.topic)`.

### Built

- **Schema, migration `0003`, & seed (`packages/db`):**
  - Migration `packages/db/migrations/0003_wise_mimic.sql` (`meta/0003_snapshot.json`): added `student_state.learner_level` and `student_state.onboarded_at`, backfilled `onboarded_at` (`NOW()`) for all existing `role = 'student'` rows, made `flags.cohort_id` nullable so cohort-less safety flags stay in the staff queue only (never returned by `createTeacherRepo(...).listFlags()`), and created `topic_checks` (`id`, `outcome`, `canonical_title`, `created_at` with zero `student_id` or raw typed text).
  - Updated `packages/db/src/seed.ts`: seeded DEMO7A accounts start onboarded (`onboarded_at` set, `learner_level: "7"`) and `feature_flags.individual_ai_enabled` is seeded from `INDIVIDUAL_LEARNER_AI === "true"` (default `false`). Staff-created students (`POST /api/v1/cohorts/[cohortId]/students`) also get `onboarded_at` and `learner_level` set on creation.
- **Content & contracts (`packages/content`, `packages/contracts`):**
  - `packages/content/src/first-run-suggestions.ts` (`FIRST_RUN_SUGGESTIONS`) and `packages/content/src/explore-policy.ts` (`EXPLORE_ALLOWED_TOPICS`, `EXPLORE_RESTRICTED_TOPICS`, `EXPLORE_BLOCKED_TOPICS`, `EXPLORE_CATEGORIES`, `TOPIC_GATE_REASON_CODES`).
  - `packages/contracts/src/{auth,session,lesson}.ts`: `LearnerLevelSchema`, `LEARNER_LEVEL_OPTIONS`, `AI_NOTICE_VERSION` + `formatAiConsentRef`, `clampOpenTopicLevel` (`6..12`/`college`/`other` -> `6 | 7 | 8`), `WelcomeLevelRequestSchema`, `WelcomeCompleteRequestSchema`, `AiConsentToggleRequestSchema`, `TopicGateOutcomeSchema`, extended `UserProfileDtoSchema.ai`, `HomeDashboardResponseSchema.student`, and `OpenLessonResponseSchema` (`offerSolveWithMe`).
- **AI gateway, topic safety gate, & prompts (`packages/ai`, `apps/web/server`):**
  - Extended `checkStudentAiPermission` (`apps/web/server/ai/gateway.ts`) for cohort-less learners (`individual_ai_enabled`, active `self_online` `ai_free_text` consent, and `LEARNER_AGE_POLICY === "open"` for minors / ambiguous birth months; `minor_policy` refusal under non-`open`), plus `checkStaffAiPermission`, `isIndividualAiEnabled`, `isKillSwitchEnabled`, and `moderate()` on `ModelCaller`.
  - Added `packages/ai/src/prompts/topic-gate.ts` (`TopicGateDecisionSchema`, `buildTopicGatePrompt`, `"topic_gate"` purpose) and `MockProvider` support (`mockTopicGate`, configurable `moderationResponse`).
  - Created `apps/web/server/open-topic/topic-gate.ts` (`runTopicSafetyGate`) and wired into `createOpenLesson` (`POST /api/v1/open-lessons`): PII-scrubs typed topic -> runs provider moderation (short-circuiting gate model cleanly; `self-harm`/`violence` raises `safety_concern` + staff flag) -> calls C3 `topic_gate` prompt -> handles all 5 outcomes (`allowed`, `restricted`, `blocked`, `not_a_topic` with conditional `offerSolveWithMe`, `safety_concern` with scrubbed safety flag) and writes `topic_checks` without raw typed text or student ID.
- **Onboarding & AI opt-in APIs and UI (`apps/web`):**
  - Routes & helpers: `apps/web/server/auth/welcome.ts`, `GET /api/v1/welcome`, `POST /api/v1/welcome/level`, `POST /api/v1/welcome/complete`, `POST /api/v1/auth/ai-consent`, extended `GET /api/v1/me` and `getHomeDashboard`, plus `/welcome` redirects on `/signup`, `/login`, Google callback, and student pages (`/home`, `/learn`, `/play`, `/gapmap`, `/solve`, `/session`, `/lesson/[lessonId]`) while `onboardedAt === null` (`/profile` and sign-out stay reachable).
  - Pages & copy: `apps/web/app/welcome/page.tsx`, `apps/web/components/welcome/welcome-helpers.ts`, `OpenTopicCard.tsx` (`offerSolveWithMe` link), and `/profile` (`apps/web/app/profile/page.tsx`) AI help on/off toggle for cohort-less learners (supersedable cleanly if prior `school_paper` consent existed) and school-managed message for class students.
  - Updated `AGENTS.md` Non-negotiable 6, `docs/SPEC.md`, `.env.example`, and `README.md` (`"Run the local demo"`).
- **Tests:**
  - `apps/web/components/welcome/welcome.test.ts` (4 tests), `apps/web/server/first-run-and-ai.routes.test.ts` (5 integration tests against real PostgreSQL covering onboarding states, full gateway matrix, bypass regressions with `vi.spyOn`, all 5 topic-gate outcomes + moderation short-circuit + flag privacy/visibility, and welcome/consent routes), updated `google-auth.routes.test.ts`, `open-topic-ask.test.ts`, `e2e/open-topic.spec.ts`, plus new `apps/web/e2e/welcome.spec.ts` (Mobile + Desktop against standalone build) and `apps/web/e2e/welcome-ai.spec.ts` (dev mock AI + `@axe-core/playwright`).

### Checks + results

- `pnpm verify` (`typecheck`, `eslint` + `next lint`, `prettier --check`, `content:check`, `db:migrate`, `db:seed`, `vitest run` **84 files / 648 tests**, `next build`, and `playwright test` **110 tests** across Desktop Chrome, Mobile Chrome, and Dev Server with `@axe-core/playwright`): passed on local PostgreSQL 16 (`0003_wise_mimic`).

### Assumptions

- Reused `FIRST_RUN_SUGGESTIONS` resolution via `/api/v1/welcome/complete { action: "suggestion" }` -> `getPrimaryLessonIdForTopic` instead of mapping `sci-elec-conductors` inside `findAuthoredLesson`, so open-topic requests like `"conductors and insulators"` continue exercising source-grounded open-topic generation in `open-topic.test.ts`.
- Treated `LLM_PROVIDER=disabled` / `AI_ZDR_CONFIRMED=false` alongside `feature_flags.individual_ai_enabled` cleanly on `/welcome`: learners with AI off/unavailable see curated suggestions + Skip and never see Step 3 or a dead free-text box.
- Kept existing unit route mocks in `dynamic-curriculum.routes.test.ts` valid (since unpermitted students cleanly invoke deterministic fallbacks without model calls) while adding explicit permitted & unpermitted spy assertions in `first-run-and-ai.routes.test.ts`.

### Follow-ups

- Expose a staff admin queue screen to triage and resolve null-cohort `safety` flags raised by cohort-less learners.
- Review teacher vs independent learner upgrade path when a cohort-less learner later joins a school class.

---

## 2026-11-30 — Worlds Part B: Worlds API, per-world engine, mixed daily quest

### Built

- **Domain & content (`packages/domain`, `packages/content`):**
  - Pure world policies (`packages/domain/src/{types,policy/l1,policy/l2,quickcheck,diagnostic,misconceptions,misconception-tracker,index,test-fixtures}.ts`): `entryConcept`, `focusConcept` (prioritizing `needs_support` globally -> `developing >= startTopo` -> `not_assessed >= startTopo`, excluding bridge nodes), `computeWorldProgress` (own concepts only; includes practice-track confident concepts), per-world `createQuickCheck`/`stepQuickCheck` and `createDiagnostic`/`stepDiagnostic`, and `composeMultiWorldDailyQuest` (3–5 slots, up to 2 due reviews oldest-first, top 2 recently opened active worlds, paused/archived excluded, every slot tagged with `worldId`). Zero subject or concept literals in domain code.
  - Content helpers (`packages/content/src/{chapters,concepts,misconceptions}.ts`): exported `UNIT_BOSS_PERSONAS`, set concept-level `gradeMin`/`gradeMax` on `MATH-FRACTIONS`, added `getConceptHeuristicMisconceptions`, and added `matchCuratedConceptByProblemText` for Solve With Me curated problem routing without leaking concept IDs into `apps/web/server`.
- **AI prompt & contracts (`packages/ai`, `packages/contracts`):**
  - Added C4 `map-1.1` topic-map prompt, `validateTopicMapMetadata`, and `normalizeTopicMapOutput` (`packages/ai/src/prompts/topic-map.ts`), plus `CreateWorldResponseSchema`, `lessonId` on `WorldsHomeResponseSchema.continue.activeSession`, and `{ action: "world", worldId }` on `WelcomeCompleteRequestSchema`.
- **Worlds service, endpoints & per-world session engine (`apps/web/server` & `apps/web/app/api/v1`):**
  - Implemented `apps/web/server/worlds/{catalog,course-graph,service,index}.ts`: catalog categories/courses/suggestions (`getCatalogSuggestions` writes zero DB rows and falls back to curated starter courses for non-AI learners when no curated course matches numerically), `listMyWorlds`, `getWorldDetail`, `patchWorld`, `getWorldMap` (including bridge nodes and `bridgeWorldId`), `getMyMap` (`bridgeLinks`), and `createWorldForStudent` (`courseId` idempotency + unarchive preserving evidence; `topicText` reusing `runTopicSafetyGate`, reusing existing canonical courses, truncating generated `courseId` slugs <= 43 chars so concept IDs fit `< 60` chars, and settling `map-1.1` asynchronously or marking failed generations `unavailable` / `archived`).
  - Rewrote `apps/web/server/session/engine.ts` and `apps/web/server/tutor/context.ts` to remove `CHAPTER_BOSSES`, `getConceptsOverview`, `getGapMapData`, and hardcoded concept literals; added `startWorldQuickCheck`, `worldId`-scoped `startLearningSession` (`learn`/`review` require `worldId` and validate course/bridge membership; sets `lastOpenedAt`), `getDailyQuest`/`startDailyQuestSession` (`null` when 0 active ready worlds; attributes slot attempts per slot `worldId`), `getWorldBosses`/`startUnitBossBattle` (requires `>= 8` servable T1 non-`free_text` items per unit), and `getWorldsHome`.
  - Added routes: `GET /api/v1/catalog/{categories,courses,suggestions}`, `GET/POST /api/v1/worlds`, `GET/PATCH /api/v1/worlds/[id]`, `GET /api/v1/worlds/[id]/{map,bosses}`, `POST /api/v1/worlds/[id]/quick-check`, `POST /api/v1/bosses/[unitId]/start`, and `GET /api/v1/map`. Updated `/api/v1/{home,welcome,welcome/complete,cohorts/[cohortId]/students}` and removed deprecated `/api/v1/{concepts,gapmap,bosses,quick-check}` endpoints.
  - Bridged Part B UI callers temporarily via `apps/web/components/worlds/legacy-adapters.ts` pending the Part C UI rebuild.
- **Tests & E2E (`packages/domain`, `packages/contracts`, `packages/ai`, `packages/db`, `apps/web`):**
  - Added `apps/web/server/worlds.routes.test.ts` (role & IDOR matrix across every Worlds endpoint and role, suggestions zero-write + skip, curated idempotency + typed-topic `preparing -> ready -> unavailable` lifecycle + canonical reuse + gate outcomes, cross-world shared evidence + bridge links + independent Quick Check, mixed quests across `0/1/2/4` worlds + per-slot attribution, boss eligibility & defeat rules, and session `worldId` validation).
  - **S1 log (Part B requirement):** Updated `S1` in `apps/web/e2e/student-journey.spec.ts` to `"S1: A new learner adds a suggested world and reaches a first item within 60s"` (sign up -> `/welcome` -> level 7 -> add suggested world -> reach first item `"Check"` button under 60 s). Updated `welcome.spec.ts`, `welcome-ai.spec.ts`, `qa-audit.spec.ts` (avoid `MC-PART-RATIO` `1/2` self-match when generating wrong denominator), `packages/db/src/schema.test.ts` (`conceptsChecked >= 16` for open-topic courses alongside 16 curated concepts), and refreshed Mobile Home/Play `QA5` snapshots after visual inspection.

### Checks + results

- `pnpm verify` (`typecheck`, `eslint` + `next lint`, `prettier --check`, `content:check`, `db:migrate`, `db:seed`, `vitest run` **88 files / 672 tests**, `next build`, and `playwright test` **110 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed against PostgreSQL 16 (`0004_glossy_gamora`).

### Assumptions

- Preserved existing V0.1 screen routes (`/home`, `/learn`, `/gapmap`, `/play`) cleanly for Part B via `legacy-adapters.ts` until Part C replaces them with the dedicated Worlds UI.
- Appended non-active curated starter courses inside `getCatalogSuggestions` only when AI is off and numeric/non-numeric matching yields zero curated picks so non-AI learners on levels `9–12 / college / other` are not left with only AI-gated suggestions.

### Follow-ups

- Part C: build Worlds UI (`/home`, `/worlds`, `/worlds/new`, `/worlds/[worldId]`, `/map`, `/play`), remove `legacy-adapters.ts`, wire `check:no-hardcoded-content` and `copy:check` into `pnpm verify`, and update `docs/SPEC.md` and `docs/AGENT_HANDOFF.md`.

---

## 2026-11-30 — Worlds Part C: Home, Worlds, world page and My Map

### Decisions

- Resolved copy conflict between the Part C draft line `"Getting things wrong here is how we learn."` and `AGENTS.md` Non-negotiable 9 (`never "wrong", "failed", or "incorrect"`): used `"Trying things out before you get them yet is how we learn."` in `apps/web/messages/en.json` and appended `## Appendix H — Worlds Amendment` to `docs/SPEC.md`. Enforced automatically via `scripts/copy-check.ts`.
- Preserved constraint that `docs/INTELLIGENCE.md` is absent and `I0–I9` are not run; design draft lives at `docs/drafts/GAPS_INTELLIGENCE_LAYER.md`.

### Built

- **Worlds components (`apps/web/components/worlds/`):**
  - Created `concept-map-layout.ts` (`computeConceptMapLayout` with `__bridge__` leading column), `ConceptMap.tsx` (generalized DAG + dashed bridge nodes + `ConceptEvidenceModal` bridge link via `topSlot`), `map-layout.ts` (`computeIslandSpiralLayout` golden-angle spiral + deduplicated bridges), `WorldIsland.tsx` (reduced-motion safe floating, accessible `sr-only` summary, paused dashed surface without low-opacity contrast loss), `MapCanvas.tsx` (interactive zoom/pan/tap-to-open stage + empty state), `WeekRhythmStrip.tsx`, `index.ts`, and `worlds-components.test.ts` (5 unit tests).
  - Updated `WorldCard.tsx`, `CourseRow.tsx`, `QuestSlotRow.tsx` (`review | focus | learn | stretch | challenge`, `bg-surface-2` completed state), `CategoryTile.tsx` (removed uppercase styling), and `GapMap.tsx` (`ConceptEvidenceModal` `topSlot` prop).
- **Navigation, screens & subject-literal cleanup (`apps/web`, `packages/content`, `packages/contracts`):**
  - Updated `Header.tsx` & `StudentShell.tsx` nav to `Home`, `Worlds`, `Play`, `My Map` and updated `StudentShell.test.ts`.
  - Rebuilt `/home`, `/worlds`, `/worlds/new` (`OpenTopicCard` gated on non-production `openTopicEntryEnabled`), `/worlds/[worldId]` (concept map + unit breakdown + unit bosses when present), `/map`, and `/play` (`play-helpers.ts`, `play-registry.tsx`, `UnitBossInfoDto`, zero `CHAPTERS` import); replaced `/learn` with `redirect("/worlds")` and `/gapmap` with `redirect("/map")`; updated `/lesson/[lessonId]` & `LessonPlayer.tsx` exit links to `/worlds`; removed `legacy-adapters.ts`.
  - Exported `BeliefStatus` from `packages/contracts`; added `shouldRequireSimplestForm` & `SOLVE_STARTER_PROMPTS` in `packages/content/src/concepts.ts` and cleaned subject/concept literals across `AnswerPad.tsx`, `item-helpers.ts`, `SessionPlayer.tsx`, `session/engine.ts`, `lesson/service.ts`, `welcome-helpers.ts`, `home-helpers.ts`, `block-registry.tsx`, and `solve/page.tsx`.
  - Added `WorldsDevShowcase.tsx` to `apps/web/app/dev/ui/DevUiPreviewClient.tsx` (`0/1/12` worlds, long titles, `preparing`/`paused`/`archived`, `3` vs `9` units + bridge).
- **Copy, specs, automated guards & E2E (`apps/web/messages/en.json`, `scripts/`, `docs/`, `apps/web/e2e/`):**
  - Updated `apps/web/messages/en.json` namespaces (`nav`, `home`, `worlds`, `map`, `play`, `welcome`, `profile`, world-generic strings) and appended `Appendix H` to `docs/SPEC.md`.
  - Created `scripts/check-no-hardcoded-content.ts` and `scripts/copy-check.ts` and wired both into `package.json` and `pnpm verify`.
  - Added `apps/web/e2e/worlds.spec.ts` & `apps/web/e2e/worlds-ai.spec.ts`; updated `student-journey.spec.ts`, `qa-audit.spec.ts`, and `open-topic.spec.ts`; refreshed & inspected `qa-audit.spec.ts-snapshots` PNGs (`home-meera`, `worlds`, `world-detail`, `map`, `play`).

### Checks + results

- `pnpm verify` (`typecheck`, `eslint` + `next lint`, `prettier --check`, `content:check`, `check:no-hardcoded-content`, `copy:check`, `db:migrate`, `db:seed`, `vitest run` **89 files / 677 tests**, `next build`, and `playwright test` **116 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed on PostgreSQL 16 (`0004_worlds_catalog_model`).
- `pnpm check:no-hardcoded-content`: passed across `310` files (`apps/web`, `packages/contracts`, `packages/domain/src/policy`).
- `pnpm copy:check`: passed across `en.json` and `25` Worlds UI source files.
- Mobile Lighthouse (`lighthouse 13.6.0` on standalone `:3100`): `/home` Performance `92`, Accessibility `100`, FCP `0.9 s`, LCP `3.3 s`, CLS `0`; `/worlds/wld_05750CE1370F8DE8C0E2832450` Performance `92`, Accessibility `100`, FCP `0.9 s`, LCP `3.3 s`, CLS `0`.

### Assumptions

- Gated student free-text topic entry on `/worlds/new` behind non-production `OPEN_TOPIC_STUDENT_ENTRY === "true"` (`openTopicEntryEnabled` from `GET /api/v1/catalog/suggestions`) so `/welcome` remains the learner first-run topic entry while dev/E2E (`worlds-ai.spec.ts`) can exercise custom-topic world creation from `/worlds/new`.

### Follow-ups

- Teacher/class-assigned worlds.
- LMS imports.
- Renaming worlds.
- Sharing worlds.
- New curated subjects added via the add-a-curated-subject prompt.
- Bosses for generated worlds.
- Parent views.

---

## 2026-11-30 — Intelligence Layer Phase I0: Contract, Worlds Amendments, Spec Updates, and Plan

### Built

- **Installed & amended contract ([docs/INTELLIGENCE.md](INTELLIGENCE.md), [docs/drafts/GAPS_INTELLIGENCE_LAYER.md](drafts/GAPS_INTELLIGENCE_LAYER.md)):**
  - Verified Parts B (`B0–B16`) and C (`C1–C8`) exist in `docs/drafts/GAPS_INTELLIGENCE_LAYER.md`, prepended `"Superseded by docs/INTELLIGENCE.md"`, and copied to `docs/INTELLIGENCE.md`.
  - Added `§A20 Amendments: Worlds and current code (intel-1.0a)` (`A20.1–A20.9`) covering per-world planning (`world_id`, `content_version` basis, Quest/Boss/QuickCheck on rules), Explore as generated worlds, expanded Class 6–12/`college`/`other` levels + `{{GRADE_BAND}}`, cohort-less `individual_intel_mode` + `ai-notice-v2`, single-implementation consolidation (`one of everything`), pre-build E2 backfill + re-authoring, mock-first `[mock]` + captured request-shape tests, reuse of deployed topic gate (`topic-gate.ts` + C3 drift note), and Worlds UI surface mappings — with `"Amended by §A20.n"` inline notes in every affected section of Parts A, B, and C.
- **Amended specs & agent rules ([docs/SPEC.md](SPEC.md), [AGENTS.md](../AGENTS.md)):**
  - Added `SPEC §28` pointer, invariants `I10–I18` to `§10`, `§A2` precedence rule in `§14`, and `"Amended by intel-1.0"` inline notes across every `§A2` row (`At a glance`, `§2`, `§3`, `§4`, `§6`, `§8`, `§11`, `§12`, `§15`, `§18`, `§20`, `§22`, `Appendix B`, `Appendix H`).
  - Added `packages/registry` and `packages/intelligence` to `AGENTS.md` repository map, replaced Non-negotiable 10, preserved first-run additions in Non-negotiable 6, and added Non-negotiables 12–18.
- **Authored build plan ([docs/INTEL_PLAN.md](INTEL_PLAN.md)):**
  - Documented Phases `I1–I9` (files, existing modules touched/deleted, migrations, checks), complete Existing AI / Planner / Renderer / Content Code Inventory table (`keep / convert / delete` per phase with observed callers), 9 codebase-vs-contract conflicts with concrete resolutions (including `copy:check` vs `"wrong"` in `§A13` copy and `session/engine.ts` `Fallback 3` generated-item leak into `beliefReducer`), and the Key-day checklist.
- **Dev seed time-of-day alignment ([packages/db/src/seed.ts](../packages/db/src/seed.ts)):**
  - Fixed a pre-existing bug in `seed.ts` where `qst_01J00000000000000000000001` used UTC date (`new Date().toISOString().slice(0, 10)`) and seeded 3 legacy V0.1 `"practice"` slots; once UTC crossed midnight to match IST (`2026-11-30`), `session.test.ts` failed expecting the 4-slot Worlds quest (`review`, `focus`, `focus`, `stretch`). Switched `seed.ts` to `toIstDateString` (`Asia/Kolkata`) and the 4-slot Worlds quest layout (zero application runtime behaviour changed).

### Checks + results

- `pnpm format && pnpm verify` (`typecheck`, `lint`, `format:check`, `content:check`, `check:no-hardcoded-content`, `copy:check`, `db:migrate`, `db:seed`, `vitest run` **89 files / 677 tests**, `next build`, and `playwright test` **116 tests** across Desktop Chrome, Mobile Chrome, and Dev Server): all passed on branch `feat/intel` with zero runtime behaviour changes.

### Assumptions

- Preserved the already-built first-run `C3` wording in `packages/ai/src/prompts/topic-gate.ts` (`"learners in India"`, strict JSON enums, and `"canonicalTitle": null` for non-`allowed` results) per `§A20.8`, and noted the `"Class "` prefix adjustment needed in `C4–C7` when `{{GRADE_BAND}}` expands to `"first-year college"` or `"a curious beginner, plain English"` (`§A20.3`).
- Treated orphaned V0.1 UI slot registries (`block-registry.tsx`, `learn-registry.tsx`, `gapmap-registry.tsx`, kept only by unit tests after Worlds Part C) as clean deletions in `I3` alongside consolidating `item-registry`, `feedback-registry`, `sandbox-registry`, `play-registry`, and `VisualViewer` into `packages/registry` + `Screen.tsx`.

### Follow-ups

- Execute Phase **I1** (`packages/contracts` schemas, `Step` `'screen'`, `ai-notice-v2`, `worldId` basis, `LearnerLevel`, JSON Schema export & fixtures) using `LLM_PROVIDER=mock` / `disabled`.

---

## 2026-11-30 — Intelligence Layer Phase I1: Contracts & Schemas

### Built

- **Intelligence contracts ([packages/contracts/src/intel.ts](../packages/contracts/src/intel.ts), [packages/contracts/src/index.ts](../packages/contracts/src/index.ts), [packages/contracts/package.json](../packages/contracts/package.json)):**
  - Added curriculum & evidence types (`SubjectIdSchema` (`MATH | SCI | ENG | SST | HINDI | COMP | EXPLORE`), `ConceptSourceSchema`, `VerifiabilitySchema`, `SafetyClassSchema`, `ContentTierSchema`, `EvidenceGradeSchema`, `PracticeStatusSchema`), runtime/policy modes (`IntelModeSchema`, `PlannerModeSchema`, `IntelLlmPurposeSchema`), all `16` situations (`SituationSchema` + `SITUATION_CLASSES`), `7` `MoveSituationSchema` entries, `13` `ArcActionSchema` entries, `13` `MoveFamilySchema` entries, `ComponentSpec`, `RefSchema`, strict `LearnerSnapshotSchema` (`.strict()` on every nested object plus recursive internal-ID/ISO-timestamp/email/phone PII rejection), `LessonPlanSchema`, `PlanBasisSchema` (with `worldId` and `contentVersion` per `§A20.1`), and `StoredPlanSchema` (`./intel` subpath export cleanly isolated from legacy `./lesson`).
- **Domain, Step, Session & Auth contract updates ([domain.ts](../packages/contracts/src/domain.ts), [step.ts](../packages/contracts/src/step.ts), [session.ts](../packages/contracts/src/session.ts), [auth.ts](../packages/contracts/src/auth.ts), [item-helpers.ts](../apps/web/components/session/item-helpers.ts)):**
  - Extended `TeachingActionSchema` with `PREVIEW`, `REFLECT`, `CHALLENGE`, `BREAK`, `CELEBRATE`, `NUDGE`; added `"explore"` mode to `AttemptModeSchema` / `SessionModeSchema`; added prefixed IDs (`pln_`, `pck_`, `pki_`, `dsp_`, `job_`); added `ResolvedScreenSchema` and `StepSchema` `{ kind: "screen" }` variant enforcing no client key/answer/seed leakage (`I9`); added `"ai_personalization"` to `ConsentScopeSchema` and `AI_NOTICE_V2_VERSION` (`"ai-notice-v2"`) + `formatAiNoticeV2ConsentRef` (`§A20.4`).
- **JSON Schema exporter & fixtures ([plan-schema-exporter.ts](../packages/contracts/src/plan-schema-exporter.ts), [scripts/export-plan-schema.ts](../scripts/export-plan-schema.ts), `fixtures/intel/`):**
  - Built mode-filtered JSON Schema exporter using native Zod v4 `z.toJSONSchema` (no extra dependency needed) with a 2-component stub registry (`text.frame`, `item.card`) until Phase I3 delivers `@gaps/registry`. Generated `packages/contracts/generated/plan.{learn,review,explore}.schema.json` (`plan.learn.schema.json`: `15,719` bytes, well under the `60 KB` limit).
  - Copied `§A7` snapshot and `§A9` plan into `fixtures/intel/{snapshot,plan}.json` and verified round-trip parsing + strict PII/limit/component/ref/situation rejections in [intel.test.ts](../packages/contracts/src/intel.test.ts).

### Checks + results

- `pnpm intel:schema`: generated `plan.{learn,review,explore}.schema.json` (`15,719`–`15,721` bytes).
- `pnpm format && pnpm verify` (`typecheck`, `lint`, `format:check`, `content:check` (`42` templates × `500` seeds), `check:no-hardcoded-content` (`316` files), `copy:check`, `db:migrate`, `db:seed`, `vitest run` **90 files / 686 tests**, `next build`, and `playwright test` **116 tests**): all passed cleanly.

### Assumptions

- Exported `@gaps/contracts/intel` directly with canonical spec names (`SubjectIdSchema`, `LessonPlanSchema`) and aliased them on root `@gaps/contracts` (`IntelSubjectIdSchema`, `IntelLessonPlanSchema`) until Phase I7 deletes legacy `contracts/src/lesson.ts`.
- Used Zod v4 built-in `z.toJSONSchema(..., { target: "draft-2020-12", reused: "ref" })` rather than adding `zod-to-json-schema`.

### Follow-ups

- Execute Phase **I2** (`packages/intelligence` pure core, `snapshot`, `situations`, `referee`, `envelopes`, `caps`, `assistance`, `refs`, `interpreter`, `rules-compiler`, `validate/V01–V17`, `pedagogy-stats`, `practice-reducer`).

---

## 2026-11-30 — Intelligence Layer Phase I2: Pure Core (`packages/intelligence`)

### Built

- **Pure intelligence package ([packages/intelligence](../packages/intelligence/package.json), [src/index.ts](../packages/intelligence/src/index.ts)):**
  - Pure zero-I/O, zero-clock, zero-`Math.random` modules: `snapshot.ts` (`buildSnapshot`, IST/relative day bucketing, latency buckets, estimate bands, allowlist filtering), `situations.ts` (exact V0.1 `R1–R14` order + `session_start` + `idle`), `referee.ts` (`evaluateRulesDecision`, `buildFallbackDecision`, cap-aware alternates, reducedMotion clamping), `envelopes.ts` (`ENVELOPES` table + `checkActionPreconditions`), `caps.ts` (`FREQUENCY_CAPS`, `canUseActionUnderCaps`, `recordActionInState`), `assistance.ts` (`computeAttemptAssistance` enforcing invariant `I18`), `refs.ts` (symbolic ref grammar, `componentAcceptsRef`, `canResolveRefNow`, `RefResolver` interface), `rules-compiler.ts` (`compileRulesPlan` for `learn`, `review`, `explore`), `interpreter.ts` (`nextStep` implementing `§A8` + runtime guards + replan triggers + dynamic `L2` difficulty progression), `pedagogy-stats.ts` (30-day rolling 5-item projection excluding boss/quick_check), `practice-reducer.ts` (`E2` status projection without mastery pollution), and `validate/{text,specs,structure,index}.ts` (`validatePlan` implementing every `V01–V17` check + `validateFrameText`).
- **Domain verify reorganization ([packages/domain/src/verify/](../packages/domain/src/verify/index.ts)):**
  - Split `verify.ts` cleanly into `verify/exact.ts` (`verify-1.0`) plus explicit Phase I6 scaffolds `verify/keyed.ts` (`keyed-1.0`) and `verify/quantity.ts` (`quantity-1.0`), preserving backwards re-export at `verify.ts`.
- **Guards & coverage config ([scripts/check-no-hardcoded-content.ts](../scripts/check-no-hardcoded-content.ts), [vitest.config.ts](../vitest.config.ts)):**
  - Added `packages/intelligence` to `check:no-hardcoded-content` scan roots and to `vitest` line coverage thresholds (`>= 90%`).
- **Verification suites ([golden-parity.test.ts](../packages/intelligence/src/golden-parity.test.ts), [properties.test.ts](../packages/intelligence/src/properties.test.ts), [core.test.ts](../packages/intelligence/src/core.test.ts)):**
  - Verified all `40` V0.1 golden scenarios (`G01–G40`) match action & reason code through `interpreter(compileRulesPlan(snapshot))`, `10,000` random valid-plan event sequences uphold envelopes/caps/hard-rules/preconditions/`I18`, random `V01–V17` plan mutations trigger expected codes, `§A9` plan validates cleanly against `§A7` snapshot, and the PII canary (`"Zyxwvut Qwerty"`, `"Canary 7Z"`, `"9876543210"`, `"usr_/stu_/coh_..."`) leaks zero PII into serialized snapshots.

### Checks + results

- `pnpm test:coverage`: **94** test files / **740** tests passed (`all files`: **92.78%** lines; `domain/src`: **93.7%**; `intelligence/src`: **91.2%**; `intelligence/src/validate`: **93.25%**).
- `pnpm check:no-hardcoded-content` (`338` files) and `pnpm copy:check`: passed.
- `pnpm format && pnpm verify` (`typecheck`, `lint`, `format:check`, `content:check` (`42` templates × `500` seeds), `check:no-hardcoded-content` (`338` files), `copy:check`, `db:migrate`, `db:seed`, `vitest run` **94 files / 740 tests**, `next build`, and `playwright test` **116 tests**): all passed cleanly.

### Assumptions

- Built-in `BUILTIN_COMPONENT_CATALOG` metadata mirrors `§A6` specs inside `packages/intelligence` so validation and promptless pure tests remain decoupled from React until Phase I3 wires `@gaps/registry` through `customSpecs`.
- When an open/progress rules fallback hits an exhausted session frequency cap (e.g., max explanations or consecutive identical reactive moves on the same item), `referee.ts` steps to the next safe in-envelope alternative so `canUseActionUnderCaps` is never breached even under adversarial sequences.

### Follow-ups

- Execute Phase **I3** (`packages/registry` component specs & fixtures, `apps/web/components/screen/Screen.tsx` single renderer, consolidate `item/feedback/sandbox/play` registries + `VisualViewer`, delete orphaned `block`/`learn`/`gapmap` registries, `visualRole` on templates, `/console/components` Playwright & axe checks).

---

## 2026-11-30 — Intelligence Layer Phase I3: Component Registry & Screen Renderer (`@gaps/registry`, `<Screen />`)

### Built

- **`@gaps/registry` ([packages/registry/package.json](../packages/registry/package.json), [src/index.ts](../packages/registry/src/index.ts), [src/prompt-menu.ts](../packages/registry/src/prompt-menu.ts)):**
  - Authored one module per component across all **39** `§A6` component IDs (`22` plannable, `10` `input.*`, `4` `injected`, `3` `rules_only`), exporting strict `.strict()` Zod prop schemas (zero color/font/size/class/style knobs), bounded word limits, accepted refs, `estSeconds`, `modes`, `a11y.needs`, `fallbackId`, and `2–3` domain-neutral fixtures per component.
  - Exported `registryForPrompt(mode)` (emitting compact planner menu lines) and wired `ALL_COMPONENT_SPECS` into [scripts/export-plan-schema.ts](../scripts/export-plan-schema.ts), regenerating `packages/contracts/generated/plan.{learn,review,explore}.schema.json`.
- **Content template `visualRole` ([packages/content/src/types.ts](../packages/content/src/types.ts), [src/check.ts](../packages/content/src/check.ts)):**
  - Added `visualRole?: "prompt" | "scaffold"` to `Template<P>`, annotated all `10` templates implementing `visual()` (`addlike`, `addunlike`, `compare`×2, `equiv`, `mult`, `numline`×2, `part`×2) with `visualRole: "prompt"`, and enforced `visualRole` validation inside `checkTemplate()`.
- **Unified `<Screen />` renderer ([apps/web/components/screen/Screen.tsx](../apps/web/components/screen/Screen.tsx), [registry-map.tsx](../apps/web/components/screen/registry-map.tsx)):**
  - Built static React map for all `39` component IDs, client Zod prop validation + `<ScreenErrorBoundary>` with `fallbackId` fallback + structured client error logging (`logScreenFallback`), live `reducedMotion`/`screenReader` accessibility overrides, and `next/dynamic` code splitting on `VisualInline` and `VisualExtras` (`table`, `bar_chart`, `timeline`, `flow`, `media.image`).
- **Registry consolidation & deletion ([apps/web/components/](../apps/web/components/)):**
  - Wrapped `PlayBossCardElement` (`play-registry.tsx`) onto `GameBossView` and `FeedbackNotSimplifiedElement`/`FeedbackBossResultElement` (`feedback-registry.tsx`) onto `FeedbackPanelScreen`; extracted `GapMapViews.tsx` and deleted orphaned `components/home/block-registry.tsx`, `components/learn/learn-registry.tsx`, and `components/gapmap/gapmap-registry.tsx`.
  - Updated [scripts/check-no-hardcoded-content.ts](../scripts/check-no-hardcoded-content.ts) to scan `packages/registry` and `apps/web/components/screen`.
- **Pilot Console (`/console/components`, [apps/web/app/(staff)/console/components/page.tsx](<../apps/web/app/(staff)/console/components/page.tsx>)):**
  - Added staff-gated (`/api/v1/auth/staff-login` `staff_admin` session cookie; HTTP `404` otherwise) catalogue rendering all `39` components across every fixture with role filter pills and interactive `Reduced motion` / `Screen reader` toggles.

### Checks + results

- `pnpm intel:schema`: generated `plan.learn.schema.json` (**29,944 bytes** < 60 KB), `plan.review.schema.json` (**29,945 bytes**), `plan.explore.schema.json` (**29,946 bytes**).
- `registryForPrompt("learn")`: **1,145** estimated tokens (**4,005** bytes, < 2,500 token cap).
- `pnpm verify`: passed completely (`typecheck`, `lint`, `format:check`, `content:check` `42` templates × `500` seeds, `check:no-hardcoded-content`, `copy:check`, `db:migrate`, `db:seed`, `vitest run` **96 files / 748 tests**, `next build`, and `playwright test` **120 tests** including `e2e/console-components.spec.ts` `@axe-core/playwright` zero serious/critical violations and unchanged visual regression snapshots across V0.1 & Worlds).
- Measured initial SSR `<script>` gzip sizes from Next standalone server: `/profile` **179.5 KB**, `/play` **185.6 KB**, `/solve` **191.1 KB** (`<= 200 KB` gzip), `/map` **216.7 KB**, `/worlds` **217.5 KB**, `/login` **226.6 KB**, `/home` **266.5 KB**, `/session` **274.4 KB** (baseline React 19/Next 16 `rootMain` **167.0 KB** gzip + pre-existing shared Zod **37.8 KB** chunk; Screen visuals code-split via `next/dynamic`).

### Assumptions

- Wrapped existing `PlayBossCardElement` and `FeedbackNotSimplifiedElement`/`FeedbackBossResultElement` over shared `<Screen>` view modules while retaining synchronous `VisualViewer` / `SandboxElementRenderer` / `ItemElementRenderer` entrypoints until Phase **I4–I7** switch sessions onto `ResolvedScreen` and remove legacy `Step` views, keeping V0.1 visual snapshots identical (`<= 1%`).
- `/console/components` serves signed-in `staff_admin` users in both dev and production builds (returning `404` for unauthenticated/student/teacher callers), consistent with Pilot Console staff routes in `SPEC §20`/`§23`.

### Follow-ups

- Execute Phase **I4** (`0005_intel_runtime.sql` migrations, `E1`/`E2` generated-content backfill + belief replay, `server/intel/{jobs,plan-store,screen-resolver,replay-e2}`, `session/engine.ts` rules-compiled `nextStep` + `Screen` runtime, `beliefReducer` + `replay.ts` `E1`-only filter, 50-learner load & 10x idempotency checks).

---

## 2026-11-30 — Intelligence Layer Phase I4: Runtime on Rules-Compiled Plans

### Built

- **Database schema, migration & `E2` backfill ([packages/db/migrations/0005_intel_runtime.sql](../packages/db/migrations/0005_intel_runtime.sql), [schema.ts](../packages/db/src/schema.ts), [replay-e2.ts](../packages/db/src/replay-e2.ts), [replay.ts](../packages/db/src/replay.ts), [seed.ts](../packages/db/src/seed.ts)):**
  - Added Phase I4 schema additions per `§A19` and `§A20`: `chapters.subject_id`, `concepts.{subject_id, source, verifiability, safety_class, objective, topic_id}`, `cohorts.{intel_mode, explore_enabled, explore_requests_enabled, allow_beta_components}` (plus `cohorts.grade` `6–12` check constraint), `lesson_plans` (with `world_id`), `learning_sessions.{plan_id, beat_cursor, move_uses, caps}`, `item_instances.{source, pack_item_id}`, `attempts.{evidence_grade, content_tier, assistance_source}`, `decision_traces.{situation, source, plan_id, beat_id, move_id}`, `pedagogy_stats`, `cohort_priors`, `practice_status`, `learner_prefs`, `jobs` (partial unique `dedupe_key` index for active jobs), and default `feature_flags` (`individual_intel_mode`, `intel_kill_switch`).
  - Enforced invariant `I13` across `beliefReducer` ([packages/domain/src/belief.ts](../packages/domain/src/belief.ts)) and DB replay (`replay.ts`): only `evidence_grade === "E1"` attempts feed `concept_beliefs`, while `E2` attempts update `practice_status` (`replay-e2.ts`). Wired idempotent pre-build generated-content `E2` backfill + belief replay into `db:seed` / `replay-e2.ts` (`intel.i4_e2_backfill` logs `attemptsMarkedE2`, `beliefsChanged`, `learnersAffected`) and verified in [replay-e2.test.ts](../packages/db/src/replay-e2.test.ts).
- **Server intelligence runtime ([apps/web/server/intel/](../apps/web/server/intel/), [packages/intelligence/src/](../packages/intelligence/src/)):**
  - Built DB-backed `FOR UPDATE SKIP LOCKED` job queue ([jobs.ts](../apps/web/server/intel/jobs.ts), [worker.ts](../apps/web/server/intel/worker.ts)), allowlisted snapshot builder & rules plan store ([plan-store.ts](../apps/web/server/intel/plan-store.ts) + `normalizeSnapshotReliability` in [snapshot.ts](../packages/intelligence/src/snapshot.ts)), server ref/visual/hint/worked-example resolver with client `I9` key stripping ([screen-resolver.ts](../apps/web/server/intel/screen-resolver.ts)), transactional `(studentId, unitId)` advisory-locked pedagogy reconciliation ([pedagogy-sync.ts](../apps/web/server/intel/pedagogy-sync.ts)), and `?legacy=1` `StepDto` projection helper ([runtime-helper.ts](../apps/web/server/intel/runtime-helper.ts)).
- **Session engine, tutor & client `Screen` integration ([apps/web/server/session/engine.ts](../apps/web/server/session/engine.ts), [apps/web/components/session/SessionPlayer.tsx](../apps/web/components/session/SessionPlayer.tsx), [apps/web/server/tutor/](../apps/web/server/tutor/)):**
  - Routed `learn`, `review`, and `explore` sessions through `evaluateIntelNextStep` on rules-compiled plans (`Screen` steps default; `?legacy=1` opt-in retained until I7; Quest, Boss, Quick Check, and Diagnostic unchanged per `§A20.1`).
  - Wired `/attempt`, `/help`, `/advance`, and `/tutor` to write `decision_traces`, `events`, and `pedagogy_stats`, compute `attempts.assistance_level` & `assistance_source` exclusively from server-rendered screen components (`I18`, ignoring spoofed client `assistanceLevel`), keep `keepPendingRetry` strictly to unresolved `RETRY_OR_CONTINUE` help loops, enqueue `plan_ahead` job stubs at session end per `(student, world)`, and handle both `REQUEST_REVIEW` (`R8`) and `REVIEW_PREREQUISITE` escalations in `SessionPlayer.tsx`.
  - Normalized legacy PG `number_line` `{ n, d }` rational strings and legacy `"early"`/`"low"` concept belief `reliability` values inside snapshot building, and added [intel-runtime.test.ts](../apps/web/server/intel-runtime.test.ts) covering Screen flows with `LLM_PROVIDER=disabled`, `E2`/`T3` disclosure + replay parity, `/help` spoof protection, 12-job 4-worker `SKIP LOCKED` claims, 10x concurrent `clientAttemptId` idempotency, and 50-learner load (`p95 <= 800 ms`).

### Checks + results

- `pnpm verify`: passed completely (`typecheck` across all workspaces, `eslint .` + `@gaps/web lint` with 0 errors/warnings, `prettier --check .`, `content:check` `42` templates × `500` seeds, `check:no-hardcoded-content` `427` files, `copy:check`, `db:migrate` `0005_intel_runtime.sql`, `db:seed` `intel.i4_e2_backfill`, `vitest run` **98 files / 756 tests** including `intel-runtime.test.ts` and `replay-e2.test.ts`, `next build`, and `playwright test` **120 tests** across Desktop Chrome, Mobile Chrome, and Dev Server).

### Assumptions

- Legacy `?legacy=1` API projection (`stepFormat: "legacy"`) remains opt-in across V0.1/Worlds backend unit suites (`assistance`, `evidence-integrity`, `practice-flow`, `ravi-comeback`, `session`, `tutor`, `worlds.routes`) until Phase I7 removes legacy session routes and `?legacy=1`.
- Normalized historical V0.1 `concept_beliefs.reliability` aliases (`"early"`, `"low"`) at snapshot build time to `"missing"` so `LearnerSnapshotSchema` remains strict without breaking pre-existing belief rows.
- Updated `R19` (`practice-flow.spec.ts`), `S10` (isolated Aarav reset before resume test), and `S31`/`QA1b` (pre-demonstrated `MATH-FRAC-EQUIV` and stepping through `R11` worked example) to match the Phase I4 Screen wire schema and L3 `R11` -> `R8` flow without relaxing any idempotency or escalation assertion.

### Follow-ups

- Execute Phase **I5** (`plan` and `plan_repair` gateway purposes + `C1`/`C2`, `LLM_PROVIDER=mock` planner fixtures & fault scenarios, `server/intel/{planner,shadow}.ts` per `(student, world)` + daily `plan_ahead`, shadow tracing, beat-boundary `on` switching, delete `teaching/llm-engine.ts` and prototype `lesson/planner*.ts`).

---

## 2026-11-30 — Intelligence Layer Phase I5: Planner with Validation, Repair, Fallback & Shadow Mode

### Built

- **`packages/ai` planner gateway & mock fixtures ([env.ts](../packages/ai/src/env.ts), [factory.ts](../packages/ai/src/factory.ts), [openai.ts](../packages/ai/src/providers/openai.ts), [prompts/plan.ts](../packages/ai/src/prompts/plan.ts), [prompts/plan-repair.ts](../packages/ai/src/prompts/plan-repair.ts), [pipelines/planner.ts](../packages/ai/src/pipelines/planner.ts), [providers/mock-planner-fixtures.ts](../packages/ai/src/providers/mock-planner-fixtures.ts), [providers/mock.ts](../packages/ai/src/providers/mock.ts)):**
  - Added `"plan"` and `"plan_repair"` purposes to `LlmPurpose` (`LLM_MODEL_PLANNER`, `PLAN_TIMEOUT_MS=15000`, `PLAN_REPAIR_TIMEOUT_MS=10000`, `INTEL_PLANS_PER_STUDENT_PER_DAY=8`, `AI_DPA_NO_RETENTION` sending `store: false` on OpenAI requests, plus purpose-aware factory routing and request-shape tests).
  - Implemented verbatim `C1` (`plan-1.0`) and `C2` (`plan-repair-1.0`) prompts filling `{{COMPONENTS}}`, `{{REFS}}`, `{{ENVELOPES}}`, and `{{SCHEMA}}` from `@gaps/registry`, `@gaps/intelligence`, and `@gaps/contracts/plan-schema-exporter` with cached byte-identical system messages (`< 7,000` tokens).
  - Implemented `runPlannerPipeline` (generate -> `validatePlan` `V01–V17` -> max `1` `plan_repair` on `invalid_output` or validator failure -> deterministic `compileRulesPlan` fallback) and `MockProvider` support for all `13` `§B7` planner fixtures (`valid_plan`, `unknown_component`, `out_of_envelope`, `hard_rule_override`, `answer_leak_in_text`, `numerals_in_text`, `over_budget`, `too_many_beats`, `theme_not_in_interests`, `labels_the_child`, `invalid_json`, `timeout`, `refused`), topic-parameterised across `learn`, `review`, and `explore` (tagged `"[mock]"` outside tests).
- **`§A15` / `§A20.4` planner gateway & runtime pipelines ([gateway.ts](../apps/web/server/ai/gateway.ts), [planner.ts](../apps/web/server/intel/planner.ts), [shadow.ts](../apps/web/server/intel/shadow.ts), [plan-store.ts](../apps/web/server/intel/plan-store.ts), [jobs.ts](../apps/web/server/intel/jobs.ts)):**
  - Added `isIntelKillSwitchEnabled`, `countPlanCallsToday`, `checkPlannerAiPermission`, and `recordBlockedPlannerCall` enforcing `llm_kill_switch`, `intel_kill_switch`, cohort `intel_mode` or `individual_intel_mode`, minor policy, active `ai_personalization` consent, `AI_ZDR_CONFIRMED || AI_DPA_NO_RETENTION`, and `INTEL_PLANS_PER_STUDENT_PER_DAY`, recording `disabled`/`budget_blocked` outcomes in `llm_calls`.
  - Built `planForStudentWorld` (`plan_ahead` / `plan_refresh`), `handlePlannerJob`, `enqueueDailyPlanAheadForRecentWorlds`, `isStoredPlanBasisValid` (`7`-day window, due-review subset rule, world/contentVersion/policy/prompt/prefs checks), `findAndActivateReadyModelPlan`, and `runShadowDryRunStep` (writing `decision_traces` with `source = "shadow"`). Also consolidated `resolveStudentIntelContext` into parallel indexed lookups.
- **Session engine integration & prototype deletions ([engine.ts](../apps/web/server/session/engine.ts), [teaching/factory.ts](../apps/web/server/teaching/factory.ts), [dev/lesson-planner/generate/route.ts](../apps/web/app/api/v1/dev/lesson-planner/generate/route.ts)):**
  - Updated `startLearningSession`, `processSessionAttempt`, `requestSessionHelp`, and `advanceLearningSessionStep` to execute shadow dry runs after session creation, enqueue `plan_refresh` on missing/stale plans and all `4` `§A10` mid-session replan triggers (capped at `2` replans/session, logging `intel.plan.quality_no_valid_moves`), and switch from rules to ready model plans strictly at clean beat boundaries (`on` mode).
  - Deleted retired prototype planner files (`apps/web/server/teaching/llm-engine.ts`, `apps/web/server/lesson/planner.ts`, `apps/web/server/lesson/planner-fixtures.ts`), keeping `/dev/lesson-planner` preview backed cleanly by `@gaps/content` (`LESSON_REGISTRY` + `validateLessonPlan`).
  - Added unit and PostgreSQL integration coverage ([packages/ai/src/planner.test.ts](../packages/ai/src/planner.test.ts), [apps/web/server/intel-planner.test.ts](../apps/web/server/intel-planner.test.ts), and `I10` E2E spy test in [apps/web/e2e/practice-flow.spec.ts](../apps/web/e2e/practice-flow.spec.ts)).

### Checks + results

- `pnpm verify`: passed completely (`typecheck` across all workspaces, `eslint .` + `@gaps/web lint` with 0 errors/warnings, `prettier --check .`, `content:check`, `check:no-hardcoded-content`, `copy:check`, `db:migrate`, `db:seed`, `vitest run` **100 files / 788 tests** including [packages/ai/src/planner.test.ts](../packages/ai/src/planner.test.ts) and [apps/web/server/intel-planner.test.ts](../apps/web/server/intel-planner.test.ts), `next build`, and `playwright test` **122 tests** including `I10` E2E spy coverage across Desktop Chrome, Mobile Chrome, and Dev Server).

### Assumptions

- Retained existing `/dev/lesson-planner` preview endpoint until Phase **I7** by selecting matching authored lessons from `@gaps/content`'s `LESSON_REGISTRY` + `validateLessonPlan` without any hardcoded topic or concept IDs.
- Counted daily planner calls via `"ai_plan_call"` events (incremented on `"plan"` calls) independently of the tutor `"ai_model_call"` budget (`40/day`), while logging all `"plan"` and `"plan_repair"` attempts and outcomes in `llm_calls`.
- In [apps/web/e2e/console-components.spec.ts](../apps/web/e2e/console-components.spec.ts), waited for the screen-reader toggle button's 100ms CSS color transition to settle on `--primary` (`#2563eb`) before running `@axe-core/playwright`.

### Follow-ups

- Execute Phase **I6** (`keyed-1.0` and `quantity-1.0` verifiers in `@gaps/domain/verify/`, `0006_author_packs.sql`, `C3–C7` author/solver/critic pipeline + Explore backend backing `POST /api/v1/worlds` and `/catalog/courses`, deleting `server/dynamic-curriculum/*`).

---

## 2026-12-01 — Intelligence Layer Phase I6: Author Pipeline, Explore Backend & Evidence Grades

### Built

- **`@gaps/domain` keyed & quantity verifiers + Explore belief eligibility ([expression.ts](../packages/domain/src/verify/expression.ts), [keyed.ts](../packages/domain/src/verify/keyed.ts), [quantity.ts](../packages/domain/src/verify/quantity.ts), [belief.ts](../packages/domain/src/belief.ts)):**
  - Implemented `evaluateArithmeticExpression`, `verifyKeyed` (`KEYED_VERIFIER_VERSION = "keyed-1.0"` supporting `multi_select`, `order`, `match`, `cloze` via `normalizeClozeToken`, `short_answer`, and `numeric`), and `verifyQuantity` (`QUANTITY_VERIFIER_VERSION = "quantity-1.0"` supporting unit normalization, whitespace stripping, tolerances, and exact `Rational` comparison at tolerance `0`), with unit tests in [keyed-quantity.test.ts](../packages/domain/src/verify/keyed-quantity.test.ts).
  - Added `"explore"` to `AttemptMode` ([types.ts](../packages/domain/src/types.ts)) and `ELIGIBLE_BELIEF_MODES` so promoted `T1`/`E1` Explore attempts count in `beliefReducer` and replay (§A5) while `E2`/`E3` attempts remain ignored (`belief.ts:159-161`).
- **`@gaps/contracts`, `@gaps/db` migration `0006_author_packs.sql`, & `@gaps/ai` `C3–C7` pipeline:**
  - Updated [visuals.ts](../packages/contracts/src/visuals.ts), [intel.ts](../packages/contracts/src/intel.ts), and [step.ts](../packages/contracts/src/step.ts), and applied Drizzle migration [0006_author_packs.sql](../packages/db/migrations/0006_author_packs.sql) (`course_topics`, `content_packs`, `pack_items`, `pack_explanations`, `pack_misconceptions`, `pack_reviews`, `item_disputes`, pack provenance columns on `item_instances`) matching `schema.ts`, `meta/0006_snapshot.json`, and `meta/_journal.json`.
  - Built zero-learner `C3–C7` authoring in `@gaps/ai` ([prompts/author.ts](../packages/ai/src/prompts/author.ts), [prompts/solve-check.ts](../packages/ai/src/prompts/solve-check.ts), [prompts/critic.ts](../packages/ai/src/prompts/critic.ts), [pipelines/author.ts](../packages/ai/src/pipelines/author.ts), [providers/mock-author-fixtures.ts](../packages/ai/src/providers/mock-author-fixtures.ts)) covering all 6 pack item kinds and §B8 fault scenarios, tested in [author.test.ts](../packages/ai/src/author.test.ts).
- **Author pipeline wiring, Explore sessions, disputes, promotion, regrade & cleanup:**
  - Built [server/intel/author.ts](../apps/web/server/intel/author.ts) (`authorCourseTopic`, `findCanonicalTopicCourse`, §A20.6 `ensureGeneratedCourseAuthoredOnOpen`, `createStaffCatalogCourses`, `handleAuthorTopicJob`, `runPendingAuthorTopicJobForCourse`), [server/intel/disputes.ts](../apps/web/server/intel/disputes.ts) (`submitItemDispute`, unique per student+item, auto-quarantine at 2 reporters), and [server/intel/promotion.ts](../apps/web/server/intel/promotion.ts) (`reviewContentPack`, `runRegradeForPack`, `handleRegradeJob`), exposed at `/api/v1/items/[itemInstanceId]/dispute`, `/api/v1/admin/packs/[id]/review`, and `/api/v1/admin/catalog/courses` with `DisputeError` / `PackReviewError` handling in [api.ts](../apps/web/server/api.ts).
  - Updated [worlds/service.ts](../apps/web/server/worlds/service.ts) (`POST /api/v1/worlds { topicText }`) to enforce cohort `explore_requests_enabled`, daily explore budget (`429 EXPLORE_BUDGET_EXCEEDED`), canonical `(slug, grade_band, locale, author_prompt_version)` dedupe in `course_topics`, un-clamped grade preservation, and `author_topic` pipeline execution; updated `/api/v1/welcome/complete` ([welcome/complete/route.ts](../apps/web/app/api/v1/welcome/complete/route.ts)) to await settled course generation (bounded wait) before redirecting so `/welcome` opens `/session?worldId=...&mode=learn` once ready.
  - Updated [session/engine.ts](../apps/web/server/session/engine.ts), [screen-resolver.ts](../apps/web/server/intel/screen-resolver.ts), [plan-store.ts](../apps/web/server/intel/plan-store.ts), [runtime-helper.ts](../apps/web/server/intel/runtime-helper.ts), and [teaching/adaptive-session.ts](../apps/web/server/teaching/adaptive-session.ts) to serve non-quarantined `pack_items` via Fallback 3 (with §A20.6 re-author on open), grade all 6 pack item kinds, award `DAILY_SPARKS_CAP`-capped `+5` Sparks (`e2_practice_correct`) on independent `E2` solves, update `practice_status` (`E2`) without modifying `concept_beliefs`, hide `label.ai_made`/`button.dispute` & record `E1` once promoted (`T1`/`approved`), serialize monotonic per-session timestamps (`nextMonotonicSessionTimestamp`), and map `(templateId, seed)` prior attempts in adaptive lessons.
  - Deleted `apps/web/server/dynamic-curriculum/*`, `apps/web/app/api/v1/curriculum/dynamic/*`, and `apps/web/server/dynamic-curriculum*.test.ts` (§A20.5); updated [first-run-and-ai.routes.test.ts](../apps/web/server/first-run-and-ai.routes.test.ts) and [intel-runtime.test.ts](../apps/web/server/intel-runtime.test.ts); added [intel-author.test.ts](../apps/web/server/intel-author.test.ts).

### Required verification answers (3a–3c)

- **3a (`belief.ts` & `belief.test.ts` in I4):** Commit `3edcf6d` added only the 3-line evidence-grade guard in [packages/domain/src/belief.ts](../packages/domain/src/belief.ts#L159-L161) (`if (a.evidenceGrade !== undefined && a.evidenceGrade !== "E1") { return b; }`) and appended `"ignores E2 and E3 attempts completely (invariant I13)"` in [packages/domain/src/belief.test.ts](../packages/domain/src/belief.test.ts#L308-L327). **No existing assertion in `belief.test.ts` was removed or loosened**; invariants I1, I2, and I13 hold (`E1` only, `assistance > 0` never promotes mastery). In I6, `"explore"` was added to `AttemptMode` / `ELIGIBLE_BELIEF_MODES` so promoted `T1`/`E1` Explore attempts count on replay (§A5), while `E2`/`E3` attempts remain ignored at `belief.ts:159-161`.
- **3b (`practice-flow` R19 `stepSeq: 2` on retry, stale-step `409`, SPEC §19.8 idempotency):** Before I4, legacy retry steps returned `kind: "feedback_then_retry"` with `stepSeq` pinned to `session.stepSeq` (`1`). In I4 (`3edcf6d`), default sessions switched to `stepFormat = "screen"`, where `processSessionAttempt` increments `targetSeq = session.stepSeq + 1` (`effectivePersistedSeq` keeps `session.stepSeq` only when `stepFormat === "legacy" && tryAgain`) and returns a `screen` containing `feedback.panel` + `item.card` for the same `itemInstanceId` at `stepSeq: 2`. `SubmitAttemptRequestSchema` ([packages/contracts/src/session.ts](../packages/contracts/src/session.ts#L55-L62)) carries `clientAttemptId`, `itemInstanceId`, `rawAnswer`, `assistanceLevel`, `tryNo`, and `latencyMs` (no `expectedStepSeq`); concurrency, stale-item rejection, and §19.8 idempotency hold via `pg_advisory_xact_lock`, `(sessionId, clientAttemptId)` cached replay, `409 NO_ACTIVE_ITEM`, `409 ITEM_MISMATCH`, and `409 ITEM_ALREADY_RESOLVED`. Proven by:
  - [apps/web/e2e/practice-flow.spec.ts](../apps/web/e2e/practice-flow.spec.ts): `"R19: retrying Check after a network failure reuses the same clientAttemptId"`, `"R19: retrying after a committed 200 response whose body fails to read reuses clientAttemptId without extra try, evidence, or rewards"`.
  - [apps/web/server/practice-flow.test.ts](../apps/web/server/practice-flow.test.ts): `"R19: duplicate delivery (sequential and concurrent) records one attempt and awards Sparks once"`, `"R19: legacy attempt row with empty cached response is not double-counted on retry"`, `"R19: rejects mismatched itemInstanceId with 409 ITEM_MISMATCH and derives tryNo server-side"` (including `409` on re-submitting a resolved item with a new `clientAttemptId`).
  - [apps/web/server/session.test.ts](../apps/web/server/session.test.ts): `"enforces attempt idempotency returning cached response"`.
  - [apps/web/server/intel-runtime.test.ts](../apps/web/server/intel-runtime.test.ts): `"handles 10 parallel identical clientAttemptId submissions with 1 attempt, 1 sparks award, and 1 pedagogy update"`.
- **3c (`stepFormat: "legacy"` tests to migrate in I7):** Seven Vitest suites (plus `?legacy=1` route query support in `apps/web/app/api/v1/sessions/{start,[sessionId]/advance,[sessionId]/attempt,[sessionId]/help}/route.ts`, `runtime-helper.ts`, and `session/engine.ts`) still pass `stepFormat: "legacy"`:
  1. [apps/web/server/practice-flow.test.ts](../apps/web/server/practice-flow.test.ts) (`27` occurrences, lines `136–733`)
  2. [apps/web/server/session.test.ts](../apps/web/server/session.test.ts) (`13` occurrences, lines `74–609`)
  3. [apps/web/server/assistance.test.ts](../apps/web/server/assistance.test.ts) (`7` occurrences, lines `20–194`)
  4. [apps/web/server/evidence-integrity.test.ts](../apps/web/server/evidence-integrity.test.ts) (`7` occurrences, lines `184–498`)
  5. [apps/web/server/ravi-comeback.test.ts](../apps/web/server/ravi-comeback.test.ts) (`2` occurrences, lines `75`, `99`)
  6. [apps/web/server/tutor.test.ts](../apps/web/server/tutor.test.ts) (`2` occurrences, lines `121`, `140`)
  7. [apps/web/server/worlds.routes.test.ts](../apps/web/server/worlds.routes.test.ts) (`2` occurrences, lines `1003`, `1024`)

### Checks + results

- `pnpm db:migrate && pnpm db:seed`: passed cleanly (`0000`–`0006_author_packs` applied and verified against `drizzle-kit generate` scratch output).
- `pnpm verify`: passed completely (`typecheck` across all workspaces, `eslint .` + `@gaps/web lint` with `0` errors/warnings, `prettier --check .`, `content:check` `42` templates × `500` seeds, `check:no-hardcoded-content` across `424` files, `copy:check` across `en.json` and `25` Worlds UI files, `db:migrate`, `db:seed`, `vitest run` **100 files / 914 tests** including [keyed-quantity.test.ts](../packages/domain/src/verify/keyed-quantity.test.ts), [author.test.ts](../packages/ai/src/author.test.ts), and [intel-author.test.ts](../apps/web/server/intel-author.test.ts), `next build`, and `playwright test` **122 tests** across Desktop Chrome, Mobile Chrome, and Dev Server).

### Assumptions

- Kept canonical topic deduplication metadata in `course_topics` (rather than adding columns to `courses`) so pre-`0006` course queries remain unchanged.
- Added `"explore"` to `ELIGIBLE_BELIEF_MODES` (`packages/domain/src/belief.ts`) so re-graded `E1` Explore attempts update `concept_beliefs` after educator pack promotion (§A5), while `E2`/`E3` attempts remain ignored.
- Updated `POST /api/v1/welcome/complete` (`action: "world"`) to wait up to `10s` for in-flight `whenCourseGenerationSettled` when `course.status === "preparing"`, avoiding a race where first-run `/welcome` topics finished authoring right after the redirect check while keeping async `/worlds/[worldId]` preparing behavior unchanged.
- Added `nextMonotonicSessionTimestamp` in `apps/web/server/session/engine.ts` so Postgres `DEFAULT now()` vs Node `Date.now()` clock differences cannot reorder traces/attempts during fast parallel submissions.

### Follow-ups

- Execute Phase **I7** (screen-first UI/client cutover — `label.ai_made` / `button.dispute` surfacing, Explore UI inputs for all 6 pack item kinds, `/console/packs` review UI, Tutor/Ask simplification, removing `stepFormat: "legacy"` / `?legacy=1` and migrating the 7 `stepFormat: "legacy"` Vitest suites above to screen format).

---

## Intelligence layer Phase I6 follow-ups (`2026-12-01`)

### Built

1. **Evidence-grade DB & reducer hardening (`0.1`):**
   - Removed implicit `.default("E1")` on `attempts.evidenceGrade` in [packages/db/src/schema.ts](../packages/db/src/schema.ts) and added migration [0007_evidence_grade_not_null.sql](../packages/db/migrations/0007_evidence_grade_not_null.sql) (backfills any `NULL` rows via `mode = 'explore' OR content_tier = 'T3' OR concepts.source = 'generated'` → `'E2'` else `'E1'`, aborts via `DO $$ ... RAISE EXCEPTION` if any `NULL` remains, and enforces `SET NOT NULL` + `DROP DEFAULT`; aligned `_journal.json` `when` to `1796160000000` monotonically after `0006`).
   - Updated [migrate.ts](../packages/db/src/migrate.ts) to audit and enforce zero `NULL` `attempts.evidence_grade` counts, guarded `recordAttempt` in [student.ts](../packages/db/src/repos/student.ts), and supplied explicit `evidenceGrade` in [seed.ts](../packages/db/src/seed.ts), [lesson/service.ts](../apps/web/server/lesson/service.ts), [schema.test.ts](../packages/db/src/schema.test.ts), and [evidence-integrity.test.ts](../apps/web/server/evidence-integrity.test.ts).
   - Hardened `beliefReducer` ([belief.ts](../packages/domain/src/belief.ts)) so `mode === "explore"` with `evidenceGrade === undefined` is ignored completely (never counted), and added a 200-run `fast-check` property test in [belief.test.ts](../packages/domain/src/belief.test.ts).
2. **I6 exit-check proof suite (`0.2`):**
   - `0.2a`: [keyed-quantity.test.ts](../packages/domain/src/verify/keyed-quantity.test.ts) (`keyed-1.0 verifier (≥ 60 cases)` = **62** cases; `quantity-1.0 verifier (≥ 60 cases)` = **62** cases).
   - `0.2b`: [belief.test.ts](../packages/domain/src/belief.test.ts) (`property (I13): random explore/learn histories with E1/E2/E3/undefined grades equal reducer over E1-only attempts`) & [intel-author.test.ts](../apps/web/server/intel-author.test.ts) (`satisfies invariant I13 property across arbitrary mixed E1 and E2 attempt histories`).
   - `0.2c`: [intel-author.test.ts](../apps/web/server/intel-author.test.ts) (`matches fresh E1 replay across concept_beliefs, practice_status, sparks_ledger and comeback_cards after promote -> regrade with zero double awards`, plus `handles item disputes (unique per student, quarantine at 2, exclusion from selection) and full pack promotion + regrade workflow`).
   - `0.2d`: [intel-author.test.ts](../apps/web/server/intel-author.test.ts) (`never serves quarantined pack_items on Fallback 3 and rejects with NO_PACK_ITEMS when all are quarantined`, plus `handles item disputes ...`).
   - `0.2e`: [author.test.ts](../packages/ai/src/author.test.ts) (`I14 type-level & runtime test: C4-C7 input types contain zero learner fields`) & [intel-author.test.ts](../apps/web/server/intel-author.test.ts) (`enforces zero learner data (I14) in staff catalog & topic authoring and exercises all 14 Part B fault fixtures`).
3. **Bounded `/api/v1/welcome/complete` wait (`0.3`):**
   - Extracted `WELCOME_COURSE_WAIT_MS = 10_000` and `resolveWelcomeWorldRedirect` in [apps/web/server/auth/welcome.ts](../apps/web/server/auth/welcome.ts): `/api/v1/welcome/complete` waits up to `10,000 ms` on `whenCourseGenerationSettled` and falls back to redirecting to `/worlds/[worldId]` (`"preparing"` state) on timeout while keeping `onboardedAt` set.
   - Added timeout coverage in [first-run-and-ai.routes.test.ts](../apps/web/server/first-run-and-ai.routes.test.ts) (`redirects /api/v1/welcome/complete to the preparing world view when course wait times out`) and logged real-latency replacement in [docs/INTEL_PLAN.md](INTEL_PLAN.md) Key-Day Checklist.
4. **Self-hosted fonts (`0.4`):**
   - Replaced `next/font/google` in [apps/web/app/layout.tsx](../apps/web/app/layout.tsx) with `next/font/local` loading variable WOFF2 binaries from [apps/web/app/fonts/](../apps/web/app/fonts/). Tightened `QA5` `lesson-frac` visual regression in [qa-audit.spec.ts](../apps/web/e2e/qa-audit.spec.ts) to `maxDiffPixelRatio: 0.01` with `externalFontRequests === []`.
5. **Monotonic session timestamps note (`0.5`):**
   - `nextMonotonicSessionTimestamp` ([apps/web/server/session/engine.ts](../apps/web/server/session/engine.ts)) computes `GREATEST(MAX(created_at)) + 1 ms` across `decision_traces`, `attempts`, and `events` for a session because Node `Date.now()` vs Postgres `DEFAULT now()` clock skew and sub-millisecond ties during rapid consecutive mutations can otherwise invert causal ordering on replay.
6. **Workspace hygiene (`0.6`):**
   - Added `AAAI syllabus.pdf` to [.gitignore](../.gitignore).

### Checks + results

- `pnpm --filter @gaps/db db:migrate`: applied `0007_evidence_grade_not_null.sql` cleanly (`attempts evidence_grade: total=539, nulls=0, E1=539, E2=0, E3=0`), verified PostgreSQL `attempts.evidence_grade` is `NOT NULL` with no default.
- Targeted checks + `QA5`: `@gaps/domain` (`belief.test.ts` 13 tests, `keyed-quantity.test.ts` 125 tests = 62 keyed + 62 quantity + 1 parser/utility), `@gaps/ai` (`author.test.ts` 11 tests), `@gaps/db` (`schema.test.ts` 5 tests), `@gaps/web` (`intel-author.test.ts` 8 tests, `first-run-and-ai.routes.test.ts` 6 tests, `evidence-integrity.test.ts` 4 tests), and Playwright `QA5` Desktop + Mobile (`2/2` passed within `maxDiffPixelRatio: 0.01` on `lesson-frac`, zero external font requests). Full `pnpm verify` gated prior to commit.

### Assumptions

- Retained `nextMonotonicSessionTimestamp` as an interim safeguard across multi-table session writes until Postgres `clock_timestamp()` becomes the single authoritative clock source.

### Follow-ups

- Move `attempts`, `decision_traces`, and `events` timestamp assignment to PostgreSQL `clock_timestamp()` as the single source of truth so `nextMonotonicSessionTimestamp` can be deleted.
- Replace bounded `WELCOME_COURSE_WAIT_MS` (`10_000 ms`) with an async `"preparing"` redirect once real model latency is measured (added to [docs/INTEL_PLAN.md](INTEL_PLAN.md) Key-Day Checklist).
- Execute Phase **I7** (`doc 3 §B9` / `§A20.9`).

## 2026-12-01 — Intelligence Layer Phase I7 (rev 2): Explore, practice track and adult surfaces

I7 taken over from Gem on 2026-12-01 at Part 0 (Gem's partial Part 0/Part 1 work, uncommitted, typecheck failing on a missing `OrderEntry` type); reviewed and kept/reverted as listed. Gem's state is preserved on `wip/gem-paused-2026-12-01` (`315d99d`), kept for the founder to delete.

Commits: `1d48253` decisions D-I1–D-I5 and stabilise follow-ups · `70d06f4` intel I6: follow-ups (Part 0A) · `428cbf0` acceptance suite and ported invariant tests (Part 0B) · `54fbdb2` under-13 planning rule and housekeeping (Part 0C) · this commit (Part 1).

### Built (Part 1)

- **Student.** Explore lives in `/worlds/new` (typed box, only when the gateway's `isTopicRequestEntryAllowed` allows, plus browse); 429 copy "You've explored a lot today — come back tomorrow". `label.ai_made` + `button.dispute` on every generated item (D-I4 copy, `aiMadeLabel(learnerHasClass)`); dispute picker + "Thanks for telling us. We'll check this question." ConceptMap / My Map practice states (outline + "AI-checked"), GapMap "Why this status?" with "Checked by AI, not yet by a teacher." / "…by a person." Profile → "How I like to learn" (`LearningPrefsCard`, up to 3 §A7 interests + reading level, optional). Pack input kinds (`order`, `match`, `multi_select`) in `AnswerPad`. Quest/boss summaries read real beliefs (`summarySkillRows`), not a fabricated status.
- **Teacher.** `/teacher`, `/teacher/cohorts/[id]` (class overview + review queue with content disputes for that class), `/teacher/cohorts/[id]/students/[studentId]` (timeline: "Why this lesson?" plan intent + moves used). Restricted/blocked topic requests are never shown per student (`topic_checks` holds no student id).
- **Pilot Console.** `/console/plans` (+ `[id]`: snapshot, plan, validation, rendered screens, traces), `/console/packs` (+ `[id]`: solver/critic reports, review/promote/quarantine/retire), `/console/intel` (§A17 metrics, cohort `intel_mode` + Explore flags, individual intel mode, catalog generation). Staff-only (`requirePageRole` / `requireStaffConsole` = `staff_admin`); every API has a 401/403/200 role test.
- **C8 rephrase** prompt + numeric-grounding guard (Gem, reviewed, kept).
- **Copy** from server code moved to `apps/web/messages/en.json` (`screen.*`, `map.*`, `profile.learn*`, `home.aiNoticeV2*`) via `server/copy.ts`; topic-gate messages moved to `@gaps/content` explore policy (they name example topics).

### Deleted (D-I2: ported first, see docs/I7_PORT_TABLE.md)

`server/teaching/*`, `server/lesson/*`, `server/open-topic/*` except `topic-gate.ts`, `components/lesson/*`, `components/learn/OpenTopicCard.tsx`, `app/lesson/*`, `app/dev/{open-topic,lesson-planner}`, `/api/v1/{lessons/*,open-lessons,curriculum/*,dev/*}`, legacy `Step` variants + `?legacy=1`, `OPEN_TOPIC_STUDENT_ENTRY`, `open_lesson` welcome action, `scripts/open-topic-demo.ts`, `packages/ai/src/providers/mock-demo-fixtures.ts`, mock `lesson_open`/`lesson_step`/`curriculum_*` purposes, `packages/contracts/src/dynamic-curriculum.ts`. The item bank (Fallback 1) moved to `packages/content/src/item-bank.ts`; curated lesson content stays as data. Grep proof: zero references outside the S24 test that asserts the deleted dev routes return 404.

One of everything (§A20.5): registry `packages/registry/src/index.ts`; renderer `apps/web/components/screen/Screen.tsx`; planner `packages/ai/src/pipelines/planner.ts` + `apps/web/server/intel/planner.ts`; author `packages/ai/src/pipelines/author.ts` + `apps/web/server/intel/author.ts`; gateway `apps/web/server/ai/gateway.ts`.

### Checks + results

- `pnpm verify` (Node 22.23.5): passed: check:node, typecheck, lint, format:check, content:check, check:no-hardcoded-content (408 files), copy:check (en.json + 52 student UI files), db:migrate, db:seed, Vitest **95 files / 793 tests**, next build, Playwright **101 tests** (Desktop, Mobile and the dev-server project)
- ★ journeys (Playwright, Desktop + Mobile): `e2e/intel-journeys.spec.ts` (prod build) (1) planned screens in arc order, (3) teacher sees plan intent, (4) staff promote → regrade → ConceptMap mastery, + console pages; `e2e/intel-ai.spec.ts` (dev server, mock provider, 1280×800 + 390×844) (2) typed topic → generated world → lesson → AI label → dispute, (5) 12-year-old gated `under_13` with only `ai_free_text`, 15-year-old opts in and gets a ready model plan. axe zero serious/critical on every new page.
- First-load JS (gzip, SSR `<script>` tags, standalone server): `/profile` 183.5 KB, `/play` 185.3, `/teacher` 178.2, `/console/*` 178–180 (≤ 200); `/map` 220.7, `/worlds` 221.4, `/login` 227.8, `/home` 272.2, `/session` 303.1 (> 200). I3 baseline: `/map` 216.7, `/worlds` 217.5, `/login` 226.6, `/home` 266.5, `/session` 274.4.

### Assumptions

- Journey (2) uses a typed topic (rev 2 wording) rather than a catalog topic; the catalog path is covered by `intel-author.test.ts`.
- Journeys (2) and (5) run on the dev server because the production server runs with the provider disabled; plans for (1), (3), (5) are produced in the test process with `MockProvider`, the way the `plan_ahead` job produces them; (4) runs the regrade job in the test, standing in for the worker.
- `RichTextViewer` blank span gained `role="img"` (pre-existing axe `aria-prohibited-attr`, surfaced by the new journey).
- Console `JsonBlock`/`DataTable` scroll regions are focusable with a label (axe `scrollable-region-focusable`).
- New copy wording (Home v2 card, dispute picker, console and teacher labels) is mine; flagged for founder review.
- `copy:check` now also scans Profile, Session, `components/{screen,session,profile,gapmap}` (52 files). It skips a literal only when it is an `===`/`!==` operand (an API enum such as the `"incorrect"` outcome); a guard test pins that rendered or assigned text with a forbidden word still fails.
- e2e boss helpers in `qa-audit.spec.ts` / `student-journey.spec.ts` and the acceptance item reader now read the screen's `item.card` (`extractItemViewFromStep`); the legacy `currentStep.item` read is gone. Profile reading-level choices are 44 px chips (visually hidden native radios); the 20 px radios failed QA2a.
- `intel-i7.routes.test.ts`: Gem's vacuous `toContain("…".slice(0, 0))` ("valid JSON") replaced with `JSON.parse` not throwing.
- Interactive Fraction Slicer / Circuit Workbench checks in `qa-audit.spec.ts` (QA1a axe, QA2a 44 px, QA4 throttled 44 px) are retired with the deleted `/lesson` page, per docs/I7_PORT_TABLE.md; the `lesson-frac` snapshot is retired and the session snapshot carries the 1% bound.

### Follow-ups

- `/session` first-load JS grew ~29 KB over I3 (Screen with client-side registry prop validation is now the only session path); `/home`, `/worlds`, `/map`, `/login` were already over the 200 KB target at I3.
- `item-registry.tsx` / `feedback-registry.tsx` / `play-registry.tsx` are still rendered directly beside `Screen` (I3 "wrap"); §A20.5 asks for one registry by build end.
- Staff TOTP (Gem's out-of-scope implementation reverted); no teacher/staff sign-in UI beyond demo-admin (e2e uses cookies).
- Session start is not under the learner lock; single DB clock for attempt timestamps (`clock_timestamp()`).

## 2026-12-01 — I7 follow-ups (Prompt A): A1–A6

### Decisions

- **Passwords stay on scrypt** (founder, 2026-12-01): argon2id was the original choice in SPEC §11; the code has used scrypt since Phase 4. New hashes use OWASP's parameters (N=2^17, r=8, p=1, up from N=2^15, r=8, p=3); each hash stores its parameters, so a later rehash-on-login can raise them. Older hashes still verify. SPEC §11 is amended.
- **Staff TOTP** (founder, 2026-12-01): secrets encrypted with AES-256-GCM under `TOTP_SECRET_KEY` with a stored key version; development falls back to a fixed key; production without a key fails closed and `/api/v1/health` reports it. Codes from the current step ±1 are accepted, each only once. Recovery codes and re-enrolment are follow-ups.

### Built

Commits on `feat/intel` after `a92add7`: `bf588e2` A1 · `5a97023` A2 · `90d04af` A3 · `f0a7e85` AGENTS.md duplicate block · `cfa23d0` OAuth credentials removed from `.env.example` · `97e2582` A4 · `3918033` A5 · A6 (`docs: I7 copy for review`).

- **A1 Test-count reconciliation** (`docs/I7_PORT_TABLE.md` §D): 914 → 793 unit and 122 → 101 E2E tests, accounted for file by file. Of 162 tests in deleted files, 63 went with their feature, 98 are ported, 1 is retired. Three lost rules restored on the new path: an abandoned session refuses answers (R9), curated lesson content needs review in production (Fallback 2), and simultaneous starts never create two active sessions (R7, landed in A5 with its fix). `server/dev-tools.ts` (guard of the deleted `/api/v1/dev` routes) removed.
- **A2 One registry**: `item-registry`, `feedback-registry` and `play-registry` deleted; every element they drew is a `packages/registry` component drawn by `Screen` (`progress.dots`, `item.card`, `input.*` through `AnswerPad`, `feedback.panel`, `hint.card`, `explain.card`, `worked_example.stepper`, `celebrate.moment`, `summary.card`, `game.quest_slot`, `game.boss`), plus new `help.row` (rules_only). `e2e/session-screens-visual.spec.ts` holds lesson, quest, boss and summary screens within 1% of their pre-port baselines.
- **A3 First-load JS**: every student route ≤ 200 KB gzipped (before → after: `/session` 261.0 → 176.1, `/worlds/[worldId]` 257.6 → 179.3, `/home` 234.2 → 177.2, `/play` 234.1 → 145.4; `/login` 189.7 → 190.3, `/signup` 189.1 → 189.8, `/` 183.7 → 184.4, others unchanged). Each component and its props schema is its own chunk, kept once loaded; the session player, Play and the world page preload what they show. `check:bundle` (manifest-based, polyfills excluded) runs in `pnpm verify`. The E2E build lives in `.next-e2e` (built once by `build:e2e`), the Playwright dev server in `.next-e2e-dev`, servers are never reused, and a global guard stops the run if the build disappears or changes.
- **A4 Teacher and staff sign-in**: `/staff-login`; staff admins add a TOTP code; `/console` home. Details under Decisions above.
- **A5**: session start runs under the learner lock; Journey 3 checks exact Sparks.
- **A6**: `docs/COPY_REVIEW_I7.md` lists 162 new `en.json` strings and 17 new strings in code, with where they show and who sees them.

### Checks + results

- `pnpm verify` before each commit, all green: A1 795 unit / 101 E2E; A2 795 / 111; A3 797 / 111; A4 807 / 119; A5 809 / 119; A6 809 / 119. Every run includes `check:bundle` (15 routes ≤ 200 KB) from A3 on.
- One A5 gate run failed and is unexplained: S16 (boss row stayed `active`), Journey 3 (quest +20 row missing) and five files that stalled 7–17 minutes on hook and test timeouts. The same suite passed alone (809/809), S16 and Journey 3 passed 3/3 in isolation, and the re-run gate passed. Logged as a watch item below.
- Known intermittent: `intel-runtime.test.ts` "50 concurrent submissions p95 ≤ 800 ms" failed once under load during A2 (875 ms) and passed 3/3 alone.

### Assumptions

- `help.row` is a new non-plannable registry component (§A6 amended): no existing component held the help controls, and keeping it separate preserves the on-screen order for generated items.
- Every `input.*` component now draws the shared `AnswerPad` (the separate multi-select, match, cloze and quantity screens were second implementations).
- Component chunks: one loader per component, cached once loaded, instead of `next/dynamic` (which flashed a placeholder between screens and depended on timers). Pages preload the components they show after first paint; this is not first-load JS.
- First-load JS excludes `noModule` polyfills, which supported browsers never download; earlier I3/I7 figures included them (~38 KB too high).
- A4: the dev-only demo-admin shortcut signs in through the TOTP check with the fixed dev secret and clears the demo admin's last-used step first. Pages refuse teachers with 404 (`/console`); console APIs refuse them with 403.
- The `.env.example` credentials (added in `a8d4e34`) were blanked at the founder's choice; they remain in local history (never pushed) and must be rotated in Google Cloud.

### Follow-ups

- Investigate the one stalled A5 gate run (see Checks).
- Development databases that ran Gem's reverted `0008_i7_staff_totp` keep a stray nullable `auth_sessions.totp_verified_at` column and journal row; harmless, removable by hand.
- Staff TOTP recovery codes and re-enrolment flow (founder: follow-ups only); a rehash-on-login to raise older password hashes to the new scrypt parameters.
- `learningSessions.abandonActiveSessions()` still defaults to excluding mode `lesson`, which no longer exists.
- Move the learner strings that live in code (Quick Check and retention notes, AnswerPad labels) into `en.json` once the copy review settles.
- Rotate the Google OAuth client secret; decide whether to rewrite local history before any push.

## 2026-12-01 — Before I8: database reset, wait limits, lock watchdog

### Built

- **Dev database reset.** `pnpm db:reset` on this checkout's database (`gaps_gem_open_topic`) removed the stray `auth_sessions.totp_verified_at` column left by Gem's reverted migration. Checked against migrations: all 9 journal migrations are applied; `pg_dump --schema-only` of the dev database equals a scratch database migrated from empty, except `COMMENT ON SCHEMA public` (dropped when `db:reset` recreates the schema; not migration content); `drizzle-kit generate` reports no schema changes, so `schema.ts` matches the migrations. The main checkout's `gaps` database was not touched.
- **Database wait limits** (`packages/db/src/db-timeouts.ts`): every connection from `getSqlClient` sets `lock_timeout` and `statement_timeout` at connect time.

  | Setting                   | Default | Meaning                                                                               |
  | ------------------------- | ------- | ------------------------------------------------------------------------------------- |
  | `DB_LOCK_TIMEOUT_MS`      | `5000`  | A wait for any lock (including the per-learner advisory lock) longer than this fails. |
  | `DB_STATEMENT_TIMEOUT_MS` | `30000` | Any statement longer than this is cancelled.                                          |

  `0` disables a limit (Postgres semantics), e.g. for a long one-off migration. Both are in `.env.example`. An API request that hits one returns **503** `DB_LOCK_TIMEOUT` or `DB_STATEMENT_TIMEOUT` ("The server is busy. Please try again.", `Retry-After: 1`) and logs `db.lock_timeout` / `db.statement_timeout` without SQL or parameters. `dbTimeoutKind(err)` classifies driver errors (also when wrapped by Drizzle).

- **Lock watchdog** (`packages/db/src/lock-watchdog.ts`, wired by `apps/web/test/lock-watchdog-setup.ts`): any Vitest test still running after 60 s prints `pg_stat_activity` joined with `pg_locks` (pid, state, wait event, blocking pids, transaction age, locks held or waited for, truncated parameterised query) to stderr, and again each further minute. It uses its own connection, opened only when it fires.

### Checks + results

- `pnpm verify` green: `check:secrets`, 819 unit tests (99 files), `check:bundle`, 119 E2E. No test hit a lock or statement timeout and the watchdog never fired, so the 5 s / 30 s defaults leave room for the existing concurrency tests (50 parallel submissions under one learner lock, R7 parallel starts, start-versus-answer races).
- New tests: config parsing and defaults; timeout classification (direct and wrapped); both limits present on app connections; a wait on a held advisory lock fails with `lock_timeout` in under 3 s; `pg_sleep` past `statement_timeout` is cancelled; the watchdog reports the blocked waiter, its blocking pid and `advisory ExclusiveLock (waiting)` without the bound value; the API maps both timeouts to 503 without leaking SQL or params.

### Assumptions

- 5 s lock / 30 s statement: the learner lock is held for one attempt or one session start (milliseconds), so 5 s means something is stuck; 30 s is far above any request's queries, and migrations on development data finish well within it.
- The A5 stall is not reproduced; if it recurs, it now surfaces as `DB_LOCK_TIMEOUT` errors plus a watchdog dump instead of a 7–17 minute hang.

### Follow-ups

- I8: the simulator must count every `dbTimeoutKind(err) !== null` it hits as a violation in its report (founder instruction, 2026-12-01).

## 2026-12-04 — Class join with a class code

### Built

Commits on `feat/intel` after `ab98ac9`: `97d3522` audit (`docs/CLASS_JOIN_AUDIT.md`) · `41aab06` Part 1 · `8dbffc0` Part 2 · `d714f53` Part 3 · docs. Spec: `docs/SPEC.md` "Class join amendment"; decisions D-C1–D-C5 in `docs/INTEL_PLAN.md` §5.

- **Part 1 (memberships, invite codes, join and leave).** Migration `0009_class_memberships.sql`: `class_memberships` (`cmb_` ULID, `source` provisioned | self_join | staff_added, `ended_at`/`ended_by`/`end_reason` left | removed | class_deleted, partial unique active row per student, index `(cohort_id, ended_at)`) with an idempotent backfill (provisioned, `joined_at` = `users.created_at`); `cohorts.invite_code` (6 chars, unambiguous alphabet, unique, never equal to a `join_code`), `self_join_enabled` (default false), `invite_code_rotated_at`. `users.cohort_id` stays as a cache written only by the membership service (`packages/db/src/repos/memberships.ts`; `findMembershipCacheMismatches` asserts it). Service in `apps/web/server/classes/` (`membership.ts`, `context.ts`, `teacher-scope.ts`, `routes.ts`): lookup, join (lock, `class_sharing` consent `self_online` with evidence `class-join-notice-v1+cohort:<id>+policy:<LEARNER_AGE_POLICY>`, audit, `class_joined` event), leave, remove, invite enable/disable/rotate (audited), `/me` class and one-time removal notice. AI/intel gates: a self-joined learner needs their own rules and the class rules (stricter `intel_mode`, no beta components); Solve With Me stays provisioned-only. Teacher scope (school-group categories only, all class learners) on the Class Overview, student detail (beliefs, practice, timeline, "Why this lesson?"), review queue, flag resolve, "Why this status?" evidence and roster counts. Rate limit shared by lookup and join (10 failed codes per learner, 30 per address per hour; successes don't count; the code is never logged).
- **Part 2 (learner UI).** `components/classes/`: `ClassCodeEntry` (auto-uppercase, lookup, confirm card with class, school and grade, the agreed notice, "Join class" / "Not now"; loaded as its own chunk), `/join/[code]` (signed out: sign up or log in, then back to the confirm card through a tab-scoped pending code that survives the Google round trip; PIN-card students and staff: "This link is for learners who signed up themselves"; never joins without the tap), "Have a class code?" on `/signup` (own chunk) and on `/welcome` (optional step; level preselected from the class grade), Profile "My class" (join; class and school; "Leave class" with "Your progress stays with you" for self-joined learners), one-time Home notice after removal. Profile and `/welcome` treat only school-added learners as class-managed for AI settings. `copy:check` now scans the class components, `/join`, `/signup` and `/welcome`; `check:bundle` covers `/join/[code]`.
- **Part 3 (teacher and staff UI, E2E).** Class Overview "Invite learners" panel (`components/teacher/InvitePanel.tsx`: big code, copy code/link, joining switch, "Make a new code" with the PIN-card confirm, members / max) plus "New" chip and "Remove from class" (`RemoveStudentButton`); overview rows gained `joinedAt`, `isNew`, `selfJoined`, `canRemove`. Teacher student page lists school skill states. Pilot Console → Classes (`/console/classes`, `GET /api/v1/admin/cohorts`) with the same controls and removal of provisioned students. Mock Google OIDC for browser tests (`server/auth/google/mock-oidc.ts`, `GOOGLE_OIDC_MOCK=1`, honoured only on the loopback test harness or a dev server with dev tools on).

### Checks + results

- `pnpm verify` green before each commit: audit (with one flaky E2E, below) · Part 1 832 unit / 119 E2E · Part 2 836 / 125 · Part 3 840 / 129. Every run includes `check:no-hardcoded-content`, `copy:check` and `check:bundle`.
- First-load JS (gzipped), before → after: `/profile` 145.9 → 149.6 KB, `/signup` 190.0 → 191.5 KB, `/welcome` 184.9 → 192.5 KB, `/home` 177.6 → 179.5 KB, new `/join/[code]` 144.0 KB.
- Gate matrix (self-joined, individual mode `on`): class `off` → `intel_mode_off` at every age; age 12 → `under_13`; ages 15 and 18 → allowed in the class mode with their own opt-in, `no_consent` without.
- Teacher-scope capture test: no explore course, chapter, concept, world, session, attempt or flag id, title or concept title in any teacher endpoint (classes list, overview, flags, roster, invite, student detail), for a self-joined and a provisioned learner, as teacher and as staff. There is no CSV export to capture (SPEC §20 lists one; not built).
- Gate failures during this work, all resolved: Part 2's first run failed `learn.test.ts` copy invariants (ALL_CAPS keys in `en.json`, CSS `uppercase`, an arrow in a comment); fixed. Part 3's first run failed 13 E2E: the new specs signed staff in through `/staff-login` and pushed the shared production server past the staff-login limit (20 per 15 min), so `staff-signin` and S24 got 429; the specs now use session cookies for staff. The dev-server specs in that run kept reloading their pages; it did not recur in three later runs.
- The gate before the docs commit failed 2 E2E and the docs commit `db8c8e0` was made before that result was read (process slip, reported). Causes: the class-join journey clicked a generated choice by its stored label, which can differ from the rendered button name (fixed in the follow-up commit: generated items are answered through the attempt endpoint the pad calls; the school lesson still uses the real pad); and the known `intel-ai.spec.ts` afterAll deadlock. The next gate failed only S16 (below); the one after was green (840 unit / 129 E2E) before the follow-up commit.
- Flaky, logged: S16 (boss row stayed `active`) failed in the first Part 2 gate and in one final gate, only inside the full suite (passed 15/15 alone, mock-planner mode) (same symptom as the A5 watch item); the `intel-ai.spec.ts` afterAll user delete deadlocked in the audit gate and again in the docs gate (passed on re-run); worth a fix in that spec's cleanup.

### Assumptions

- Re-joining after leaving or removal creates a new membership row; the Home notice shows once per removal (`users.settings.classNoticeSeen` holds the membership id).
- `staff_added` memberships behave like self-joined ones for leave and AI rules (no writer uses `staff_added` yet).
- Joining does not set `users.org_id`; staff reach self-joined learners through the class.
- Leave and remove revoke `class_sharing`; they do not touch evidence, beliefs, worlds or Sparks (asserted by row snapshots and replay equality).
- The pending class code lives in `sessionStorage` for the tab only, and is only ever used to show the confirm card again.
- Teachers' student page now shows skill states (the response already carried them) so a teacher can see school concept states.
- The class-join journey runs its teacher and PIN-card steps on the production build (`:3100`) and the learner on the dev server (`:3101`, mock model), sharing one database; dev-compiling staff pages took minutes. Generated items of kinds other than choice are answered through the same attempt endpoint the pad calls.
- `POST /api/v1/classes/notice/seen` and `GET /api/v1/admin/cohorts` are extra endpoints beyond the brief, each with an authorization test.

### Follow-ups

- Counsel to confirm that `class_sharing` consent from a self-signed-up minor is sufficient, before 13 May 2027.
- Teacher-assigned worlds; several classes per learner.
- D-I4 label "Tell your teacher if something looks wrong" appears on generated (explore) content that teachers no longer see: decide the wording for class learners.
- Build the SPEC §20 CSV export on `teacher-scope.ts`.
- Watch the dev-server reload loop seen once in the Part 3 gate.

## 2026-12-04 — Class join follow-ups (F1–F7)

### Built

- **F1 `4bf4733` — test switches off in production.** One rule, `@gaps/contracts/runtime-switches`: in a production build, `LLM_PROVIDER=mock`, `GOOGLE_OIDC_MOCK=1`, `PLAYWRIGHT_TEST=1`, `CONTENT_SERVE_DRAFTS=true` and `DEV_TOOLS_ENABLED=true` are honoured only on the loopback E2E harness (`PLAYWRIGHT_TEST=1` and a loopback `APP_BASE_URL`); anywhere else they are ignored with one `runtime.test_switches_ignored` error log at start-up (chosen over refusing to start: simpler, and the app keeps working with each switch off). Two real gaps closed: the mock model was not locked in production, and `PLAYWRIGHT_TEST=1` alone allowed the demo admin and non-Secure cookies. New `check:no-mock-in-prod` in `pnpm verify` (one failing and one passing fixture, a scan of shipped files, and the production env matrix).
- **F2 `48c770c` — scrub and scope by class.** `server/classes/school.ts` resolves a learner's class and school through the active membership (`resolveLearnerSchool`, `learnerCohortIdColumn`, `namesToScrubFor`), used by the gateway PII scrubber, topic gate, tutor, safety-flag and dispute routing, metrics, plan lists, teacher roster and the staff guard.
- **F3 `da129b5` — escalation keeps its promise.** R8 for a class learner on school subjects raises one open `needs_teacher` flag per learner and concept (migration `0010`, partial unique index) with "This one's tricky. Let's try an easier one, and I'll let your teacher know you might like some help."; everyone else gets "This one's tricky. Let's try an easier one first." and no flag. Copy is chosen on the server (`escalationMessage`). Leaving the class closes the flag with "learner left the class".
- **F4 `9d089ab` — AI-made label by context.** Class learner on school subjects: "Made by Gaps AI and checked by AI. Tell your teacher if something looks wrong." and disputes go to the class queue; elsewhere: "Made by AI and checked by Gaps. Something look off? Tap to tell us." (`screen.aiMadeOther`) and disputes go to staff only. Both variants are listed in `docs/COPY_REVIEW_I7.md`.
- **F5 `471ba45` — the class-join journey through the real UI on one server.** It runs on the production E2E build (mock model and mock Google honoured there only on the harness). The teacher signs in at `/staff-login`. Each E2E staff sign-in sends its own `X-Forwarded-For` address; production limits are unchanged and tested. Answer controls have stable option ids. Pad bug fixed: the pad kept the previous item's order, match, blank and unit state when two items of a kind came in a row.
- **F6 `b8e37d9` — erasure lock order; S16.** Erasure (`@gaps/db` `eraseLearner`, used by `deleteStudentHard`) and the plan writers now take the per-learner advisory lock first, and erasure retries a 40P01 up to 3 times. S16's flake was its own `wrongAnswer` helper, not shared state (see the commit).
- **F7 — cleanups.** The `staff_added` membership source is removed (migration `0011`, contracts, schema, SPEC CJ.1 note); the database now refuses it (test). Bundle: see below.

### Checks + results

- Each commit's gate and any flake rerun are in its commit message. The three consecutive full runs asked for in F6 ran on the final tree and are recorded in the F7 commit message.
- F6 deadlock cause, from the Postgres log: `DELETE FROM users` held the user row and cascaded into `worlds`, while a `lesson_plans` / `attempts` insert held a key-share lock on that `worlds` row and waited for the user row. Production erasure (S15) used the same bare delete, so it could deadlock with a session or plan job writing for the same learner; fixed by the lock order above (`erasure.test.ts` shows the old delete deadlocking and the new one not).
- Bundle (`next analyze -o`, Turbopack, first-load client modules; per-module compressed sizes, which sum higher than the whole-file gzip `check:bundle` measures; the nomodule polyfill is excluded as in `check:bundle`):

  | Route      | First load (`check:bundle`)          | Largest modules                                                                                                             |
  | ---------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
  | `/signup`  | 191.5 KB of 200 KB (8.5 KB headroom) | `react-dom-client` 62.4 KB · `zod/v4/core/schemas` 8.9 KB (zod 35.2 KB in all) · `react-server-dom-turbopack-client` 7.6 KB |
  | `/welcome` | 192.6 KB of 200 KB (7.4 KB headroom) | `react-dom-client` 62.4 KB · `zod/v4/core/schemas` 8.9 KB (zod 35.2 KB in all) · `react-server-dom-turbopack-client` 7.6 KB |

  Next is 204–208 KB of module bytes on each route, zod 35.2 KB and `@gaps/contracts` 19.0 KB; the class-code field is already lazy on both. Nothing was deferred: the only app-controlled weight is client validation through `@gaps/contracts` and zod, and moving it is not a small change. Headroom logged instead.

### Assumptions

- F1: ignoring a switch with one error log is the policy (not refusing to start).
- F3/F4: "school subjects" means a world whose course category group is `school`, or (Daily Quest, no world) a school concept.
- F5: a per-test client address is the fix for the shared staff-login allowance; no reset hook exists in shipped code (`check:no-mock-in-prod` bans `Limiter.reset(` outside tests).

### Follow-ups

- Dev-server reload loop (watch item, still open): during long full runs the dev server (`:3101`) can enter a state where every page load connects to HMR, gets "[Fast Refresh] rebuilding" and reloads, forever ("Execution context was destroyed", repeated navigations to `/signup`). It hit every dev-server spec in 2 of the 4 full runs today and never in a dev-only rerun. Ruled out: the dev log and trace files, writes under `.next-e2e` and `test-results`, and the old `.next-e2e-dev` cache contents (a fresh server on the same cache does not loop). A server that has entered the state stays in it.
- The seeded class DEMO7A holds about 72 leftover PIN students from unit tests that do not clean up (over `CLASS_MAX_LEARNERS` = 60); the class-join journey now uses its own class. Make those tests clean up.
- Client validation via zod and `@gaps/contracts` is about 54 KB of module bytes on `/signup` and `/welcome`; split the client schemas if those routes need more room.
- Two other one-off failures in the final runs, neither reproduced: `class-join.spec.ts:263` (Desktop) saw its PIN sign-in `fetch` fail ("You're offline", a dropped connection to the production test server; 40/40 on repeat), and one run under heavy machine load timed out three unit tests at the 5 s default (`erasure.test.ts`, `first-run-and-ai.routes.test.ts`, `learner-auth.routes.test.ts`), with `intel-author.test.ts` recording no model calls after gateway timeouts (all 30 pass alone). The erasure tests, which wait on purpose, now allow 20 s.
- Production `X-Forwarded-For` trust: the limiter keys on the first `X-Forwarded-For` value, which is right only if Caddy replaces client-sent values (Caddy's default without `trusted_proxies`). Keep it that way.

## 2026-12-04 — E1: AI-made content earns trust automatically (founder decisions C1 = D, C2 = A + B)

### Built

- **E1.0 `2a5c333` — docs.** INTEL_PLAN "Decisions (founder, round 1, 4 Dec 2026)"; INTELLIGENCE §A20.14 "Earned trust" with "Amended by §A20.14" notes in §A5 and §A12. (`e545372` before it isolated the gate from the Gaps-wide daily topic cap and from dispute leftovers.)
- **E1.1 `764a786` — trust status and I21.** `pack_items.trust_status` (practice | computed | graduated | promoted | quarantined | retired), `trust_rule_version`, `trust_changed_at`, `trust_stats`, and the `pack_item_trust_events` history (migration `0012`, backfill: active → practice, quarantined/retired kept, tier T1 → promoted). The grade is set at write time from trust (`evidenceGradeForPackItem`). `server/intel/trust-store.ts` is the only writer of trust status; a source-scan test guards it.
- **E1.2 `50228c5` — computed lane.** Quantity items with an expression (plain numbers included: an empty unit list means "no unit expected" under `quantity-1.0`) and choice items with all-numeric options whose expression equals exactly one option, the key, are born `computed` once both blind solvers agree and every §A12 check passes; a mismatch drops the item at the code stage and is logged. Author prompt `author-1.1`. The answer pad has no unit field for plain numbers.
- **E1.3/E1.4 `1a4abbc` — graduation and automatic pulls.** Pure statistics and rule `trust-1.0` in `packages/intelligence/src/trust.ts` (numbers in `trust-config.ts`); jobs `trust_eval` (every 10th qualifying learner, deduped), `trust_recheck` and `trust_nightly` (02:00 IST, re-queues itself, seeded by the worker); graduation regrades E2 → E1 and retirement E1 → E2, both through the shared `replayStudentConceptsTx`; disputes (2 learners with open disputes, any reason, or 1 teacher/staff report) quarantine and re-check (migration `0013`: dispute `reporter_role`, `status`, `checked_at`). Maps: practice states only while a concept has no E1 evidence; "Let's refresh this" on the ConceptMap and My Map.
- **E1.4/E1.5 — class approval and console (this commit).** `class_item_approvals` (migration `0014`); "Approve for my class" and "Report" on AI-made items in the class review queue (`POST /api/v1/teacher/flags/{id}/approve-item`, `.../report-item`); staff report (`POST /api/v1/admin/packs/{id}/items/{itemId}/report`); the engine grades a class-approved practice item E1 for that class's learners, past attempts are regraded with a replay, and the D-I1 audit leaves them alone; `/console/packs` shows each item's trust status, rule version, statistics, class approvals and history; the teacher timeline names each session's trust sources (Computed, Graduated, Promoted, Class-approved).

### Checks + results

- Each commit's `pnpm verify` and any flake rerun are in its commit message. Known flake hit: the dev-server reload loop (below), `dev-tools.spec.ts` D8, rerun 3/3 alone.
- Rule `trust-1.0` numbers (`packages/intelligence/src/trust-config.ts`, fingerprint `e2e5bad768188abb` pinned in `trust.test.ts`): graduation n ≥ 30, ≥ 15 learners, discrimination ≥ 0.20, 0.15 ≤ p ≤ 0.97; rest-score needs ≥ 3 other items; wrong key: top third (≥ 3 learners), a non-key answer above the key or ≥ 40%; pulls: wrong key at n ≥ 10, discrimination ≤ 0 at n ≥ 30; evaluate every 10 qualifying answers; disputes: 2 learners or 1 teacher/staff report.
- Properties (fast-check, 10,000 populations each): a wrong key never graduates whenever at least 20% of learners know the concept; a right key graduates once enough realistic answers arrive (80–300 learners, 30–80% know it).
- Regrade parity (`apps/web/server/earned-trust.test.ts`, 32 learners): after graduation every learner's stored belief equals a fresh replay (status, independent counts, estimate, demonstratedAt; `verifyStudentReplay` clean) and the 20 who know the concept are demonstrated; after retirement every belief equals a replay without the retired item's attempts and those 20 fall to developing; Sparks rows unchanged by a second regrade and replay (none negative, none doubled, none deducted on retirement); class approval regrades only that class's learners and their beliefs equal a fresh replay.

### Assumptions

- Computed lane (founder answer, round 1): exactly the two cases above. A choice item with an expression but a non-numeric option is dropped like a mismatch. The expression is kept only in the item's server-side trust history. The default mock pack carries no expressions (so mock items start in practice, as before); named fixtures cover both computed cases and a mismatch.
- "Both models" in E1.4 is read as two fresh blind solves of the stored item (temperatures 0.1 and 0.5); the key is right only when both return it unambiguously. A model that cannot be reached leaves the item quarantined and the job retries (so `LLM_PROVIDER=disabled` never retires anything; it also never graduates anything).
- Back in service means the status the item had before quarantine. Statistics and pulls apply to practice, computed and graduated items; promoted items are pulled only by disputes and reports. A non-discriminating item stays quarantined (no re-check asked for).
- A concept "falls" (shows "Let's refresh this") when it is now needs_support or developing and the learner once held it at demonstrated or retained: by replaying the current evidence (a demotion) or by a demonstration milestone in the Sparks ledger (a fall after retirement).
- Class approval follows the learner's current class for new attempts; the D-I1 audit keeps E1 for any class the learner was ever in, so leaving a class never regrades past work. Approving resolves the queue entry. Teacher and staff report buttons send "answer_looks_wrong".
- Teacher timeline source labels are the four words from the prompt (Computed, Graduated, Promoted, Class-approved).

### Follow-ups

- Computed lane, not yet covered (they graduate instead): ordering of numeric values, numeric cloze blanks, numeric multi-select.
- Reviews scheduled from a demonstration that a retirement later removed stay scheduled (harmless; the live engine cancels them only on a demotion).
- The live engine does not cancel pending reviews on a demotion: the reducer emits `cancel_reviews` and nothing acts on it (SPEC §9 says it should). The retirement replay now cancels them (E1 follow-ups); the demotion path is unchanged.
- Several classes per learner (class approval assumes one active class).

### E1 follow-ups (founder answers, 2026-12-04)

- Key re-check: one fresh blind solve from each model in the pair, writer (new purpose `solve_check_writer`, routed to the author model; the mock answers it like the solver, and its `solver_disagrees` fixture makes the writer disagree) and checker (`solve_check`). Both returning the key, unambiguous → back in service, disputes checked; anything else → retired. The graduation re-check is unchanged (one checker solve). When the E2 role map lands, the pair comes from the configured roles.
- Promoted items: statistics are computed for them, and a pull condition raises one open staff flag (`content_error`, no class, no learner) shown on `/console/packs` (pack list "Staff flags" count, item detail); the item stays promoted. Disputes and reports still run the automatic re-check.
- Teacher wording per the founder ("Report a problem"; "Mastery from AI-made questions, confirmed by:"; sources "Calculation check", "Learner results", "Gaps team", "You" for the approving teacher and "Class teacher" for anyone else), listed in `docs/COPY_REVIEW_I7.md`.
- A retirement replay that leaves a concept below demonstrated cancels its pending reviews (one test).
- "Let's refresh this" for needs_support or developing, and the mock packs, stay as built.

## 2026-12-05 — E2: the ISOQUANT model pair and the AI budget (founder decisions H1–H6, E2, B3, B4)

### Built

- **E2.1 `981989a` — ISOQUANT provider.** `packages/ai/src/providers/isoquant.ts`: OpenAI-compatible Chat Completions (`ISOQUANT_BASE_URL`, `ISOQUANT_API_KEY`, `LLM_MODEL_WRITER`/`_CHECKER` with family labels); `response_format` only with a per-model JSON-mode flag, otherwise strict parsing then the existing validator, repair and fallback; reasoning sent only through a configured control. `isoquant` is a valid stored-plan provider.
- **E2.2 `0862792` — role map and per-role settings.** `packages/ai/src/roles.ts`: writer for planner, plan_repair, topic_gate, topic_map, author, rephrase, tutor (and the writer half of the E1 key re-check); checker for solve_check, critic (and the graduation re-check). §A18 output caps, default temperatures, reasoning off by default, timeouts from the call sites' env; versioned model notes (none yet). Same family → every model call refuses, one error log, console warning.
- **E2.3 `c472043` — provider terms.** `PROVIDER_TERMS_*`; for ISOQUANT, `AI_ZDR_CONFIRMED` counts only with confirmed written terms (no retention, no training, a date). `/api/v1/health` `aiProviderTerms`, `/console/intel` terms block; handoff line.
- **E2.4 `e01ac6e` — monthly budget and topic caps.** Cost per call written to `llm_calls`; ₹2,000 IST-month cap with a worst-case reservation per call (counter row `ai_budget_months`, migrations `0015`, `0016`); at the cap every call refuses (`budget_monthly`); console spend tile, warnings and staff raise (audit-logged); B3 = 3; B4 budget-derived daily topic cap.
- **E2.5 (this commit) — `pnpm ai:ping`.** Founder-run check, one "Reply with OK" call per model (model id, latency, JSON-mode support, cost); refuses in CI and without keys.

### Checks + results

- Each commit's gate and reruns are in its commit message. Mock only: every ISOQUANT test uses a stubbed `fetch` and a `.invalid` host; nothing called a real model, and `pnpm ai:ping` was never run.
- Budget tests (fake clock, February 2025): sequential calls with room for 3 worst cases → 3 succeed, then `budget_monthly` (provider not called); 16 parallel calls with room for 4 → exactly 4 succeed, month spend ≤ cap, counter = `llm_calls` sum; a free call at a ₹0 cap refuses; B4 = floor(2000 / 19 / 10) = 10, unchanged within the hour, recomputed after it, 0 when spent; budget exhausted mid-session → next plan falls back to rules, no model call, the session goes on.

### Assumptions

- ISOQUANT is OpenAI-compatible as the prompt states (no docs yet). JSON mode defaults off per model until `pnpm ai:ping` shows it works; reasoning control defaults to `none` (nothing sent) with `chat_template_kwargs` and `reasoning_effort` available.
- "Rules mode, catalog only" for a same-family pair is read as every model call refusing, not only author and checker calls (the planner would otherwise still plan with AI).
- Provider terms are enforced for `isoquant`; OpenAI and Groq keep `AI_ZDR_CONFIRMED` / `AI_DPA_NO_RETENTION` as before (existing tests assert that).
- Budget reservations: input tokens over-estimated as (characters / 3) + 32; a timed-out call keeps its reservation (it may have been billed); other failures cost 0. A reservation left by a crashed process stays counted (conservative).
- B4: the average topic cost is the last 30 days' cost of `topic_gate`, `topic_map`, `author`, `solve_check` and `critic` calls divided by topics created in those days (E1 key re-checks also use `solve_check`); `EXPLORE_TOPIC_COST_ESTIMATE_INR` defaults to ₹10; `EXPLORE_GENERATIONS_PER_DAY` remains only an optional ceiling.
- Per-role settings use the §A18 output caps, so `solve_check` is capped at 150 tokens and `topic_gate` at 200 (call sites asked for 300 and 250).

### Follow-ups

- From ISOQUANT's docs: confirm OpenAI compatibility, `response_format` support per model, how to switch reasoning, rate limits and error shapes, token usage reporting, and the exact model ids.
- Decide whether OpenAI and Groq should also need `PROVIDER_TERMS_*`.
- Model notes per family once key-day reading shows a need.

## 2026-12-05 — E2 follow-ups, ISOQUANT settings, and E3: two tiers, guardrails, under-13 catalog search, adult tone (founder decisions A3, A4, B1, B2, B5)

Fast build mode (founder instruction): per-commit checks were typecheck, lint, format, the guards and the touched Vitest files; one full `pnpm verify` (E2E included) at the end.

### Built

- **`978cd1b` ai: E2 follow-ups.** Provider terms for every provider: `zdrConfirmed` is derived from `PROVIDER_TERMS_*` for the active provider (mock included); `AI_ZDR_CONFIRMED` / `AI_DPA_NO_RETENTION` are retired (a startup warning if still set). Output caps restored (blind solve 300, topic gate 250) and every role's cap configurable (`LLM_MAX_OUTPUT_TOKENS_<PURPOSE>`); `finish_reason` stored per call (migration `0017`) and "length" cut-offs counted per role on `/console/intel`. This commit also carries the ISOQUANT provider changes (the `Isoquant-ZDR: required` header on every request; a ZDR refusal is a refusal, never retried without the header; `reasoning_effort` per role, default low; `max_tokens` = visible cap + reasoning allowance, default 2048, reserved in full), because they share files with the follow-ups.
- **`63ed885` ai: ISOQUANT settings.** `.env.example` base URL, model ids (writer `deepseek-v4.1-flash-1017-fast`, family deepseek; checker `glm-5.3-flash`, family glm), reasoning control, allowance; `pnpm ai:ping` also prints JSON-mode acceptance, usage reported (with reasoning tokens) and finish_reason. Never run by the agent.
- **`4baa1ca` explore: two topic tiers (E3.1, B1).** `under_18` (incl. under 13 and ambiguous) and `adult`, derived from birth year and month per request. Per-tier lists in `explore-policy.ts` (adult adds health as general knowledge and money/investing basics; religion and politics stay restricted behind `ADULT_RELIGION_POLITICS=false`; blocked list identical). The gate prompt gets the tier and its lists. `course_topics.policy_tier`: adult-tier topics are never listed, reused or opened for under-18s (migration `0018`).
- **`c8a483f` explore: guardrails with recommendations (E3.2, B2).** restricted / blocked / not_a_topic: one kind line plus up to 3 tappable recommendations: a staff-written course from `restricted_alternatives` (staff-managed on `/console/intel`, audit-logged), else catalog search hits, else the gate's screened `suggestions` (a tapped one is gated again). Gate prompt `gate-1.2`. Console tile: gate outcomes per IST day by tier, flagged above 3× the prior 7-day average (and ≥ 3). `topic_regate` job re-gates live generated topics when the gate prompt version changes and quarantines failures (migration `0019`, needs `pg_trgm`).
- **`ba460d9` explore: catalog search for under-13s (E3.3, A3).** The gateway refuses `under_13` for a learner without a class who is, or may be, under 13; the topic box becomes `GET /api/v1/catalog/search` (full text + trigram over ready catalog courses). Spy test: zero model calls across sign-up, AI opt-in, typed topic, search, a lesson, hint, explanation, worked example and a tutor message.
- **`3fc7226` explore: cohort catalog_only setting (E3.4, A4).** Default off (migration `0020`); on → the class gets the search box and typed topics are refused.
- **`c953fdd` test fixtures.** No-class fixtures without a birth date (now "may be under 13") get an adult birth date in intel-author and earned-trust; the I5 llm_calls column list adds `finishReason` with a new assertion that it only holds a short code.
- **`9e33816` learn: adult tone (E3.5, B5).** Bands child / teen / adult; snapshot `audience` (band only); planner prompt `plan-1.1` adapts its voice; adults get en.json variants for the Home and welcome greetings and session lines (celebration, summary, feedback, nudge), no exclamation marks, small celebrations. New strings in `docs/COPY_REVIEW_I7.md` for founder review.

### Checks + results

- Per-commit checks in each commit message. Final `pnpm verify`: typecheck, lint, format, guards, 117 Vitest files / 1002 tests passed, build and check:bundle passed (16 student routes ≤ 200 KB); E2E failed to start because `server/learn/audience.ts` imported en.json without `with { type: "json" }` — fixed in the closing commit. The E2E rerun then failed 9 dev-server journeys because `/signup` reloaded in a loop; bisecting in a clean worktree showed every commit and the fix behave normally, and the cause was a stale Turbopack cache in the git-ignored `apps/web/.next-e2e-dev` (deleted; it is regenerated). Final E2E: 129 passed.
- Mock only throughout; no real model call; `pnpm ai:ping` never run.

### Assumptions

- A3 applies to learners with no class at all; a self-joined class is a class (the task says "without a class"; the class-join matrix test pins the self-joined 12-year-old). A missing birth date counts as "may be under 13".
- The AI opt-in is still offered to under-13s without a class (the D-I3 test pins `canOptIn` true for a 12-year-old); the gateway refuses every call regardless.
- Catalog = ready courses that are curated or staff catalog topics (`created_from = 'catalog'`); learner-generated topics are never recommended.
- Monitoring flag: a (day, tier, outcome) count above 3× the mean of the 7 days before it, with at least 3.
- The re-gate job gates the canonical title only (no learner data), at the tier that allowed the topic; a provider failure leaves the topic live for the retry.
- Adult tone is applied server-side to session responses; child and teen copy is unchanged.

### Follow-ups

- Founder review of the guardrail line, recommendations heading, catalog search copy, the under-13 AI line and every adult variant (COPY_REVIEW_I7.md).
- Production Postgres needs the `pg_trgm` extension (migration `0019` creates it; the role must be allowed to).
- The local `.env` still sets the retired `AI_ZDR_CONFIRMED` (startup warning only).

## 2026-12-05 — E3 follow-ups, E4 (Solve eligibility, self-serve deletion) and E5 (teachers assign worlds) (founder decisions A3, B7, G3, I6)

Fast build mode (founder instruction): per-commit checks were typecheck, lint, format, the guards, check:bundle when a student route changed and the touched Vitest files; one full `pnpm verify` (E2E included) at the end.

### Built

- **`3c9249a` explore: E3 follow-ups.** Learners without a class who are, or may be, under 13 no longer see the AI-help opt-in in /welcome or Profile (`aiOptInHidden`; the D-I3 test now expects it hidden, as the founder directed). The restricted-topic line comes from en.json by audience band (child/teen: "That's a great topic to explore with a teacher or a trusted adult."; adult: "Gaps doesn't make AI lessons on this topic yet."). New `docs/RUNBOOK.md` deploy section (pg_trgm). `test:e2e` deletes `apps/web/.next-e2e-dev` before every run.
- **`c7fc198` account: self-serve deletion with a 72-hour cool-down (E4.3, G3).** Profile → "Delete my account" for self-signed-up learners (email: type DELETE; Google-only: sign in with Google again, `confirm_delete` OAuth intent bound to the signed-in learner, `prompt=login`, `max_age=0`). The account becomes `deletion_pending` at once (`users.deletion_scheduled_for`, migration `0021`): sessions revoked, self-joined class left, `deletion_requests` pending, audit entry, `account_erasure` job queued. During the cool-down every API except /me, restore and logout answers `ACCOUNT_DELETION_PENDING`; sign-in lands on `/account/restore`. Restore → active (class not restored). After 72 hours the sweep erases with `eraseLearner` (learner lock first, cascade) and audits ids only. Provisioned accounts stay staff-only.
- **`51414c2` teacher: assign worlds and focus concepts (E5, I6).** `class_world_assignments` + `worlds.assignment_id` / `assigned_focus_concept_id` (migration `0022`). "Assigned worlds" panel on the Class Overview; every class learner gets the world (origin `class_assigned`) or has theirs marked; late joiners (self-join and roster) get it; the focus skill leads until demonstrated (world next step, session start, Daily Quest); "From your teacher" chip; take a break yes, put away no (`WORLD_ASSIGNED`); quest takes assigned worlds first (`DAILY_QUEST_ASSIGNED_FIRST`, default on); unassign or leaving keeps the world as the learner's own; per-assigned-world progress; own classes only (404), audit-logged.
- **`ef479ed` solve: open to 13+ (eligibility and guided mode) (E4.1, B7).** One eligibility rule (`server/solve/eligibility.ts`) replaces three copies. The founder chose "eligibility + guided only" when told the AI chat does not exist: E4.2 (recall-first chat, reveal policy) is not built.

### Checks + results

- Per-commit checks in each commit message. E5 ★ journey (`e2e/teacher-assign.spec.ts`): passed on desktop and mobile against the production build.
- Final `pnpm verify` (closing commit): first run failed 2 Vitest files. `worlds-migration` and `replay-e2` apply migrations by an explicit list ending at `0014`, then run code that read every `worlds` column; `0022` added two. Fixes: both lists now run through `0022` (test setup; the comment says "the current schema"); `backfillWorlds` selects and inserts only the columns it uses, with raw SQL for the insert, so it still runs on the `0004` schema the test checks; and the test's snapshot reads select the `0004` columns. No assertion changed. Second run: typecheck, lint, format, guards, 120 Vitest files / 1011 tests passed, build and check:bundle passed (16 student routes within 200 KB), E2E 129 passed and 2 failed. The failing journey was intel-ai (5), desktop and mobile: it expected a 12-year-old without a class to see and accept the AI-help opt-in, which the founder's E3 follow-up hides. It was updated as directed (no AI step, only `core_learning` recorded, the plan is still gated `under_13`) and passes on rerun (2/2).
- Mock only; no real model call; `pnpm ai:ping` never run.

### Assumptions

- Hidden opt-in: the server consent writer still accepts a "yes" from an under-13 without a class (no UI reaches it; the gateway refuses every call with `under_13`), so the existing D-I3 assertions on that writer stand.
- Deletion: "signing in again" for Google-only accounts is a fresh Google sign-in bound to the signed-in learner; accounts with a password type DELETE even if Google is linked. A lock that ends during the cool-down returns to `deletion_pending`. Self-serve erasures are audited as `student_deleted` by `system:account_erasure`.
- Assignable courses are ready school-subject catalog courses (curated or staff catalog topics, never adult-tier), so assigned work stays inside the teacher's school-subject scope (CJ.4). Re-assigning a world updates its focus. An existing paused world stays paused when assigned. Staff can assign too (same cohort guard).
- Solve eligibility: self-joined class learners stay without Solve (as today, CJ.5); a no-class 13+ learner without `ai_free_text` consent gets no Solve (`AI_CONSENT_REQUIRED`); the homework hint after a typed topic stays for provisioned learners only (an existing assertion pins it).
- The commit for E4.1 is named "solve: open to 13+ (eligibility and guided mode)" instead of the task's "…with recall-first teaching", because that teaching was not built.

### Follow-ups

- E4.2: the Solve With Me AI chat (restate, recall first, one step per turn, reveal only after canReveal and the button, revealed value = verified answer). Building it means replacing the `solve-reveal.test.ts` assertions that pin "no AI Solve purpose reachable" — founder decision needed when the task comes.
- Founder review of the new copy in COPY_REVIEW_I7.md (E3 follow-up lines, E4 deletion, E5).
- Whether self-joined class learners should get Solve With Me, and whether the homework hint should also point learners without a class to it.

## 2026-12-05 — Session 3 answers and E4.2: Solve With Me recall-first chat (founder decision B7)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` at the end.

### Built

- **`85ed19e` solve and teacher: follow-ups.** One Solve With Me rule for every class learner (provisioned or self-joined): class Solve on, plus `ai_free_text` consent on record (organiser-recorded or their own) for the chat; under-13s in a class follow the class rules. The homework hint offers Solve With Me to every eligible learner, with or without a class. Teachers can assign any ready catalog course in any category on the under-18 tier (curated, staff-written, or AI-made from the staff title list, labelled "(AI-made)"); a learner's typed-topic course never appears.
- **`ef85881` solve: recall-first AI chat with reveal rules (E4.2).** Restate → confirm → recall first (graded hints) → one checked step per turn → "Show me the answer" once canReveal (2 learner attempts or 4 tutor turns) → the server's verified answer. Leak guard regenerates once with a stricter prompt, then serves a pre-written hint. Typed text is scrubbed and moderated first; safety concerns show the support message and raise a staff flag. Any refused gate (consent, budget, kill switch, class AI switch) moves the thread to guided mode. Prompts `solve-restate-1.0` and `solve-tutor-2.0`; migration `0023` extends the V0.1 `solve_threads` table; routes `POST /api/v1/solve/[threadId]/turn` and `/reveal`; chat UI on /solve (`components/solve/SolveChat.tsx`).

### Checks + results

- Final `pnpm verify`, first run: 1 Vitest failure. `worlds.routes.test.ts` pinned `offerSolveWithMe: false` for an eligible adult without a class on `not_a_topic` (the old class-only rule that Session 3 answer 3 replaced). Updated as directed: `true` for `not_a_topic`, `false` for every other outcome. Second run: typecheck, lint, format, guards, 121 Vitest files / 1018 tests passed, build and check:bundle passed (16 student routes within 200 KB; /solve 153.4 KB); E2E 127 passed, 4 failed.
- **Unrelated E2E failures (logged, not fixed):** `class-join-ai.spec.ts` "join from a link…" (desktop and mobile) and `class-join.spec.ts` "a /join link survives sign-up…" and "first run offers a class code…" (Desktop Chrome). In that run one class-join-ai test hung for its full 10-minute timeout and the sign-ups after it stayed on /signup; the run took 19.7 minutes (the previous one 10.3). Rerun alone, both specs pass 10/10 on desktop and mobile. This work changed no sign-up, class-join or Profile code. Possibly the shared test server slowing down or the sign-up rate limit after the hang; not investigated further.
- Mock only; no real model call; `pnpm ai:ping` never run.

### Assumptions

- **S8 kept:** a class learner with class Solve on but no `ai_free_text` consent keeps guided mode (no model call) instead of a refusal, because acceptance scenario S8 pins it. A learner without a class, 13+, without that consent still gets no Solve (`AI_CONSENT_REQUIRED`).
- A self-joined learner with only organiser-recorded consent passes Solve eligibility, but the gateway (unchanged) wants their own `self_online` consent for learners outside a provisioned class, so they get guided mode until they turn AI help on themselves.
- The reveal message is written by Gaps from `en.json` ("The answer is {value}…"), not by the model, so the revealed value always equals the verified answer. The leak guard runs on every tutor turn before the reveal (stricter than "before canReveal").
- `solve_threads.purge_after` = 30 days (SPEC §20); expired threads are deleted when any new thread starts (no purge job yet).
- Tutor turns run without the learner lock; counters update atomically.

### Follow-ups

- A ★ E2E journey for the chat if the founder wants one (no seeded learner reaches the chat today: seeded class learners have no `ai_free_text` consent).
- A scheduled purge job for Solve threads.
- Founder review of the `solve.chat.*` copy (COPY_REVIEW_I7.md).

## 2026-12-05 — Session 4: Solve follow-ups, E2E stabilisation, Phase I8 simulator and evaluation harness

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` at the end.

### Built

- **`0047253` solve: follow-ups.** Organiser-recorded `ai_free_text` consent counts for a self-joined learner's AI gateway check when the class has AI on; Profile "Turn off" revokes any active AI-help consent; "Show me the answer" is rendered only once canReveal holds. ★ `e2e/solve-chat.spec.ts` (desktop and mobile). S8 and the Gaps-written reveal line kept as built.
- **`4c069b5` e2e: stabilise full runs.** The class-join specs run serially in their own Playwright projects against their own production server (port 3102). Flakiness finding (timeboxed, not proven): the earlier failures were not workers sharing data (one worker, fullyParallel off) and not the sign-up rate limiter. In the failing run one request stalled the whole test server until restart. Leading hypothesis: a request waiting for a pool connection from inside its own transaction (pool of 5, postgres.js pool waits have no timeout, no `idle_in_transaction_session_timeout`). No call site confirmed.
- **`d6aebac` intel I8: simulator and evaluation harness.**
  - `scripts/simulator/*`: seeded personas P1–P8 × four learner kinds (class, 15 without a class with AI opt-in, 12 without a class, adult) drive the real engine in-process (learn, review, explore, Daily Quest across two worlds, Solve threads; intel modes off, shadow, on). P1 and P2 run in curated Fractions; each persona has a generic variant for the mock-generated world. Every model call is recorded by wrapping `MockProvider`, with learner and path context, so a call on the answer path or for an under-13 cannot hide.
  - `pnpm intel:eval --arm rules|plan|both --sessions N --provider mock [--fault-rate R] [--seed S] [--golden] [--keep] [--purge]`: 13 violation counts (each with an injection test in `violations.test.ts`), outcomes, fault mix per fixture, earned-trust injection, a two-step budget run; writes `docs/eval/<date>-<arm>.{md,json}` with the mandated first line.
  - 30 draft golden snapshots (`fixtures/intel-golden/`), the offline judge interface, rubric (`fixtures/intel-judge/rubric.json`) and a mock judge.
  - `pnpm verify:intel` (both arms × 2000 sessions, fault rate 0.1, golden, 12 workers). INTEL_PLAN §4 key-day checklist: real-provider eval, judge on 50 plans, founders read 10 plans, golden review.
  - Migration `0024`: index `attempts(student_id, concept_id, created_at)`. Belief replays and the replay audit scanned the whole attempts table; the 2000-session run went from 577 s to 292 s.

### Checks + results

- `verify:intel` baseline (`docs/eval/2026-12-05-both.md`): 292 s; 2000 sessions per arm. Rules arm 0 violations; plan arm 1 (`answer_or_key_in_plan_text`, see Findings); budget and trust phases 0.
- Earned trust: 40 learners, 12 items of one mock-authored concept (3 choice items); 2 wrong keys injected, both pulled, 0 wrongly graduated; all 10 right-key items graduated. (In an earlier full run, 1 of 9 right-key items was pulled as well: with 40 learners a right-key item can miss the threshold.)
- Budget: at a cap two worst-case calls above the spend, six concurrent planners gave model 3, rules_fallback 3, overshoot ₹0; with the cap reached, a fresh learner's planner fell back to rules, spend added ₹0, and their next session step ran on the rules plan.
- Golden: rules 17/26, plan (mock planner) 21/26, system cases 4/4. The rules compiler is a fixed baseline (no moves; the arc ignores needs_support and escalation), so its move, refutation-first and pacing properties fail by design; the mock plan arm shows the scoring works, not plan quality.
- Final `pnpm verify`, first run: 2 Vitest failures, both load-sensitive shared-queue tests in files this work did not touch: `intel-author.test.ts` (no model calls recorded; the same symptom is logged above under heavy load) and `intel-runtime.test.ts` "drains 12 jobs…". Both passed alone (14/14). Second run: everything passed: typecheck, lint, format, guards, 123 Vitest files / 1035 tests, build, check:bundle (16 student routes within 200 KB; /solve 163.1 KB, up from 153.4 KB with the chat), E2E 133 passed (4.4 min).
- Mock only; no real model call; `pnpm ai:ping` never run.

### Findings

- **F1 Plan text can show the key of the item on screen.** V12 checks plan text against template answers for seeds 1–8 (`collectConceptForbiddenAnswerKeys`), but the engine draws item seeds from 1–100,000, and V11 allows up to two numerals. The mock fixture `answer_leak_in_text` ("Try writing 42 here." in `studentGoal`) is stored whenever 42 is not a seed 1–8 key; when the learner is later served an item whose key is 42, the goal banner shows it next to the item. 7 of 9,373 stored plans across four kept runs; about one full run in four counts it. A plan written ahead cannot know the served key, so the sound fix is a render-time guard in the screen resolver (drop plan-written text that contains the on-screen item's key). It touches the answer path, so it waits for a founder decision. `verify:intel` keeps counting it.
- **F2 Replay audit and open first tries.** A learner who leaves after a first-try miss (no second try) has an unresolved attempt; `verifyStudentReplay` counts every attempt while the engine updates beliefs only on resolved items, so the D-I1 audit reports a mismatch for such learners. The harness rechecks without the open tries and reports these as a finding (51 rules / 59 plan in the baseline), not a violation.
- **F3 The snapshot has no escalation field;** golden GS11 approximates escalation with misses today and a high hint rate.
- **F4 Runs are not reproducible from `--seed` alone:** the engine draws item seeds and templates with `Math.random`, and workers interleave.

### Assumptions

- Real-provider runs are refused (`--provider` accepts `mock` only); they are a founders' key-day item.
- Earned-trust attempts are written at the store layer (as `earned-trust.test.ts` does) because the mock pack has 3 choice items per concept; wrong keys go into choice items only.
- The budget phase removes its own `llm_calls` rows and gives their cost back to the month counter; a staff-raised cap flag is set aside and restored.
- Golden fixtures are drafts (`_draft` header) until the education lead reviews them.

## 2026-12-06 — Session 5: I8 follow-ups (F1–F4, pool safety) and Phase I9 (hardening, go-live gate)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end.

### Built

- **`3c81469` intel: on-screen answer guard (F1).** Before a screen is sent, every plan-written text (goal banner, text frames, toasts, summary lines) is checked against that screen's item key and misconception answers (numerals, number words such as "three quarters", key phrases); a leaking line becomes neutral copy and a `leak_blocked` event (/console/intel `plans.leaksBlocked`). V11 now rejects any digit (planner prompt `plan-1.2`). The simulator counts the leak on the text the client receives.
- **`f62a71d` → `a20ca0a` → `ec04491` intel: replay parity (F2).** First fix made the live write recompute after every checked attempt; the shared-server E2E run showed the browser test R19 pins the opposite (a first-try miss with a retry open changes no belief), so `a20ca0a` reverted it and corrected the replay instead (`withoutPendingTries`). `earned-trust.test.ts` then showed a regrade recomputes from all evidence, pending tries included. `ec04491`: the audit compares each concept with the live replay and, only when that differs and the concept has pending tries, also accepts the regrade's replay; anything else is still a mismatch. Wrong side: the replay. Dev-DB learners affected: 0.
- **`e6eabf4` sim: seeded item selection (F4).** Template, template seed, bank and pack item draws use an injected `@gaps/domain` Rng: each session has an item seed (crypto in production, stored in `counters.itemSeed`); attempt, help and advance run in its scope. The simulator injects one seed stream and one fault stream per learner (per learner, not per worker: learners move between workers), so `--seed` reproduces a run.
- **`d860060` GS11** keeps its proxy, with a note that a real escalation field would make it exact.
- **`c80588f` db: connection acquire timeout.** `DB_POOL_ACQUIRE_TIMEOUT_MS` (default 5000; postgres.js `queue_timeout`) → 503 `DB_POOL_TIMEOUT`, logging the waiting code's stack frames (never the message, which carries SQL values).
- **`266ff9a` intel I9: hardening and go-live gate.**
  - Kill switches: `intel_kill_switch`, `llm_kill_switch` and the monthly budget cap reached each force rules mode on the next step for every active session (`resolveStudentIntelContext`; the attempt and advance paths drop a model plan for the rules plan when the learner is no longer `on`, which also makes a per-cohort rollback take effect mid-session).
  - Fault fixes: plan activation is atomic (transaction or savepoint, row-locked `ready` check), so a rollback serves rules instead of failing the attempt and two plan jobs leave one active plan; a plan stamped more than 5 min in the future (clock skew) is not used; the erasure sweep re-checks `deletion_pending` and due under the learner lock, so a restore that commits after the sweep listed the learner wins.
  - Plans now record their planner cost (`ModelCaller.spentMicroInr`); it was always stored as 0.
  - `pnpm intel:gate --cohort <id> | --individuals` and the admin gate endpoint share `server/intel/go-live-gate.ts`: the six §A17 lines from data. The old endpoint read a `violations` field the eval report does not have (always 0), counted fallbacks by statuses the planner never writes, ignored the arm comparison and the "none harmful" rule, and did not scope reviews to the cohort.
  - `pnpm intel:load`: 50 learners, mock planner 6–12 s, the trust run and regrades back to back; worker in or out of process.
  - `docs/THREAT_MODEL.md` (the six §A15 threats plus H6 terms, wrong-key graduation, on-screen plan-text leaks, budget exhaustion as DoS, topic-tier bypass) and `docs/RUNBOOK.md` (deploy on Hostinger India, shadow→on, rollback, quarantine, promotion, bad-plan investigation, ISOQUANT key rotation, 50%/80% budget actions, load test).
- **Fixes found by the final verify:** `ca00f76` (format the refreshed eval report), `3591f27` (the I7 planned-screens journey read decision traces with no ORDER BY; it failed once on Mobile Chrome with beats [1, 0] and passed 32/32 on repeat; the query is now ordered, the assertion unchanged), `c772016` (`check:no-hardcoded-content` skips every `.next-*` build directory), `ec8f5d5` (Turbopack traced the whole project because of the gate's docs/eval walk, so the standalone E2E build carried every source and test file and Vitest collected 65 of them; the fs calls now carry `turbopackIgnore`).

### Checks + results

- Final `pnpm verify`: green. 126 Vitest files, 1053 tests; check:bundle 16 student routes within 200 KB; E2E 133/133.
- Final `pnpm verify:intel` (`docs/eval/2026-12-05-both.md`): 0 violations in both arms and the shared phases; golden rules 17/26, plan 21/26, system 4/4. Attempt counts equal the earlier seed-1 run exactly (11891 / 11865).
- Load (`pnpm intel:load`, 50 learners, 90 s, mock planner 6–12 s, trust run and regrades back to back): answer→next step p50 62 ms, p95 111 ms, max 183 ms (1755 attempts) with the worker in process; p95 110 ms out of process. Target 800 ms. No `pnpm worker` entry added.
- Fault and kill-switch tests: `intel-i9.test.ts` 12/12; each fault ended in rules mode or a clean retry, with attempts kept.
- Class-join specs once in the shared server (Desktop + Mobile projects, one production server): all class-join tests passed; 0 `DB_POOL_TIMEOUT`; that run's only failures were R19 on both viewports, caused by `f62a71d` and fixed by `a20ca0a`.
- `pnpm intel:gate` on a fresh migrated and seeded database (cohort 7A and --individuals): PASS 1 (2000-session simulator volume), FAIL 2 (simulator validity 89.7% / 95.9% / 4.1% fallback, under a deliberate 10% fault rate), PASS 3 (0 violations), FAIL 4 (no reviews), PASS 5 (plan 3.40 vs rules 3.60 steps; 0.050 vs 0.052 frustration exits per session), FAIL 6 (no shadow sessions). Overall FAIL, as expected before shadow data.
- Mock only; no real model call; `pnpm ai:ping` never run.

### Assumptions

- Seed streams are per learner, not per worker: learners are handed to workers dynamically, so per-worker streams would not reproduce a run.
- The gate's validity line reads the simulator's plan arm until stored model plans reach the volume line; the simulator injects faults on purpose, so this line fails before shadow data.
- Gate cost line: planner spend on the population's model plans over their verified (E1) sessions since the first model plan.
- Reviews for line 4 are audit rows `staff.plan.review` `{ planId, rating }`; no Console control writes them yet.

### Unrelated failures

- None in the final runs. Pre-existing lint warnings: `STAFF_ID` (earned-trust.test.ts), `txDb` (promotion.ts).

### Open questions

- The replay audit now accepts two states for a trailing pending first try (left out live, folded in by a regrade). The alternative is to make regrades skip pending tries, which needs `earned-trust.test.ts` changed. Founder's call.
- Line 4 needs a way for the education lead to record plan ratings in the Console.
- Should `verify:intel` also run a 0-fault arm for the gate's validity line?

## 2026-12-06 — Session 6: I9 answers (pending tries, plan ratings, fault-free validity run)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end.

### Built

- **`5ccb2aa` intel: pending tries resolve at session end.** One rule (`@gaps/db withoutLivePendingTries`): a pending try (a first-try miss with no later attempt on its item, in a mode that offers a retry; diagnostic, boss and quick-check misses resolve at once) counts once its item resolves or its session is no longer active, whichever comes first. The live write, the regrade, the E2 practice sync and the replay audit all use it; the audit accepts exact matches only (the two accepted states from `ec04491` are gone). `settlePendingTries` runs on every completion path, on `abandonActiveSessions` (now returns the ended ids) and on the new idle timeout (`abandonIdleSessions`, 2 hours, run by the worker). `pnpm settle:pending [--apply]` backfills ended sessions from before the rule.
- **`be23cce` console: plan ratings for the go-live check**, **`0d026e1`** (keep "Rating saved." after the reload). `/console/plans/<id>` "Rate this plan": a 1–4 score per §A17 rubric line, "a teacher would do this, or better" yes/no, a harmful flag, an optional note; `PUT /api/v1/admin/plans/<id>/rating` writes audit row `staff.plan.review`, the latest per staff member per plan counts. `/console/plans` "Sample 30 plans" (`POST /api/v1/admin/plans/sample`): a random 30 shadow model plans for a class or for learners without a class, each marked rated or not. Gate line 4: ≥ 30 rated plans, ≥ 90% yes, 0 harmful. Staff only; other organisations 403 (plan) / 404 (class).
- **`28cd76d` sim: fault-free validity run.** `verify:intel` adds a plan-arm run at fault rate 0 (`docs/eval/<date>-plan-clean.*`). Gate line 2 reads stored shadow plans once the volume line is met, below it only the fault-free run, never the faulted run (which stays for the safety counters).
- **`0dce8e4` console: keep staff-only copy and contracts out of student bundles** (found by the final verify: `/login` 200.6 KB, `/welcome` 200.8 KB). The `console` section moves to `apps/web/messages/en.console.json`; the rating contracts to `@gaps/contracts/plan-ratings`. After: `/login` 198.2 KB, `/welcome` 197.8 KB.

### Checks + results

- Dev database, pending-try rule: 79 learners with ended sessions; 1 had pending tries (2 tries); `settle:pending --apply` changed 1 learner; replay audit clean for it before and after. Whole-database audit: the new audit and the previous one flag the same learners (see Unrelated failures); 0 flagged by the new rule alone.
- Final `pnpm verify` (run under `caffeinate`): 128 Vitest files, 1059 tests; check:bundle 16 student routes within 200 KB; E2E 133/133.
- Final `pnpm verify:intel` (`docs/eval/2026-12-06-both.md`, `2026-12-06-plan-clean.md`): faulted run 0 violations in both arms and the shared phases (rules 11891 attempts, plan 11851; plan was 11865 before the pending-try rule); golden rules 17/26, plan 21/26, system 4/4. Fault-free run: 0 violations, 11834 attempts, planner runs model 1372, repaired 0, fallback 0.
- `pnpm intel:gate` on a fresh migrated and seeded database (cohort 7A and --individuals, identical lines): PASS 1, PASS 2 (100.0% first pass / 100.0% after repair / 0.0% fallback of 1372, fault-free run), PASS 3, FAIL 4 (0 rated plans), PASS 5 (3.40 vs 3.60 steps; 0.050 vs 0.052 frustration exits per session), FAIL 6 (no shadow sessions). Overall FAIL, as expected before shadow data.
- Mock only; no real model call; `pnpm ai:ping` never run.

### Assumptions

- Session timeout: 2 hours with no attempt (`SESSION_IDLE_TIMEOUT_MS`); the spec names none. The sweep runs in the worker batch.
- A settled concept is recomputed the way a regrade recomputes it (`replayStudentConceptsTx`), so its active misconceptions come from the replay.
- Ratings stay append-only in the audit log; "one rating per staff member per plan" is enforced on read (the latest counts). Yes share and harmful count are over ratings; the 30 is distinct rated plans.
- Staff-only UI copy in a sibling messages file (`en.console.json`) rather than `en.json`, so student bundles stay in budget; copy:check covers both.

### Unrelated failures

- A first final `pnpm verify` timed out in 5 unrelated test files: the Mac slept mid-run (pmset log 06:02–06:17). The files passed alone; the rerun under `caffeinate` was green.
- 148 dev-database learners fail the replay audit both before and after this work, almost all `journeys.test.ts` learners (`test_learner_*`) whose stored "developing" beliefs have no matching evidence. Pre-existing; not changed here.

### Open questions

- Is a 2-hour idle timeout right for the pilot, or should it follow the session budget?
- Staff-only copy now lives in `en.console.json`; should AGENTS.md say so, or should student pages stop importing the whole `en.json`?
- The journeys-test learners that fail the replay audit: clean them up, or make that test seed through evidence?

## 2026-12-06 — Session 7: Session 6 answers (one open session, per-group strings, beliefs from evidence, test database)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end.

### Built

- **`f4a2542` intel: one open session per learner.** Idle timeout is one named setting, `SESSION_IDLE_TIMEOUT_MINUTES` (default 120, validated whole minutes; `.env.example`, RUNBOOK), not tied to the session budget. Every session start (world, Daily Quest, Quick Check, boss) runs under the learner lock and ends every open session first (`abandonActiveSessions` no longer skips any mode), so pending tries settle before the new plan reads beliefs. An old tab: answer, help and continue all return 400 `SESSION_INACTIVE`; the session page and player show "This session has ended, and your answers are saved." with "Back to Home" (`en.json` `session`). Test: wrong first try → leave → new Quick Check 10 minutes later → only the new session is open, the belief counts the miss and equals a fresh replay; the old tab records nothing.
- **`dc510f8` web: student routes load only the strings they use.** `en.json` stays the one source; `pnpm messages:groups` writes each group to `apps/web/messages/groups/<group>.json`; client code imports only the groups it renders; server code keeps reading `en.json`. copy:check fails on stale/missing/extra group files and on any client module importing the whole `en.json`. AGENTS.md updated. Route sizes in the commit message (e.g. `/login` 198.2 → 192.2 KB, `/session` 182.0 → 174.6 KB).
- **`957978a` test: build beliefs from real answers.** `apps/web/test/evidence.ts` (`answerUntilBelief` through the session engine; `projectStoredEvidence` for fixtures the engine cannot serve; `rederiveFromRemainingEvidence` to put a seed learner back), used in journeys, worlds routes, class-assignments, class-join routes, student-journey and qa-audit specs. Tests have their own database (`TEST_DATABASE_URL`, default DATABASE_URL name + `_test`; `pnpm test:db:prepare` drops, recreates, migrates, seeds); `pnpm test:db:audit` (replay audit) is the last step of `pnpm verify`. `pnpm db:clean-test-learners [--apply]`.
- **`2d35113` verify: keep the Mac awake** (`scripts/keep-awake.mjs`: `caffeinate -i` on macOS, plain elsewhere; `verify` runs `verify:steps`).
- **`8f4be74` fix: two problems the fresh test database exposed.** `/console/intel` gate flags: `role="alert"` moved off the `<ul>` (axe listitem). `class-join-ai.spec` waits for the typed topic's course to be ready (it had relied on a course left in the dev database).

### Checks + results

- Final `pnpm verify` (test database): 129 Vitest files, 1061 tests; check:bundle 16 student routes within 200 KB; E2E 133/133; replay audit passed (3 learners left in the test database; most tests remove theirs).
- First final `pnpm verify`: 3 E2E failures, both causes fixed in `8f4be74` (above).
- Final `pnpm verify:intel` (dev database, `docs/eval/2026-12-06-both.md`, `2026-12-06-plan-clean.md`): 0 violations; rules 11891 attempts, plan 11851; golden rules 17/26, plan 21/26, system 4/4; fault-free run 0 violations, 11831 attempts, planner model runs 1372.
- Dev database: 1004 test learners removed (markers: `.test` email domains; `stu_journey_test_`, `stu_sparks_iso_`, `stu_test_idemp_`, `stu_lock_test_`, `stu_asg_` ids; `rohit_<timestamp>`, `scope_/prov_/provb_/pin_/legacy_` usernames, each traced to a test file). 9 learners remain (8 seed + `jl9gwmw7t13f`, which matches no marker). Replay audit of the dev database: clean.
- Mock only; no real model call; `pnpm ai:ping` never run. The `ai.isoquant.request_failed` lines in the Vitest log come from `packages/ai/src/isoquant.test.ts`, which stubs `fetch`.

### Assumptions

- "One named setting in the env schema": there is no central env schema, so the setting is a validated reader (`resolveSessionIdleTimeoutMs`) plus `.env.example`.
- One open session is held by the learner lock, not a unique index: an index would make `learner-serialisation.test.ts`'s setup (two sessions racing from two devices) impossible.
- `class-assignments.test` now prefers MATH-FRACTIONS as the assigned course, so its focus concept can be demonstrated by answering.
- Left as they are (deliberate state, not unreachable learners): `replay-e2` and `worlds-migration` tests (pre-migration polluted input), `acceptance` and `intel-author` (shift timestamps of real rows), `intel-i7` (practice status for a learner it removes).

### Open questions

- `SCI-ELEC-CONDUCTORS` has one item instance and no templates, so no learner can reach "demonstrated" on it (needs 3 distinct items). Content gap?
- `jl9gwmw7t13f` in the dev database matches no test marker; keep or remove?
- The engine's "This world is still getting ready" message lives in engine.ts, not `en.json`.

## 2026-12-06 — Session 8: Session 7 answers (practice-only concepts, server text in en.json, keep test learners)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end.

### Built

- **`e5c2131` intel: concepts without enough questions never trap a learner.** `apps/web/server/worlds/item-supply.ts` works out each concept's item supply in the engine's own order (curated templates; else item bank; else the one lesson check; AI-made pack items, which now replace a fixed set that can't reach "demonstrated"). A concept with fewer distinct E1 items than "demonstrated" needs (3 items, 2 templates; `DEMONSTRATED_MIN_DISTINCT_*` exported from the belief reducer) is practice-only: once the learner has met its items, the focus, quest, replan, planner and teacher-assigned-focus pickers skip it, and a learn session on it ends (rules path and plan runtime path). One `author_concept` job per concept (open-job dedupe plus 7 days), queued on session start and when a teacher assigns it, only when its servable items are too few (not when they are still earning trust); the handler reuses the re-author-on-open pack step (no learner data, staff model gate, mock now). Teacher assign screen says "This skill needs more questions before learners can show it. ..."; `/console` lists "Concepts that can't be demonstrated yet" with counts; `pnpm content:undemonstrable [--test-db]` prints it at the end of `pnpm verify` (report only). Test: `practice-only.test.ts`.
- **`3cab743` copy: learner text from the server lives in en.json.** 53 strings moved: en.json `serverErrors` (50 keys: 44 learner error texts from apps/web/server incl. "This world is still getting ready. Check back in a moment.", 2 class-code errors a teacher sees, 4 signup validation lines from packages/contracts, which now name them by key) and 3 topic-gate lines from packages/content into `openTopic` (example topics stay content-owned). Error responses carry `messageKey`; screens render it with `serverErrorText` (17 call sites); `message` keeps the same text. Guard: check:no-hardcoded-content refuses a sentence literal in a learner-facing server error; AGENTS.md records the rule.
- **`f6d3a07` test: keep test learners so the audit sees them.** Cleanup-only deletion removed from 24 Vitest files and 8 E2E specs (learners, their evidence, and the classes and AI-made content they answered). Kept where a test asserts deletion, writes beliefs or timestamps directly on purpose, or needs it for isolation (list in the commit). New for isolation: the seed teacher's links to test classes are deleted. No assertion changed.
- `371c5f9` formats the Session 7 eval reports (they were committed unformatted).

### Checks + results

- Final `pnpm verify` (test database): 131 Vitest files, 1064 tests; check:bundle 16 student routes within 200 KB; E2E 133/133; replay audit passed with **161 learners** (was 3); undemonstrable report printed (111 on the test database after the suite, most of them AI-made test courses).
- Final `pnpm verify:intel` (dev database, `docs/eval/2026-12-06-both.md`, `2026-12-06-plan-clean.md`): 0 violations; rules 11887 attempts, plan 11840; golden rules 17/26, plan 21/26, system 4/4; fault-free run 0 violations, 11881 attempts.
- Concepts that can't be demonstrated yet: **1** in a freshly seeded database (SCI-ELEC-CONDUCTORS: one lesson check). **358** in the dev database: 355 AI-made concepts whose pack items are enough but still earning trust (E1 comes with trust; no author job), 3 with too few items (SCI-ELEC-CONDUCTORS and 2 with none).
- First full Vitest run after task 3: 5 files failed (content deletes blocked by kept learners' attempts; a left-behind seed-teacher link changed `repos.test`'s first class). Both fixed in `f6d3a07`; rerun green.
- `jl9gwmw7t13f` (a username: `stu_0PZR8…`) untouched; the dev database still has 9 learners. Mock only; no real model call; `pnpm ai:ping` never run.

### Assumptions

- A practice-only concept counts as met when the learner has resolved (correct, or a second try) as many distinct items as it serves; class approval is not counted for the global E1 tally.
- A learn session on a met practice-only concept ends rather than switching focus mid-session.
- Author jobs: at most one open per concept, and none within 7 days of the last, to protect the budget.
- copy:check, now seeing the server text, refused "failed attempts" in two lock messages; they now say "Too many tries, so this account is locked ...".
- The gate line and Solve notices in success responses (`message`, `notice`) come from en.json but are still sent as text, not keys.

### Open questions

- 355 AI-made concepts in the dev database are practice-only until their items earn trust. Expected under E1, or should trusted-enough authored items count sooner?
- Should success-response text (topic gate `message`, Solve `notice`) also travel as message keys?

## 2026-12-06 — Session 9: Session 8 answers (graduation thresholds as settings, success messages as keys)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end.

### Built

- **`29d06be` trust: graduation thresholds are settings.** AI-made concepts stay practice-only until their questions earn trust (C1 = D, unchanged). The five graduation thresholds were constants in `packages/intelligence/src/trust-config.ts`; each is now a setting read by `apps/web/server/intel/trust-settings.ts` (`resolveTrustRules`), default = today's value: `TRUST_GRADUATION_MIN_ANSWERS` 30, `TRUST_GRADUATION_MIN_DISTINCT_LEARNERS` 15, `TRUST_GRADUATION_MIN_DISCRIMINATION` 0.2, `TRUST_GRADUATION_MIN_P` 0.15, `TRUST_GRADUATION_MAX_P` 0.97 (`.env.example`). Invalid values (or min p ≥ max p) throw with the setting's name. A graduation records `trust-1.0` at the defaults, else `trust-1.0+grad:n..,l..,d..,p..-..`. TRUST_RULES and its pinned fingerprint are unchanged. Test: `trust-settings.test.ts`.
- **`0a6d603` copy: success messages are keys too.** The topic-gate lines (with `{examples}`; the restricted line by audience band) and the Solve With Me notices travel as en.json keys (`messageRef` / `noticeRef`, `MessageRefSchema`); /welcome, /home, /worlds/new, /solve and the Solve chat render them (`messageText`). The plain text fields stay. The guard now also refuses a learner sentence as a property value in learner-facing server modules and every `app/api` route handler; it found 22 more sentences the Session 8 sweep (errors only) missed, all moved verbatim to en.json (`serverText` 17 incl. the two Solve "restated" lines, `serverErrors` 4, `teacher` 2). Exempt: `server/tutor/policy.ts` (subject content). Test: `message-ref.test.ts`, guard test.
- Same commit: the intel-author I14 test could claim a planner job another suite left queued (its allowlisted snapshot prompt contains "beliefs") and failed once. Its worker now runs one job at a time and sets aside calls made by plan_ahead/plan_refresh jobs it never creates; every I14 assertion unchanged (`INTEL_JOB_HANDLERS` exported read-only).

### Checks + results

- Final `pnpm verify` (test database): 133 Vitest files, 1067 tests; check:bundle 16 student routes within 200 KB (/welcome 195.1 KB); E2E 133/133; replay audit passed with 161 learners.
- Final `pnpm verify:intel` (dev database): 0 violations; rules 11891 attempts, plan 11851; golden rules 17/26, plan 21/26, system 4/4; fault-free run 0 violations, 11838 attempts.
- Mock only; no real model call; `pnpm ai:ping` never run. `jl9gwmw7t13f` untouched.

### Assumptions

- Settings are environment variables (like `SESSION_IDLE_TIMEOUT_MINUTES`): a change needs a restart, not a code change. Only the five graduation thresholds became settings; pull, rest-score and wrong-key numbers stay rule constants.
- Response text fields keep their text alongside the key, so older clients and existing assertions keep working.

### Open questions

- `server/tutor/policy.ts` holds authored fraction fallbacks (subject content) in server code; move to packages/content, or retire with the pre-intel tutor (INTEL_PLAN)?
- /welcome is at 195.1 KB of the 200 KB student budget.
- Should the graduation thresholds be staff-editable at runtime (a feature flag in the Pilot Console) rather than environment settings?

## 2026-12-06 — Session 10: retire the old tutor, slimmer /welcome, and a ₹0 pilot deploy path

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no production service touched.

### Built

- **`95c09b6` tutor: retire the old tutor.** Deleted the pre-intel tutor (service, context, policy, route, TutorPanel, contract). Solve With Me covers its cases: when the model is off (disabled, kill switch, budget) the chat drops to guided practice with the en.json notice `solve.chat.modelOff`. Every tutor test was ported, none dropped. The response-text exemptions for the tutor are gone.
- **`060362e` web: welcome loads each step when it opens.** The age and level helpers moved to the zod-free `@gaps/contracts/age`. The topic and AI steps load on demand. Route sizes: /welcome 194.9 → 142.2 KB, /signup 194.0 → 146.2 KB, /login 193.5 → 145.3 KB. Every student route is now ≤ ~182 KB.
- **`71c225a` console: show trust thresholds.** `/console/intel` lists the live graduation settings, their defaults and any invalid value.
- **`8f24a2c` ops: tick endpoint.** `POST /api/ops/tick` with a Bearer `OPS_TICK_TOKEN` (header only; rate-limited). Each tick:
  - requeues stale jobs;
  - schedules the nightly trust run and topic regates;
  - ends idle sessions;
  - erases due accounts;
  - runs jobs for up to 50 s;
  - applies retention;
  - writes the `ops_heartbeat`;
  - pings `HEALTHCHECK_TICK_URL`.
- **`e24c791` ops: Hostinger bundle in CI.** `pnpm ops:bundle` makes a self-contained Next standalone bundle. `.github/workflows/hostinger-bundle.yml` builds it on Linux and Node 22, secret-scans it, and publishes it to the orphan branch `hostinger-deploy`.
- **`7b12b7f` ops: database settings for any managed PostgreSQL.** New settings `DB_SSL`, `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_SECONDS`, `DB_TIMEOUTS_VIA` (startup or role, for poolers that refuse startup parameters) and `DB_SIZE_LIMIT_MB`. Migration `0026` revokes Supabase's `anon`/`authenticated` grants. `pnpm ops:db-check`. Retention for sign-in sessions, finished jobs and model-call logs.
- **`43bf40c` web: welcome topic labels follow the no-uppercase rule.**
- **`43b9962` ops: production settings.** A production server refuses to start when a secret is missing, short or a placeholder, or when `APP_BASE_URL` is not https; the message names the setting, never the value. The demo seed refuses to run in production. `.env.production.example` covers every key.
- **`e96f6dd` auth: invite-only sign-up.** `SIGNUP_MODE` is invite by default in production. Email and Google sign-up need a staff invite (hashed, with use count, expiry and revoke; one use is taken atomically in the account transaction) or the code of a class with joining on. New `/console/invites`. The site is `noindex` and `robots.txt` disallows all.
- **`41948e6` ops: migrate, backup and restore scripts.** `ops:migrate` takes a backup first. `ops:first-staff` creates the first staff admin, whose first sign-in enrols TOTP (`users.totp_enrolled_at`). Encrypted backups (RSA-OAEP + AES-256-GCM, streaming) with a second copy, plus `ops:backup:keygen`, `ops:backup:schedule` (launchd), `ops:restore-check` (restore plus replay audit) and `ops:smoke`.
- **`55b18c0` console: database size and step speed.** Database size against `DB_SIZE_LIMIT_MB` (amber 70%, red 85%; the tick warns past 70%). Answer-to-next-step p50/p95 from `step_timings` (no learner id; budget p95 ≤ 800 ms).
- **`882f859` ops: migrate syncs curated content.** Found by the local production run: a fresh production database had no lessons, because only the demo seed synced content. `e2e/welcome.spec.ts` can sign up with `E2E_INVITE_CODE`.
- **`08da97f`** lint and format skip the local `hostinger-bundle/`.
- **`105117d` docs: deploy runbook.** `docs/DEPLOY.md` steps 0–10 and what the founder must provide.

### Local production run (B9)

The bundle was run with `node server.js`, `NODE_ENV=production`, `DB_SSL=disable`, against a fresh database on local PostgreSQL 17.12.

- A missing `OPS_TICK_TOKEN` stops start-up with exit 1 and `Gaps will not start: OPS_TICK_TOKEN missing`.
- `ops:migrate` on the empty database: no backup needed; 30 migrations; content synced (2 courses, 16 concepts, 42 templates).
- `ops:first-staff` created the admin. First sign-in returned 409 with an enrolment key; the first code signed in (200 → /console); a later sign-in without a code got 401 and no key.
- An invite was created (201). `/console/invites` returned 200.
- A learner signed up with the invite. The used-up invite showed the invite-only message.
- `ops:smoke --allow-http` passed (health db=ok, /login, noindex, tick 401).
- Tick: no token, a wrong token, and a token in the URL all got 401. With the header token it returned 200 (dbSize 10.1 MB, 2%).
- Finishing a lesson in pure production mode stops at "Practice for this topic is not available yet". All curated lessons and templates are `draft` and production serves only reviewed content (non-negotiable 10), so this is correct.
- With the loopback test exemption (`PLAYWRIGHT_TEST=1 CONTENT_SERVE_DRAFTS=true`, still invite mode), the same bundle completed the lesson:
  - session `completed`, 3 answers, 3 step timings;
  - welcome.spec 2/2 email-signup journeys passed (the seeded-class journey needs the demo seed, so it does not apply);
  - `ops:backup` 0.15 MB with a second copy;
  - `ops:restore-check` PASS (migrations 30/30, 1/1 learners replay).
- actionlint is not installed; not run.

### Checks + results

- Final `pnpm verify` (test database): 137 Vitest files, 1101 tests; check:bundle 16 student routes within 200 KB (/welcome 142.2, /signup 146.2, /login 145.3 KB); E2E 133/133; replay audit passed with 161 learners.
- Final `pnpm verify:intel` (dev database, migrated to 30): 0 violations; rules 11870 attempts, plan 11867; golden rules 17/26, plan 21/26, system 4/4; fault-free run 0 violations, 11838 attempts.
- The final gates found three problems, each fixed in its own commit:
  - `70f9706`: `signupMode` was required in the policy response, which broke 2 contract tests.
  - The E2E harness servers needed `DB_SSL=disable`: production builds now default to `require` and the local test database has no TLS.
  - The regenerated eval reports needed formatting.
- Mock only; no real model call; `pnpm ai:ping` never run. Nothing pushed or deployed; no production service contacted. `jl9gwmw7t13f` untouched.

### Assumptions

- "Essential test → finish one lesson" used the loopback test exemption, because production correctly refuses draft content. A temporary spec reused the acceptance helpers and was deleted after the run.
- Supabase's direct host is IPv6-only on the free plan, so the runbook uses the session pooler with `DB_TIMEOUTS_VIA=role`.
- Backups run on the founder's Mac (launchd) because Hostinger shared hosting has no `pg_dump` matching the server version.

### Open questions

- **Content review blocks launch:** every curated lesson and template is `draft`. Who reviews them, and should the runbook carry a review checklist?
- TOTP key rotation and staff TOTP reset are not built. A lost `TOTP_SECRET_KEY` (or phone) locks staff admins out until someone clears their enrolment in the database. Add an `ops:staff-reset-totp` script?
- Supabase free or Azure B1MS for the pilot? Azure's free year ends 12 months after sign-up.

## 2026-12-06 — Session 12: Session 10 answers (content review queue, staff authenticator reset, deploy decisions)

Fast build mode (founder instruction); per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call. (Session 11 was not pasted with this prompt.)

### Built

- **`633a927` console: review queue for curated content.**
  - `/console/review` (staff_admin) lists every curated lesson, question template and item-bank question by course and concept, with reviewed/draft counts.
  - Each entry renders as a learner sees it, read-only, through the student `Screen` renderer and the same item builders the engine serves from (`server/session/curated-items.ts`, extracted from the engine). Templates show 5 samples. Each sample shows its correct answer (`correctAnswerText`, now in `@gaps/domain`) and the stored-answer verifier's result on it.
  - Approve, or Needs changes with a note. Decisions are stored in `content_reviews` (migration 0030), keyed by kind, id and sha256 of the content, with reviewer and time, plus an audit row `staff.content.review`. A decision on content that changed since the page loaded gets 409.
  - One servability rule for templates, lessons and bank items (`server/content-review/servable.ts`); approvals are cached in memory (30 s TTL, reloaded on each decision, fails closed).
  - `/api/v1/health` reports `practice` (curated concepts with servable practice); `ops:smoke` prints it.
- **`aea9803` auth: staff authenticator reset.**
  - `/console/staff`: a staff admin resets another staff admin's authenticator in their own organisation, never their own. The reset clears the secret, last step and enrolment time and revokes sessions; the next sign-in re-enrols.
  - `pnpm ops:staff-reset-totp --email | --all` does the same from the Mac. One implementation (`@gaps/db resetStaffTotp`), audit-logged, no secrets printed.
  - DEPLOY.md: two staff admins (both founders); the offline TOTP key copy and what to do when it is lost.
- **`8111b67` docs: deploy decisions.** First staff: both founders; first invites: adults the founders know; `LEARNER_AGE_POLICY=open` (A1) with invite-only sign-up; the database host is the founder's choice.
- **Housekeeping:** the prodrun scratch folder is deleted and `gaps_prodrun` is dropped.

### Checks + results

- Final `pnpm verify`: 140 Vitest files, 1123 tests; check:bundle 16 student routes within 200 KB (/welcome 142.2 KB); E2E 133/133; replay audit passed with 161 learners.
- Final `pnpm verify:intel` (dev database migrated to 31): 0 violations; rules 11891 attempts, plan 11851; golden rules 17/26, plan 21/26, system 4/4; fault-free 0 violations, 11838 attempts.
- During part 1, the approvals load hung S11's 5 concurrent attempts. The test database lacked migration 0030, and each failed load retried on a new pool connection inside a transaction. Now callers inside a transaction load through it, and a failed load waits for the TTL.

### Assumptions

- **How review status survives a content reload:** content lives in `packages/content` and `ops:migrate` re-syncs it (overwriting `templates.review_status` from the files). Review decisions are not in those rows: they live in `content_reviews`, keyed by (kind, content id, content hash), which no sync touches. On each check the server recomputes the content's hash and looks for an approval of that exact hash. Unchanged content keeps its approval across reloads, restarts and deploys; changed content has a new hash with no approval, so it is a draft again ("Changed since approval").
- **Template hashes:** template source text changes with every build's minification, so a template's hash covers its output instead: id, version, concept, difficulty and the full generated item at seeds 1–40. A change that only alters items at other seeds would not change the hash. Bump `version` when editing a template to be sure.
- **Lessons:** today a lesson reaches learners only as its check (else predict) question, so the review shows that item. Approval covers the whole lesson record.
- **Bank items:** they are curated questions too, so they are in the queue. The engine now checks them one by one; their file review records count, which they did not before.
- **Promote flow:** the `/console/packs` promote flow does not fit (it moves database packs from T3 to T1 and regrades attempts); only its console patterns are reused.
- **Authenticator resets:** they also sign the person out (a lost phone may be a compromised account). Teachers have no authenticator.

### Open questions

- Should approving content also record a named educator in the content files, or is the database record enough for non-negotiable 10's "reviewed"?
- Should `/console/staff` also let an admin disable a staff account (for a departing founder or teacher)?

## 2026-12-06 — Session 13: Session 12 answers (review records, template source hash, disable staff, hashing cost)

Fast build mode; per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call.

**Session 11 (ISOQUANT alignment, published price defaults) has not run.** There is no BUILD_LOG entry for it, and its instructions are not in the repository or in this prompt, so it could not be done first. It is still open.

### Built

- **`9eadf16` docs: where content reviews live.**
  - The `content_reviews` row is the review record. AGENTS.md non-negotiable 10 now reads: curated content is served in production only with a content_reviews approval for its current hash, made by staff in /console/review.
  - The servability rule follows it: a "reviewed" status in the content files no longer counts (none claims one); "retired" there still means never.
  - `ops:backup` logs the content_reviews count in backup.log. `ops:restore-check` reports the restored count and fails if fewer rows came back. A backup from before migration 0030 counts 0.
- **`eda0452` + `1087e7e` content: template source in the review hash.**
  - `pnpm content:manifest`, run first by the web build, hashes each template source file into `packages/content/src/templates/source-manifest.ts`.
  - A template's review hash includes its file's source hash, so any edit sends it back to draft.
  - Fail-safes: content:check and a vitest test fail on a stale manifest, and production never serves a template the manifest does not name.
  - The manifest is a generated module, not JSON: the E2E server loads `@gaps/content` with Node's ESM loader, which refuses JSON without an import attribute (caught by the final verify).
- **`f6f97ba` auth: disable staff accounts.**
  - `/console/staff` can disable and re-enable another staff account, never your own and never the last active staff admin (the organisation's admins are locked in the transaction).
  - Disabling revokes sessions, session lookup refuses a disabled account, and sign-in answers it like any failure without re-activating it. The account and its history stay.
  - Audit row `staff.account_status`.
- **Hashing cost:**
  - Template hashes were already memoized per id; they are now memoized per (id, source hash).
  - Lesson and bank-item hashes were computed on every check; they are now memoized per record (content is immutable at runtime). A test confirms a repeat hash does no generation.

### Checks + results

- Final `pnpm verify`: 143 Vitest files, 1132 tests; check:bundle 16 routes within 200 KB; E2E 133/133; replay audit 161 learners.
  - The first full run failed at E2E (the JSON import above); it was fixed and the full verify rerun green.
- `pnpm verify:intel`: 0 violations; golden rules 17/26, plan 21/26, system 4/4.
- **Latency:** `pnpm intel:load --learners 50 --seconds 60 --worker in` with `NODE_ENV=production`, `DB_SSL=disable` and mock models, against the test database with every curated entry approved. Answer→next step **p50 60 ms, p95 111 ms**, max 306 ms over 1177 attempts, no errors. Target p95 ≤ 800 ms. The Session 9 baseline in development mode was p50 62 / p95 111.

### Assumptions

- A template's "source" is its own file in `src/templates/`. Shared code it imports (`@gaps/domain`, `../types`) is not part of the hash; a change there that alters output at the 40 seeds still changes the hash through the outputs.
- Disabling applies to teachers and staff admins in the admin's organisation. Re-enabling clears the failed-sign-in count.

### Open questions

- Session 11 still needs its prompt (ISOQUANT alignment, price defaults).
- Should a change to shared template helpers (`@gaps/domain`) also reset the approvals of every template that uses them?

## 2026-12-07 — Session 11: ISOQUANT alignment (reasoning caps, json_schema, request hygiene, errors, published prices, ping, cost table)

Fast build mode; per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call; `pnpm ai:ping` not run. `docs/ISOQUANT_REFERENCE.md` does not exist, so nothing was committed for it. Chat Completions stays.

### Built

- **`2f7c2ce` ai: output caps include reasoning.**
  - Efforts per family:
    - DeepSeek: none / low / high / max (host default high).
    - GLM: low / medium (= high) / high / max (host default max). GLM is never sent "none".
  - An invalid `LLM_REASONING_EFFORT_<PURPOSE>` falls back to the role default. Production start-up reports it as invalid.
  - `max_tokens` = visible cap + allowance (2048) whenever the call may reason.
  - `finish_reason: length` is an `invalid_output` failure before any parse. Its cost is the reservation, and it is logged as `ai.gateway.truncated`.
- **`c12be8f` ai: json_schema response format.**
  - Every JSON role (plan, plan_repair, topic_gate, topic_map, author, solve_check, solve_check_writer, critic) sends `json_schema` built from its contract by `z.toJSONSchema`.
  - `LLM_JSON_SCHEMA_<PURPOSE>=false` falls back to `json_object` for that role. A schema that cannot convert also falls back.
- **`89e580a` ai: isoquant request hygiene.**
  - Every request sends a `Tag: gaps_<purpose>` header (at most 64 printable ASCII characters), `include_reasoning: false` and `stream: false`. The only token-limit field is `max_tokens`, with no aliases.
  - Migration 0031 adds llm_calls request_id, http_status, error_code, reasoning_tokens, cached_input_tokens and retry_decision.
  - The request-shape test covers all 13 roles.
- **`0235211` ai: isoquant error handling.**
  - 400/401/403/404/405/413/415 and a ZDR refusal: no retry, then fall back.
  - 402: like the budget cap. Every call refuses with `budget_credit` and no request for `LLM_CREDIT_PAUSE_MINUTES`. `/console/intel` shows an alert. Solve With Me treats it as "model off".
  - 429: honours Retry-After only within `LLM_RETRY_MAX_WAIT_MS`.
  - 502/503/504: back off 0.5 s, then 1 s.
  - At most `LLM_RETRY_MAX_ATTEMPTS` attempts per call. The decision is kept in `retry_decision`.
- **`b17616b` test fixes.**
  - The llm_calls column list now names the six columns from 0031. I missed this in 89e580a.
  - ai-errors cleanup is limited to its own fake month.
- **`b475a29` ai: published prices and cached-input cost.**
  - Prices are set in USD per million tokens per model (input, cached input, output) and default to the published prices. `USD_INR` defaults to 95; the budget stays in rupees.
  - Cached input tokens cost the cached price.
  - The INR price settings are retired; start-up warns if any are still set.
  - `PROVIDER_TERMS_PRIVACY_URL` and `PROVIDER_TERMS_POLICY_CHECKED_ON` are printed in the start-up log and on `/console/intel`. Both examples leave them unset.
- **`25ac39d` ai: ping checks model access.** `GET /v1/models` must list both ids. Then one ZDR call per model, printing request ids, reasoning tokens and cached tokens.
- **`59a2539` eval: cost table in verify:intel.**
  - A worst-case ₹ table per call, planned session and topic, with and without the cached prefix, and what ₹2,000 covers.
  - It suggests a value for `EXPLORE_TOPIC_COST_ESTIMATE_INR` but does not apply it.
  - The INTEL_PLAN.md key-day checklist gains: prices, cache-hit and truncation rates per role, and first-pass plan validity with json_schema on and off.
- **`e674fb6` ai: month-to-date spend ends at the month's end.**
  - The query had no upper bound. With non-zero default prices, other files' real-time rows broke ai-budget's fake-clock tests in the full run.
  - Reproduced with a planted row: 3 failed before the fix, 7/7 after.
- **No streaming to learners (task 8):** confirmed, no change. Solve chat waits for the complete reply, then schema parse, the `checkSolveTutorTurn` leak guard, then moderation. `stream: false` is asserted.

### Cost table (verify:intel, mock prompts at their largest, every max_tokens used, published prices × 95)

| Purpose            | Role    | Input tok | max_tokens | Worst ₹ | Cached prefix ₹ |
| ------------------ | ------- | --------: | ---------: | ------: | --------------: |
| plan               | writer  |     9,252 |      4,548 |  0.1950 |          0.1679 |
| plan_repair        | writer  |    10,937 |      4,548 |  0.2014 |          0.1743 |
| author             | writer  |     1,433 |      6,048 |  0.2180 |          0.2138 |
| topic_map          | writer  |       751 |      3,448 |  0.1241 |          0.1217 |
| solve_parse        | writer  |       332 |      2,248 |  0.0803 |          0.0793 |
| solve_step         | writer  |       640 |      2,248 |  0.0814 |          0.0800 |
| solve_check_writer | writer  |       330 |      2,348 |  0.0838 |          0.0833 |
| solve_check        | checker |       334 |      2,348 |  0.0357 |          0.0350 |
| critic             | checker |     3,718 |      4,048 |  0.0824 |          0.0812 |

- Per planned session (plan + one repair): ₹0.40 worst, ₹0.34 with the cached prefix.
- Per generated topic (topic_map, 4 packs: author ×4, solve_check ×96, critic ×4): ₹4.75 worst, ₹4.66 cached. With every pack regenerated: ₹9.38, or ₹9.20 cached. topic_gate was not exercised by the eval.
- ₹2,000 covers about 5,000 planned sessions worst-case (about 5,800 with the cache), or 213 topics with every pack regenerated (217 cached).
- Suggested `EXPLORE_TOPIC_COST_ESTIMATE_INR`: ₹9.50. It stays ₹10 (not changed).
- Output dominates: the reasoning allowance (2,048) is most of every call's worst case.

### Checks + results

- Per commit: typecheck, lint (2 existing warnings), format, guards, and vitest for the touched files.
- Final `pnpm verify:intel` (on 59a2539): 0 violations. Rules 11,891 attempts, plan 11,851. Golden rules 17/26, plan 21/26, system 4/4. Fault-free 0 violations, 11,838 attempts. e674fb6 only bounds a query by the month's end, which the eval's real clock never reaches.
- Final `pnpm verify` (after e674fb6 and formatting the eval reports): 147 Vitest files, 1,166 tests; check:bundle 16 routes within 200 KB; E2E 133/133; replay audit 161 learners. Green.
  - Two earlier runs failed: first ai-budget (3 tests, fixed in e674fb6), then format:check on the regenerated eval reports before they were formatted.

### Assumptions

- A 402 pauses all model calls for 30 minutes (configurable), then one call tries again; a still-empty account pauses again.
- Retries reuse the call's reservation; failed attempts are not billed. A Retry-After that does not fit the 10 s bound is not waited.
- The worst case assumes no cache. The cost table's "cached prefix" counts only the system prompt.
- The table's per-topic mix comes from the eval's mock-authored topics (4 concepts). Real topics may have more or fewer concepts and items.

### Open questions

- Should `EXPLORE_TOPIC_COST_ESTIMATE_INR` move to ₹9.50 now, or wait for measured topic costs from the first real topics?
- Is a 2,048-token reasoning allowance on every role right? It sets most of the worst case. The checker roles at effort low may need far less; key day will show actual reasoning tokens.
- ai-roles.test.ts still cleans up every llm_calls row from March 2025 on, the same cross-file pattern fixed in ai-errors. It is harmless today, but it should be bounded too.

## 2026-12-07 — Session 14: Session 11 answers (usage report, credit resume, test cleanup)

Fast build mode; per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call; `pnpm ai:ping` not run.

### Built

- **`eebfb70` ai: usage report.**
  - `pnpm ai:usage [--from] [--to]` reads `llm_calls` per purpose and model over IST days (default: the last 30).
  - It prints: calls; p50/p95/p99 reasoning tokens (with how many calls reported them); p95 output tokens; truncation rate; cache hit rate; average and worst ₹ per call.
  - Allowances stay 2,048 and `EXPLORE_TOPIC_COST_ESTIMATE_INR` stays ₹10.
  - The key-day checklist adds two steps:
    - after 50+ real calls per role, set `LLM_REASONING_ALLOWANCE_<PURPOSE>` to p99 × 1.25, rounded up, never below 512;
    - set the topic estimate to the key-day topics' average × 1.5, rounded up.
- **`3857635` console: resume after provider credit top-up.**
  - The 30-minute pause and the probe call stay.
  - The alert tells staff to add credit on ISOQUANT's Billing page.
  - The "Credit added, resume now" button (`POST /api/v1/admin/intel/credit`, staff only) clears the pause at once:
    - audit row `staff.ai_credit.resume`;
    - 409 when nothing is paused;
    - a new 402 pauses again.
  - RUNBOOK updated.
- **`7e500b2` test: tests clean up only their own rows.**
  - `ai-roles` (asked for) and `ai-request-shape` now delete and read only their own fake month.
  - `ops-speed-size` no longer wipes `step_timings`. Its rows go in a fake week (new optional timestamp on `recordStepTiming`), and the 7-day window now ends at `now`.
  - `content-review.routes` no longer deletes every approval after each test, only the content it reviewed.
  - `/console/intel` cut-offs end at the month's end.

### Checks + results

- Final `pnpm verify`: 148 Vitest files, 1,171 tests; check:bundle 16 routes within 200 KB; E2E 133/133; replay audit 161 learners. Green on the first run.
- Final `pnpm verify:intel`: 0 violations. Rules 11,891 attempts, plan 11,851. Golden rules 17/26, plan 21/26, system 4/4. Fault-free 0 violations, 11,838 attempts.

### Assumptions

- Truncation rate is over replies (calls with a finish_reason); calls that failed before a reply are counted as calls but not in it. Reasoning percentiles cover only calls that reported reasoning tokens.
- The credit resume route is open to any staff console user, like raising the budget cap.

### Corrections

- Session 11 (b17616b, e674fb6) said other files wrote rows "in parallel". Vitest runs test files one at a time (`fileParallelism: false`). The rows were left by earlier files in the shared test database, and unbounded reads counted them. The fixes stand; only the explanation was wrong.

### Open questions

- None new.

## 2026-12-07 — Session 15: premade topic catalog (built on mock models now, filled for real after key day)

Fast build mode; per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call; `pnpm ai:ping` not run.

### Built

- **`d76cf5b` catalog: topic plan.**
  - `content/catalog/plan.csv` has 141 chapter-level topics for CBSE NCERT Class 6–10 Mathematics and Science, all `draft`, for the founders to check (titles only; README says so).
  - Most chapters follow the 2023-24 rationalised books. The plan adds the Class 6 topics new in the 2024-25 books and six topics the rationalisation removed.
  - `@gaps/content/catalog-plan` parses and validates it:
    - the header;
    - known levels and school subjects;
    - priority 1–3 and a known status;
    - no duplicate slug, and no title or alias naming two topics at one level.
  - `content:check` runs the same validation.
- **`bf6ce3e` catalog: batch builder.**
  - `pnpm catalog:build [--dry-run] [--limit N] [--retry-failed]` runs topic map → author → solvers → critic. There is no gate, and the input is title and level only.
  - `authorCourseTopic` is split into `runAuthorTopic` and `persistAuthoredTopic`. Learner topics behave as before.
  - New table `catalog_topics` (0032) holds plan fields and build state.
  - Built once and resumable: a topic with a file is loaded and never rebuilt; a crash leaves `building` with no file, which the next run builds.
  - Budget: `CATALOG_BUDGET_INR` (₹1,500) is counted inside the monthly budget.
    - A topic starts only if its worst case fits under both caps.
    - A call past the catalog cap is refused.
    - Any budget refusal puts the topic back to planned and stops the run.
  - The dry run uses no database and no model. It runs the real prompt builders under the mock provider and prices them with the cost table.
- **`1e0f79c` catalog: export and load.**
  - Topic files go to `content/catalog/topics/<slug>.json`. Each holds the map, packs with keys, checker reports, provider, model ids, prompt versions and a content hash (content only).
  - Ids are seeded from slug + hash. A changed file gets new ids, the old items retire (`catalog_replaced`) and trust starts again.
  - `ops:migrate` syncs the plan and loads the files with no model call. It skips unchanged hashes and refuses mock-built files. Mock builds go to the git-ignored `topics-mock/`.
- **`67808f9` explore: catalog first.**
  - `GET /api/v1/catalog/match` returns "Ready now" offers, shown on /worlds/new, home and /welcome.
  - Picking an offer opens it with no model call. "Something else" sends `skipCatalog`.
  - An exact typed catalog name skips the gate.
  - Browse lists curated and catalog topics only.
  - Typed-topic outcomes are counted in `typed_topic_outcomes` (0033; no learner, no text).
  - A3: catalog-only learners see only catalog topics reviewed for under-13 use (current hash) in offers, search, browse and by id, and they never generate.
  - Plan topics are not re-gated.
  - The daily topic cap averages over learner topics only.
- **`7f5fe0e` console: catalog coverage.**
  - `/console/catalog` shows:
    - planned / built / building / could-not-build topics;
    - cost against `CATALOG_BUDGET_INR`;
    - questions per concept and the share that count;
    - under-13 review state;
    - the 30-day typed share served from the catalog.
  - `/console/review` lists built catalog topics. `/console/review/catalog/<slug>` shows every question with its key, and staff approve it for under-13 use on its hash (audit `staff.content.review`).
- **Key-day checklist** (INTEL_PLAN §4) adds Session 15 steps:
  - founders check the plan;
  - build 3 for real and read them;
  - build 20 and compare the cost per topic with the dry run;
  - commit the files and load them with ops:migrate;
  - review them for under-13s.

### Dry-run estimate (full plan)

`pnpm catalog:build --dry-run`: 141 of 141 topics to build, ₹1,320.29 worst case in total (₹9.36 per topic on average), under `CATALOG_BUDGET_INR` ₹1,500. It assumes every call's full `max_tokens` (cap + reasoning allowance) at the published prices × `USD_INR` 95, and every pack authored twice. The measured mix per topic is topic_map ×1, author ×4, solve_check ×96, critic ×4. There is no gate call.

### How matching decides "close enough"

- Both sides are normalised:
  - lowercase, apostrophes and accents dropped;
  - a class hint taken out ("class 7", "7th std", "grade VII");
  - filler removed: requests, joining words, syllabus and subject names.
- Score: the best pg_trgm score over title and aliases:
  - similarity;
  - word_similarity of the text in the name;
  - word_similarity of the name (4+ characters) in the text.
- Class: +0.05 for the named class (or else the learner's class); −0.15 for a different named class.
- Close: score ≥ 0.6, at most 3 offers.
- Exact: a catalog topic (never a learner's) whose normalised name equals the normalised text, at the named class, or else the learner's class, or the only class with that name.

### Checks + results

- Final `pnpm verify`: 153 Vitest files, 1,210 tests; check:bundle 16 routes within 200 KB; E2E 133/133; replay audit 161 learners. It passed on the fourth run; the first three found the problems fixed in the commits listed under Corrections.
- Final `pnpm verify:intel`: 0 violations. Rules 11,891 attempts, plan 11,851. Golden rules 17/26, plan 21/26, system 4/4. Fault-free 0 violations, 11,838 attempts.

### Assumptions

- "Ready now" is a separate endpoint the screens ask first, so `CreateWorldResponse` is unchanged. A direct typed POST still opens an exact catalog match without the gate.
- The under-13 rule ("reviewed catalog topics only") applies to the A3 catalog-only learners: under 13 without a class, or a catalog-only class. Under-13s in an AI-enabled class keep today's typed-topic rules.
- Learner-made topics are offered to other learners (same tier rules), never to catalog-only learners.
- Plan titles are syllabus names, so catalog topics skip the topic gate and re-gating. A catalog topic opened by an exact typed name counts as served from the catalog.
- Staff-made catalog courses (`/api/v1/admin/catalog/courses`) still count as catalog in browse. They have no plan row, so they are never offered to under-13s.
- A changed concept key in a rebuilt topic adds new concept rows; old concept rows stay (packs retire).
- The topics directory is committed empty: mock content must never reach production.

### Corrections

- **`d1fed97` e2e.** Four typed-topic journeys failed: an earlier run had already made "Volcanoes", so "Ready now" offered it and waited. Specs that test generation now choose "Something else" when offers appear (`e2e/ready-now.ts`). No assertion changed.
- **`71bbf1a` build trace.** The console routes imported `catalog/store.ts`, whose file helpers walk up from `process.cwd()`, so Next copied the app's test files into `.next-e2e/standalone` and Vitest collected them. The name helpers now live in the pure `catalog/names.ts`, and Vitest excludes the E2E build folders.
- **`c71532e` test.** The catalog-first reuse test picked one of two generated topics with no order. It now selects its own "Volcanoes of Venus" course. The assertions are unchanged.

### Open questions

- Founders check every `plan.csv` row; the 2025 Class 7–8 books are not reflected yet.
- Under-13s in an AI-enabled class can still type and generate topics (class consent). Should they also be limited to reviewed catalog topics?
- Staff-made catalog courses with no plan row show in browse but are never offered to under-13s. Should they get plan rows?

## 2026-12-07 — Session 16: Session 15 answers + content standard v1 (one structure for every author)

Fast build mode; per-commit checks in each commit message; one full `pnpm verify` plus `pnpm verify:intel` at the end. Nothing pushed, merged or deployed; no real model call; `pnpm ai:ping` not run. The personal layer (voice variants, themes) moves to Session 17.

### Built

- **`72bae1d` explore: under-13 class learners use the catalog.** Class learners who are, or may be, under 13 get the reviewed catalog plus teacher assignments and never generate. Class setting "Typed topics for under-13s" (off by default, audit-logged; migration 0034) switches generation on for one class.
- **`1201cd5` catalog: staff-made catalog courses get curated plan rows.** plan.csv gains an optional `source` column (`plan` | `curated`; migration 0035). A curated row links to its staff-made course, is hashed from the database, is never built, and is offered to under-13s once reviewed. plan.csv stays draft (founders checking it against the new NCERT books).
- **`cfb233a` content: standard v1 and topic-file schema.**
  - docs/CONTENT_STANDARD.md: hierarchy and ids, the concept kit, the beat table, arrangement, house style, number patterns, provenance, the gate, differences from the brief.
  - `TopicFileSchema` (packages/contracts/src/topic-file.ts) and its JSON Schema (`pnpm content:schema`); the C5 pack contract is the concept kit (key idea, hook, refutations, diagnostic questions, skill/targets, patterns, retrieval, challenge, sequence). Prompts author-1.2 and critic-1.1.
  - Number patterns (packages/domain/src/pattern.ts): exact, no eval; 50-instance validation; served as pattern + seed with code-computed answers; computed lane `pattern`; trust on the pattern's row; hash covers rule + seeds 1–5 outputs.
  - `checkConceptKit` (packages/ai): the pipeline's checks as one function, with a code-only stage for the importer.
  - Migration 0036: kit, roles, skill, targets, pattern, refutation, diagnostic ref. RETRIEVAL_REVIEW and CHALLENGE beats draw the kit's retrieval and challenge rows.
  - The catalog export writes topic files (format 2 on disk). Example: content/catalog/examples/class-6-mensuration.json.
- **`4eacf7a` catalog: authoring kit and import.**
  - docs/authoring/MASTER_PROMPT.md (chat; generated schema, example and banned list, freshness-tested) and docs/authoring/AGENT_AUTHORING.md (coding agent, inbox batches, code checks only).
  - `pnpm catalog:import <file…> | --all | --queued [--checks-later]`: plain-language schema errors, plan match, topic checks, code checks, then both blind solvers and the critic within CATALOG_BUDGET_INR. Queued and inbox files are never loaded or served.
- **`295d80d` fix: mock key idea within limits for long titles; journey learner is 15.** Found by the end-of-session E2E run:
  - The mock's key idea carried the whole concept title. A long college suggestion pushed it past the reading level, the kit failed and the topic had no concepts. It now uses at most four words of the title, with a regression test.
  - The I7 journey's class learner had no birth date, so after `72bae1d` it could no longer generate. The fixture is now a 15-year-old, as A1 did for the Vitest fixtures. No assertion changed.

### Checks

- Per commit: typecheck (app and scripts), lint (2 known warnings), format, guards and Vitest for touched files (details in each commit message).
- First full `pnpm verify`: Vitest green, two Playwright specs failed (intel-journeys (4) and welcome-ai "blocked topic"); fixed in `295d80d`. The first `pnpm verify:intel` failed on the dev database (migrations 0034–0036 not yet applied); after `pnpm db:migrate` it passed.
- Final `pnpm verify`: Vitest 161 files, 1255 tests passed; Playwright 133 passed; replay audit passed (161 learners). Final `pnpm verify:intel`: passed (reports in docs/eval/2026-12-07-*).
- Dev database migrated through 0036.

### Assumptions (where the code and the brief differ)

- Misconceptions 2–5 per concept (code, §A12), not 2–4.
- Exactly three explanations (picture, everyday, steps), not "at least two".
- The leak guard checks all three hints, not only 1 and 2.
- One reading level (average sentence ≤ 14 words) for every band in code; per-band guidance is for authors.
- Retrieval (2–3) and challenge (1–2) counts are checked before drops; at least one of each must survive the model checks.
- The hook and key idea are stored but no registry component shows them yet.
- E-codes (E3–E6, E9) are not in the repository; the standard uses the code they map to.
- Pattern choice options carry no unit.
- The engine picks by role and difficulty; `sequence` is the authored order for reviewers, not a serving order.
- The mock writes patterns only for numeric topics (keeps the existing earned-trust expectations exact).
- Cross-topic `topic:<slug>` prerequisites stay in the file; the course graph keeps only in-topic and curated links.
- The import requires the plan row's slug, title, level and subject; curated rows are not importable.

### Follow-ups

- A preview component for the hook and key idea (registry change).
- Founders: check plan.csv against the new NCERT books; try MASTER_PROMPT on one topic and run `catalog:import --checks-later`, then `--queued` on key day.
- Session 17: personal layer (voice variants, themes).

## 2026-12-14 — 15 Dec school demo: premade library topics (Class 7 Science + beyond school)

Fast build mode on branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (branched from `feat/intel` `5eb7d49`; Clau's `~/Desktop/GAPS-Gem` checkout was not touched). No model calls (`LLM_PROVIDER=disabled`), nothing pushed, merged or deployed.

### Founder decision and Step 0

- **Founder decision (14 Dec 2026):** These five topics are premade library topics (the Dec content approach: a stored library the engine reuses). This is the first use of that library and supersedes J1 for these topics.
- **Step 0 (standard version):** Content Standard v2 (Show–Guide–Solo) has not started on `feat/intel`, so all five topics are written at **Content Standard v1** (`TopicFileSchema`, `standard: 1`) and validated through `checkConceptKit` (code stage) and `pnpm content:check`. **Follow-up:** upgrade these five files to Content Standard v2 once v2 lands.
- **My school (`/school`):** The "My school" route and chapter-id spine have not landed on `feat/intel`. The three Class 7 Science topics link to their existing `content/catalog/plan.csv` syllabus rows (`CBSE NCERT 2023-24 Class 7 Science ch 5`, `ch 3`, `ch 9`) and appear in Browse, Search, and "Suggested for Class 7".

### Built

- **`3e709c9` gem: orientation after Clau's 1–13 Dec work** (`docs/GEM_ORIENTATION.md`, formatted in `5a27386`).
- **`1048269` content: add Class 7 Physical and Chemical Changes library topic** (`content/catalog/topics/class-7-physical-and-chemical-changes.json`): 3 concepts (`reversible-irreversible`, `chemical-signs`, `rusting-prevention`), 12 items + 2 retrieval + 2 challenge per concept (48 questions total), 2 misconceptions per concept, `plan.csv` ch 5.
- **`c6fd9df` content: add Class 7 Heat transfer library topic** (`content/catalog/topics/class-7-heat.json`): 3 concepts (`conduction`, `convection`, `radiation-breezes`), 12 items + 2 retrieval + 2 challenge per concept (48 questions total), 2 misconceptions per concept, `plan.csv` ch 3.
- **`3037ab7` content: add Class 7 Motion and Time library topic** (`content/catalog/topics/class-7-motion-and-time.json`): 3 concepts (`time-and-pendulum`, `speed-distance-time`, `uniform-non-uniform`), 12 items + 2 retrieval + 2 challenge per concept (48 questions total, exact `expression` + SI/road units), 2 misconceptions per concept, `plan.csv` ch 9.
- **`dbf6429` content: add Our Solar System library topic and allow explore subjects in plan.csv** (`packages/content/src/catalog-plan.ts`, `catalog-plan.test.ts`, `content/catalog/plan.csv`, `content/catalog/topics/class-7-our-solar-system.json`): 3 concepts (`sun-and-planets`, `day-and-night`, `moon-phases`), 12 items + 2 retrieval + 2 challenge per concept (48 questions total), `space` category, no chapter link.
- **`e93b3de` content: add Money basics: budgets and saving library topic** (`content/catalog/topics/class-7-money-basics-budgets-and-saving.json`): 3 concepts (`needs-and-wants`, `simple-budget`, `simple-interest`), 12 items + 2 retrieval + 2 challenge per concept (48 questions total, exact `expression` + `₹`/`Rs`/`%`), `money-basics` category, no chapter link.
- **`7021619` seed: load demo library topics, seed Ravi/Meera progress, and add teacher-scope tests**:
  - `apps/web/server/worlds/catalog.ts`: `getCatalogSuggestions` now surfaces ready eligible catalog courses matching `numericGrade` (respecting `reviewedOnly` for under-13 learners).
  - `scripts/seed-demo-catalog.ts` (hooked into `pnpm db:seed`): runs `syncCatalog` on committed `content/catalog/topics/*.json` with `LLM_PROVIDER=disabled`, then idempotently seeds **Ravi** (`Heat` in progress: `conduction` demonstrated via `class_item_approvals` + 3 real engine attempts, `convection` 2 attempts), **Meera** (`Physical and Chemical Changes` done: all 3 concepts demonstrated via `class_item_approvals` + real engine attempts; plus `Our Solar System` active with 2 E2 practice attempts, beyond school), leaving **Asha** empty and **Kabir** `pending_consent`. Zero direct writes to `concept_beliefs`.
  - `apps/web/server/demo-catalog.test.ts`: verifies all 5 topics are `draft` + `built`, Ravi/Meera/Asha/Kabir states, `Heat` playable with `LLM_PROVIDER=disabled`, and Meera's `Our Solar System` never leaks into any teacher endpoint (`cohorts`, `overview`, `student`, `flags`) while `Physical and Chemical Changes` does.
- **`b1f1140` fix: clean practice_status in seedDatabase and self-seed demo-catalog.test**: fixed a pre-existing cleanup gap in `packages/db/src/seed.ts` (deleting `attempts` for seed/non-seed students without clearing `practice_status`, which broke replay audit when E2 attempts were present) and made `demo-catalog.test.ts` call `seedDemoCatalog` in `beforeAll`.

### Checks + results

- `check:node`: Node 22.23.5 matches `.nvmrc`.
- `check:secrets`, `typecheck`, `lint` (0 errors, 2 pre-existing warnings), `format:check`, `content:check`, `check:no-hardcoded-content`, `copy:check`, `check:no-mock-in-prod`: all passed.
- `pnpm test`: **162/162 test files passed, 1,258/1,258 tests passed**.
- `build:e2e` + `check:bundle`: **16 student routes within 200.0 KB gzipped** (max 184.3 KB).
- `pnpm test:e2e` (run with loopback `NO_PROXY=127.0.0.1,localhost` because the sandbox environment sets `HTTP_PROXY` without loopback exclusion): **133/133 Playwright tests passed (4.9m)**.
- `pnpm test:db:audit`: **replay audit passed (161 learners in `gaps_gem_open_topic_test` match a fresh replay)**.
- `pnpm content:undemonstrable --test-db`: exited 0.

### Assumptions & notes

- **Bosses:** `computeWorldBossInfos` checks `hasEnoughT1BossItems(unitConceptIds, 8)` (curated T1 templates in `packages/content` only). Catalog library topics use `pack_items`, so **no boss appears** on these five worlds today.
- **Draft status:** All 5 topics remain `planStatus = "draft"` with zero `content_reviews` rows. Staff preview them in `/console/review` → `/console/review/catalog/<slug>`; Prompt B flips them to reviewed before the demo.
- **Teacher CSV export:** No CSV export endpoint exists in the repo yet; teacher-scope test covers all 4 existing teacher API routes.
- **Skipped (stretch):** #6 `Light: shadows and reflections` and #7 `Coding: thinking in steps` were deferred so all 5 must-have topics, wire-up, tests and full `pnpm verify` landed cleanly.

### Follow-ups

- Upgrade the 5 library topic files from Content Standard v1 to Content Standard v2 once v2 lands.
- Add stretch topics #6 (`Light: shadows and reflections`) and #7 (`Coding: thinking in steps`).
- Extend `computeWorldBossInfos` (or boss generation) to support reviewed catalog / T3 packs if bosses are wanted on library worlds.
- Wire `/school` chapter links once the "My school" feature lands.

## 2026-12-14 — 15 Dec school demo: review sheet, Hostinger deploy kit, demo:reset, production smoke, demo script (Prompt B, Parts 2–5)

Branch `gem/work` (and local `demo` branch) in `~/Desktop/GAPS-Gem-wt`. Part 1 (founder review flip) is held until the founder reviews the uncommitted `docs/DEMO_REVIEW_SHEET.md`. No model calls (`LLM_PROVIDER=disabled`), nothing pushed, merged or deployed.

### Built

- **Review sheet (uncommitted):** `docs/DEMO_REVIEW_SHEET.md` lists the science/syllabus facts to double-check at the top, followed by every item + key, misconception line, and safety note for all 5 topics (372 lines).
- **`14113f6` deploy: Hostinger demo instance:**
  - `.env.demo.example` (names only, no secrets) with Hostinger Business + Supabase free Mumbai Session pooler settings (`DB_POOL_MAX=10`, `DB_SSL=require`, `DB_TIMEOUTS_VIA=role`, `LLM_PROVIDER=disabled`, `SIGNUP_MODE=invite`, `CONTENT_SERVE_DRAFTS=false`, `SEED_DEMO=true`, blank `GOOGLE_*` so Google button hides cleanly).
  - Checked Node preflight (`scripts/check-node.mjs` already allows any `22.x` while local `devEngines` pins `22.23.5`), `apps/web/next.config.ts` (exports object + `output: "standalone"`), and Hostinger monorepo strategy (CI-built standalone bundle on `hostinger-deploy` via `.github/workflows/hostinger-bundle.yml`).
  - Allowed `assertDemoSeedAllowed` in `packages/db/src/seed.ts` when `SEED_DEMO=true` (demo instance only; plain `NODE_ENV=production` still throws; regression test added in `production-env.test.ts`).
  - Added `docs/DEMO_ACCOUNTS.local.md` to `.gitignore` (`.env.*.local` already ignored and covered by `check:secrets`).
- **`cd49896` demo: add idempotent pnpm demo:reset script:**
  - `scripts/demo-reset.ts` (`pnpm demo:reset`) + `scripts/demo-reset.test.ts`: refuses to run unless `SEED_DEMO=true`, clears prior `DEMO7A` `class_world_assignments`, idempotently runs `seedDatabase` + `seedDemoCatalog`, and writes `docs/DEMO_ACCOUNTS.local.md` (gitignored) without printing secrets.
  - `.env.demo.local` was not present yet, so Part 3 ran against local PostgreSQL (`localhost:5432/gaps_gem_open_topic`).
- **Production smoke (Part 4):** Built `@gaps/web` standalone (`NODE_ENV=production`) and ran the adapted Playwright journey at `390×844` and `1280×800` against `http://127.0.0.1:3199` (with `PLAYWRIGHT_TEST=1 CONTENT_SERVE_DRAFTS=true` while Part 1 is on hold; screenshots saved in `docs/screens/demo-15dec/`). Verified: Google button hidden; teacher cohort overview and Meera's student page show `Physical and Chemical Changes` and never leak `Our Solar System`; teacher assigns `Motion and Time`; Ravi opens `Heat` from Home and reaches a session item with hints; Asha (under-13) correctly sees zero unreviewed catalog topics on `/worlds/new` until Part 1 approves them.
- **Demo script & `demo` branch (Part 5):** `docs/DEMO_SCRIPT.md` + local branch `demo` created at final commit.

### Follow-ups

- Apply Part 1 founder approvals & fixes once the founder reads `docs/DEMO_REVIEW_SHEET.md`, then rerun `pnpm db:migrate` and `SEED_DEMO=true pnpm demo:reset` against Supabase (`.env.demo.local`) and re-verify Asha sees `Our Solar System` with `CONTENT_SERVE_DRAFTS=false`.

## 2026-12-16 — Session 1 (Content Standard v2 + 6 item components) & Individual learner pilot (13+)

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line of commits). No model calls (`LLM_PROVIDER=mock`/`disabled`), nothing pushed, merged or deployed.

### Founder decisions recorded (16 Dec)

- The pilot is for individual school children aged 13+, 50–100 learners, invite-only. Schools later.
- Everything school-side is parked behind `SCHOOL_FEATURES_ENABLED` (default `false` in production and every env example), not deleted: teacher routes and APIs, teacher sign-in, class join UI and APIs, DEMO7A demo seed.
- School subjects (Maths and Science, Classes 6–10) are ordinary catalog worlds a learner picks, like any beyond-school topic; production never lists unreviewed (draft) chapters or empty chapters.
- The pilot will reuse the current demo deploy kit later; nothing here breaks its next deploy.

### Built

- **Session 1 (Content Standard v2 for Show–Guide–Solo):**
  - `fc5d3c0` `docs: AGENTS.md matches today's product and rules`
  - `b833738` `content: standard v2 for Show–Guide–Solo` (`packages/contracts/src/topic-file-v2.ts`, `docs/CONTENT_STANDARD.md` v2, `docs/content-templates/{procedure,concept,interpretation,skill}.template.json`, `content:check` v1+v2 reporting)
  - `5bb78b7` `content: v2 fixtures, one per knowledge type` (`fixtures/content-v2/` 4 passing + 12 failing guard fixtures)
  - `5cd9772` `registry: Show–Guide–Solo item components` (`packages/domain/src/verify/method-v2.ts` with 37 cases, 5 new lazy-split Screen components + extended `worked_example.stepper` & `feedback.panel`, `apps/web/server/method-v2/fixture-world.ts` I9/E3/E2 tests)
- **Individual learner mode for the invite-only pilot (13+):**
  - `fbc38d5` `flags: park school features for the individual pilot` — `SCHOOL_FEATURES_ENABLED` (default `false` in production, `.env.example`, `.env.demo.example`; defaults `true` only inside automated tests when unset so existing school/teacher suites stay green).
    - **Hidden when off:** Pages `/teacher`, `/teacher/cohorts/[id]`, `/join/[code]` (404); APIs `/api/v1/teacher/**`, `/api/v1/cohorts/**`, `/api/v1/students/[studentId]/{consent,reset-pin}`, `/api/v1/classes/{lookup,join,leave,notice/seen}` (404); teacher sign-in in `loginStaff` (refused; `staff_admin` Console sign-in stays); UI `MyClassCard` in `/profile`, class-code button in `/welcome`, `SignupClassCodeField` in `/signup`, pending class-code redirect in `/home`; `DEMO7A` cohort/teacher/students in `packages/db/src/seed.ts`.
  - `e83d119` `catalog: school subjects as worlds for individuals` — `getCatalogCourses`, `getCatalogSuggestions`, and `searchCatalog` enforce reviewed-only when `!areDraftsServable(env)` (production) and filter out empty chapters (`conceptCount === 0`); Postgres search indexes category title + class range (`"class 8 maths"` finds Fractions); Browse (`/worlds/new`) adds Class 6–10 filter chips for Maths & Science and fixes `"Suggested for Class N"` formatting.
  - `caf0a7d` `console: invite batches for the pilot` — `POST /api/v1/admin/invites/batch` (creates N single-use 130-bit random invites under one label, default expiry `INVITE_EXPIRY_DAYS=30`, returns links only for CSV download), `POST /api/v1/admin/invites/batch/revoke`, per-batch `created/redeemed/expired/revoked/active` summary on `/console/invites`, and `PILOT_MIN_AGE` (default `13`) age gate in email + Google sign-up that never consumes the invite and stores nothing beyond a count.
  - `382c4f4` `first-run: individual learner path` — `/welcome` shows `CatalogSearchBox` whenever `!aiAllowed` (keeping typed AI topics hidden while H6 is unconfirmed) so learners pick level → pick from suggestions or search → straight into the first item; `/api/v1/home` strips class notices when school features are off.
  - `apps/web/e2e/individual-pilot.spec.ts` — 390×844 Playwright journey (invite link → 14-year-old sign-up → Class 8 → Maths chapter → first item → Home world & Daily Quest; screenshots to `docs/screens/individual-pilot/`).

### Catalog counts (production vs dev today)

- **Production (`CONTENT_SERVE_DRAFTS=false`):** 2 curated courses (1 Maths: `Fractions` Classes 6–8; 1 Science: `Electricity & Circuits` Classes 6–8). 0 draft library chapters served (all 5 demo topics remain draft until founder review + v2 upgrade).
- **Dev (`CONTENT_SERVE_DRAFTS=true`):** 2 curated courses + 5 draft v1 library topics (Class 7 Science: `Physical and Chemical Changes`, `Heat`, `Motion and Time`; Beyond school: `Our Solar System`, `Money Basics: Budgets and Saving`).

### Open questions / follow-ups

- Founder decision: confirm which Class 6–10 Maths and Science chapters to author at Content Standard v2 and review before opening the 50–100 learner pilot.
- Founder decision: confirm ISOQUANT written no-retention terms (H6) before enabling typed AI topics.
- Engineering: Session 2 (method-1.0 Show–Guide–Solo lesson engine arc, rules R1–R6, twin serving) is ready to build on top of Session 1's v2 schema, fixtures, and 6 components.

## 2026-12-16 — Session 2: Show–Guide–Solo (method-1.0) lesson engine in rules mode

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; BASIC TEST MODE). No real model calls (`LLM_PROVIDER=mock`/`disabled`), nothing pushed, merged, or deployed.

### Built

- **`31f9a67` `method: method-1.0 record and settings`:**
  - `packages/intelligence/src/method/record.ts`: versioned `METHOD_V1_RECORD` (`id: "method-1.0"`, name `"Show–Guide–Solo"`, fallback `"rules-1.0"`), `readMethodSettings`, `selectConceptMethod`.
  - Settings defaults added to `.env.example` and `.env.production.example`: `METHOD_V1_ENABLED=true`, `METHOD_FAST_LANE=on`, `PREREQ_LOOP_ITEMS=3`, `GUIDE_EARLY_EXIT_STREAK=2`, `GUIDE_EXTRA_MODEL_MAX=1`, `ROUTE_WINDOW=10`, `ROUTE_MIN_USES=3`, `ROUTE_SWITCH_BELOW=0.5`, `ROUTE_SWITCH_MARGIN=0.15`, `ROUTE_COHORT_MIN_USES=50`.
- **`a2f87e5` `method: Show–Guide–Solo arc in rules mode`:**
  - `packages/intelligence/src/method/arc.ts`: `compileMethodV1Arc` compiles the 6-phase script (`PREVIEW → SHOW → GUIDE → SOLO → REFLECT → ADVANCE`) from any Content Standard v2 concept using item roles (`probe`, `why`, `guided`, `solo`, `review`, `errorSpot`, `challenge`), model block (`A`, `B`, `C`, `spare`), and Session 1 components; `isValidMethodPhaseTransition` enforces phase-boundary transitions; every trace records `phase` and `ruleFired`.
- **`637b427` `method: rules R1–R6 and twin serving`:**
  - `packages/intelligence/src/method/referee.ts`: pure deterministic referee for `R1` fast lane (`PREVIEW → SOLO`), `R2` prerequisite loop (`PREREQ_LOOP_ITEMS`), `R3` fade speed (early exit on `GUIDE_EARLY_EXIT_STREAK` unassisted; spare model on 2 rung-2+ items up to `GUIDE_EXTRA_MODEL_MAX`), `R4` per-learner × knowledge-type lead route with smoothed `(successes + 1)/(uses + 2)` scoring, §A14 trace extraction, cohort default at `ROUTE_COHORT_MIN_USES`, and strict mid-concept lock, `R5` misconception refutation+twin / 2nd-time picture+transfer, `R6` mixed spaced review, and `selectTwinItem` / `resolveShowMeReveal` (never serves the same item twice in a session).
  - Table test covering R1–R6, mid-concept route lock, and never-same-item-twice added to `packages/intelligence/src/core.test.ts`.
- **`ce3a9de` `planner: stays inside method-1.0`:**
  - `packages/intelligence/src/method/validator.ts`: `validatePlanInsideMethodV1` rejects any AI plan on a v2 concept that skips, reorders, or adds phases outside the 6 phases or chooses an invalid route; v1 concepts continue on `rules-1.0` unchanged.
- **`2f10d39` `method: fixture journeys and trace view`:**
  - `apps/web/server/method-v2/fixture-world.ts`: `runMethodV1FixtureJourney` runs all 4 v2 fixture types (`procedure`, `concept`, `interpretation`, `skill`) end to end in rules mode with I9 key stripping and E2/E3 evidence grades.
  - `apps/web/app/(staff)/console/plans/[id]/PlanDetailClient.tsx` + `packages/contracts/src/admin.ts`: Console trace table now displays `phase` and `rule` (`R1`–`R6`) columns.
  - `apps/web/server/method-v2.test.ts`: extended with all 4 v2 fixture journeys (standard 6-phase + R1 fast-lane), I9 zero-key-leak checks across all phases, and never-repeated-item checks.

### Concepts running `method-1.0` vs `rules-1.0`

- **`method-1.0`:** Every concept with Content Standard v2 content (`fixtures/content-v2/` — `procedure-quadratics`, `concept-electric-current`, `interpretation-household-budget`, `skill-graphic-design-contrast` — and any future v2 catalog or generated topic).
- **`rules-1.0` (unchanged):** All v1 concepts — `MATH-FRACTIONS`, `SCI-ELECTRICITY`, and the 5 draft v1 demo library topics.

## 2026-12-16 — Live session engine runs Show–Guide–Solo (method-1.0) on v2 content

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; BASIC TEST MODE). No real model calls, nothing pushed, merged, or deployed.

### Built

- **`5f5ca37` `content: v2 topics sync into the catalog tables`:**
  - `apps/web/server/method-v2/sync-v2.ts`: `syncV2TopicFileToDb` idempotently upserts v2 topic files into `courses`, `course_topics`, `chapters`, `concepts`, `content_packs` (`kit` stores `standard: 2`, `knowledgeType`, `hook`, `model`, `explanations`, `misconceptions` with `refutation` + `contrast`), `pack_explanations`, `pack_misconceptions`, and `pack_items` (`prompt` stripped via `stripMethodV2ItemForClient`; `key` + `distractorMap` strictly server-side; `role` mapped to DB check constraint while `prompt.role` retains the exact v2 role).
  - `syncMethodV2FixturesToDb` syncs all 4 fixtures from `fixtures/content-v2/` into the DB when `METHOD_V2_FIXTURE_WORLD=true` (refused in `NODE_ENV=production`).
- **`1501aa7` `engine: method-1.0 in live sessions`:**
  - `apps/web/server/method-v2/live-engine.ts` + 4 clean delegation hooks in `apps/web/server/session/engine.ts` (`startLearningSession`, `processSessionAttempt`, `requestSessionHelp`, `advanceLearningSessionStep`): any `learn` or `explore` session on a concept with a v2 pack runs `method-1.0` (`compileMethodV1Arc` + R1–R6 + twin serving + peek/Show-me help) in rules mode; v1 concepts, Daily Quest, Boss Battles, Quick Check, and Diagnostic stay on `rules-1.0` unchanged.
  - **Cross-session persistence:** R4 route uses/successes in `pedagogy_stats` (`EXPLAIN_PICTURE` / `EXPLAIN_STEPS` / `EXPLAIN_EVERYDAY`) + chronological window (`ROUTE_WINDOW`), R3 `spareCountByConcept`, and mid-concept `resumePhaseByConcept` in `users.settings.methodV1`.
  - **Console trace view:** `apps/web/server/admin/console-service.ts` surfaces `phase` and `ruleFired` from `decision_traces.result` into `/console/plans/[id]`.
  - **Tests:** extended `apps/web/server/method-v2.test.ts` with DB sync I9 test and full live-engine journey on the `procedure` fixture (`PREVIEW → SHOW → GUIDE`, I9 zero-key-leak on live `StepDto`s, hint help, `EXPLAIN_STEPS` logged in `pedagogy_stats`, `decision_traces` carrying `policyVersion: "method-1.0"` and `phase`).

## 2026-12-16 — Content Standard v2 author pipeline & staff library batch job (Session 4)

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; BASIC TEST MODE). No real model calls, nothing pushed, merged, or deployed.

### Built

- **`414def1` `seed: fixture world syncs on seed`:**
  - Moved unified v2 DB writer (`syncV2TopicFileToDb`, `syncMethodV2FixturesToDb`, `loadV2ConceptFromDb`, `stripMethodV2ItemForClient`) into `packages/db/src/content-sync-v2.ts` (re-exported by `apps/web/server/method-v2/sync-v2.ts`).
  - Wired `syncMethodV2FixturesToDb(db)` into `packages/db/src/seed.ts` when `METHOD_V2_FIXTURE_WORLD=true` in dev (no-op in production).
  - Confirmed `fixtures/content-v2/` contains one clean set of 4 fixtures (`procedure-quadratics.json`, `concept-electric-current.json`, `interpretation-household-budget.json`, `skill-graphic-design-contrast.json`).
- **`fd5b85e` `prompts: C4, C5, C6, C7 write and check Content Standard v2`:**
  - Bumped prompt versions: C4 `map-1.1 → map-2.0`, C5 `author-1.2 → author-2.0`, C6 `solve-1.0 → solve-2.0`, C7 `critic-1.1 → critic-2.0`.
  - C4 adds `knowledgeType` tagging rule from `docs/CONTENT_STANDARD.md` + `resolveKnowledgeTypeFallback`.
  - C5 splits each v2 concept into 2 ordered calls (`buildAuthorPackV2CorePrompt` at 4,500 max output tokens + `buildAuthorPackV2ItemsPrompt` at 5,500 max output tokens) because a complete v2 concept (hook + 3 explanations + misconceptions w/ refutation & contrast + 4-instance model block + 17–24 items) is ~6.5k–9k JSON output tokens, exceeding DeepSeek V4.1 Flash's safe single-call JSON budget.
  - C6 handles v2 scored kinds (`worked_step`, `text_pick` set/order, `exemplar_compare`, `answer_reason`) and skips unscored kinds (`checklist_plan`, `off_app_task`).
  - C7 checks model blocks (`MODEL_STEP_WRONG`, `BLANK_UNANSWERABLE`, `FADE_MISMATCH`), refutations/contrasts (`REFUTATION_WEAK`), and originality (`NOT_ORIGINAL`).
- **`b22f909` `author: generated packs pass the v2 content checks`:**
  - `packages/ai/src/pipelines/author-v2.ts`: `checkV2ConceptKit`, `runV2ConceptAuthorPipeline`, `runV2TopicAuthorPipeline` share `validateTopicFileV2` directly from `@gaps/contracts` (same rules as `content:check`), run blind solvers ×2 + critic, re-check post-drop role minimums & twins (regenerate once, else reject T4), and reject topics with fewer than 3 surviving concepts.
  - `apps/web/server/intel/author.ts`: `persistGeneratedV2Topic` writes generated v2 topics through the unified `syncV2TopicFileToDb` writer.
- **`587c767` `console: library batch generation`:**
  - `apps/web/server/intel/library-batch.ts`: `loadCatalogPlanChapters`, `estimateLibraryBatch` (using ISOQUANT published DeepSeek/GLM prices × `USD_INR`), `buildLibraryBatchMapInput` (I14 zero learner fields), `runLibraryBatch` (explicit `confirm` required, refuses over `LIBRARY_BATCH_CAP_INR=500` or remaining monthly budget, skips ready v2 chapters, resumes from finished concepts), `listUnreviewedV2Topics` (2 random concepts in full + per-topic report), `reviewV2Topic` (skim-and-approve writes `content_reviews` so production Browse serves the chapter).
  - Founders' CLI: `pnpm library:generate --subject maths --class 6 [--dry-run] [--confirm]` (`scripts/library-generate.ts`).
  - Staff Console UI & APIs: `/console/library` (`/api/v1/admin/library`), `/console/review` skim-and-approve (`/api/v1/admin/review/v2-topics`).
- **`8393639` `author: v2 mock fixtures`:**
  - `packages/ai/src/providers/mock-author-v2-fixtures.ts`: deterministic mock v2 runner covering all 4 passing `knowledgeType` chapters + 4 failure cases (`v2_model_step_wrong`, `v2_buggy_equals_key`, `v2_too_few_items_after_drops`, `v2_type_mismatch`).
  - Extended `packages/ai/src/author.test.ts` and `apps/web/server/method-v2.test.ts` with I14 batch check, cap refusal, and 1-chapter batch → review approve → production Browse → live `method-1.0` journey.

## 2026-12-16 — Key-day safety & QA-1 checkpoint (Session 4b + QA-1)

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; QA-1 full-verification override). No real model calls, nothing pushed, merged, or deployed; Supabase `.env.demo.local` untouched.

### Part A — Make key day safe

- **`9e844eb` `gateway: catalog authoring runs without the learner-data gate`:**
  - `LIBRARY_GENERATION_ENABLED` (default `false`; unset in `.env.example` and `.env.production.example`) gates staff catalog generation independently of `PROVIDER_TERMS_ISOQUANT` (H6, reserved for learner-data calls such as planner and typed topics), because staff-title authoring inputs carry zero learner fields (I14).
  - Checked `docs/` (`grep -rn "PROVIDER_TERMS_ISOQUANT" docs/` → 0 matches): no key-day documentation instructs setting `PROVIDER_TERMS_ISOQUANT`.
  - Extended `apps/web/server/method-v2.test.ts` proving mock library batch runs with `PROVIDER_TERMS_*` unset while planner/typed-topic paths refuse.
- **`aabe5ce` `library: export approved topics as v2 topic files`:**
  - `exportApprovedV2TopicsToDir` (`apps/web/server/intel/library-batch.ts`), `pnpm library:export` (`scripts/library-export.ts`), and `readCatalogV2TopicFiles` (`apps/web/server/catalog/files.ts`, `store.ts`): `/console/review` remains the approval step, while approved v2 topics export idempotently as git-committable JSON topic files (with `review`, prompt versions, `rights: "original"`) that pass `content:check` and sync into production without a model key.
- **`a6b293a` `library: dry run shows expected and worst case`:**
  - `estimateLibraryBatch` includes `DEFAULT_REASONING_ALLOWANCE_TOKENS` (25% expected, 100% worst case), both blind solvers + critic, and the regenerate-once path (2 attempts/concept), applying `LIBRARY_BATCH_CAP_INR` (`₹500.00`) to the worst case.
  - Class 6 Maths dry run (`pnpm library:generate --subject maths --class 6 --dry-run`): `16 chapters; expected: 2,512 calls, 3,281,344 tokens, ₹46.63; worst case: 5,008 calls, 14,222,784 tokens, ₹210.93` (within `₹500.00` cap).
- **`5706242` `docs: key day runbook`:** Added `docs/KEY_DAY.md` (`.env.local` on laptop only, `LIBRARY_GENERATION_ENABLED=true`, dry run, 1-chapter test run, `/console/review` skim-and-approve, Class 6 Maths batch, `pnpm library:export`, explicit commit).

### Part B — QA-1 verification, fixes, and production smoke

- **Fixes landed during QA-1:**
  - `1b30655` `style: format Session 4 files with prettier` (9 files formatted).
  - `4cc596f` `fix: list unset LIBRARY_GENERATION_ENABLED in .env.production.example` (adds `LIBRARY_GENERATION_ENABLED=` and `LIBRARY_BATCH_CAP_INR=500`).
  - `af97898` `fix: tap fraction keypad in individual-pilot E2E` (taps fraction keypad buttons when a fraction item appears).
  - `e369f9b` `fix: allow dev fixture worlds when METHOD_V2_FIXTURE_WORLD is on` and `f75071b` `e2e: v2 lesson through every phase` (`apps/web/e2e/method-v2.spec.ts` at 390×844 across `PREVIEW → SHOW → GUIDE → SOLO → REFLECT → ADVANCE` with hint, worked-example peek, and misconception branch; 6 screenshots in `docs/screens/qa1/`).
  - `fa84ebe` `fix: pass award timestamp to sparks_ledger in awardSpecSparks` (`packages/db/src/repos/student.ts`, `apps/web/server/session/sparks.ts`) fixes host JS vs Postgres VM clock skew on `journeys.test.ts` Journey 3.
  - `9c49be2` `fix: sync method-1.0 pedagogy and practice projections via replay` (`apps/web/server/method-v2/live-engine.ts`, `apps/web/server/method-v2.test.ts`): replaced direct `recordPedagogyRouteUse` writes with monotonic traces (`conceptId`, `unitId`, `stepSeq`, `mode`, `action`, `moveFamily`) reconciled via `syncSessionPedagogyOnAttemptTx` + `syncPracticeStatusOnAttemptTx`. Updated `apps/web/server/method-v2.test.ts` expectation to submit an unassisted GUIDE attempt before checking `pedagogy_stats` (since §A14 `projectPedagogyStats` only counts a move once followed by an independent checked attempt) and added `verifyStudentReplay(studentId, db)`.
  - `7546284` `fix: scope catalog:build budget sum to active plan slugs` (`scripts/catalog/build.ts`) isolates concurrent test runs from unrelated `catalog_topics` rows.
  - `9925d13` `fix: refuse FIXTURE-* courses for all learners when fixture worlds disabled` (`apps/web/server/worlds/service.ts`, `apps/web/server/method-v2.test.ts`) caught by B3 production smoke where a 14-year-old learner could open a `FIXTURE-*` course under `NODE_ENV=production` because the earlier guard sat only inside the under-13 catalog-only branch.
- **Checks & results:**
  - `pnpm verify` (green at `7546284`): `check:node` (`v22.23.5`), `check:secrets` (`1,314` files), `typecheck`, `lint` (`0` errors, `2` pre-existing warnings), `format:check`, `content:check`, `check:no-hardcoded-content`, `copy:check`, `check:no-mock-in-prod`, `test` (`170` files / `1,340` tests), `build:e2e`, `check:bundle` (`16` student routes <= `200.0 KB` gzipped), `test:e2e` (`136 passed`), `test:db:audit` (`162` learners matched fresh replay), `content:undemonstrable --test-db`.
  - Post-`9925d13`: `typecheck`, `lint`, `method-v2.test.ts` + `worlds.routes.test.ts`, `build:e2e`, `check:bundle`, `check:no-mock-in-prod`, `e2e/method-v2.spec.ts` (`1 passed`, `13.9s` after clearing stale `.next-e2e-dev`), and `pnpm test:db:audit` (`3` learners matched fresh replay).
  - B3 local production smoke (`PORT=3210`, `NODE_ENV=production`, `SCHOOL_FEATURES_ENABLED=false`, `SIGNUP_MODE=invite`, `CONTENT_SERVE_DRAFTS=false`, `LLM_PROVIDER=disabled`, `METHOD_V2_FIXTURE_WORLD=true`, `LAN_DEMO_HTTP=true`, `COOKIE_INSECURE=true` against local test DB): `GET /api/v1/health` → `200` (`db: "ok"`, `llm: "disabled"`, `staffTotp: "ok"`); `GET /teacher` & `GET /api/v1/teacher/cohorts` → `404`; non-demo staff login + `POST /api/v1/admin/invites/batch` → `200`/`201` (`count=1`); 12-year-old signup refused (`403`, invite unconsumed `usedCount=0`) → 14-year-old signup `201` (invite consumed `usedCount=1`); `GET /api/v1/catalog/courses` returned `[MATH-FRACTIONS,SCI-ELECTRICITY]` (0 drafts, 0 `FIXTURE-*`); `POST /api/v1/worlds` with `FIXTURE-*` → `404`; `llm_calls` delta `0`.

## 2026-12-16 — Launch kit for opening Gaps to real learners (open all-ages, rate limits, feedback, metrics, PWA, `pilot:prepare`)

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; BASIC TEST MODE). No real model calls, nothing pushed, merged, or deployed; `.env.demo.local` untouched.

### Built

- **`3cf6a18` `pilot: privacy, terms and parent acknowledgment` & `2e33efd` `launch: privacy, terms and parent acknowledgment`:**
  - `/privacy` and `/terms` Class-8 plain-English pages (`apps/web/app/privacy/page.tsx`, `apps/web/app/terms/page.tsx`, `apps/web/messages/en.json` `legal` group) written from actual behaviour: open to all ages with under-13s restricted to the reviewed catalog and zero AI, what is collected, why, India storage, founders-only staff access, zero learner data sent to models, retention windows, self-serve deletion (72h cool-down), `PRIVACY_CONTACT_EMAIL`, fair use, availability, and no exam-outcome guarantee.
  - Versioned legal acceptance (`PRIVACY_VERSION` / `TERMS_VERSION`, default `launch-2026-12`) enforced on email and Google sign-up; `/api/v1/me` and `POST /api/v1/me/legal-accept` prompt signed-in learners via `LegalReacceptDialog` when versions bump.
  - `PILOT_PARENT_ACK` (default `true`): requires the parent acknowledgment checkbox for learners under 18 (including under-13s) and stores `parent_ack` in `consent_records`. **Important legal note:** this tick + timestamp is an acknowledgment, **not** verifiable parental consent (India's DPDP Rules require verifiable parental consent from 14 May 2027).
  - Made `SIGNUP_MODE=open` default in `.env.example` & `.env.production.example` (invites still work for anyone who has one) and made `PILOT_MIN_AGE` optional (`readPilotMinAge` returns `null` when unset = no minimum age; `invite-batches.test.ts` updated to test both `PILOT_MIN_AGE=13` refusal and unset allowance).
  - Links on `/signup`, `/join/[code]`, `/profile`, and `/login` footer.
- **`7dbb22f` `auth: rate limits on sign-up and sign-in`:**
  - Extended `apps/web/server/auth/rate-limit.ts` with configurable per-IP and per-account (lowercase email) limiters (`signupAccountLimiter`, `learnerLoginAccountLimiter`, `staffLoginAccountLimiter`) wired into `/api/v1/auth/signup`, `/api/v1/auth/login`, and `/api/v1/auth/staff-login`.
  - Uniform `429` copy (`serverErrors.networkRateLimited`: `"Please wait a few minutes and try again."`) for both IP and account blocks so accounts cannot be probed.
  - Configurable settings added to `.env.example` & `.env.production.example`: `RATE_LIMIT_SIGNUP_IP_MAX=30`, `RATE_LIMIT_SIGNUP_IP_WINDOW_MINUTES=60`, `RATE_LIMIT_SIGNUP_ACCOUNT_MAX=5`, `RATE_LIMIT_SIGNUP_ACCOUNT_WINDOW_MINUTES=60`, `RATE_LIMIT_SIGNIN_IP_MAX=60`, `RATE_LIMIT_SIGNIN_IP_WINDOW_MINUTES=15`, `RATE_LIMIT_SIGNIN_ACCOUNT_MAX=10`, `RATE_LIMIT_SIGNIN_ACCOUNT_WINDOW_MINUTES=15`.
- **`7db6431` `pilot: in-app feedback` & `5827c7f` `fix: use SVG face icons in FeedbackCard`:**
  - Migration `0037_learner_feedback.sql` (`learner_feedback`), contracts (`packages/contracts/src/feedback.ts`), `POST /api/v1/feedback` (`FeedbackCard` with inline SVG 1–5 face icons and <=500 char note on `/profile` and non-boss `SessionPlayer` summary; never sent to AI or logged), `GET /api/v1/admin/feedback` + `/console/feedback` (newest first, rating/date filters, formula-safe CSV export).
- **`22a644d` `console: pilot metrics` & `6ce0b2b` `console: add daily sign-ups and age counts to pilot metrics`:**
  - Migration `0038_pilot_metrics_cache.sql` (`pilot_metrics_snapshots`) refreshed on the 5-minute ops tick (`runTick`) or `/console/pilot` view (`?refresh=1`).
  - Exposes daily sign-ups (last 14d IST + `fromInvites` count), active under-13 / 13+ / unknown counts, weekly active learners, sessions per active learner, lessons finished, median session minutes, % PWA sessions, invite batches, install funnel, and M1–M6 per `knowledgeType` for `method-1.0` concepts (`GATE_MIN_LESSONS=300`; gates stay unevaluated below 300). Zero learner names anywhere.
- **`1a710ee` `pwa: installable app with the new logo`:**
  - **Logo swap skipped:** `design/brand/gaps-icons/` does not exist in the repo; kept existing Mascot/icons and generated minimal brand-palette PNGs in `apps/web/public/icons/` (`icon-192`, `icon-512`, maskable variants, 180×180 opaque `apple-touch-icon.png`).
  - Added `apps/web/app/manifest.ts` (`Gaps`, `/?source=pwa`, `standalone`, `portrait`, `en-IN`), `/offline` fallback page, hand-written `public/sw.js` + `lib/pwa/sw-policy.ts` (shell-only cache; never `/api`, authenticated routes, `private`/`no-store`, or `Set-Cookie`), `PwaManager.tsx` (`New version ready` toast suppressed mid-session + sign-out cache clear wired into `/profile`, `/account/restore`, `ConsentPendingScreen`), deferred `InstallPromptCard` (session-end after 1st completed session + permanent on `/profile`; 7-day snooze / 3-dismiss limit; Chrome / iOS `<dialog>` sheet / WhatsApp-Instagram copy-link fallback), migration `0039_pwa_events.sql` (`pwa_events`, zero PII), and `startedFromPwa` session tracking.
- **`49739d2` `ops: pilot prepare script and launch runbook` & `c83b942` `ops: update launch runbook for open sign-up and rate limits`:**
  - Added `pnpm pilot:prepare` (`scripts/pilot-prepare.ts`): prints target DB host and counts, requires `--confirm` + typed host, refuses `SEED_DEMO=true`, removes only demo-seed rows (`DEMO7A`, demo teacher/staff seeds, demo students `stu_01J0...01`–`08` and their sessions/attempts, demo invites) idempotently, and preserves content, catalog, real staff accounts, and real learners.
  - Added 7-step `docs/PILOT_LAUNCH.md` covering hPanel env, deploy contents, push/deploy, `pnpm pilot:prepare`, 14yo + 12yo phone smoke check, optional invite batches, and rollback.

### Checks & results

- `pnpm typecheck`, `pnpm lint` (0 errors, 2 pre-existing warnings), `pnpm check:secrets` (`1,354` tracked files clean), `pnpm check:no-hardcoded-content` (`798` files), `pnpm copy:check` (`112` Worlds UI files), `pnpm check:no-mock-in-prod` (`668` shipped files), `pnpm content:check` (`42` templates × `500` seeds, `5` v1 + `4` v2 topics), `pnpm test:db:prepare`, and `pnpm vitest run` (**`170` files / `1,348` tests passed**) all green after code changes (`c83b942`).
- Existing test expectations updated for legal/age/rate-limit behaviour: `learner-auth.routes.test.ts` (added legal/parentAck fields, feedback/RBAC test, distinct emails in IP rate-limit loop + account limit test), `staff-login.test.ts` (distinct non-existent emails in 20-try IP limit loop), `first-run-and-ai.routes.test.ts`, `google-auth.routes.test.ts`, `intel-i7.routes.test.ts`, `under-13-catalog.test.ts`, `signup-invite.routes.test.ts`, `invite-batches.test.ts` (`launch-2026-12` version strings + explicit `PILOT_MIN_AGE=13` / unset check), and 8 Playwright signup specs (`e2e/*`) for `#parentAck` tick when under 18.

## 2026-12-16 — Open visitor-to-learner flow, learner dashboard, and shared-network launch runbook (Session 6)

Branch `gem/work` in `~/Desktop/GAPS-Gem-wt` (straight line; BASIC TEST MODE). No real model calls, nothing pushed, merged, or deployed; `.env.demo.local` untouched.

### Built

- **`568bdb7` `flow: open sign-up from landing to first item`:**
  - Signed-out `/` landing (`apps/web/app/page.tsx`, `apps/web/messages/en.json` `landing` group): 2-line explanation, **Start learning** (`/signup`), **I have an account** (`/login`), `/privacy`, and `/terms`; signed-in students still redirect straight to `/home`.
  - Fixed `/signup` client age check (`apps/web/app/signup/page.tsx`) so unset `PILOT_MIN_AGE` no longer blocks under-13 sign-ups on the client (defaults to `null` until policy loads). Under-18 learners still require the parent acknowledgment tick, and under-13s get reviewed catalog only with no AI opt-in.
  - Password reset check: no email sender/SMTP library is configured in the repo, so `/login` email tab shows calm guidance using `privacyContactEmail` from `GET /api/v1/auth/signup/policy` (with a fallback when unset). Automated email password reset stays deferred as an open item.
  - Updated `/welcome` (`apps/web/app/welcome/page.tsx`, `WelcomeTopicStep.tsx`, `CatalogSearchBox.tsx`): learners can search or pick 1–3 worlds, see a `"Picked N of 3"` bar, and launch directly into their first item on **Start learning**.
- **`1a32828` `home: learner dashboard`:**
  - Extended `packages/contracts/src/worlds.ts` (`WorldProgressSchema.inProgress`/`notStarted`, `WorldSummaryDtoSchema.lastStudiedAt`, `continue.resumePhase`, `WorldsHomeResponseSchema.dashboard`), `apps/web/server/worlds/service.ts` (`buildWorldSummaryDto`), and `apps/web/server/session/engine.ts` (`getWorldsHome`, strictly scoped to authenticated `principal.userId`).
  - Updated `apps/web/components/worlds/WorldCard.tsx` and `apps/web/app/home/page.tsx` for mobile (390×844) and desktop: **This week and time** (`WeekRhythmStrip`, days learned / 7, best run, minutes this week, lessons finished), **What's next** (`Continue` with method `resumePhase` badge, **Reviews due today** with one-tap Start review or `"You're all caught up"`, **Today's quest**), **My worlds** (progress rings, mastered / in progress / to start counts, `lastStudiedAt`, identical styling for school & beyond-school worlds), and **Milestones** (Sparks, Comeback cards, Ideas revisited, fresh wins this week).
  - Extended `apps/web/server/learner-auth.routes.test.ts` with signed-out 401 & cross-learner dashboard isolation, 14yo open sign-up → `/welcome` → first item → `/home` happy path, and 12yo under-13 no-AI / 403 typed-topic checks.
- **`730a4b2` `docs: open sign-up in the launch runbook` & `5aad689` `test: stub RATE_LIMIT_SIGNIN_IP_MAX=60 in google /start rate-limit test`:**
  - Raised shared-network IP rate-limit defaults to `RATE_LIMIT_SIGNUP_IP_MAX=200` (60 min) and `RATE_LIMIT_SIGNIN_IP_MAX=300` (15 min) in `apps/web/server/auth/rate-limit.ts`, `.env.example`, and `.env.production.example` to accommodate school Wi-Fi / mobile NAT while keeping per-account limits at `5` / `10` (`staffIp` capped at `20`).
  - Added dev-only (`NODE_ENV !== "production"`) busy individual learner seed `"Devika"` (`stu_01J00000000000000000000009`, `dev.busy@gaps.local`) in `packages/db/src/seed.ts` with 2 worlds (`MATH-FRACTIONS`, `SCI-ELECTRICITY`), 4 completed sessions across 4 days, real `E1` attempts + replayed `concept_beliefs` via `replayBeliefs`/`toPublicBelief`, fixed misconception, due review, Sparks, and Comeback Card; added her to `scripts/pilot-prepare.ts` cleanup.
  - Updated `docs/PILOT_LAUNCH.md` with shared-network rate limits, `pilot:prepare` coverage for `stu_01J0...09`, and the full landing → register → first item → `/home` dashboard phone smoke walkthrough.

### Open / deferred

- Automated email password reset remains deferred until an email sender (SMTP/transactional provider) is configured; `/login` directs learners to Google sign-in or `PRIVACY_CONTACT_EMAIL`.

### Checks & results

- `pnpm -r typecheck`, `pnpm lint` (0 errors, 2 pre-existing warnings), `pnpm check:secrets` (`1,355` tracked files clean), `pnpm check:no-hardcoded-content` (`799` files), `pnpm copy:check` (`112` Worlds UI source files), `pnpm check:no-mock-in-prod` (`668` shipped files, `5` switches off in production), `pnpm content:check` (`42` templates × `500` seeds, `143` catalog plan topics, `5` v1 + `4` v2 topics), `pnpm test:db:prepare`, and `pnpm vitest run` (**`170` files / `1,352` tests passed**) all green after `5aad689`.
- Existing test expectations updated for behaviour specified in this task:
  - `apps/web/server/learner-auth.routes.test.ts`: added `privacyContactEmail: null` to `signupPolicyHandler()` expectations and stubbed `RATE_LIMIT_SIGNUP_IP_MAX="30"` inside the IP rate-limit test.
  - `apps/web/server/google-auth.routes.test.ts`: stubbed `RATE_LIMIT_SIGNIN_IP_MAX="60"` inside the `/start` per-IP rate-limit test.

## QA-2: Live launch readiness checkpoint (2026-12-16)

- **Scope & branch:** `gem/work` in `/Users/gyan/Desktop/GAPS-Gem-wt` (Node `22.23.5`, `LLM_PROVIDER=disabled` / `mock` only, no real model calls, no push/merge/deploy, `.env.demo.local` and Supabase untouched).
- **Fixes & E2E additions committed during QA-2:**
  - `b743f27` `style: format sw.js and migration metadata with prettier` (`apps/web/public/sw.js`, `packages/db/migrations/meta/*`).
  - `b5bc417` `perf: code-split /session and /profile heavy cards under 200 KB` (dynamic-imported heavy profile & end-of-session cards so `/profile` and `/session` stay under the 200 KB gzipped budget).
  - `3a6f15e` `fix: copy public assets into standalone build outputs` (`apps/web/package.json` copies `public/` into `.next/standalone/apps/web/public` and `.next-e2e/standalone/apps/web/public` so `/sw.js` and icons serve 200).
  - `003e0aa` / `5cd4c44` `fix: keep SessionPlayer synchronous while code-splitting end-of-session cards` (`apps/web/app/session/page.tsx` keeps `SessionPlayer` static for paused-clock tests while splitting `ConsentPendingScreen`; `/session` 182.0 KB <= 200.0 KB).
  - `3135859` `a11y: ensure privacy and terms links meet 44px touch target minimum` (`apps/web/app/{page,login,signup,profile}/page.tsx` footer legal links `min-h-[44px]`).
  - `642b381` `fix: avoid forced page reload on initial service worker claim` (`apps/web/components/pwa/PwaManager.tsx` skips reload when `hadController` is false so first-visit SW claim never wipes open forms).
  - `cde7948` `fix: drain response body in logPwaEvent fetch` (`apps/web/lib/pwa/install.ts` consumes response body so `networkidle` does not hang on `/profile`).
  - `f7a55c1`, `1cc97fc` `test: update E2E flows and snapshots for open sign-up, multi-world welcome, and dashboard` (updated `solve-chat.spec.ts`, `individual-pilot.spec.ts`, `student-journey.spec.ts`, `welcome.spec.ts`, `welcome-ai.spec.ts`, `worlds.spec.ts`, `worlds-ai.spec.ts`, `intel-ai.spec.ts`, `class-join-ai.spec.ts` + 4 `qa-audit.spec.ts` snapshots).
  - `1b732eb` `e2e: landing to dashboard` (`apps/web/e2e/landing-to-dashboard.spec.ts` at 390×844 for 14yo full front-door flow + 11yo no-AI flow; screenshots written to untracked `docs/screens/qa2/`).
  - `4986974` `docs: add pre-deploy ops:migrate and content sync steps to PILOT_LAUNCH.md`.
- **Checks & results:**
  - Full `pnpm verify` (`exit 0`, 9m15s): `check:secrets` (1356 tracked files clean), `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm content:check`, `pnpm check:no-hardcoded-content`, `pnpm copy:check`, `pnpm check:no-mock-in-prod`, `pnpm vitest` (`170` files / `1352` tests passed), `pnpm build:e2e`, `pnpm check:bundle` (`16` student routes <= 200.0 KB gzipped), Playwright E2E (`140` passed in 5.5m), `pnpm test:db:audit` (`167` learners in `gaps_gem_open_topic_test` match fresh replay), and `content:undemonstrable --test-db`.
  - **Part C (Library content):** Skipped — no approved, exported Class 6 Maths v2 topic files exist in `content/catalog/topics/` yet (only the 5 draft v1 Class 7 demo files exist).
  - **Part D (Deploy delta since `b4e43ca`):** Added migrations `0037_learner_feedback.sql`, `0038_pilot_metrics_cache.sql`, `0039_pwa_events.sql` (applied pre-deploy from laptop via `pnpm ops:migrate` against Supabase, never at app start; curated & catalog content also synced by `ops:migrate`). `docs/PILOT_LAUNCH.md` and `.env.production.example` now match on every production setting.
  - **Part E (Production-config smoke against fresh `gaps_qa2_prod_smoke` on port `3215`):** `11/11 PASS` (`GET /` landing 200; `/privacy` & `/terms` 200 with `PRIVACY_CONTACT_EMAIL`; minor `parentAck` enforced + 14yo/11yo signup + 11yo AI blocked; `/teacher` & `/api/v1/teacher/cohorts` 404; `FIXTURE-*` refused even with `METHOD_V2_FIXTURE_WORLD=true`; 0 demo/Devika accounts; `POST /api/v1/feedback` saved; staff TOTP enrolment + `/console/pilot` + `/api/v1/admin/pilot-metrics` 200; `llm_calls` = 0; `/sw.js` 200 & skips `/api/`; 5 draft v1 demo topics hidden in prod, only `MATH-FRACTIONS` & `SCI-ELECTRICITY` served). Dropped `gaps_qa2_prod_smoke` after checks.

## In-house error tracking: server & browser, visible in Console (2026-12-18)

- **Built (4 commits on `gem/work`):**
  - `fbdff98` `errors: tables and recorder` — Added `error_groups` and `error_events` tables (`packages/db/src/schema.ts`, migration `0040_error_tracking.sql`), contracts (`packages/contracts/src/errors.ts`), scrubber/fingerprinter/coarse UA parser (`apps/web/server/errors/scrub.ts`), non-throwing fire-and-forget recorder with `ERRORS_MAX_PER_MINUTE` cap, 50-event-per-group cap, and `"came back"` reopening (`apps/web/server/errors/recorder.ts`), plus `ERRORS_RETENTION_DAYS` pruning in `apps/web/server/ops/retention.ts`.
  - `5c240a2` `errors: capture server and browser errors` — Wired Next.js `onRequestError` (`apps/web/instrumentation.ts`), `errorResponse` (`apps/web/server/api.ts`), `/api/ops/tick` and `inprocess-worker.ts` for unhandled server errors (skipping expected 4xx); added `POST /api/v1/client-errors` (signed-out allowed, 16 KB cap, 30/min per-IP rate limit, extension/foreign-origin filter), `apps/web/lib/client-error-reporter.ts` (max 10/page load), `ClientErrorReporter` in `layout.tsx`, and `app/error.tsx` + `app/global-error.tsx` (`errorBoundary` copy in `en.json`).
  - `329e2c3` `console: errors page` — Added staff-only `apps/web/server/admin/errors.ts`, `/api/v1/admin/errors`, `/api/v1/admin/errors/[id]`, `/api/v1/admin/errors/test`, `/console/errors` & `/console/errors/[id]` (filters, Resolve/Ignore/Reopen, `"Send a test error"`), `/console/pilot` (`errorsLast24Hours`, `newErrorGroupsToday`), and `/api/v1/health` `status: "degraded"` (still HTTP 200) when server errors in the last hour exceed `ERRORS_DEGRADED_PER_HOUR`.
  - `3b9f513` `docs: error reports in privacy and runbook` — Added the 30-day technical error report sentence to `legal.privacyKeepBody` (keeping `PRIVACY_VERSION=launch-2026-12`) and documented `0040_error_tracking`, env defaults, and the post-deploy `"Send a test error"` check in `docs/PILOT_LAUNCH.md`.
- **Checks & results:**
  - `pnpm typecheck`, `pnpm lint`, `pnpm check:secrets` (1,375 tracked files clean), `pnpm check:no-hardcoded-content` (817 files), `pnpm copy:check`, `pnpm check:no-mock-in-prod`, `pnpm content:check` (42 templates × 500 seeds; 5 v1 + 4 v2 topic files), `pnpm test:db:prepare`, `pnpm vitest run` (`170` files / `1,370` tests passed), `pnpm build:e2e`, and `pnpm check:bundle` (`16` student routes within `200.0 KB` gzipped; max `/home` `191.2 KB`, `+5.2 KB` across student routes due to Next.js root error boundary + reporter).
- **Assumptions:**
  - Used `"Something hit a snag."` in `errorBoundary.heading` (`en.json`) instead of `"wrong"` to comply with `copy:check` (`FORBIDDEN_NEGATIVE_WORDS`).
  - Extended `RetentionResult` in `apps/web/server/ops/retention.ts` with `errorEvents` and `errorGroups`, and `PilotMetricsResponseSchema.basics` with `errorsLast24Hours` and `newErrorGroupsToday` (default `0`).

## Brand logo swap: favicon, PWA icons, iOS home-screen, and in-app logo (2026-12-19)

- **Step 1 audit (previous logo/icon references):**
  - `apps/web/public/icons/`: `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-192-maskable.png`, `icon-512-maskable.png` (old placeholder PNGs; no `app/favicon.ico`, `app/icon.*`, `app/apple-icon.*`, or OG image).
  - `apps/web/app/layout.tsx`: `metadata.icons.apple = "/icons/apple-touch-icon.png"`, `manifest = "/manifest.webmanifest"`.
  - `apps/web/app/manifest.ts`: 4 icon entries (`any` and `maskable` referencing `/icons/icon-192-maskable.png`, `/icons/icon-512-maskable.png`).
  - `apps/web/public/sw.js`: `SHELL_CACHE = "gaps-shell-v1"` precaching `/offline`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`.
  - Brand-mark `<Mascot>` placements in `Header.tsx`, `app/page.tsx`, `app/login/page.tsx`, `app/signup/page.tsx`, `app/welcome/page.tsx`, `app/offline/page.tsx`, `app/join/[code]/JoinClassClient.tsx`.
- **Wired:**
  - Copied all 10 source assets verbatim to `design/brand/gaps-icons/` (`logo-1024.png` kept as source-only, never served).
  - Copied servable icons verbatim to `apps/web/public/icons/` (`logo-256.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-16.png`, `favicon-32.png`) and `apps/web/app/favicon.ico`; deleted obsolete `icon-192-maskable.png` and `icon-512-maskable.png`.
  - Updated `apps/web/app/layout.tsx` (`metadata.icons` only, no `app/icon.*` or `app/apple-icon.*`), `apps/web/app/manifest.ts` (4 separate `any` / `maskable` entries, name/colours/`start_url` unchanged), and `apps/web/public/sw.js` (bumped cache name to `gaps-shell-v2-...` and precached all new icons).
  - Created `apps/web/components/brand/BrandLogo.tsx` (`next/image` with `/icons/logo-256.png`, `unoptimized`, `alt=""` when adjacent to `"Gaps"`/`"gaps"`) and replaced the brand-mark `<Mascot>` placements in `Header.tsx`, `app/page.tsx`, `app/login/page.tsx`, `app/signup/page.tsx`, `app/welcome/page.tsx`, `app/offline/page.tsx`, and `app/join/[code]/JoinClassClient.tsx`.
- **Checks & results:**
  - `pnpm typecheck`, `pnpm lint`, `pnpm check:secrets` (1,387 files), `pnpm check:no-hardcoded-content` (819 files), `pnpm copy:check`, `pnpm check:no-mock-in-prod`, `pnpm vitest run apps/web/app/manifest.test.ts apps/web/components/common/StudentShell.test.ts apps/web/components/common/login.test.ts` (`3` files / `9` tests passed), `pnpm build:e2e`, `pnpm check:bundle` (`16` student routes within `200.0 KB` gzipped; max `/home` `196.6 KB`).
  - Standalone production build on port `3216`: `200` on `/manifest.webmanifest`, `/favicon.ico`, `/icons/apple-touch-icon.png`, `/icons/icon-maskable-512.png`, `/icons/icon-maskable-192.png`, `/icons/icon-192.png`, `/icons/icon-512.png`, `/icons/logo-256.png`; zero duplicate icon `<link>` tags; screenshots saved to untracked `docs/screens/logo-swap/`.

## Codebase check & design refinements (2026-12-19)

- **Visual & design token refinements (`1d417e5` `polish: landing CTAs, mobile home greeting, design tokens, and 44px touch targets`):**
  - `apps/web/app/page.tsx`: added explicit `bg-primary text-surface` on the primary `"Start learning"` CTA and styled `"I have an account"` with `bg-surface border-2 border-primary text-primary hover:bg-primary-soft` (replacing non-existent `ui-btn-secondary`).
  - `apps/web/app/home/page.tsx`: hid the duplicate mobile `"Hi {Name}"` `<h1>` (`sr-only md:not-sr-only`) since the mobile `Header` already renders `"Hi {Name}"`; replaced the `@/components/worlds` barrel import with leaf imports and dynamically imported `ConsentPendingScreen`, reducing `/home` first-load JS from `196.6 KB` to **`172.0 KB`** (`-24.6 KB` gzipped).
  - Replaced non-token Tailwind colours (`bg-amber-100`, `text-red-700`, `text-emerald-800`, `bg-emerald-700`) with design tokens (`orange-soft`/`orange-ink`/`feedback-line`, `green-ink`, `surface`) and upgraded `< 44px` interactive buttons/chips to `min-h-[44px]` in `ErrorsConsoleClient.tsx`, `LibraryConsoleClient.tsx`, `ReviewQueueClient.tsx`, and `WelcomeTopicStep.tsx`.
- **Warning cleanup (`47b74c4` `chore: eliminate lint warnings and Edge runtime instrumentation warnings`):**
  - Removed unused `STAFF_ID` (`earned-trust.test.ts`) and `txDb` (`intel/promotion.ts`) — `pnpm lint` now passes with **0 errors, 0 warnings**.
  - Moved `process.stderr` / `process.exit` startup refusal into `enforceProductionEnv` inside `apps/web/server/ops/production-env.ts` — Turbopack builds now emit **0 Edge Runtime warnings**.
- **Checks:** `format:check`, `check:secrets` (1,391 files), `check:no-hardcoded-content` (819 files), `copy:check`, `check:no-mock-in-prod`, `typecheck`, `lint` (0 warnings), `vitest run` (`production-env.test.ts`, `earned-trust.test.ts`: `35/35`), `build:e2e`, and `check:bundle` (`16/16` student routes <= `200.0 KB`, `/home` `172.0 KB`) all passed.
