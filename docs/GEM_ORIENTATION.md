# Gem Orientation Note (1–13 Dec 2026)

Prepared on 2026-12-13 in `~/Desktop/GAPS-Gem-wt` (`gem/work`, branched from `feat/intel` at `5eb7d49`). Clau's checkout `~/Desktop/GAPS-Gem` was not modified.

---

## 1. Snapshot (13 Dec 2026)

- **Clau's folder (`~/Desktop/GAPS-Gem`):** branch `feat/intel` at `5eb7d49` (`docs: Session 16 build log, handoff and eval reports`), working tree clean (no uncommitted work left by Clau).
- **Worktrees:**
  - `/Users/gyan/Desktop/GAPS` — `e62b296` `[main]`
  - `/Users/gyan/Desktop/GAPS-Gem` — `5eb7d49` `[feat/intel]`
  - `/Users/gyan/Desktop/GAPS-Gem-wt` — `5eb7d49` `[gem/work]` (created for Gem)
- **Branches (`refs/heads/`):**
  - `feat/intel` — `2026-12-07 16:06:20 +0530`
  - `feat/worlds` — `2026-11-30 05:31:17 +0530`
  - `intel/prep` — `2026-11-30 00:02:39 +0530`
  - `codex/gem-open-topic` — `2026-11-26 12:51:46 +0530`
  - `main` — `2026-11-16 02:48:08 +0530`
  - (`wip/gem-paused-2026-12-01` and `wip/gem-uncommitted-2026-12-01` are no longer in `refs/heads/`.)

---

## 2. Timeline (1–13 Dec)

| Item                                                                                                                          | Status                   | Commits / Notes                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stabilise (1 Dec: Node pin, D-I1–D-I5, brief)                                                                                 | **Landed**               | `5585d40`, `8582c9a`, `4af4f1f`                                                                                                                               |
| I7 takeover (Explore, practice track, Console, legacy removal)                                                                | **Landed**               | `ff2f6ec`, `d66e69a` (plus pre-rebase `1d48253..a92add7` noted in `BUILD_LOG.md`)                                                                             |
| I7 follow-ups (test reconciliation, 1 registry, ≤200 KB, staff sign-in/TOTP, learner lock, copy review, secrets, DB timeouts) | **Landed**               | `a4c067a`, `61c3d73`, `521048a`, `824074e`, `c083b88`, `38df051`, `4c0311b`, `3752da7`, `5482bc3`, `ab98ac9`                                                  |
| Class join & follow-ups F1–F7 (4 Dec)                                                                                         | **Landed**               | `97d3522`, `41aab06`, `8dbffc0`, `d714f53`, `db8c8e0`, `14ca0bb`, `4bf4733`, `48c770c`, `da129b5`, `9d089ab`, `b8e37d9`, `471ba45`, `b5992f0` (`0009`–`0011`) |
| Engine E1: earned trust                                                                                                       | **Landed**               | `2a5c333`, `764a786`, `50228c5`, `1a4abbc`, `4567d08`, `1d663bf` (`0012`–`0014`)                                                                              |
| Engine E2: ISOQUANT model pair & ₹2,000 budget                                                                                | **Landed**               | `981989a`, `0862792`, `c472043`, `e01ac6e`, `f9c9bba`, `978cd1b`, `63ed885` (`0015`–`0017`)                                                                   |
| Engine E3: two topic tiers, guardrails, under-13 search, adult tone                                                           | **Landed**               | `4baa1ca`, `c8a483f`, `ba460d9`, `3fc7226`, `c953fdd`, `9e33816`, `6076ee7`, `3c9249a` (`0018`–`0020`)                                                        |
| Engine E4 & E5: deletion, Solve eligibility & chat, assign worlds                                                             | **Landed**               | `c7fc198`, `51414c2`, `ef479ed`, `337d814`, `85ed19e`, `ef85881`, `da865a6`, `0047253` (`0021`–`0023`)                                                        |
| I8 simulator & I9 hardening + Sessions 6–9                                                                                    | **Landed**               | `d6aebac` (`0024`), `3c81469`..`266ff9a`, `5ccb2aa`..`0dce8e4`, `f4a2542`..`8f4be74`, `e5c2131`..`f6d3a07`, `29d06be`, `0a6d603`                              |
| MariaDB audit, Session 10 deploy kit, Sessions 11–14 (ISOQUANT, review queue, staff disable, usage/credit)                    | **Landed**               | `40002d2`, `95c09b6`..`105117d`, `633a927`..`8111b67`, `9eadf16`..`f6f97ba`, `2f7c2ce`..`e674fb6`, `eebfb70`..`7e500b2` (`0025`–`0031`)                       |
| Sessions 15–16: premade topic catalog (141 CBSE/NCERT Ch. 6–10) & Content Standard v1                                         | **Landed**               | `d76cf5b`..`7f5fe0e`, `72bae1d`..`295d80d` (`0032`–`0036`)                                                                                                    |
| "My school" (7 Dec: `/school`, School/Beyond-school shelves, school-anchored Quest, picked-up-elsewhere)                      | **Partly / Not started** | Spine `content/catalog/plan.csv` exists (`draft`, Session 15); `/school`, shelves, anchored Quest & links are **not started**                                 |
| Teaching method v1 (Show–Guide–Solo Phases 1–2)                                                                               | **Not started**          | No `knowledgeType`, no method registry, no pack v2 schema, no rules R1–R6                                                                                     |
| Logo swap / PWA install                                                                                                       | **Not started**          | No logo swap commits or PWA manifest/SW in `apps/web`                                                                                                         |
| Google sign-in, open sign-up, first run, Worlds rebuild, class join                                                           | **Landed (earlier)**     | `2be75d8`, `b3ebcaf`, `2a2e45c` (29–30 Nov); `146a925` (30 Nov); `97d3522`..`d714f53` (4 Dec) — committed under Gyanaranjan Samal before Clau's follow-ups    |

---

## 3. System Architecture & Data

- **One of everything (`§A20.5`):**
  - Registry: `packages/registry/src/index.ts` (40 components in `packages/registry/src/components/`).
  - Renderer: `apps/web/components/screen/Screen.tsx` (+ `components/screen/components/*`).
  - Planner: `packages/ai/src/pipelines/planner.ts` + `apps/web/server/intel/{planner,plan-store,shadow}.ts`.
  - Author pipeline: `packages/ai/src/pipelines/author.ts` + `apps/web/server/intel/{author,promotion,disputes}.ts`.
  - Gateway: `apps/web/server/ai/gateway.ts` (`checkStudentAiPermission`, `checkPlannerAiPermission`, `createModelCaller`).
  - Engine & referee: `apps/web/server/session/engine.ts`, `packages/intelligence/src/{referee,interpreter,rules-compiler,envelopes,caps,assistance,refs,snapshot,situations}.ts`.
  - Graders: `packages/domain/src/verify/{exact,keyed,quantity,expression}.ts`, `packages/domain/src/pattern.ts`.
  - Evidence & beliefs: `packages/domain/src/belief.ts` (strict explicit `E1` only), `packages/db/src/replay.ts`, `apps/web/server/intel/{trust-store,trust-eval,replay-e2}.ts`.
- **Routes:**
  - Student: `/`, `/login`, `/signup`, `/welcome`, `/home`, `/worlds`, `/worlds/new`, `/worlds/[worldId]`, `/map`, `/play`, `/session`, `/solve`, `/profile`, `/join/[code]`, `/account/restore` (`/learn`, `/gapmap` redirect).
  - Staff/Teacher: `/staff-login`, `/teacher`, `/teacher/cohorts/[id]`, `/console`, `/console/{catalog,classes,components,intel,invites,packs,plans,review,staff}`.
- **Database (`0036_content_standard_kit.sql`):**
  - Core tables in `packages/db/src/schema.ts`: `users`, `cohorts`, `class_memberships`, `consent_records`, `courses`, `chapters`, `concepts`, `worlds`, `class_world_assignments`, `templates`, `item_instances`, `lesson_plans`, `learning_sessions`, `attempts`, `events`, `concept_beliefs`, `student_state`, `decision_traces`, `quests`, `boss_battles`, `sparks_ledger`, `solve_threads`/`solve_messages`, `flags`, `topic_checks`, `llm_calls`, `ai_budget_months`, `jobs`, `content_packs`, `pack_items`, `pack_item_trust_events`, `class_item_approvals`, `disputes`, `catalog_topics`, `content_reviews`.
  - **Evidence connection:** `attempts.evidence_grade` is `NOT NULL` with no default (`E1 | E2 | E3`). Only `E1` (reviewed T1 content or graduated/computed/promoted/class-approved items) enters `beliefReducer` → `concept_beliefs`. `E2` feeds `practice_status` (`explored | practising | confident`) and planner signals.
- **Session flow:**
  - Rules mode (`intel_mode = off` / `disabled`): `engine.ts` starts a session under `learnerLockStatement` (ending any prior active session), compiles `compileRulesPlan`, resolves `$item` / `$hint` via `screen-resolver.ts`, computes assistance from rendered components (`I18`), grades deterministically in `packages/domain`, writes `attempts` + `decision_traces` + `sparks_ledger`.
  - Mock planner (`intel_mode = on`, `LLM_PROVIDER=mock`): `plan_ahead` job produces and validates (`V01–V17`) a `LessonPlan` per `(student, world)` (`<= 1` repair, else rules). Active session switches at beat boundaries (`<= 2` replans/session). Answers never touch a model (`I10`).
- **Key settings & flags:** `LLM_PROVIDER` (`disabled | mock | isoquant | openai | groq`), `cohorts.intel_mode` & `feature_flags.individual_intel_mode` (`off | shadow | on`), `SIGNUP_MODE` (`open | invite`), `LEARNER_AGE_POLICY` (`open | adult_only`), `AI_PERSONALIZATION_MIN_AGE` (`13`), `TRUST_GRADUATION_MIN_ANSWERS` (`30`), `TRUST_GRADUATION_MIN_DISTINCT_LEARNERS` (`15`), `TRUST_GRADUATION_MIN_DISCRIMINATION` (`0.2`), `TRUST_GRADUATION_MIN_P` (`0.15`), `TRUST_GRADUATION_MAX_P` (`0.97`), monthly AI cap ₹2,000 + `CATALOG_BUDGET_INR` ₹1,500, `DB_LOCK_TIMEOUT_MS` (`5000`), `DB_STATEMENT_TIMEOUT_MS` (`30000`).
- **Gate (`pnpm verify`):** `check:node` (22.23.5) → `check:secrets` → `typecheck` → `lint` → `format:check` → `content:check` → `check:no-hardcoded-content` → `copy:check` → `check:no-mock-in-prod` → `test:db:prepare` → `test` → `build:e2e` → `check:bundle` (≤200 KB student routes) → `test:e2e` → `test:db:audit` → `content:undemonstrable`. `pnpm verify:intel` runs the 2000-session simulator separately.
- **Key day & H6:** Waiting on ISOQUANT API key + confirmed written no-retention terms (`PROVIDER_TERMS_*`, H6), `pnpm ai:ping`, `pnpm intel:eval` with real models, `plan.csv` founder check, and `pnpm catalog:build` for real.

---

## 4. Phase 3 Readiness (Show–Guide–Solo Components)

Phases 1–2 (`knowledgeType`, method registry record, pack v2 / `TopicFileSchema` v2, rules R1–R6) have **not landed**, so backend data for these components does not exist yet:

| Component                               | Host / New                                                       | Backend Data Needed                                       | Status                                          |
| --------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------- |
| 1. Worked-model stepper with blanks     | Extend `worked_example.stepper` (or new `worked_example.blanks`) | Step blanks, choices/reason options, deterministic keys   | **Blocked on pack v2** (build against fixtures) |
| 2. Text reader with sentence picking    | New (`reading.passage` / `input.sentence_pick`)                  | Passage broken into `sentenceId`s + claim/evidence keys   | **Blocked on pack v2**                          |
| 3. Good-vs-weak compare                 | New (`compare.exemplars` / extend `explain.refutation`)          | Good vs weak exemplar pair + comparison prompt/key        | **Blocked on pack v2**                          |
| 4. Answer + reason pairs                | New (`input.answer_reason` or compound `item.card` mode)         | Dual answer + reason options, paired grading rule         | **Blocked on pack v2**                          |
| 5. Checklist and if–then plan card      | New (`plan.checklist` / `reflect.if_then`)                       | Checklist items + if–then cue/action slots                | **Blocked on pack v2**                          |
| 6. Off-app task and check-in card       | New (`task.offline_checkin`)                                     | Task prompt, safety note, self-report check-in state      | **Blocked on pack v2**                          |
| 7. Minimal animation parts (motion-kit) | New (`visual.motion` / `VisualInline` extension)                 | Declarative part rigs + timeline keyframes (no AI shapes) | **Blocked on scene-rig schema**                 |

---

## 5. Worktree Baseline (`~/Desktop/GAPS-Gem-wt`)

- `pnpm exec node -v`: `v22.23.5` (`pnpm check:node` passed; note raw shell `node -v` is `v26.7.0`).
- `pnpm install`: passed (1.8 s).
- `pnpm typecheck`: passed across all workspaces.
- `pnpm lint`: passed (0 errors; 2 pre-existing warnings in `apps/web/server/earned-trust.test.ts` and `apps/web/server/intel/promotion.ts`).

---

## 16 Dec status

### 1. Snapshot & branches

- **`~/Desktop/GAPS-Gem` (Clau, read-only):** branch `feat/intel` at `5eb7d49` (2026-12-07), working tree clean.
- **`~/Desktop/GAPS-Gem-wt` (Gem):** branch `gem/work` at `b4e43ca` (2026-12-15), untracked local-only files: `docs/DEMO_REVIEW_SHEET.md`, `docs/screens/`.
- **Worktrees:** `/Users/gyan/Desktop/GAPS` (`e62b296`, `main`), `/Users/gyan/Desktop/GAPS-Gem` (`5eb7d49`, `feat/intel`), `/Users/gyan/Desktop/GAPS-Gem-wt` (`b4e43ca`, `gem/work`).
- **Branch drift:** `gem/work`, `demo`, and `origin/demo` are identical at `b4e43ca` (`git log gem/work..demo` and `demo..gem/work` are both empty). `origin/hostinger-deploy` is at `b4bef75` (`bundle b4e43ca...`). `feat/intel` has 0 commits since 13 Dec.

### 2. What landed since 13 Dec

| Item                                                                                                                  | Status                                   | Commits / notes                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. S1 Part 0 (`AGENTS.md` updated)                                                                                    | Not started                              | —                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2. S1 Part 1 (Content Standard v2, `docs/content-templates/`)                                                         | Not started                              | `docs/CONTENT_STANDARD.md` is still v1                                                                                                                                                                                                                                                                                                                                                                                         |
| 3. S1 Part 2 (`fixtures/content-v2/`)                                                                                 | Not started                              | Directory does not exist                                                                                                                                                                                                                                                                                                                                                                                                       |
| 4. S1 Part 3 (6 Show–Guide–Solo item components + `/console/components`)                                              | Not started                              | `/console/components` exists from I3 for existing registry components only                                                                                                                                                                                                                                                                                                                                                     |
| 5. Demo Prompt A (5 library topics, all v1, 3 concepts × 16 questions = 48 each, no boss)                             | Landed (5 must-haves; 2 stretch skipped) | `1048269` (Physical & Chemical Changes, ch 5), `c6fd9df` (Heat, ch 3), `3037ab7` (Motion & Time, ch 9), `dbf6429` (Our Solar System, no chapter), `e93b3de` (Money basics, no chapter); wire-up `7021619`, `b1f1140`, `6bddeac`                                                                                                                                                                                                |
| 6. Demo Prompt B (delegated review flip, Hostinger deploy kit, `demo:reset`, `DEMO_SCRIPT.md`, CI `hostinger-deploy`) | Landed                                   | `14113f6`, `cd49896`, `21ef287`, `51c789b`, `42e90c0`, `90b2e31`, `65c3f55`, `e11a76d`, `922e6a1`, `989bd77`, `b4e43ca` (review recorded via `content_reviews` in `demo:reset` as `agent-check (founders delegated, 14 Dec 2026)`; `plan.csv` rows stay `draft`; Node `check-node.mjs` already allows any `22.x`; DB pool `DB_POOL_MAX=10`; CI uses `nodeLinker: hoisted` + moves `node_modules` into `apps/web/node_modules`) |
| 7. My school (`/school`, School/Beyond-school shelves, school-anchored Daily Quest)                                   | Not started                              | Only `content/catalog/plan.csv` (143 Class 6–10 syllabus rows) exists                                                                                                                                                                                                                                                                                                                                                          |
| 8. Logo swap, PWA install                                                                                             | Not started                              | —                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9. Session 2 (`method-1.0` arc, R1–R6, twin serving)                                                                  | Not started                              | Blocked on Session 1                                                                                                                                                                                                                                                                                                                                                                                                           |

### 3. Health of `gem/work`

- Shell `node -v`: `v26.7.0`; `pnpm exec node -v`: **`v22.23.5`**; `pnpm check:node`: **PASS**.
- `pnpm install --frozen-lockfile`: **PASS** (48ms).
- `pnpm typecheck`: **PASS** (all 8 packages + `apps/web`).
- `pnpm lint`: **PASS** (0 errors, 2 pre-existing warnings).
- `pnpm content:check`: **PASS** (42 curated templates × 500 seeds; 143 catalog plan rows; 5 committed v1 catalog topic files; 0 v2 files; 4 curated lessons marked draft in files).
- `pnpm check:no-hardcoded-content`: **PASS** (730 files).
- `pnpm copy:check`: **PASS** (`en.json`, `en.console.json`, message groups, 105 Worlds UI files).
- `pnpm check:bundle`: **PASS** (16 student routes ≤ 200.0 KB gz; max `/` 184.3 KB).

### 4. Safety

- **`COOKIE_INSECURE`:** Read only in `apps/web/server/auth/service.ts:78` (and tested in `oauth-state.test.ts`). Not in any committed `.env*` file, not in `docs/HPANEL_ENV.local.md`, not in `.github/workflows/hostinger-bundle.yml`. Mentioned only in `docs/DEMO_SCRIPT.md` line 5 (laptop LAN plain-HTTP start command) and `docs/AGENT_HANDOFF.md`.
- **Local secret/account files:** `.env.demo.local`, `docs/DEMO_ACCOUNTS.local.md`, and `docs/HPANEL_ENV.local.md` are all gitignored and have **0 commits** across all branches (`git log --all`).
- **Secret scan:** `pnpm check:secrets` **PASS** (1,250 tracked files clean). Full source-branch history scan found **0** Google client secrets, real `SESSION_SECRET`s, API keys, private keys, or Supabase DB URLs (only local dev `localhost` defaults in `.env.example`).
- **Production guards:** `CONTENT_SERVE_DRAFTS=false` serves only `content_reviews`-approved content; `assertDemoSeedAllowed` refuses `NODE_ENV=production` unless `SEED_DEMO=true` (demo instance only); `pnpm demo:reset` refuses without `SEED_DEMO=true`.

### 5. Session 2 readiness

- **Status: BLOCKED** — Session 1 has not started. Missing: `content: standard v2 for Show–Guide–Solo`, `registry: Show–Guide–Solo item components`, `fixtures/content-v2/`, and all S1 engine hooks (role-based serving, B/C fade, R3 spare, twin serving, peek-as-help).
- **Drift:** `demo` and `gem/work` are already aligned at `b4e43ca` — no cherry-picking needed.
- **Upgrading the 5 demo topics from v1 to v2:** All 5 are v1 (`standard: 1`). Upgrading each to v2 requires adding `knowledgeType` per concept, worked-model block (A, B, C, spare with fade blanks), role tags (`probe`, `why`, `guided`, `solo`, `review`, `errorSpot`, `challenge`), `variantGroup` twin pairs, and reflection/checklist/off-app blocks where required (~20–30 min per topic once v2 schema + `content:check` land).

### 6. Open items since 13 Dec

- **Founder decision:** Replace delegated `agent-check` review on the 5 demo topics with a real founder review (and wipe/rotate the demo instance + remove `SEED_DEMO=true` after the 15 Dec demo).
- **Founder decision:** Decide whether catalog / T3 library worlds should support Boss Battles (currently `computeWorldBossInfos` checks curated T1 templates only).
- **Engineering:** Run Session 1 (Content Standard v2 + 6 Show–Guide–Solo item components + `fixtures/content-v2/`).
- **Engineering:** Run Session 2 (`method-1.0` arc, R1–R6, twin serving, planner bounds).
- **Engineering:** Upgrade the 5 demo library topic files from v1 to v2 once Session 1 lands; optionally add stretch topics #6 (Light) and #7 (Coding).
- **Engineering:** Build "My school" (`/school`, School/Beyond-school shelves, school-anchored Daily Quest) and wire chapter links.
- **Engineering:** Revisit `docs/AGENT_HANDOFF.md` R35 (`COOKIE_INSECURE` documentation) and teacher CSV export if needed.

### 7. Post-demo clean-up (16 Dec)

- **C1 (Demo fixes):** `demo` (`b4e43ca`) was already an ancestor of `gem/work` (`0` commits on `demo` missing from `gem/work`, `0` cherry-picks needed, `0` skipped, `0` conflicts). Remote `demo` and `hostinger-deploy` branches can be safely deleted by the founder.
- **C2 (`2cab209` `safety: refuse insecure cookies outside LAN`):** `production-env.ts` refuses `COOKIE_INSECURE=true` on any `https://` `APP_BASE_URL`, on Hostinger (`HOSTINGER`/`H_PANEL`/`LSWS_EDITION`/`OPENLITESPEED`), or in `NODE_ENV=production` without the explicit `LAN_DEMO_HTTP=true` marker on a private RFC1918/loopback HTTP URL; regression tests added in `production-env.test.ts`; `COOKIE_INSECURE` restricted to Section 5 ("laptop over Wi-Fi only") of `docs/DEMO_SCRIPT.md`; absent from `.env`.
- **C3 (`fadbf9d` `content: demo topics back to draft until founders read`):** `scripts/demo-reset.ts` marks the 5 demo catalog topics `needs_changes` with note `"agent-check only, 15 Dec demo; needs founder read and v2 upgrade"` (hidden in production, playable in dev/test); `scripts/seed-demo-catalog.ts` skips unapproved demo topic attempts in production with a log line.
- **C4 (`aae9de7` `deploy: demo switches off by default`):** `.env.demo.example` sets `SEED_DEMO=false` (and `DB_TIMEOUTS_VIA=startup`); `pnpm demo:reset` refuses without `SEED_DEMO=true`; `.github/workflows/hostinger-bundle.yml` keeps `[main, demo]` trigger and sets no `COOKIE_INSECURE`, `SEED_DEMO`, or DB strings; added "After the demo" section to `docs/DEMO_SCRIPT.md`.
- **C5 (Local leftovers):** Deleted `docs/DEMO_ACCOUNTS.local.md` (0 commits in history); `.env.demo.local` untouched, gitignored, 0 commits in history; noted running `node` PID `82340` on port `3000` and `ssh`/Postgres on port `5432`.
