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
