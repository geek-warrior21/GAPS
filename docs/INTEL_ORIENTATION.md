# Intelligence layer orientation

Written 2026-12-01 by the incoming intelligence-layer engineer (Clau) as the orientation task in
[INTEL_AGENT_BRIEF.md](INTEL_AGENT_BRIEF.md) §9. Docs only; no application code was changed.

**Baseline observed.** Branch `feat/intel`, HEAD `13d601c` ("intel I6: author pipeline, Explore
backend, evidence grades"). The worktree also holds **uncommitted work by Gem** (18 modified files,
untracked `packages/db/migrations/0007_evidence_grade_not_null.sql`, `0007_snapshot.json` and
`apps/web/app/fonts/`), which looks like I7 Part 0. Gem was still editing it while this was
written. Everything below describes HEAD unless marked **(uncommitted)**.

**`pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm verify` results** (Node v26.7.0 in the
shell, while the repo pins 22.23.5; nothing was fixed):

| Step                                                        | Result | Cause                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db:up`                                                     | fail   | A container named `gaps-postgres` already exists (compose project `gaps`, created from `/Users/gyan/Desktop/GAPS`). It is healthy on 5432. This worktree uses its own database, `gaps_gem_open_topic` (from `.env`) |
| `db:migrate`, `db:seed`                                     | pass   | All 8 migrations, including the uncommitted 0007, were already applied                                                                                                                                              |
| `typecheck`                                                 | fail   | Uncommitted `intel-author.test.ts` and `first-run-and-ai.routes.test.ts` reference fields the code does not have yet (`evidenceGrade` on the attempt result, `attemptsN`, `pairsReplayed`, `origin`)                |
| `lint`                                                      | fail   | Uncommitted `intel-author.test.ts:1958` is cut off partway through (`'}' expected`)                                                                                                                                 |
| `format:check`                                              | fail   | 5 uncommitted files                                                                                                                                                                                                 |
| `content:check`, `check:no-hardcoded-content`, `copy:check` | pass   |                                                                                                                                                                                                                     |
| `test` (run on its own)                                     | fail   | 912 passed, 1 failed, 6 skipped. The 2 failing files are the uncommitted ones above; no `.skip` was added                                                                                                           |
| `build`                                                     | fail   | Same type errors as `typecheck`                                                                                                                                                                                     |
| `test:e2e`                                                  | fail   | Could not start, because there was no standalone build                                                                                                                                                              |

`pnpm verify` stops at `typecheck`, so the later steps were run one at a time. Every failure traces
to uncommitted work. The I6 log entry records `pnpm verify` green at `13d601c` (914 tests). That has
not been re-checked on a clean tree.

## a) System model

Gaps has one source of truth: an append-only log of checked answers (`attempts`) and events. Code
grades every answer, never a model: `packages/domain` verifiers use exact BigInt rationals and exact
key matching. Each attempt carries an evidence grade:

- **E1** is verified evidence on reviewed (T1) content. Only E1 reaches the pure belief reducer,
  which derives the five concept states per (student, concept).
- **E2** is evidence on generated, checked (T3) content. It feeds only the practice track
  (explored → practising → confident, never negative) and planner signals.
- **E3** is reflection. It feeds signals only.

Beliefs are projections: replaying evidence rebuilds them exactly. Everything a learner sees
(status, Sparks, progress) should trace back to those rows.

Teaching runs as a loop that never waits for a model. Each student event is classified into a
situation by the referee (`packages/intelligence`). Hard rules from rules-1.0 apply first. Otherwise
the interpreter (`nextStep`) takes the next beat or move from the session's stored plan, staying
inside that situation's action envelope and frequency caps. The screen resolver turns symbolic refs
(`$item`, `$hint.next`, …) into content on the server and strips keys (I9). It also computes
assistance from what is actually on screen (I18). The single `<Screen />` renderer draws only
registered components. If there is no plan, a rules-compiled plan gives the same loop with no AI,
so rules mode is a complete product (I15) and AI is an enhancement.

Models work only off the answer path, through jobs, and only through one gateway
(`server/ai/gateway.ts`). That gateway checks permissions, scrubs, moderates, calls the model,
checks the schema, runs guards and logs to `llm_calls`.

- **Planner.** It sees a strict, pseudonymous snapshot and writes a bounded `LessonPlan` per
  (student, world): 2–10 beats, at most 3 moves per situation, framing lines only. The validator
  (V01–V17) checks it, allows one repair, and otherwise falls back to the rules plan. `plan_ahead`
  runs at session end and daily. The runtime switches plans only at a beat boundary, with at most 2
  replans per session.
- **Author.** A typed topic passes consent, scrub and moderation, then the topic gate. The author
  then writes a shared T3 pack: concept map, items, hints, misconceptions. Two blind solvers, a
  critic and code checks must pass it, and its inputs contain no learner data (I14).
- **Promotion.** Educator promotion turns T3 into T1, re-grades past attempts to E1 and replays
  beliefs. Regrade is idempotent.

Exposure is controlled per cohort `intel_mode`, or the `individual_intel_mode` flag for learners
without a class: `off`, `shadow` (plans are made and dry-run, the learner gets rules) or `on`. Kill
switches, `AI_ZDR_CONFIRMED`, consent and budget gate every call. No API key exists yet, so every
role runs on topic-parameterised mocks tagged `[mock]`.

The rest of the product sits on top of this engine and is driven by data:

- Worlds: one course per world, each with its own focus, ConceptMap and Quick Check.
- Daily Quest and Boss Battles, which always run on rules plans.
- My Map.
- Sign-up and consent.

## b) Invariant table

Paths are relative to the repo root. "partial" means enforcement or proof exists but does not cover
the whole invariant.

| ID  | Enforced in                                                                                                                                                                                                                                                                                                                   | Proved by (file › test name)                                                                                                                                                                                                                                                                                                                                                                                                  | Status                                                                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | `packages/domain/src/belief.ts` `beliefReducer` / `replayBeliefs`; writers `server/session/engine.ts`, `server/intel/promotion.ts` (both under the per-learner lock, `server/session/learner-lock.ts`) → `packages/db/src/repos/student.ts` `upsertConceptBelief`                                                             | `packages/db/src/schema.test.ts` › "verifies replayed student beliefs match stored projections"; `apps/web/server/learner-serialisation.test.ts` › "concurrent attempts from two sessions in two worlds keep state_version gap-free, Sparks exact and beliefs equal to replay"                                                                                                                                                | partial: `upsertConceptBelief` accepts any row and seed inserts directly; replay equality catches drift, it does not prevent it. `server/lesson/service.ts` writer deleted (I7)     |
| I2  | `belief.ts` (`assistance === 0` only; `ELIGIBLE_BELIEF_MODES` excludes boss and diagnostic)                                                                                                                                                                                                                                   | `packages/domain/src/belief.test.ts` › "never promotes mastery from assisted attempts (invariant I2)"; `packages/domain/src/evidence-integrity.test.ts` › "boss and diagnostic attempts leave belief unchanged and do not contribute to mastery on later replay"; `apps/web/server/assistance.test.ts` › "Tutor hint -> correct answer is authoritatively marked assisted and cannot promote mastery"                         | covered                                                                                                                                                                             |
| I3  | `repos/student.ts` `recordAttempt`, `awardSparks`; unique indexes `attempts_session_client_idx`, `sparks_source_kind_idx`, `quests_student_date_idx`                                                                                                                                                                          | `packages/db/src/schema.test.ts` › "enforces attempt idempotency via unique (session_id, client_attempt_id)"; `apps/web/server/intel-runtime.test.ts` › "handles 10 parallel identical clientAttemptId submissions with 1 attempt, 1 sparks award, and 1 pedagogy update"; `apps/web/e2e/practice-flow.spec.ts` › "R19: retrying after a committed 200 response…"                                                             | partial: no route-level test retries a quest completion                                                                                                                             |
| I4  | `apps/web/server/auth/guard.ts` `requirePrincipal`; scoped `createStudentRepo(studentId, …)`                                                                                                                                                                                                                                  | `apps/web/server/worlds.routes.test.ts` › "enforces complete role & IDOR authorization matrix across every Worlds endpoint"; `apps/web/server/access-consent-errors.test.ts` › "scopes staff_admin to their own organisation on cohort and student routes"                                                                                                                                                                    | partial: only the Worlds routes have a full per-role matrix. Most of the 63 `route.ts` files are spot-checked                                                                       |
| I5  | `apps/web/server/ai/gateway.ts` `checkStudentAiPermission`, `checkPlannerAiPermission`, `createModelCaller`; `packages/ai/src/guards.ts` `scrubPii`                                                                                                                                                                           | `apps/web/server/first-run-and-ai.routes.test.ts` › "3. Tutor & dynamic curriculum go through gateway: 0 model calls when unpermitted, PII scrubbed when permitted"; `apps/web/server/intel-planner.test.ts` › "strips all PII/internal IDs from plan requests (I5, I16)…"; `packages/ai/src/guards.test.ts` › "removes known roster names"                                                                                   | covered, but each caller checks consent itself, not `createModelCaller`. The first test file is currently failing (uncommitted edits)                                               |
| I6  | Sources: plan text validator V13 (`packages/intelligence/src/validate/text.ts`) rejects URLs, markup, styles and code; C8 rephrase numeric-grounding guard (`packages/ai/src/guards.ts` `checkNumericGrounding`). Reveal policy: Solve With Me serves authored guided steps only; no route reaches `solve_parse`/`solve_step` | `packages/intelligence/src/core.test.ts` (V13 markup/code); `packages/ai/src/guards.test.ts` (numeric grounding); `apps/web/server/solve-reveal.test.ts` › "no route or server module reaches the AI Solve purposes (solve_parse / solve_step)", › "guided mode never states a final value for the learner's problem, arithmetic or word problem"                                                                             | partial: an AI Solve reveal policy is a follow-up because the AI chat is not reachable. `open-topic/validation.ts` deleted (I7)                                                     |
| I7  | `packages/ai` `DisabledProvider` default (`readAiEnv`, `getLlmProvider`); authored fallbacks                                                                                                                                                                                                                                  | `apps/web/server/adaptive-lesson.test.ts` › "when the provider is disabled, the whole journey runs cleanly on authored content"; `packages/ai/src/providers.test.ts` › "defaults to DisabledProvider when LLM_PROVIDER is unset or disabled"                                                                                                                                                                                  | partial: e2e relies on the default. No suite pins `LLM_PROVIDER=disabled` for the full loop                                                                                         |
| I8  | `repos/student.ts` `recordDecisionTrace`; `server/intel/shadow.ts`; `decision_traces.policy_version` / `trigger_event_id`                                                                                                                                                                                                     | `apps/web/server/intel-runtime.test.ts` › "routes /help through nextStep, logs decision_traces & assistance_source (ignoring spoof), and matches pedagogy replay"; `apps/web/server/intel-planner.test.ts` › "shadow mode stores status='shadow', writes decision_traces source='shadow', and never alters student steps"                                                                                                     | partial: `trigger_event_id` is nullable and `policy_version` defaults to `rules-1.0`. No test traces every belief change to an event                                                |
| I9  | `packages/contracts/src/step.ts` (`StepSchema` is `kind: "screen"` only), `ItemViewSchema`, `ResolvedScreenComponentSchema` superRefine; `server/intel/runtime-helper.ts` `buildResolvedItemPayload` / `normalizeItemViewForClient`                                                                                           | `packages/contracts/src/domain.test.ts` › "rejects answers, misconceptions, and template seeds inside ItemView (invariant I9)"; `packages/contracts/src/intel.test.ts` › "validates Step kind 'screen' and enforces I9 no secret keys on resolved content"; `apps/web/server/session.test.ts` › "starts a session and serves initial step without leaking answers"; `apps/web/server/acceptance.test.ts` (S1–S16, both modes) | covered (`server/lesson/redact.ts` deleted with the legacy path)                                                                                                                    |
| I10 | Runtime reads stored plans only: `server/intel/plan-store.ts`, `screen-resolver.ts`                                                                                                                                                                                                                                           | `apps/web/server/intel-planner.test.ts` › "…keeps 0 calls on /attempt & /help (I10)" (fetch spy); `apps/web/e2e/practice-flow.spec.ts` › "I10: live browser attempt and help endpoints trigger zero planner/repair model calls"                                                                                                                                                                                               | covered                                                                                                                                                                             |
| I11 | `packages/intelligence/src/validate/{structure,text}.ts` `validatePlan` (V01–V17); `packages/ai/src/pipelines/planner.ts` `runPlannerPipeline`                                                                                                                                                                                | `packages/intelligence/src/properties.test.ts` › "mutating a valid plan fails validatePlan with each expected error code V01..V17"; `packages/ai/src/planner.test.ts` › "falls back to rules after failed repair on ${fixture}"                                                                                                                                                                                               | partial: covers plans only. Open-topic steps (one retry, then a clean failure with no rules fallback), tutor and author output use other validators                                 |
| I12 | `validatePlan` V02/V06 (components), V03 (props), V04 (refs), V05 (envelope), V12 (answer leak), V13 (URL/PII text)                                                                                                                                                                                                           | `packages/intelligence/src/properties.test.ts` › "10,000 random event sequences never breach envelopes, caps, hard rules, preconditions, or assistance invariant I18"                                                                                                                                                                                                                                                         | partial: no explicit markup/style/code rejection (it relies on strict prop schemas), and no test feeds markup into a plan                                                           |
| I13 | `belief.ts` counts only `evidenceGrade === "E1"` (D-I1; `CheckedAttempt.evidenceGrade` is required, `null` never counts); `packages/intelligence/src/practice-reducer.ts`; `pedagogy-stats.ts`; `attempts.evidence_grade` NOT NULL, no default (0007); readers use `parseEvidenceGrade`, never `?? "E1"`                      | `packages/domain/src/belief.test.ts` › "property (D-I1, I13): random histories over every mode and grade E1/E2/E3/missing equal the reducer over explicit-E1 attempts only", › "never counts an ungraded attempt, in any mode"; `apps/web/server/intel-author.test.ts` › "satisfies invariant I13 property across arbitrary mixed E1 and E2 attempt histories"                                                                | covered (closed in Part 0A, commit `70d06f4`; audit counts in docs/BUILD_LOG.md)                                                                                                    |
| I14 | Typed inputs `AuthorTopicMapInput`, `AuthorPackInput`, `BlindSolverInput`, `CriticInput` (`packages/contracts/src/intel.ts`); `packages/ai/src/pipelines/author.ts`                                                                                                                                                           | `packages/ai/src/author.test.ts` › "I14 type-level & runtime test: C4-C7 input types contain zero learner fields"                                                                                                                                                                                                                                                                                                             | covered                                                                                                                                                                             |
| I15 | `packages/intelligence/src/rules-compiler.ts` `compileRulesPlan`; one renderer for every mode                                                                                                                                                                                                                                 | **Proof (I7 Part 0B):** `apps/web/server/acceptance.test.ts` › "V0.1 acceptance S1–S16 (SPEC §26 + Appendix H)" runs all 16 scenarios twice — rules mode (intel_mode off, LLM_PROVIDER=disabled) and mock planner on — 32 tests; ★ browser tests in `apps/web/e2e/acceptance.spec.ts` (S4, S12) and `apps/web/e2e/student-journey.spec.ts` (S1, S2, S32 = Spec S16)                                                           | covered                                                                                                                                                                             |
| I16 | `packages/contracts/src/intel.ts` `LearnerSnapshotSchema` (`.strict()`, plus string checks for emails, phones and timestamps); `packages/intelligence/src/snapshot.ts` `buildSnapshot`                                                                                                                                        | `packages/contracts/src/intel.test.ts` › "rejects every forbidden PII / unknown field and unsafe ID on LearnerSnapshot (§B3)"; `packages/intelligence/src/core.test.ts` › "strips all PII, names, classes, phone numbers, free-text answers, and internal IDs (canary test)"                                                                                                                                                  | covered                                                                                                                                                                             |
| I17 | `apps/web/server/open-topic/topic-gate.ts` `runTopicSafetyGate` (called from `worlds/service.ts`, the only topic entry point after I7)                                                                                                                                                                                        | `apps/web/server/first-run-and-ai.routes.test.ts` › "4. Topic safety check tests all 5 outcomes, moderation short-circuit, flag visibility, and zero raw typed text leaks"; `apps/web/server/worlds.routes.test.ts` (blocked `POST /worlds { topicText }`: 0 courses, 0 worlds, only `topic_gate` reaches the provider, exact blocked copy)                                                                                   | covered                                                                                                                                                                             |
| I18 | `packages/intelligence/src/assistance.ts` `computeAttemptAssistance`, used by `server/intel/screen-resolver.ts`                                                                                                                                                                                                               | `packages/intelligence/src/core.test.ts` › "enforces I18 assistance computation strictly from rendered components"; `apps/web/server/intel-runtime.test.ts` › "routes /help through nextStep, logs decision_traces & assistance_source (ignoring spoof)…"                                                                                                                                                                     | covered (the contract still accepts a client `assistanceLevel`; the server overrides it)                                                                                            |
| G1  | `scripts/check-no-hardcoded-content.ts` + `scripts/guards/no-hardcoded-content.ts`, run as `check:no-hardcoded-content` in `pnpm verify`. It scans `apps/web`, `packages/{contracts,intelligence,registry}`, `packages/domain/src/policy`                                                                                     | `scripts/guards/guards.test.ts` › "fails a generic module that embeds a concept id or a topic word", › "passes the same text in content, tests and comments, and generic code without it"                                                                                                                                                                                                                                     | covered; exemptions after I7: `app/dev/`, `e2e/`, `components/math/`, `Frac.tsx`, `server/tutor/`, prompts, content (the `teaching/`, `lesson/`, `open-topic/` exemptions are gone) |
| G2  | `scripts/copy-check.ts` + `scripts/guards/copy.ts`, run as `copy:check` in `pnpm verify`. It scans `messages/en.json` and 52 student UI files (Home, Worlds, Map, Play, Solve, Profile, Session, `components/{worlds,screen,session,profile,gapmap}`)                                                                         | `scripts/guards/guards.test.ts` › "fails negative or subject-specific learner copy and a missing namespace", › "passes gentle copy and exactly the two D-I4 AI-made labels, but not a near variant", › "ignores a forbidden word only when the literal is an === / !== operand (an API enum)"                                                                                                                                 | covered                                                                                                                                                                             |

**I13 hole: closed (2026-12-01, Part 0A).** The reducer counts only an explicit `E1`; `CheckedAttempt.evidenceGrade` is required and `null` never counts (D-I1); the `?? "E1"` readers and the pre-0005 replay branch are gone; the backfill regrades unpromoted `E1` on generated content. Audit on this database: `nullsBeforeMigration=0`, `e1OnGeneratedRegraded=0`, `beliefsChanged=0`, `learnersAffected=0`.

## c) One of everything

| Role            | The one implementation                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry        | `packages/registry/src/index.ts` (40 component specs in `components/`, `prompt-menu.ts`)                                                                      |
| Renderer        | `apps/web/components/screen/Screen.tsx` (`registry-map.tsx`, `error-boundary.tsx`)                                                                            |
| Planner         | `packages/ai/src/pipelines/planner.ts` + `apps/web/server/intel/planner.ts` (+ `shadow.ts`, `plan-store.ts`)                                                  |
| Author pipeline | `packages/ai/src/pipelines/author.ts` + `apps/web/server/intel/author.ts` (+ `promotion.ts`, `disputes.ts`)                                                   |
| Gateway         | `apps/web/server/ai/gateway.ts` (`createModelCaller` is the only caller of `provider.generate`, apart from the budget wrapper in `packages/ai/src/budget.ts`) |

Leftover pre-intel modules still present:

| Module                                                                                                            | Duplicates                                                                          | Still used by                                                                      | INTEL_PLAN phase                                                          |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `apps/web/components/session/{item-registry,feedback-registry}.tsx`, `VisualViewer.tsx`                           | Registry / renderer                                                                 | `SessionPlayer.tsx`, `TutorPanel.tsx`                                              | Convert in I3, prune in I7 (I3 left them in place)                        |
| `apps/web/components/lesson/{sandbox-registry,LessonPlayer,LessonActivityRenderer}.tsx`                           | Registry / renderer                                                                 | `/lesson/[lessonId]`, `/dev/open-topic`, `/dev/lesson-planner`                     | Delete in I7                                                              |
| `apps/web/components/play/play-registry.tsx`                                                                      | Registry                                                                            | `/play`, `/worlds/[worldId]`                                                       | Convert in I3 (still a separate registry)                                 |
| `stepFormat: "legacy"` / `?legacy=1` (`session/engine.ts`, `intel/runtime-helper.ts`)                             | Renderer path                                                                       | 7 legacy Vitest suites                                                             | Delete in I7                                                              |
| `apps/web/server/teaching/*` (10 files)                                                                           | Parallel lesson engine                                                              | `lesson/service.ts`, `open-topic/*`, `/api/v1/dev/teaching-engine/*`               | Delete in I7                                                              |
| `apps/web/server/lesson/{service,redact,planner-source-pack,planner-validator}.ts`                                | Planner / validator / lesson runtime                                                | `/api/v1/lessons/*`, `/api/v1/curriculum/*`, `/api/v1/dev/lesson-planner/generate` | Delete in I7                                                              |
| `apps/web/server/open-topic/*` except `topic-gate.ts`                                                             | Model caller + author + runtime (`engine.ts` calls a model through `TextGenerator`) | `/api/v1/open-lessons`, `/api/v1/dev/open-topic/*`                                 | Delete in I7                                                              |
| `apps/web/server/tutor/{service,context,policy}.ts`                                                               | Separate prompt path (still uses the gateway)                                       | `/api/v1/sessions/[id]/tutor`                                                      | Convert in I5–I7                                                          |
| `apps/web/server/runtime-policy.ts`, `OPEN_TOPIC_STUDENT_ENTRY`                                                   | Content-serving policy                                                              | lesson, teaching, open-topic                                                       | Convert in I6; retire the flag in I7                                      |
| `packages/ai/src/providers/mock-demo-fixtures.ts`                                                                 | Mock                                                                                | open-topic demo                                                                    | Prune in I7                                                               |
| `packages/content/src/lessons/registry.ts` (fixed `LessonPlan` shell)                                             | Curriculum source                                                                   | `session/engine.ts`, `lesson/service.ts`, dev planner route                        | Delete shell in I7                                                        |
| Routes `/api/v1/{lessons,open-lessons,curriculum}/*`, `/api/v1/dev/{lesson-planner,open-topic,teaching-engine}/*` | Parallel APIs                                                                       | the modules above                                                                  | Delete in I7 (`dev/*` is not named in the plan; it goes with its modules) |

**Update, 2026-12-01 (I7 and its follow-ups).** Every leftover in the table above is gone except `server/tutor/*` (converted: rules-only `tutor.chat`, through the gateway), `server/runtime-policy.ts` (kept: review and dev-tools policy) and `packages/content/src/lessons/registry.ts` (kept as curated data for the item fallback). I7 deleted the lesson, teaching and open-topic modules, the legacy `Step` path, the old routes and `mock-demo-fixtures.ts`. The follow-ups deleted `item-registry.tsx`, `feedback-registry.tsx` and `play-registry.tsx` (their elements are registry components drawn by `Screen`) and `server/dev-tools.ts`. `VisualViewer.tsx` remains as the visual primitive behind the `visual.*` components and `VisualInline`.

Already gone as planned: `teaching/llm-engine.ts`, `lesson/planner.ts`, `lesson/planner-fixtures.ts`
(I5), `server/dynamic-curriculum/*` (I6), and the `block`/`learn`/`gapmap` registries (I3).

## d) Brief versus repo

1. **§3 Models, "runtime prompts C1–C8".** C8 (`rephrase-1.1`) does not exist in
   `packages/ai/src/prompts/`; I7 adds it. `explain.rephrase` is registered as a component only.
   Both `map-1.0` (`topic-map.ts:36`) and `map-1.1` (`types.ts`) appear in the code.
2. **§3 Components, "the one registry and the one renderer".** This is not true yet: the
   `item`/`feedback`/`sandbox`/`play` registries, `VisualViewer`, `LessonPlayer` and the legacy
   `Step` path all remain (see c).
3. **§3 Auth, "staff TOTP".** No TOTP code exists (only redaction in `log.ts`). The handoff tracks
   this as R24.
4. **§2, "Teachers get a Class Overview; staff use the Pilot Console".** There is no teacher page
   and no `/api/v1/teacher/*` route. The only console page is `/console/components`. I7 adds
   `/console/{plans,packs,intel}`.
5. **§2, levels "just curious".** The stored value is `other`, rendered as "a curious beginner,
   plain English" (§A20.3).
6. **§5, one-of-everything module list.** It is stale: `llm-engine.ts`, `planner.ts`,
   `block-registry.tsx` and `server/dynamic-curriculum/*` are already deleted.
7. **§6, evidence grade.** "I7 Part 0 closes it with NOT NULL" understates the problem. The column
   is already NOT NULL at HEAD; the hole is `DEFAULT 'E1'`, plus the reducer and two readers
   treating a missing grade as E1. The uncommitted Part 0 closes it only partly (see b).
8. **§6 concurrency, "lock student_state FOR UPDATE; a stale stepSeq gets a 409".** Attempts lock
   with `pg_advisory_xact_lock(hashtext('session'), sessionId)` (`engine.ts:2212/3746/4174`). Stale
   or duplicate submissions get `409 ITEM_MISMATCH` / `ITEM_ALREADY_RESOLVED`, keyed on
   `itemInstanceId`, not `stepSeq`. No `student_state … FOR UPDATE` was found.
9. **§6 design, "fonts self-hosted".** At HEAD, `layout.tsx` uses `next/font/google`. Local fonts
   exist only in the uncommitted `apps/web/app/fonts/`. "Raw hex only in GoogleMark.tsx" also
   needs a footnote: the token definitions in `globals.css` are hex.
10. **§7 gate.** `pnpm intel:eval` does not exist yet (I8). `pnpm verify` runs `vitest run` without
    `--coverage`, so the 90% line threshold in `vitest.config.ts` is not enforced by the gate.
11. **§8, "about 50 choices in a decision register".** No such register is in the repo.
    `INTELLIGENCE.md` Part D has 8 rows and SPEC Appendix B has about 18.
12. **§9, `pnpm db:up`.** It fails in this worktree: a container name collision with the main
    checkout's compose project. The database is shared through that container, with a separate
    database per worktree.
13. **Node.** The shell has v26.7.0, but `.node-version` / `.nvmrc` pin 22.23.5, and `npx` refuses
    to run (`EBADDEVENGINES`).
14. **AGENTS.md is out of date against the brief.**
    - It says "Class 6–8 maths and science".
    - Its Workflow says "Do not stop to ask", while the brief says to stop and ask on product
      choices.
    - It names commits "phase N:", while the intel phases use "intel IN:".
    - Non-negotiable 6 lists only `ai_free_text`, with no `ai_personalization` or `intel_mode`.
    - It requires coverage on `packages/domain` only.
15. **AGENT_HANDOFF.md.**
    - It still says "Status: ACTIVE (Gem)", and Gem was active during this session.
    - "Current codebase context (at `b59aa39`)" and "Product direction … Class 6–8" are stale.
    - Its non-negotiable 1 describes the belief filter as `ELIGIBLE_BELIEF_MODES` rather than E1.
16. **The brief's own precedence rule.** It puts SPEC below INTELLIGENCE.md, while §A2 says
    "SPEC §10 + §12 + I10–I18 > this document". The two agree only if SPEC §12 (safety and privacy)
    is read as part of "invariants". This should be stated.

## e) Top 5 risks

1. **I7, deletion blast radius (one of everything versus parity).** I7 deletes `teaching/*`,
   `lesson/*`, most of `open-topic/*`, `LessonPlayer`, `?legacy=1` and 6 route groups. The 7 legacy
   suites, plus e2e S11–S25, exercise those paths. They are a large share of today's evidence for
   I2, I7, I9 and I15.
   _Mitigation:_ before deleting anything, list every assertion in the suites being retired and map
   it to a screen-format test. Port first, run green, and only then delete, in its own part commit.
   Grep for importers after each deletion.
2. **I7 Part 0, the evidence-grade hole stays half open.** The HEAD default is `'E1'`. The reducer
   and two readers treat a missing grade as E1, and the new property test fixes that behaviour in
   place.
   _Mitigation:_ make `evidenceGrade` required in the reducer's attempt type. Have the reducer skip
   (or throw on) `undefined` in every mode. Remove both `?? "E1"` fallbacks. Change the property
   test so that an undefined grade never counts. This needs your call, because it contradicts the
   uncommitted test (question 1).
3. **I8, a mock-only eval gives false confidence.** Mock plans are valid by construction, so "0
   violations" on 2,000 sessions mostly proves the mock. The last real-model run (2026-11-18) passed
   4 of 12 checks and completed 0 of 6 scenarios.
   _Mitigation:_ drive the simulator with an adversarial mock that mixes in every §B7/§B8 fault
   fixture at a set rate. Assert fallback rates, not just zero violations. Keep `shadow` as the only
   mode allowed after key day until `intel:gate` passes on real-provider data.
4. **I9, latency and the worker sharing a process with requests.** `session/engine.ts` is about
   4,200 lines. Each attempt takes a session advisory lock plus extra `nextMonotonicSessionTimestamp`
   round trips, and jobs run through an in-process worker. p95 ≤ 800 ms with a mock planner taking
   6–12 s is unmeasured.
   _Mitigation:_ add the 50-learner load harness early (end of I7), run the worker out of process,
   and switch timestamps to `clock_timestamp()` when that code is touched.
5. **Key day and process: data leaving Gaps, and a gate that cannot be reproduced.** Every curated
   item is still draft (0 reviewed), so "T1 = reviewed" is not true in practice. Minors can sign up
   (`LEARNER_AGE_POLICY=open`), and `ai-notice-v2` would send their pseudonymous signals to a
   provider. Two agents edited one worktree and branch at the same time, under a Node version the
   repo does not pin.
   _Mitigation:_ keep key-day tests on staff test accounts with `AI_ZDR_CONFIRMED` off for real
   learners. Allow one active agent per worktree, recorded in the handoff before editing. Pin Node
   22.23.5 and require a clean `git status` before running the gate.

## f) Questions for the founder

1. **(Blocks I7 Part 0.)** May an attempt with no evidence grade ever count toward beliefs? The
   brief says never. The uncommitted Part 0 test says it counts as E1 outside `explore`. I
   recommend never: reject the write, and skip the attempt in the reducer.
2. **(Blocks I7.)** I7 deletes the fixed authored lessons (`/lesson/[lessonId]`) and the open-topic
   predict–observe–explain loop. Learners lose those experiences unless they are first rebuilt as
   registered screen components. May they disappear in I7, or must they be ported first? I
   recommend porting only what the S-scenarios need and retiring the rest.
3. **(Blocks the I7 surfaces.)** What exact learner wording and mark should practice states and AI
   content carry? B9 proposes an outline plus an "AI-checked" icon and "Checked by AI, not yet by a
   teacher.", and `label.ai_made`. I recommend using B9's wording as written.
4. **(Blocks I7 Profile, and key day.)** Should under-18 learners without a class be offered
   `ai-notice-v2` (`ai_personalization`) while `LEARNER_AGE_POLICY=open`? Their pseudonymous
   signals would go to a model provider. I recommend not offering it to minors until verifiable
   parental consent ships.
5. **(Blocks I8 and I9 scope.)** Where is the decision register of about 50 choices? It is not in
   the repo. Could it be committed (for example as `docs/DECISIONS.md`) so phases can cite it?
