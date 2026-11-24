# Current engineering handoff

## Ownership and transfer status

- Updated: 2026-11-23, Asia/Kolkata.
- **Status: ACTIVE (Gem).** Gem has active ownership on branch `codex/gem-open-topic`.
- **Active owner: Gem** (local Mac workspace `/Users/gyan/Desktop/GAPS-Gem`).
- **Previous owner: Clau** (released; idle until Gyan explicitly returns ownership).
- **Current milestone completed:**
  - **Design System Foundation & Visual Redesign Tokens (`docs/DESIGN.md`, `apps/web/app/globals.css`, `apps/web/app/layout.tsx`, `apps/web/components/common/StatusPieIcon.tsx`):**
    - Authored canonical design specification `docs/DESIGN.md` defining color tokens, typography, shape/depth rules, fraction-pie status system, gentle copy rules, and prototype-to-standardized copy glossary.
    - Implemented CSS variables and Tailwind v4 `@theme inline` tokens for Ink, Surfaces, Primary Violet, Honey, Peach, Mint, Rose, and Keypad.
    - Integrated Google Fonts `Baloo_2` (display) and `Mukta` (body) with Latin and Devanagari subsets.
    - Replaced all legacy GapMap indicators with fraction-pie SVG icons accompanied by standardized student labels ("Not explored yet", "Let's work on this", "Getting there", "You can do this", "Locked in").
    - Cleaned out all legacy hex codes and color classes across `apps/web` (0 old hexes outside token declarations in `globals.css`).
    - Captured exact viewport screenshots at 1440x900 (Desktop) and 390x844 (Mobile) for Home and Lesson Player.
    - 100% verification gate passed: `pnpm verify` (typecheck, lint, format:check, content:check, db:migrate, db:seed, 62 test files / 530 unit tests, build, 67/67 Playwright e2e tests).
  - **Dynamic Curriculum Understanding Layer (`packages/contracts/src/dynamic-curriculum.ts`, `apps/web/server/dynamic-curriculum/`, `apps/web/app/api/v1/curriculum/dynamic/`, `packages/ai/src/providers/mock.ts`):**
    - Built the AI curriculum understanding layer to eliminate manual template authoring (`packages/content/src/templates/*.ts`).
    - **Topic Decomposition Engine (`decomposition.ts`):** Decomposes natural-language topics into pedagogical learning goals (intro, standard, challenge), prerequisites, misconception tags (with detection patterns and remediation advice), and recommended representations. Includes strict PII scrubbing (`scrubPii`) and deterministic domain fallbacks.
    - **Dynamic Item Generator (`item-generator.ts`):** Replaces static template authoring by generating interactive widget configurations (`sorting`, `number_line`, `independent_check`, `predict_and_observe`), 3-rung hint ladders (nudge, strategy, near-complete), parallel worked examples, and client-safe redacted views (`toClientItemView`, `serverGraded: true`) ensuring zero answer/misconception key leaks (Invariant #8). Validates arithmetic answer keys with BigInt rational math (`evaluateArithmetic`, Invariant #2).
    - **Semantic Reasoning Evaluator (`reasoning-evaluator.ts`):** Evaluates open-ended student explanations and predictions against rubrics, identifies strengths and misconceptions, and enforces gentle tone sanitizer (`sanitizeFeedbackTone`: "not yet!", never "wrong", "failed", or "incorrect", Invariant #9).
    - **Unified Engine & API Routes:** `DynamicCurriculumEngine` (`engine.ts`) orchestrates decomposition, multi-tiered item creation, and reasoning evaluation. Exposed via protected endpoints (`/api/v1/curriculum/dynamic/decompose`, `/generate-item`, `/evaluate`).
    - **Test Coverage:** 22 new tests across contracts, service unit tests, and API route handlers (`packages/contracts/src/dynamic-curriculum.test.ts`, `apps/web/server/dynamic-curriculum.test.ts`, `apps/web/server/dynamic-curriculum.routes.test.ts`). All passing exit 0.
  - **Returning Learner Context Summarizer & Provenance Tracking (`apps/web/server/open-topic/learner-context.ts`):**
    - Inspects existing learner model (`conceptBeliefs`), saved sessions (`learningSessions.counters.openTopicState`), and Q&A history (`step.qa` / `events`).
    - Builds a compact, bounded context summary scoped strictly to the authenticated student (`eq(learningSessions.studentId, studentId)`) and the relevant objective (matched by slug, objective ID, or significant topic tokens).
    - Preserves explicit evidence provenance:
      - `verified_belief`: Verified curriculum status from curriculum attempts via the belief reducer.
      - `practice_observation`: Provisional observation from generated open-topic practice (with timestamps and `assistanceStatus: "independent" | "assisted"`). Never promotes mastery.
      - `model_hypothesis`: Unverified conjecture proposed by an LLM in prior planning rounds (`observedCount` tracked; single answers do not establish a misconception).
    - Contains stopping point, questions asked, and help requested ("Show me another way", "Let me try again", tutor assistance).
    - Strictly excludes all personal identifiers (zero student IDs, user IDs, usernames, emails, schools, or cohort IDs).
  - **Adaptive Openings Based on Prior Activity (`apps/web/server/open-topic/engine.ts`, `packages/ai/src/providers/mock-demo-fixtures.ts`):**
    - Planner receives anonymized `priorContext` via `OpeningRequest` and injects formatted context into the prompt with strict guidelines:
      - When prior context shows a returning learner who previously asked a question (e.g. "Why do we cross zero?") or requested an alternative explanation ("Show me another way"), the planner avoids generic orientation and directly opens with an intuitive representation answering their question or a fresh application question.
      - When there is no prior history (a new learner), the planner starts with standard foundational orientation.
    - Preserves delivered activity on resume: `startOrResumeOpenLesson` resumes in-progress sessions without re-planning, preserving delivered activities and responses across page refresh.
    - Supports fresh start: `OpenLessonRequest` accepts `freshStart: true`, delivering a standard opening without deleting historical sessions, events, or beliefs from PostgreSQL.
  - **Mock Demonstrations & Invariants Verified (`apps/web/server/open-topic-context.test.ts`):**
    - Demonstrated with mocks on `-3 + 5` (`NEGATIVE_MOVE_SCENARIO`):
      - Returning learner previously asked "Why do we cross zero?" and requested another explanation -> receives "Moving Right from -3: Crossing Zero" opening with split-at-zero ground-level bridge explanation and fresh zero-crossing application question (-4 + 6).
      - New learner with no history -> receives standard "Moving Right from -3" opening with general number line orientation and initial practice question (-3 + 5).
    - Verified learner isolation: Student A's history never leaks into Student B's context.
    - Verified refresh persistence: Resumed and reloaded sessions return the exact same delivered activity.
    - Verified assistance provenance and non-negotiables #1 & #3: Zero curriculum attempts and zero belief changes produced by open-topic practice.
  - **Checks & Gate Verification:**
    - Full `pnpm verify` commit gate passed (exit 0):
      - `pnpm typecheck`: 6/6 workspace packages passed.
      - `pnpm lint`: 0 errors, 0 warnings.
      - `pnpm format:check`: all files formatted.
      - `pnpm content:check`: 42 templates verified across 500 seeds each.
      - `pnpm db:migrate` & `pnpm db:seed`: passed on PostgreSQL 16.
      - `pnpm test`: 59 test files, 508 unit & integration tests passed.
      - `pnpm build`: Next.js 16.4.6 Turbopack standalone build passed.
      - `pnpm test:e2e`: 67/67 Playwright browser tests passed (Mobile + Desktop).
  - Prior milestones:
    - Diagnosed and resolved "Learning session not found" (404 `SESSION_NOT_FOUND`) and header showing "Sign in" during an active quest.
    - Capability-based activity catalogue guidance and structured specifications in `engine.ts` and `planner-source-pack.ts`.
    - Budgeted one-topic check mode with strict two-call external model limit and Groq provider integration.
    - Reusable interactive Sorting activity component (`SortingWidget.tsx`).
    - UI Polish Elements 1, 2, and 3 preserved.
- **Verification (2026-11-20, local DB `gaps`, `LLM_PROVIDER=disabled`):**
  - Full `pnpm verify`: **passed** (exit 0) — typecheck (6/6), lint (0 errors, 0 warnings), format:check, content:check (42 templates x 500 seeds), db:migrate, db:seed, **59 test files / 508 unit & integration tests**, Next.js build, and **67/67 Playwright browser tests** (Desktop, Mobile, Dev Server).
  - No push, merge, or deploy.
- Prior transfer lineage: Gem `e62b296` → Clau `05c1ecc` → `GAPS-clau-001.zip` →
  `GAPS-clau-002.zip` → `GAPS-clau-003-handoff.zip` → `96588f7336310cc0663cb057048f72ce408d1a2e`
  (`codex/clau-teaching-engine`).

## Product direction (preserve this)

**Open-topic teaching for Class 6–8 maths and science.** A learner enters any
topic in their own words; the model plans a short interactive opening, then
adapts each next activity to the learner's responses. The model composes existing
tested activity components by supplying configuration. It never generates
widgets, markup or code. Approved sources are used when available; otherwise the
lesson is a labelled generated preview. A new topic needs no authored lesson,
enum entry, page or engine change. See SPEC Appendix G.

**General learning beyond school maths and science is deferred.** Do not widen scope.

Unchanged rules: the server controls assessment and progression; participation,
assisted answers, probes and model output never establish mastery; generated
practice feedback is kept apart from verified mastery; production serves only
reviewed content; real-student model calls stay behind the consent controls.

## Was live model generation exercised? Yes (Groq contact, interrupted run; not demonstrated end-to-end)

On 2026-11-18, Gyan supplied local API credentials. The coordinating assistant moved
them into the ignored `.env`, restored the clean template, and restricted `.env`
permissions. No key was printed or committed.

Live model generation was exercised on 2026-11-18 against Groq (`https://api.groq.com/openai/v1`,
model `openai/gpt-oss-120b`). An opening sequence for Class 7 Photosynthesis (explain → explore →
independent_check) was successfully planned by the model, passed strict server-side validation,
and was delivered to synthetic learners (recorded in `docs/demos/open-topic-live-demo.md`).
However, subsequent calls in the unbudgeted six-scenario suite met provider rate limits (HTTP 429)
and provider errors, leaving the teaching run interrupted (4 of 12 checks passed, 0 of 6 runs
completed to pause or closing).

To make checks short, budgeted, and predictable, the live-demo path has been upgraded:

1. **Budgeted One-Topic Mode (default):** At most two external model calls total (Call 1: opening
   sequence; Call 2: follow-up step after a scripted answer). An attempted 3rd call is strictly
   blocked at the request boundary before network dispatch.
2. **Groq Provider Integration:** First-class provider in `@gaps/ai` with explicit secret isolation
   (`GROQ_API_KEY` for Groq; `OPENAI_API_KEY` for OpenAI; credentials cannot be sent across providers).
3. **Rate Limits & Timing:** HTTP 429 parses `Retry-After` and reset headers into `retryAfterMs` and
   `retryAfterHuman`, retaining learner progress in state without unbounded loops.
4. **Declared Limits & Token Reporting:** Bounded output tokens and elapsed time declared upfront;
   provider token usage (`inTok`, `outTok`, `totalTok`) and call counts reported.
5. **Ready-to-run command (Run ONLY when Gyan explicitly requests it):**
   ```bash
   pnpm demo:open-topic
   ```
   (Or with explicit options: `pnpm demo:open-topic --topic="photosynthesis" --level=7 --profile=struggling`)
   For zero-external wiring checks: `pnpm demo:open-topic --dry-run-mock`.

A later two-call result identifies what was accepted and whether the follow-up used the learner
response; it cannot establish full-course quality or learning effectiveness.

## Completed changes (all in this archive)

Detail for each is in docs/BUILD_LOG.md (the last five entries are Clau's).

1. **Teaching engine drives real sessions; advancement follows the belief
   reducer.** Engine-driven lessons `lesson-maths-frac-part-adaptive` and
   `lesson-sci-circuits-adaptive`; authored item bank; shared sequencer; decision
   traces; two correct answers move a learner on within a lesson but only the
   reducer's `demonstrated` status advances an objective. (Committed as `05c1ecc`.)
2. **Adaptive lessons are the default Learn entry** for parts of a whole and
   simple circuits; fixed lessons keep their URLs and resume. One lesson button
   per topic. (In `GAPS-clau-001.zip`.)
3. **Developer tools protected**: `/dev/*` pages and `/api/v1/dev/*` are 404 in
   production and unless `DEV_TOOLS_ENABLED=true`, then staff admin only.
   (In `GAPS-clau-001.zip`.)
4. **Content review metadata, enforced**: status, version and provenance on
   lessons, item-bank items, authored teaching content; production refuses
   anything unreviewed, including practice templates. Nothing is marked reviewed.
   (In `GAPS-clau-001.zip`.)
5. **Server-graded checks**: lesson answers are no longer sent to the browser.
6. **Open-topic teaching** (after `GAPS-clau-001.zip`): topic resolution, model
   engine with prompts and one corrected retry, server validation of generated
   activities, exact arithmetic check of numeric answer keys, pure lesson state
   machine, persisted sessions with refresh/retry/pause, content-status labels,
   consent gateway for student model calls, protected developer preview at
   `/dev/open-topic` run as a synthetic learner, demo runner, SPEC Appendix G.

## Unfinished work

1. **Live demonstration of open-topic teaching** on photosynthesis, states of
   matter and negative numbers with a real model. Blocked only on credentials.
2. **Prompt and validation tuning.** The prompts in
   `apps/web/server/open-topic/engine.ts` and the guards in `validation.ts` have
   never met real model output. Expect rejections, timeouts and weak content on
   first contact.
3. **No factual check of generated content.** The server cannot tell whether an
   explanation is true or a multiple-choice key is right. Only numeric keys given
   with an arithmetic expression are recomputed.
4. **Component catalogue expansion.** Three interactive components/simulations (fraction strip, circuit, number line). Most generated lessons are explanation, prediction, number line, and questions.
5. **Student-facing any-topic entry** exists (`POST /api/v1/open-lessons`, Learn
   box) but is off by default pending a release decision (SPEC G.12, G.13).
6. **No staff sign-in screen**: the developer preview is reached by signing in
   through the API (see the demo guide).
7. Not started: educator review workflow or UI; putting the tutor and Solve With
   Me behind the consent gateway; "coming soon" states for Home, Play, quests and
   bosses in production; cleanup of synthetic-learner lessons.
8. All authored content still awaits genuine educator review, so a production
   deployment serves no lessons and no practice: 4 fixed lessons, 2 engine-driven
   lesson definitions, authored teaching activities for 2 objectives, 16 assessed
   items and 2 probes, 42 practice templates.

## Known failures

- No automated check fails on this tree. The runtime problems in the next section
  are real defects that the current tests do not catch.
- `pnpm demo:open-topic` exits 2 by design when no provider is configured.
- `pnpm db:up` fails on Clau's device because Docker is not installed (device
  limitation, not a code fault).
- Not a failure but a risk: the developer-server browser tests depend on Next.js
  dev-mode compile times; they passed on every recorded run, with retry loops
  around first interactions.

## Known runtime problems (read-only review, 2026-11-16)

Found after packaging by a full read-only review: four area reviews plus direct
probes against the local database and a browser. None is fixed. Tick each box
when fixed and add a test that would have caught it.

"Reproduced" means it was run and observed. "Traced" means the code path was read
end to end and spot-checked but not executed. `engine.ts` is
`apps/web/server/session/engine.ts`. Most of these are in the practice engine and
predate Clau's work; R7–R9, R12 and R33 are in or exposed by Clau's lesson code.

### Critical: learner progress is computed wrongly

- [x] **R1 (reproduced, fixed by Gem).** Correct practice answers no longer receive
      heuristic misconception IDs: `detectMisconception` short-circuits when
      `valuesEqual(candidateValue, correctValue)`, `engine.ts` only runs misconception
      detection on `outcome === "incorrect"`, and `beliefReducer` ignores any
      `misconceptionId` on non-incorrect attempts.
      Tests: `packages/domain/src/evidence-integrity.test.ts`, `apps/web/server/evidence-integrity.test.ts`.
- [x] **R2 (reproduced, fixed by Gem).** `engine.ts` now joins `attempts` with
      `item_instances` before replaying `replayTransitions` so every historical attempt
      retains its actual `templateId` and `itemInstanceId`. Practice reaches
      `"demonstrated"` across 2 templates, and practice after adaptive-lesson mastery
      preserves `"demonstrated"` without demotion or re-awarding +20 Sparks.
      Tests: `apps/web/server/evidence-integrity.test.ts` (verified with `verifyStudentReplay`).
- [x] **R3 (confirmed by inspection & reproduced, fixed by Gem).** Diagnostic completion
      in `engine.ts` no longer writes directly to `concept_beliefs` outside
      `beliefReducer`; it updates only `student_state.focusConceptId`/`startConceptId`
      and session counters, preserving all existing verified beliefs.
      Tests: `apps/web/server/evidence-integrity.test.ts` (verified with `verifyStudentReplay`).
- [x] **R4 (confirmed by inspection & reproduced, fixed by Gem).** `beliefReducer` now
      enforces an explicit `ELIGIBLE_BELIEF_MODES` allowlist (`learn`, `review`, `quest`,
      `quick_check`, `solve_followup`, `lesson`), ignoring `boss`, `diagnostic`, and any
      unrecognised mode across all replay paths (`engine.ts`, `lesson/service.ts`,
      `packages/db/src/replay.ts`), and `independentN`/`independentCorrectN` derive from
      `newState.history`.
      Tests: `packages/domain/src/evidence-integrity.test.ts`, `apps/web/server/evidence-integrity.test.ts`.

### Critical: sessions are lost or duplicated

- [x] **R5 (reproduced, fixed by Gem).** `StudentRepo.abandonActiveSessions` in
      `packages/db/src/repos/student.ts` now excludes `mode = "lesson"` by default
      (`excludeModes: ["lesson"]`), so starting practice, quests, bosses, diagnostics,
      or quick checks never discards in-progress lessons.
      Tests: `apps/web/server/session-continuity.test.ts`.
- [x] **R6 (confirmed by inspection, fixed by Gem).** `getHomeDashboard` now returns
      `activeSession.lessonId` for lesson sessions; Home routes active lessons to
      `/lesson/<lessonId>` and active practice sessions to `/session?sessionId=<id>&mode=<mode>`;
      `apps/web/app/session/page.tsx` fetches `GET /api/v1/sessions/<sessionId>` when
      `sessionId` is present instead of calling `POST /api/v1/sessions/start`.
      Tests: `apps/web/server/session-continuity.test.ts`.
- [x] **R7 (reproduced, fixed by Gem).** `startOrResumeFixedLesson` and
      `startOrResumeAdaptiveLesson` serialize check-or-create per `(studentId, lessonId)`
      using PostgreSQL `pg_advisory_xact_lock(hashtext(studentId), hashtext(lessonId))`,
      and `apps/web/app/lesson/[lessonId]/page.tsx` cancels stale effect state updates.
      Concurrent and repeated starts return the exact same single active session.
      Tests: `apps/web/server/session-continuity.test.ts`.
- [x] **R8 (reproduced, fixed by Gem).** Fixed-lesson (`lesson/service.ts`) and
      adaptive-lesson (`teaching/adaptive-session.ts`) lookups now query directly by
      exact `counters->>'lessonId' = lessonId` instead of scanning `.limit(5)` or `.limit(20)`.
      Tests: `apps/web/server/session-continuity.test.ts` (tested beyond 25 newer sessions).
- [x] **R9 (confirmed by inspection, fixed by Gem).** `respondToOpenLesson` returns
      `409 SESSION_ABANDONED` (or `409 SESSION_COMPLETED`) for ended sessions instead of
      replaying or looping; `LessonPlayer.tsx` never falls back to the last activity when
      abandoned/completed, renders a recoverable `lesson-ended` screen with navigation back
      to `exitHref`, and transitions cleanly on 409 ended-session codes.
      Tests: `apps/web/server/session-continuity.test.ts`.

### Will break the live demo: fix before running it

- [x] **R10 (confirmed by inspection, fixed by Gem).** `resolveOpenAiModel` and
      `resolveOpenAiBaseUrl` in `packages/ai/src/env.ts` (wired into `factory.ts`,
      `OpenAiProvider`, and `gateway.ts`) treat empty/whitespace `LLM_MODEL_TUTOR` and
      `OPENAI_BASE_URL` as unset and default cleanly to `gpt-4o-mini` and
      `https://api.openai.com/v1`.
      Tests: `packages/ai/src/providers.test.ts`.
- [x] **R11 (confirmed by inspection, fixed by Gem).** `OpenAiProvider.generate` now
      classifies HTTP 400/422 configuration/parameter errors (e.g., unsupported `max_tokens`
      or invalid model) as `reason: "error"` with safe metadata (`httpStatus`,
      `providerErrorCode`, `providerErrorType`, `providerErrorParam`), reserves `"refused"`
      for explicit content-policy / safety / `content_filter` refusals, and logs redacted
      diagnostics without secrets or prompts.
      Tests: `packages/ai/src/providers.test.ts`.
- [x] **R12 (reproduced, fixed by Gem).** `activePlanner` defaults to
      `AuthoredLessonPlanner`; `startOrResumeFixedLesson` loads fixed authored lessons
      strictly from `getLessonById` (never `LlmLessonPlanner`); and `LlmLessonPlanner`
      refuses LLM/fixture generation when `context.studentId` is supplied. Opening
      conductors with `LLM_PROVIDER=mock` and `AI_ZDR_CONFIRMED=true` returns conductors,
      never circuits or unconsented generated content.
      Tests: `apps/web/server/access-consent-errors.test.ts`.

### High: errors and data exposure

- [x] **R13 (confirmed by inspection, fixed by Gem).** `EngineError` sets
      `this.name = "EngineError"` and `errorResponse` in `apps/web/server/api.ts` maps
      known 4xx `EngineError` instances to their actual HTTP status and error code
      (e.g., 409 `BOSS_LOCKED`, 404 `SESSION_NOT_FOUND`, 400 `SESSION_INACTIVE`).
      Tests: `apps/web/server/access-consent-errors.test.ts`.
- [x] **R14 (confirmed by inspection, fixed by Gem).** `errorResponse` returns a fixed
      safe message (`"Internal server error"`) on 500s and logs redacted diagnostics via
      `sanitizeErrorForLog` without SQL queries, bound parameters, database URLs, secrets,
      or raw student text.
      Tests: `apps/web/server/access-consent-errors.test.ts`.
- [x] **R15 (confirmed by inspection, fixed by Gem).** Added `assertCanAccessStudent`
      and `assertCanAccessCohort` in `apps/web/server/auth/guard.ts` enforcing class
      assignment for teachers, organisation scoping for staff admins, and self-only
      access for students across GapMap, GapMap evidence, cohort roster/students, and
      student consent/reset-pin routes. Also seeded `orgId` on demo `staff_admin`.
      Tests: `apps/web/server/access-consent-errors.test.ts`.
- [x] **R16 (split: `equiv.ts` confirmed & fixed; `numline.ts` inaccurate/preserved by Gem).** - `packages/content/src/templates/equiv.ts:95` (`MATH-FRAC-EQUIV/missing-numerator`):
      confirmed premature disclosure — Bar 2 previously pre-shaded `a * k` parts (the
      exact unknown numerator) and sent `shaded: a * k` to the client. Fixed to emit
      `{ parts: p.b * p.k, shaded: 0, highlightUnknown: true }` and updated
      `VisualViewer.tsx` to render `highlightUnknown` bars unshaded (`data-unknown="true"`,
      dashed border, `?/${parts}` if labeled) while preserving the aligned comparison bar. - `packages/content/src/templates/numline.ts:75,143` (`unit-interval`, `beyond-one`):
      finding is inaccurate as premature answer disclosure — plotting the unlabeled dot
      on the number line is legitimate, necessary question content, and `VisualViewer.tsx`
      renders only an unlabeled orange `<circle>` (never the answer fraction string).
      Preserved intentionally and verified in student-facing SVG markup.
      Tests: `apps/web/server/practice-flow.test.ts`.
- [x] **R17 (confirmed by inspection, fixed by Gem).** Added `requireCoreConsent` to
      quick-check, quest start, boss start, Solve With Me, and lesson GET/start/respond
      routes; `initSolveWithMe` now enforces `FEATURE_SOLVE_WITH_ME`,
      `feature_flags.solve_enabled_global`, and `cohorts.solve_enabled`.
      Tests: `apps/web/server/access-consent-errors.test.ts`.

### High: practice player

- [x] **R18 (confirmed by inspection & reproduced, fixed by Gem).** `AnswerPad.tsx`
      `window` keydown listener now exports and checks `isEditableKeyboardTarget` on
      both `e.target` and `document.activeElement` (ignoring `INPUT`, `TEXTAREA`,
      `SELECT`, `contentEditable`, and descendants), ignores modifier shortcuts, and
      ignores `Enter`/`Space` on buttons/links. Typing digits/slashes and pressing
      `Enter` in the AI Tutor input no longer modifies or submits AnswerPad.
      Tests: `apps/web/server/practice-flow.test.ts`, `apps/web/e2e/practice-flow.spec.ts`.
- [x] **R19 (confirmed by inspection & reproduced, fixed by Gem).** `SessionPlayer.tsx`
      retains both `clientAttemptId` and the submitted payload in `pendingAttemptRef`
      across network errors, 5xx responses, and 200 response-body read/validation
      failures, clearing `pendingAttemptRef` only after `res.json()` is read,
      validated against `SubmitAttemptResponseSchema`, and applied to UI state.
      `processSessionAttempt` in `engine.ts` runs inside a
      transaction guarded by `pg_advisory_xact_lock(hashtext('session'), hashtext(sessionId))`,
      checks `(sessionId, clientAttemptId)` idempotency first (even if the session
      completed on first delivery or a legacy row has `{}` cached response), validates
      `payload.itemInstanceId === currentStep.item.id` (`409 ITEM_MISMATCH`), derives
      `effectiveTryNo` server-side from prior substantive `"incorrect"` attempts, and
      caches `response` inside the same transaction.
      Tests: `apps/web/server/practice-flow.test.ts`, `apps/web/e2e/practice-flow.spec.ts`
      (covers both network abort retry and committed-200 corrupt-body retry).
- [x] **R20 (confirmed by inspection & reproduced, fixed by Gem).** `processSessionAttempt`
      in `engine.ts` treats `unparseable` and `not_simplified` as non-resolving format
      retries (`isFormatRetry`, `tryAgain: true`, `teachingAction: "ASK_CLARIFICATION"`),
      keeping `stepSeq` and `currentStep.item` unchanged and excluding them from
      `effectiveTryNo` try counts; `SessionPlayer.tsx` only increments `tryNo` to `2` on
      `outcome === "incorrect"`. Neither `unparseable` nor `not_simplified` consumes the
      question or a try.
      Tests: `apps/web/server/practice-flow.test.ts`.
- [x] **R21 (confirmed by inspection & reproduced, fixed by Gem).** `apps/web/app/home/page.tsx`
      now supports `"quest"` in `handleStartSession` and wires `QuestCard`'s
      `onStartQuest` to `handleStartSession(undefined, "quest")`, navigating to
      `/session?mode=quest` and launching the Daily Quest session.
      Tests: `apps/web/e2e/practice-flow.spec.ts`.
- [x] **R22 (confirmed by inspection & reproduced, fixed by Gem).** `processSessionAttempt`,
      `requestSessionHelp`, `advanceLearningSessionStep` (`engine.ts`), and
      `handleTutorTurn` (`tutor/service.ts`) all acquire the same per-session advisory
      lock inside DB transactions, re-read fresh `counters`, and preserve existing fields
      (`...currentCounters` added to all adaptive branches in `engine.ts`; `handleTutorTurn`
      keeps LLM/moderation calls outside the lock and merges only `tutorMessages`,
      `hintsRevealed`, and `itemAssistance` inside the lock). Concurrent answer + help/tutor
      writes preserve both progress and assistance provenance.
      Tests: `apps/web/server/practice-flow.test.ts`.

### Medium

- [ ] **R23 (traced).** Login lockout: the failure counter is not reset when a lock
      expires, so one wrong PIN re-locks; anyone can keep an account locked. Parallel
      requests bypass the counter. `apps/web/server/auth/service.ts:93-134`.
- [ ] **R24 (traced).** Sessions survive a PIN reset or lock; user status is never
      checked. Staff login accepts but ignores the one-time code.
      `apps/web/server/auth/session.ts:81`, `auth/service.ts:183`.
- [ ] **R25 (reproduced).** "Next objective: Equal pieces & equivalence" opens the
      parts-of-a-whole lesson and can never record equivalence evidence.
      `packages/content/src/lessons/registry.ts:27`.
- [ ] **R26 (traced).** Re-seeding fails with a foreign-key error once a demo student
      other than Meera has started a quest or boss. `packages/db/src/seed.ts:94`,
      `schema.ts:381, 397`. `pnpm verify` runs the seed.
- [ ] **R27 (traced).** Seed and reset have no guard; `SEED_DEMO` is never read. They
      run against whatever `DATABASE_URL` points at.
- [ ] **R28 (traced).** About a fifth of "write as an improper fraction" items mark
      the direct answer (for example `10/4`) as not simplified.
      `packages/content/src/templates/mixed.ts:85`, `packages/domain/src/verify.ts:49`.
- [ ] **R29 (traced).** Guided practice without a simulation cannot be passed; the
      fixed-lesson plan validator allows it. `LessonActivityRenderer.tsx:324`,
      `lesson/planner-validator.ts:89`.
- [ ] **R30 (traced).** Lesson and practice players do not recover from 401, 404 or
      409: they repeat the raw server message with no sign-in redirect or resync.
- [ ] **R31 (traced).** Learn shows no lesson buttons and no retry when the topics
      request fails. `apps/web/app/learn/page.tsx:127`.
- [ ] **R32 (traced).** A refresh while a check result is on screen loses it; on the
      final step it starts a new lesson. `LessonPlayer.tsx` (pendingResult).
- [ ] **R33 (traced).** Check-then-insert races return a raw 500: today's quest on
      concurrent Home loads, first use of a fixed item id by two students, a consent
      scope recorded twice.
- [ ] **R34 (traced).** `verifyStudentReplay` reports false mismatches (it counts
      unparseable attempts) and never checks science objectives.
      `packages/db/src/replay.ts:76-103`.

### Lower

- [ ] **R35.** A production build over plain HTTP drops the `Secure` session cookie,
      and `crypto.randomUUID` is unavailable there (tutor panel freezes).
      `COOKIE_INSECURE` is undocumented.
- [ ] **R36.** No Origin check on any route, though SPEC lines 493 and 981 require one.
- [ ] **R37.** The provider timeout stops applying once headers arrive; moderation
      fails open. `packages/ai/src/providers/openai.ts`.
- [ ] **R38.** The tutor's answer-leak guard is inert for choice, decimal and
      comparison answers; PII scrubbing misses roster names.
      `apps/web/server/tutor/context.ts:69`.
- [ ] **R39.** Developer open-topic preview loads each new lesson twice and can keep a
      stale lesson id after browser Back. `app/dev/open-topic/OpenTopicPreviewClient.tsx`.
- [ ] **R40.** Database client: 2-second connect timeout with a 20-second idle close
      may fail on hosted PostgreSQL. `packages/db/src/client.ts:26`.
- [ ] **R41 (environment, reproduced).** With a stale `apps/web/.next/dev` cache every
      page on the development server reloaded about 25 times a second ("HMR hash
      mismatch"). Deleting `apps/web/.next/dev` fixes it.

### Checked and found sound

Schema matches the migration; all transactions use the transaction handle; exact
arithmetic and answer parsing are safe against bad input; developer tools and
drafts cannot be reached in production; session routes are scoped to the student;
engine-driven lessons ended cleanly for three awkward learner patterns.

## Checks actually run, and results

### Latest: R19 response-body-loss follow-up (2026-11-18)

The coordinating assistant completed verification of Gem's pending fix on top of
`cab84e9`. The response is read, validated and applied before pending attempt
identity/payload are cleared. The browser regression lets the server commit an
incorrect answer, corrupts the HTTP 200 body, then verifies that retry records no
additional attempt, consumed try, reward or learner evidence.

- Full `pnpm verify`: **passed (exit 0)** — 51 files / **433 unit/integration
  tests**, production build, and **62/62 browser tests** (54 production-server
  desktop/mobile runs + 8 development-server mock-provider runs).
- The initial run passed all 54 production-browser tests but failed the eight
  developer tests during the recorded R41 reload loop. After preserving the
  stale dev cache, the eight tests passed in isolation, followed by the complete
  passing verification. No test or application change was made to obtain that pass.
- Verified against the isolated local `gaps_gem_open_topic` database, with
  `LLM_PROVIDER=disabled`, `AI_ZDR_CONFIRMED=false` in local configuration. The
  developer browser harness uses its existing mock-provider overrides only.
- The manual dev server on port 3000 was gracefully stopped to release its lock.
  Playwright's temporary servers exited after verification. Restart `pnpm dev`
  when needed; stop it before running the full suite on this checkout.
- Local evidence: `/private/tmp/gaps-final-verify-clean-cache.log` (full passing
  run), `/private/tmp/gaps-dev-cache-verify.log` (8/8), and preserved cache at
  `/private/tmp/gaps-dev-cache-backup-z1cj1h3_/dev`. Temporary paths are local-only.
- Only handoff/build-log documentation was updated after the passing full gate;
  the verified application and regression-test files were hash-checked unchanged.
  The resulting commit hash is supplied in the delivery message.
- No live-model demonstration, merge, push or deployment was performed.

### Earlier verification

Run by Gem on `codex/gem-open-topic` (isolated local PostgreSQL 16 database `gaps_gem_open_topic`, `LLM_PROVIDER=disabled`, `AI_ZDR_CONFIRMED=false`):

- **Baseline (on `96588f7336310cc0663cb057048f72ce408d1a2e`):**
  - `pnpm install --frozen-lockfile`: passed.
  - `pnpm verify`: **passed** (0 inherited failures) — 46 test files / 397 unit tests, 54/54 Playwright tests.
- **Final verification (after fixing R1–R15 and R17):**
  - `pnpm verify`: **passed** — typecheck, lint, format:check, content:check (42 templates),
    db:migrate, db:seed, **50 test files / 424 unit & integration tests**, Next.js build, and
    **54/54 Playwright browser tests** (46 production AI-off + 8 dev-server mock/dev-tools).
  - `pnpm test:coverage`: **50 test files, 424 tests passed**; `packages/domain` **93.85% lines** (`belief.ts` 98.34%, `misconception-tracker.ts` 97.56%).
  - `pnpm demo:open-topic`: exit 2 — **BLOCKED** (no local `OPENAI_API_KEY`; `LLM_PROVIDER=disabled`).
  - `pnpm demo:open-topic --dry-run-mock`: **12 of 12 wiring checks passed** (mock provider only, NOT a live demonstration).

Results by kind:

| Kind                                                     | Result                                                    |
| -------------------------------------------------------- | --------------------------------------------------------- |
| Live-model tests (`pnpm demo:open-topic`)                | Not run — BLOCKED (no local provider credentials in env)  |
| Access, consent, error handling regressions (R12–15,R17) | 10 of 10 (`access-consent-errors.test.ts`)                |
| Evidence integrity regressions (R1–R4)                   | 5 of 5 domain + 4 of 4 integration (`evidence-integrity`) |
| Session continuity regressions (R5–R9)                   | 5 of 5 (`session-continuity.test.ts`)                     |
| Provider config & error classification (R10–R11)         | 11 of 11 (`packages/ai/src/providers.test.ts`)            |
| Open-topic wiring with mock provider (`--dry-run-mock`)  | 12 of 12 wiring checks (not a live demonstration)         |

## Exact next steps

1. **Live-model demonstration (remaining blocker for open-topic sign-off):**
   Gyan adds API credits to the organization owning the saved local key, then
   retry one small synthetic connection probe. Keep credentials only in ignored
   `.env`; keep student AI and student topic entry disabled.
2. After the probe succeeds, run the synthetic demonstration with process-only
   overrides: `LLM_PROVIDER=openai OPENAI_BASE_URL=https://api.openai.com/v1 LLM_MODEL_TUTOR=gpt-4o-mini AI_ZDR_CONFIRMED=false OPEN_TOPIC_STUDENT_ENTRY=false pnpm demo:open-topic`.
   Verify photosynthesis, states of matter, and negative numbers; inspect
   `docs/demos/open-topic-live-demo.md` critically, then exercise Part B in
   `/dev/open-topic` with a separately enabled staff-only development server.
   Recheck model availability if testing after 2027-01-14.
3. R16 and R18–R22 are complete in Batch 5 (`cab84e9`), with the R19
   response-body-loss follow-up verified on 2026-11-18. The number-line portion
   of R16 was assessed as necessary question content and intentionally preserved.
   Remaining backlog: **R23–R41**. R41 has a local cache-reset workaround, not
   a permanent infrastructure fix.
4. Gyan reviews `codex/gem-open-topic` diff and live-model results before any
   merge into `main`, push, or deployment.

## Setup commands

```sh
# Node 22.23.5 (.node-version), pnpm >= 10, PostgreSQL 16 on localhost:5432
pnpm install --frozen-lockfile
cp .env.example .env            # only if .env does not exist
# then set SESSION_SECRET to at least 32 random bytes, e.g. `openssl rand -hex 32`
pnpm db:up                      # needs Docker; or point DATABASE_URL at any PostgreSQL 16
pnpm exec playwright install chromium   # from apps/web
pnpm verify                     # typecheck, lint, format, content:check, migrate, seed, tests, build, e2e
pnpm dev                        # local demo; drafts are served only outside production
```

- **Migrations:** one, unchanged since Gem's work: `packages/db/migrations/0000_robust_zzzax.sql`.
  Clau added no migration. `pnpm db:migrate && pnpm db:seed` is part of `pnpm verify`.
- **Ports:** 3000 (`pnpm dev`), 3100 (browser tests, production build), 3101
  (browser tests, development server), 5432 (PostgreSQL).

## Environment variable names

`DATABASE_URL`, `SESSION_SECRET`, `APP_BASE_URL`, `LLM_PROVIDER`,
`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `LLM_MODEL_TUTOR`, `LLM_MODEL_PARSE`,
`LLM_TIMEOUT_MS`, `LLM_DAILY_CALLS_PER_STUDENT`, `LLM_PRICE_IN_PER_MTOK_INR`,
`LLM_PRICE_OUT_PER_MTOK_INR`, `AI_ZDR_CONFIRMED`, `FEATURE_SOLVE_WITH_ME`,
`CONTENT_SERVE_DRAFTS`, `SEED_DEMO`, `DEV_TOOLS_ENABLED`,
`OPEN_TOPIC_STUDENT_ENTRY`.

Added by Clau: `DEV_TOOLS_ENABLED` (default false; developer tools, never in
production) and `OPEN_TOPIC_STUDENT_ENTRY` (default false; student any-topic
entry, never in production). `CONTENT_SERVE_DRAFTS` is now enforced.
`OPENAI_BASE_URL` was already read by the provider but is not in `.env.example`.
Test-only: `PLAYWRIGHT_TEST` (set by the browser-test harness).

## Protections to keep

- Developer pages and routes: 404 in production and unless enabled; then staff
  admin only.
- The developer preview runs as a synthetic learner with no class, credential,
  consent record or personal data.
- Student model calls need all of: AI runtime on, kill switch off, class
  `ai_enabled`, `ai_free_text` consent not revoked, daily budget unspent.
- Generated lessons are labelled previews, practice only, record no attempts and
  never reach the belief reducer.
- Production serves only reviewed content. Do not mark content reviewed without
  a named educator's sign-off.

## Local-only state on Clau's device (NOT transferred)

- `.env` with a locally generated `SESSION_SECRET` (no API keys were ever set).
- The local PostgreSQL database: demo seed, test learners, synthetic-learner
  lessons, the browser-test class `AIDEV7`. Recreate with `pnpm db:migrate && pnpm db:seed`.
- Git history: the checkout's `.git`, branch `codex/clau-teaching-engine`, commit
  `05c1ecc`. All later work is uncommitted there and exists only in the archives.
- `node_modules`, `.next`, Playwright browsers and test output.
- Toolchain helper `~/.local/share/gaps-dev/` (Node 22.23.5, env script, database
  files) and Homebrew `postgresql@16`.
- Earlier archives in `~/Downloads`: `GAPS-clau-001.zip`, `GAPS-clau-002.zip`,
  and `GAPS-clau-002-superseded-student-entry.zip` (an earlier 002 that exposed
  open topics to students on Learn; superseded, safe to delete).

## Running services on Clau's device

- PostgreSQL 16 on `127.0.0.1:5432`, started by Clau, left running.
  Stop: `pg_ctl -D ~/.local/share/gaps-dev/pgdata stop`.
  Start: `pg_ctl -D ~/.local/share/gaps-dev/pgdata -l ~/.local/share/gaps-dev/pg.log -o "-p 5432 -c listen_addresses=127.0.0.1" start`.
  (`source ~/.local/share/gaps-dev/env.sh` first, to put `pg_ctl` on PATH.)
- Nothing else. No server is listening on ports 3000, 3100, 3101 or 3200.
