# Class join: audit before changing (Step 0)

Written 2026-12-04 on `feat/intel` at `ab98ac9` (Prompt A ended at `3752da7`, "docs: I7 follow-ups
build log and handoff"; the two later commits, `5482bc3` secret scan and `ab98ac9` database wait
limits, are the "Before I8" entry and are kept). The BUILD_LOG has the A4 entry "Teacher and staff
sign-in". No code changes in this step.

## 1. Where class membership lives today

There is no membership table. A learner's class is the nullable column `users.cohort_id`; the only
other link is `teacher_cohorts (teacher_id, cohort_id)` for teachers.

Writers of `users.cohort_id` (non-test):

| Writer                                                                                          | What it writes                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------- |
| `packages/db/src/seed.ts`                                                                       | 10 demo students in `DEMO7A`          |
| `apps/web/app/api/v1/cohorts/[cohortId]/students/route.ts`                                      | staff adds one provisioned student    |
| `apps/web/server/auth/learner.ts`                                                               | email sign-up writes `cohortId: null` |
| Google sign-up (`server/auth/google/service.ts` via `learner.ts`)                               | no cohort                             |
| Test fixtures (`e2e/intel-journeys.spec.ts`, `e2e/acceptance.spec.ts`, many `server/*.test.ts`) | students inserted with a cohort       |

Readers of `users.cohort_id` (non-test; 38 files reference it):

| Area                          | File and use                                                                                                                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Principal                     | `server/auth/session.ts` `verifySessionToken` joins `cohorts` and puts `cohortId`, `cohortName` on every `Principal`                                                                                                                     |
| Guards                        | `server/auth/guard.ts` `assertCanAccessStudent` (teacher) → `packages/db/src/repos/teacher.ts` `isAssignedToStudent`; staff are scoped by `users.org_id`, not cohort                                                                     |
| Teacher repo                  | `repos/teacher.ts` `getCohortRoster`, `isAssignedToStudent`, `getStudentProgress`, `recordConsent`/`revokeConsent`                                                                                                                       |
| Teacher service               | `server/teacher/service.ts` cohort list counts, Class Overview roster, student detail (`users.cohort_id = :cohortId`)                                                                                                                    |
| Staff console                 | `server/admin/console-service.ts` (plans, intel metrics, intel gate by cohort)                                                                                                                                                           |
| PIN sign-in                   | `server/auth/service.ts` `loginStudent` (`cohort_id` + lower(username))                                                                                                                                                                  |
| AI gate                       | `server/ai/gateway.ts` `checkStudentAiPermission`, `checkPlannerAiPermission`, `checkExploreRequestPermissionAndBudget`                                                                                                                  |
| Intel mode                    | `server/intel/plan-store.ts` `resolveStudentIntelContext`                                                                                                                                                                                |
| Session engine                | `server/session/engine.ts` Solve With Me class check (l. 1649), `studentHasClass` for D-I4 label wording (l. 2295), Home cohort name (l. 4150)                                                                                           |
| Worlds                        | `server/worlds/service.ts` typed-topic class check (`explore_requests_enabled`), `server/worlds/course-graph.ts` `deriveStudentLevel` falls back to cohort grade                                                                         |
| Topic gate                    | `server/open-topic/topic-gate.ts` safety flag `cohort_id`; Solve With Me availability                                                                                                                                                    |
| Disputes                      | `server/intel/disputes.ts` dispute flag `cohort_id`                                                                                                                                                                                      |
| Welcome / first run           | `server/auth/welcome.ts` `cohortGrade`, `isMinor` (class learners counted as minors), `canOptIn`/`personalizationEligible`/upgrade card only without a class, `setSelfLearnerAiConsent` refuses class accounts (`CLASS_MANAGED_CONSENT`) |
| First-run grade preselect     | `components/welcome/welcome-helpers.ts` `pickInitialLevel(learnerLevel, cohortGrade)` (6–12) ← `/api/v1/welcome` ← `welcome.ts`                                                                                                          |
| `/me`                         | `app/api/v1/me/route.ts` returns `cohortId`, `cohortName`, `cohortGrade`                                                                                                                                                                 |
| Evidence ("Why this status?") | `app/api/v1/gapmap/[conceptId]/evidence/route.ts` D-I4 line wording                                                                                                                                                                      |
| UI                            | `app/profile/page.tsx` (class row, sign-in path, AI toggle only without a class), `app/welcome/page.tsx` (AI step only without a class)                                                                                                  |
| Reports                       | `packages/db/src/report-minor-learners.ts` excludes every learner with a cohort                                                                                                                                                          |
| Quests                        | no cohort read                                                                                                                                                                                                                           |
| Flags                         | `flags.cohort_id` is copied from `users.cohort_id` when a flag is raised; teacher queues read `flags.cohort_id`                                                                                                                          |

**Decision for Part 1:** `users.cohort_id` is read widely, so it stays as a cache of the active
membership. Only the membership service writes it, in the same transaction as the membership row,
and a test checks that the cache equals the active membership.

## 2. `cohorts.join_code` and PIN sign-in

- `cohorts.join_code text NOT NULL UNIQUE` (SPEC §18: 6 chars, no ambiguous letters). Nothing in the
  code generates or validates the format: there is no cohort-creation API (staff create cohorts only
  through the seed and test fixtures). The seed uses `DEMO7A`.
- `loginStudent` (`server/auth/service.ts`) upper-cases the typed code, finds the cohort by
  `join_code`, then the student by `(cohort_id, lower(username))`. 10 failures lock the account for
  15 minutes; the route has a per-address limiter. A self-signed-up learner has no username and no
  PIN, so joining a class can never make them sign in by PIN.
- Rotating an invite code must therefore leave `join_code` untouched. The new `invite_code` uses the
  alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `I`, `O`, `0`, `1`), 6 characters, unique, and is
  never equal to any `join_code`.

## 3. What the teacher sees today, and how it is chosen

| Surface                                                               | Today                                                                                                                                                                                           |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Class list `GET /teacher/cohorts`                                     | student count and open-flag count per cohort, from `users.cohort_id` and `flags.cohort_id`                                                                                                      |
| Class Overview `GET /teacher/cohorts/{id}/overview`                   | columns: **every concept of every curated course** (`courses.kind = 'curated'`), whatever the category; cells from `concept_beliefs` and `practice_status`; `lastActiveAt` from **any** session |
| Student timeline `GET /teacher/cohorts/{id}/students/{studentId}`     | **all** beliefs and practice statuses (including generated concepts and their titles), the last 30 sessions in **any** world with `worldTitle`, plan intent, moves, attempt counts              |
| I7 "Why this lesson?"                                                 | part of the timeline: the plan `intent` per session (`TeacherStudentClient.tsx`), so it covers every world                                                                                      |
| "Why this status?" `GET /gapmap/{conceptId}/evidence?studentId=`      | a teacher can read any concept's evidence for a learner in their class                                                                                                                          |
| Review queue `GET /teacher/flags`, `POST /teacher/flags/{id}/resolve` | every flag whose `cohort_id` is one of the teacher's classes, any kind; `content_dispute` rows carry `packItemContext.promptPreview` (generated item text)                                      |
| CSV export                                                            | **not built.** SPEC §20 lists `GET /admin/export/cohort/{id}` (staff); no route or service exists                                                                                               |

Nothing filters by world group today: explore worlds, generated worlds, their titles and their
practice statuses all reach the teacher.

## 4. `categories.group` → courses → worlds

- `categories.group` is `school | explore` (`packages/content/src/categories.ts`, synced on seed).
- `courses.category_id → categories.id`; `worlds.course_id → courses.id`; concepts reach a course
  through `concepts.chapter_id → chapters.course_id`.
- Curated courses: both in `school-*` categories today.
- Generated (typed-topic and staff catalog) courses: created with `resolveFallbackExploreCategory`
  and updated to the map's `categoryId`, which `validateTopicMapCategoryAndIcon` (`packages/ai`
  `topic-map.ts`, map-1.1) accepts only from the explore set. **Generated courses are always in an
  explore category.**
- Sessions and attempts carry `world_id` (nullable: quest, boss and Quick Check rows may have one or
  not). Concept status is per (student, concept) and has no world.

## 5. How the gates decide "class learner" vs "learner without a class"

All decide by `users.cohort_id IS NOT NULL`:

- `checkStudentAiPermission`: class → `cohorts.ai_enabled` + any active `ai_free_text`; no class →
  `individual_ai_enabled` flag + minor policy + `self_online` `ai_free_text`. Then the daily budget.
- `checkPlannerAiPermission`: class → `cohorts.intel_mode`; no class → `individual_intel_mode`
  flag, minor policy and **D-I3** (`mayBeUnderAge(..., AI_PERSONALIZATION_MIN_AGE)` → `under_13`,
  only without a class and only under `open`). Then `ai_personalization` consent and the plan
  budget.
- `resolveStudentIntelContext` (`plan-store.ts`): class → cohort `intel_mode`; no class →
  `individual_intel_mode`. This is a second mode decision, used by the session engine to choose
  rules/shadow/on.
- `checkExploreRequestPermissionAndBudget` and `worlds/service.ts`: class → cohort
  `explore_enabled && explore_requests_enabled`.
- Solve With Me (`engine.ts`, `topic-gate.ts`, `welcome.ts`): class only (`cohorts.solve_enabled`).
- Consent UI (`welcome.ts`): class learners cannot set AI consent themselves.

## 6. Cohort grade constraint

`cohorts_grade_check` is already `grade >= 6 AND grade <= 12` (amended in `0005_intel_runtime.sql`,
§A20.3), and `pickInitialLevel` maps 6–12. Classes 9–12 are not blocked, so **no widening** is
needed. `college` and `other` are learner levels, not class grades.

## 7. Helpers to reuse

- Rate limit: `server/auth/rate-limit.ts` `createRateLimiter({ limit, windowMs })` (in-process
  sliding window, `hit(key)` records and checks), `clientAddress(req)`, `AuthError(..., 429,
"RATE_LIMITED")`. It has no "check without recording", which "only failures count" needs; Part 1
  adds one method to it rather than a second limiter.
- Audit: no shared helper. `audit_log` rows are inserted inline (`access-audit.ts`,
  `console-service.ts`, `repos/admin.ts` `recordAuditLog`). Part 1 writes audit rows inside the
  membership service's transaction with the same row shape (ids only, no names or codes).
- IDs: `makeIntelId(prefix)` (`server/intel/ids.ts`) for prefixed ULIDs.
- Consent: `consent_records` with the partial unique `(student_id, scope) WHERE revoked_at IS NULL`.

## 8. Plan

Part 1 (data and server):

1. Migration `0009_class_memberships.sql`: `class_memberships`, backfill of `provisioned` rows,
   `cohorts.invite_code`, `self_join_enabled`, `invite_code_rotated_at`. Drizzle schema to match.
2. `ConsentScopeSchema` gains `class_sharing`.
3. `apps/web/server/classes/membership.ts`: `lookup`, `join`, `leave`, `remove`, `provision`
   (staff roster path and seed), `enableJoining`, `disableJoining`, `rotateInviteCode`,
   `getLearnerClassContext` (the one "what kind of class learner is this" read), and the teacher
   scope helper `teacherVisibleScope`. Every write runs under the per-learner lock in one
   transaction and keeps `users.cohort_id` in step.
4. The gateway and `resolveStudentIntelContext` read `getLearnerClassContext`: provisioned learners
   keep today's cohort rules; self-joined learners need both their own rules and the cohort's.
5. Teacher service, teacher repo flags, evidence route: filtered through the scope helper for every
   class learner.
6. Routes and Zod contracts for the endpoints in the prompt; `/me` gains `class`.
7. `report-minor-learners` counts self-joined learners (they are still self-signed-up).

Part 2 (learner UI) and Part 3 (teacher and staff UI, E2E) as the prompt says.

## 9. Conflicts and gaps found

1. **No CSV export exists.** The prompt asks to scope it and to include it in the capture test. I
   will not build an export (AGENTS.md rule 11); the capture test covers every teacher endpoint that
   exists, and the scope helper is the function an export must use when it is built.
2. **No code raises `needs_teacher` flags.** The only flags written today are `safety` (topic gate)
   and `content_dispute` (pack items, always in generated explore courses). Leave/remove closes the
   learner's open `needs_teacher` flags for that class as asked; the teacher review queue hides
   `needs_teacher` and `content_dispute` flags whose item or concept is outside the teacher scope
   (they stay visible to staff).
3. **D-I4 wording vs teacher scope.** Class learners see "Tell your teacher if something looks
   wrong" on AI-made content, which only appears in generated (explore) worlds, which teachers will
   no longer see. I keep D-I4 as written and raise it as an open question.
4. **Solve With Me** is class-only today and has no rule for learners without a class. Under "both
   sets of rules must allow", a self-joined learner does not get Solve With Me (their own rule has
   none). Logged as an assumption.
5. **Staff scope for self-joined learners.** Staff reach students through `users.org_id`; a
   self-signed-up learner has none. Joining does not set `org_id` (it would make the learner part of
   the school's organisation, and leaving would have to undo it); staff reach self-joined learners
   through the cohort (`assertCanAccessCohort` + active membership).
6. **`class_memberships.cohort_id` on cohort delete.** There is no cohort-delete path; organisation
   deletes cascade to cohorts. The FK uses `ON DELETE CASCADE` so existing deletes keep working;
   `end_reason = 'class_deleted'` is reserved for a future soft delete.
