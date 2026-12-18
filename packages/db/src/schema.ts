import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

// Organizations
export const organizations = pgTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  region: text("region").notNull(),
  processorAgreementRef: text("processor_agreement_ref"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Cohorts
export const cohorts = pgTable(
  "cohorts",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    grade: smallint("grade").notNull(),
    joinCode: text("join_code").notNull().unique(),
    aiEnabled: boolean("ai_enabled").default(false).notNull(),
    solveEnabled: boolean("solve_enabled").default(true).notNull(),
    intelMode: text("intel_mode").default("off").notNull(), // off | shadow | on
    exploreEnabled: boolean("explore_enabled").default(false).notNull(),
    exploreRequestsEnabled: boolean("explore_requests_enabled").default(false).notNull(),
    // E3.4: the class's learners search the catalog instead of typing topics (default off).
    catalogOnly: boolean("catalog_only").default(false).notNull(),
    // Session 16 (A1): learners who are, or may be, under 13 get the reviewed catalog and their
    // teacher's assignments, never typed-topic generation, unless the teacher turns this on.
    under13TypedTopics: boolean("under13_typed_topics").default(false).notNull(),
    allowBetaComponents: boolean("allow_beta_components").default(false).notNull(),
    // Class join: the code self-signed-up learners join with. Separate from join_code (PIN sign-in).
    inviteCode: text("invite_code"),
    selfJoinEnabled: boolean("self_join_enabled").default(false).notNull(),
    inviteCodeRotatedAt: timestamp("invite_code_rotated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("cohorts_grade_check", sql`${t.grade} >= 6 AND ${t.grade} <= 12`),
    check("cohorts_intel_mode_check", sql`${t.intelMode} IN ('off', 'shadow', 'on')`),
    check(
      "cohorts_invite_code_format_check",
      sql`${t.inviteCode} IS NULL OR ${t.inviteCode} ~ '^[A-HJ-NP-Z2-9]{6}$'`,
    ),
    uniqueIndex("cohorts_invite_code_idx").on(t.inviteCode),
  ],
);

// Users
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    role: text("role").notNull(), // student | teacher | staff_admin
    orgId: text("org_id").references(() => organizations.id),
    cohortId: text("cohort_id").references(() => cohorts.id),
    displayName: text("display_name").notNull(),
    username: text("username"),
    email: text("email"),
    passwordHash: text("password_hash"),
    pinHash: text("pin_hash"),
    totpSecretEnc: text("totp_secret_enc"),
    /** Last accepted TOTP step (30-second counter); a code for this step or earlier is refused. */
    totpLastStep: integer("totp_last_step"),
    // Session 10: when the staff admin confirmed their authenticator with a first code. Null with
    // a secret = enrolment shown but not confirmed; the secret is not trusted until then.
    totpEnrolledAt: timestamp("totp_enrolled_at", { withTimezone: true }),
    status: text("status").notNull(), // pending_consent | active | locked | deleted | deletion_pending
    failedLogins: integer("failed_logins").default(0).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    avatar: jsonb("avatar").default({}).notNull(),
    settings: jsonb("settings").default({}).notNull(),
    // Self sign-up only: month and year of birth, kept to show the age check that was made.
    birthYear: smallint("birth_year"),
    birthMonth: smallint("birth_month"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** G3 self-serve deletion: when the 72-hour cool-down ends and the account is erased. */
    deletionScheduledFor: timestamp("deletion_scheduled_for", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("users_cohort_username_idx").on(t.cohortId, t.username),
    uniqueIndex("users_lower_email_idx").on(t.email),
  ],
);

// Federated / External Sign-In Identities (e.g. Google OIDC `sub`)
export const userIdentities = pgTable(
  "user_identities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("user_identities_provider_subject_idx").on(t.provider, t.providerSubject),
    index("user_identities_user_id_idx").on(t.userId),
  ],
);

// Teacher Cohorts
export const teacherCohorts = pgTable(
  "teacher_cohorts",
  {
    teacherId: text("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.teacherId, t.cohortId] })],
);

// Class Memberships (source of truth for a learner's class; users.cohort_id caches the active one)
export const classMemberships = pgTable(
  "class_memberships",
  {
    id: text("id").primaryKey(), // cmb_ ULID
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // provisioned | self_join
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedBy: text("ended_by").references(() => users.id, { onDelete: "set null" }),
    endReason: text("end_reason"), // left | removed | class_deleted
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("class_memberships_active_student_idx")
      .on(t.studentId)
      .where(sql`ended_at IS NULL`),
    index("class_memberships_cohort_ended_idx").on(t.cohortId, t.endedAt),
    check("class_memberships_source_check", sql`${t.source} IN ('provisioned', 'self_join')`),
    check(
      "class_memberships_end_reason_check",
      sql`${t.endReason} IS NULL OR ${t.endReason} IN ('left', 'removed', 'class_deleted')`,
    ),
    check("class_memberships_ended_check", sql`(${t.endedAt} IS NULL) = (${t.endReason} IS NULL)`),
  ],
);

// Consent Records
export const consentRecords = pgTable(
  "consent_records",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(), // core_learning | ai_free_text | ai_personalization | research_use | class_sharing
    method: text("method").notNull(), // school_paper | school_digital
    evidenceRef: text("evidence_ref").notNull(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: text("revoked_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("consent_active_scope_idx")
      .on(t.studentId, t.scope)
      .where(sql`revoked_at IS NULL`),
  ],
);

// Auth Sessions
export const authSessions = pgTable("auth_sessions", {
  id: text("id").primaryKey(), // sha-256 of token
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  deviceKind: text("device_kind").default("personal").notNull(), // shared | personal
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Feature Flags
export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Categories (World catalog groupings: school subjects + explore areas)
export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  group: text("group").notNull(), // school | explore
  title: text("title").notNull(),
  icon: text("icon").notNull(),
  colour: text("colour").notNull(),
  ord: integer("ord").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Courses (Curated and generated topic courses)
export const courses = pgTable("courses", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(), // curated | generated
  categoryId: text("category_id")
    .notNull()
    .references(() => categories.id),
  subjectId: text("subject_id"), // nullable (MATH, SCI, ...; null for explore)
  title: text("title").notNull(),
  studentTitle: text("student_title").notNull(),
  description: varchar("description", { length: 140 }).notNull(),
  icon: text("icon").notNull(),
  gradeMin: integer("grade_min"),
  gradeMax: integer("grade_max"),
  status: text("status").notNull(), // ready | preparing | unavailable
  generatedTopicRef: text("generated_topic_ref"),
  contentVersion: integer("content_version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Chapters (Units within a course; kept table name chapters to avoid churning existing references)
export const chapters = pgTable("chapters", {
  id: text("id").primaryKey(),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id),
  subjectId: text("subject_id"),
  strand: text("strand").notNull(),
  title: text("title").notNull(),
  ord: integer("ord").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Concepts
export const concepts = pgTable("concepts", {
  id: text("id").primaryKey(),
  chapterId: text("chapter_id")
    .notNull()
    .references(() => chapters.id),
  subjectId: text("subject_id"),
  source: text("source").default("curated").notNull(), // curated | generated
  verifiability: text("verifiability").default("exact").notNull(), // exact | rubric | open
  safetyClass: text("safety_class").default("standard").notNull(), // standard | caution | restricted
  objective: text("objective"),
  topicId: text("topic_id"),
  title: text("title").notNull(),
  studentTitle: text("student_title").notNull(),
  description: text("description").notNull(),
  gradeMin: integer("grade_min").notNull(),
  gradeMax: integer("grade_max").notNull(),
  topoOrder: integer("topo_order").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Worlds (Student-owned instances of a course)
/**
 * I6 (E5): a teacher assigns a ready catalog course to their class. Every class learner gets the
 * world (origin class_assigned) or has their existing world marked assigned; later joiners too.
 * An optional focus concept stays the world's focus until the learner demonstrates it.
 */
export const classWorldAssignments = pgTable(
  "class_world_assignments",
  {
    id: text("id").primaryKey(), // cwa_ ULID
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id),
    focusConceptId: text("focus_concept_id").references(() => concepts.id),
    assignedBy: text("assigned_by").notNull(),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).defaultNow().notNull(),
    unassignedAt: timestamp("unassigned_at", { withTimezone: true }),
    unassignedBy: text("unassigned_by"),
  },
  (t) => [
    uniqueIndex("class_world_assignments_active_idx")
      .on(t.cohortId, t.courseId)
      .where(sql`unassigned_at IS NULL`),
  ],
);

export const worlds = pgTable(
  "worlds",
  {
    id: text("id").primaryKey(), // wld_ ULID
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id),
    status: text("status").default("active").notNull(), // active | paused | archived
    origin: text("origin").notNull(), // suggested | typed | browsed | first_run | migrated | seeded | class_assigned
    pinned: boolean("pinned").default(false).notNull(),
    /** E5: set while the learner's class has this world assigned; cleared on unassign or leaving. */
    assignmentId: text("assignment_id").references(() => classWorldAssignments.id, {
      onDelete: "set null",
    }),
    /** E5: the teacher's focus concept, copied from the assignment; applies until demonstrated. */
    assignedFocusConceptId: text("assigned_focus_concept_id").references(() => concepts.id),
    focusConceptId: text("focus_concept_id").references(() => concepts.id),
    startConceptId: text("start_concept_id").references(() => concepts.id),
    quickCheckDoneAt: timestamp("quick_check_done_at", { withTimezone: true }),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("worlds_student_course_active_idx")
      .on(t.studentId, t.courseId)
      .where(sql`status <> 'archived'`),
    index("worlds_student_status_opened_idx").on(t.studentId, t.status, t.lastOpenedAt.desc()),
  ],
);

// Concept Edges
export const conceptEdges = pgTable(
  "concept_edges",
  {
    prereqId: text("prereq_id")
      .notNull()
      .references(() => concepts.id),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.prereqId, t.conceptId] })],
);

// Misconceptions
export const misconceptions = pgTable("misconceptions", {
  id: text("id").primaryKey(),
  conceptIds: text("concept_ids").array().notNull(),
  title: text("title").notNull(),
  studentFeedback: text("student_feedback").notNull(),
  teacherNote: text("teacher_note").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Templates
export const templates = pgTable(
  "templates",
  {
    id: text("id").notNull(),
    version: integer("version").notNull(),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    difficulty: smallint("difficulty").notNull(),
    answerKind: text("answer_kind").notNull(),
    reviewStatus: text("review_status").notNull(), // draft | reviewed | retired
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.id, t.version] })],
);

// Item Instances
// Item Instances (Materialized items from templates or generated packs)
export const itemInstances = pgTable(
  "item_instances",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").notNull(),
    templateVersion: integer("template_version").notNull(),
    seed: integer("seed").notNull(),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    source: text("source").default("template").notNull(), // template | pack
    packItemId: text("pack_item_id").references(() => packItems.id, { onDelete: "set null" }),
    prompt: jsonb("prompt").notNull(),
    answer: jsonb("answer").notNull(),
    misconceptionAnswers: jsonb("misconception_answers").default({}).notNull(),
    hints: jsonb("hints").notNull(),
    workedExample: jsonb("worked_example").notNull(),
    visual: jsonb("visual"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("item_instances_unique_idx").on(t.templateId, t.templateVersion, t.seed),
    index("item_instances_pack_item_idx").on(t.packItemId),
  ],
);

// Lesson Plans (Rules-compiled or planner-generated)
export const lessonPlans = pgTable(
  "lesson_plans",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    worldId: text("world_id").references(() => worlds.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    mode: text("mode").notNull(), // learn | review | explore
    basis: jsonb("basis").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    plan: jsonb("plan").notNull(),
    status: text("status").default("active").notNull(), // active | shadow | superseded | failed | fallback
    provider: text("provider").default("rules").notNull(),
    model: text("model").default("rules-1.0").notNull(),
    promptVersion: text("prompt_version").default("rules-1.0").notNull(),
    validation: jsonb("validation").default({ ok: true, errors: [] }).notNull(),
    repairCount: integer("repair_count").default(0).notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    costMicroInr: numeric("cost_micro_inr").default("0").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
  },
  (t) => [
    index("lesson_plans_lookup_idx").on(t.studentId, t.worldId, t.mode, t.status, t.createdAt),
  ],
);

// Learning Sessions
export const learningSessions = pgTable("learning_sessions", {
  id: text("id").primaryKey(),
  studentId: text("student_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  worldId: text("world_id").references(() => worlds.id, { onDelete: "set null" }),
  mode: text("mode").notNull(), // learn | review | explore | quest | boss | quick_check | solve_followup
  focusConceptId: text("focus_concept_id").references(() => concepts.id),
  planId: text("plan_id").references(() => lessonPlans.id, { onDelete: "set null" }),
  status: text("status").default("active").notNull(), // active | completed | abandoned
  budgetS: integer("budget_s").default(900).notNull(),
  stepSeq: integer("step_seq").default(0).notNull(),
  currentStep: jsonb("current_step"),
  beatCursor: jsonb("beat_cursor"),
  moveUses: jsonb("move_uses").default({}).notNull(),
  caps: jsonb("caps").default({}).notNull(),
  counters: jsonb("counters").default({}).notNull(),
  plan: jsonb("plan").default({}).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Attempts (Append-only)
export const attempts = pgTable(
  "attempts",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => learningSessions.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    worldId: text("world_id").references(() => worlds.id, { onDelete: "set null" }),
    clientAttemptId: text("client_attempt_id").notNull(),
    stepSeq: integer("step_seq").notNull(),
    itemInstanceId: text("item_instance_id")
      .notNull()
      .references(() => itemInstances.id),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    rawAnswer: varchar("raw_answer", { length: 64 }).notNull(),
    parsed: jsonb("parsed"),
    outcome: text("outcome").notNull(), // correct | incorrect | unparseable | not_simplified
    misconceptionId: text("misconception_id"),
    assistanceLevel: smallint("assistance_level").default(0).notNull(),
    assistanceSource: jsonb("assistance_source").default([]).notNull(),
    evidenceGrade: text("evidence_grade").notNull(), // E1 | E2 | E3 (required; never implicit)
    contentTier: text("content_tier").default("T1").notNull(), // T1 | T2 | T3
    tryNo: smallint("try_no").default(1).notNull(),
    isReview: boolean("is_review").default(false).notNull(),
    mode: text("mode").notNull(),
    verifierVersion: text("verifier_version").default("verify-1.0").notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    response: jsonb("response").default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("attempts_session_client_idx").on(t.sessionId, t.clientAttemptId),
    // Belief replays and the replay audit read a learner's attempts per concept (I8 finding).
    index("attempts_student_concept_created_idx").on(t.studentId, t.conceptId, t.createdAt),
    check("attempts_evidence_grade_check", sql`${t.evidenceGrade} IN ('E1', 'E2', 'E3')`),
    check("attempts_content_tier_check", sql`${t.contentTier} IN ('T1', 'T2', 'T3')`),
  ],
);

// Events (Append-only)
export const events = pgTable("events", {
  id: text("id").primaryKey(),
  studentId: text("student_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  sessionId: text("session_id").references(() => learningSessions.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  payload: jsonb("payload").default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Concept Beliefs (Projection, rebuilt by replay)
export const conceptBeliefs = pgTable(
  "concept_beliefs",
  {
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    status: text("status").default("not_assessed").notNull(),
    estimate: numeric("estimate", { precision: 5, scale: 4 }),
    reliability: text("reliability").default("missing").notNull(),
    independentN: integer("independent_n").default(0).notNull(),
    independentCorrectN: integer("independent_correct_n").default(0).notNull(),
    demonstratedAt: timestamp("demonstrated_at", { withTimezone: true }),
    retainedAt: timestamp("retained_at", { withTimezone: true }),
    firstNeedsSupportAt: timestamp("first_needs_support_at", { withTimezone: true }),
    lastEvidenceAt: timestamp("last_evidence_at", { withTimezone: true }),
    activeMisconceptionIds: text("active_misconception_ids").array().default([]).notNull(),
    policyVersion: text("policy_version").default("rules-1.0").notNull(),
    version: integer("version").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.conceptId] })],
);

// Student State
export const studentState = pgTable("student_state", {
  studentId: text("student_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  stateVersion: integer("state_version").default(0).notNull(),
  learnerLevel: text("learner_level"),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  sparksTotal: integer("sparks_total").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Decision Traces
export const decisionTraces = pgTable(
  "decision_traces",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => learningSessions.id, { onDelete: "cascade" }),
    triggerEventId: text("trigger_event_id"),
    situation: text("situation"),
    source: text("source").default("rules_default").notNull(), // referee | plan | rules_default | shadow
    planId: text("plan_id"),
    beatId: text("beat_id"),
    moveId: text("move_id"),
    context: jsonb("context").notNull(),
    result: jsonb("result").notNull(),
    policyVersion: text("policy_version").default("rules-1.0").notNull(),
    provider: text("provider").default("rules").notNull(),
    fallbackUsed: boolean("fallback_used").default(false).notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("decision_traces_session_created_idx").on(t.sessionId, t.createdAt)],
);

// Review Schedule
export const reviewSchedule = pgTable(
  "review_schedule",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    kind: text("kind").notNull(), // warmup | retention | retry
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    status: text("status").default("due").notNull(), // due | done | cancelled
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("review_schedule_due_idx")
      .on(t.studentId, t.conceptId, t.kind)
      .where(sql`status = 'due'`),
  ],
);

// Quests
export const quests = pgTable(
  "quests",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questDate: date("quest_date").notNull(),
    slots: jsonb("slots").default([]).notNull(),
    status: text("status").default("in_progress").notNull(),
    sessionId: text("session_id").references(() => learningSessions.id),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("quests_student_date_idx").on(t.studentId, t.questDate)],
);

// Boss Battles
export const bossBattles = pgTable("boss_battles", {
  id: text("id").primaryKey(),
  studentId: text("student_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  unitId: text("unit_id")
    .notNull()
    .references(() => chapters.id),
  worldId: text("world_id").references(() => worlds.id, { onDelete: "set null" }),
  sessionId: text("session_id")
    .notNull()
    .references(() => learningSessions.id),
  itemIds: text("item_ids").array().default([]).notNull(),
  correctN: integer("correct_n").default(0).notNull(),
  status: text("status").default("active").notNull(), // active | defeated | retreated
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Sparks Ledger
export const sparksLedger = pgTable(
  "sparks_ledger",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    kind: text("kind").notNull(),
    amount: integer("amount").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("sparks_source_kind_idx").on(t.sourceId, t.kind)],
);

// Comeback Cards
export const comebackCards = pgTable(
  "comeback_cards",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id),
    transitionEventId: text("transition_event_id").notNull(),
    pastAttemptIds: text("past_attempt_ids").array().default([]).notNull(),
    presentAttemptIds: text("present_attempt_ids").array().default([]).notNull(),
    message: jsonb("message").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("comeback_transition_idx").on(t.studentId, t.transitionEventId)],
);

// Solve Threads
export const solveThreads = pgTable("solve_threads", {
  id: text("id").primaryKey(),
  studentId: text("student_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  status: text("status").default("active").notNull(),
  restated: text("restated").notNull(),
  problemType: text("problem_type").notNull(),
  conceptGuess: text("concept_guess").references(() => concepts.id),
  verifiedAnswer: jsonb("verified_answer"),
  studentTries: integer("student_tries").default(0).notNull(),
  tutorTurns: integer("tutor_turns").default(0).notNull(),
  // E4.2 (B7): chat | guided (a refused gate drops the thread to guided); recall | steps; how many
  // recall hints were given (each a little more specific); the tutor prompt version.
  mode: text("mode").default("chat").notNull(),
  phase: text("phase").default("recall").notNull(),
  recallHints: integer("recall_hints").default(0).notNull(),
  promptVersion: text("prompt_version"),
  revealedAt: timestamp("revealed_at", { withTimezone: true }),
  purgeAfter: timestamp("purge_after", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Solve Messages
export const solveMessages = pgTable("solve_messages", {
  id: text("id").primaryKey(),
  threadId: text("thread_id")
    .notNull()
    .references(() => solveThreads.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // student | assistant | system
  text: text("text").notNull(),
  guard: jsonb("guard"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Flags
export const flags = pgTable(
  "flags",
  {
    id: text("id").primaryKey(),
    // Nullable for self-signed-up learners without a class; null-cohort flags go to staff queue only.
    cohortId: text("cohort_id").references(() => cohorts.id, { onDelete: "cascade" }),
    studentId: text("student_id").references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // needs_teacher | safety | content_error
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    summary: text("summary").notNull(),
    status: text("status").default("open").notNull(), // open | resolved
    resolvedBy: text("resolved_by").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // Escalation (R8) asks a teacher at most once at a time per learner and concept.
    uniqueIndex("flags_open_needs_teacher_idx")
      .on(t.studentId, t.sourceType, t.sourceId)
      .where(sql`kind = 'needs_teacher' AND status = 'open'`),
  ],
);

// Topic Safety Checks (aggregate outcome log; never stores studentId or raw typed text)
export const topicChecks = pgTable("topic_checks", {
  id: text("id").primaryKey(),
  outcome: text("outcome").notNull(), // allowed | restricted | blocked | not_a_topic | safety_concern
  canonicalTitle: text("canonical_title"), // allowed only; null otherwise
  // E3.1 (B1): the learner's topic tier (under_18 | adult) and the gate prompt version; aggregate
  // counts by tier and day feed the console monitoring tile. Never per learner.
  tier: text("tier").default("under_18").notNull(),
  promptVersion: text("prompt_version").default("gate-1.0").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// E3.2 (founder decision B2): a staff-written course offered in place of a restricted topic.
// Keyed by the restricted entry's key in packages/content explore-policy.ts; staff manage it on
// /console/intel.
export const restrictedAlternatives = pgTable("restricted_alternatives", {
  restrictedKey: text("restricted_key").primaryKey(),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// LLM Calls
export const llmCalls = pgTable(
  "llm_calls",
  {
    id: text("id").primaryKey(),
    purpose: text("purpose").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").default(0).notNull(),
    outputTokens: integer("output_tokens").default(0).notNull(),
    costMicroInr: numeric("cost_micro_inr").default("0").notNull(),
    latencyMs: integer("latency_ms").default(0).notNull(),
    outcome: text("outcome").notNull(),
    // E2 follow-ups: the provider's finish_reason ("length" = cut off by the output cap), counted
    // per role on /console/intel.
    finishReason: text("finish_reason"),
    // Session 11 (ISOQUANT request hygiene): metadata only, never prompt, output or reasoning text.
    // The provider's x-request-id, the HTTP status, its error code, the tokens it reported for
    // reasoning and for cached input, and what the gateway decided about retrying.
    requestId: text("request_id"),
    httpStatus: integer("http_status"),
    errorCode: text("error_code"),
    reasoningTokens: integer("reasoning_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    retryDecision: text("retry_decision"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // E2.4: month-to-date spend is summed by created_at before every model call.
    index("llm_calls_created_at_idx").on(t.createdAt),
  ],
);

// Monthly AI spend counter (E2.4, H5): one row per IST calendar month, seeded from the llm_calls
// sum the first time the month is used and kept in step in the same transactions that write
// llm_calls costs, so the before-call budget check is O(1) and serialised by the row lock.
export const aiBudgetMonths = pgTable("ai_budget_months", {
  month: text("month").primaryKey(), // YYYY-MM (Asia/Kolkata)
  spentMicroInr: numeric("spent_micro_inr").default("0").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// Audit Log
export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  metadata: jsonb("metadata").default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Deletion Requests
export const deletionRequests = pgTable("deletion_requests", {
  id: text("id").primaryKey(),
  studentId: text("student_id").notNull(),
  requestedBy: text("requested_by").notNull(),
  status: text("status").default("pending").notNull(), // pending | cancelled | completed
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Pedagogy Stats (30-day rolling projection over moves + outcomes, rebuildable by replay)
export const pedagogyStats = pgTable(
  "pedagogy_stats",
  {
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    unitId: text("unit_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    moveFamily: text("move_family").notNull(),
    tried: integer("tried").default(0).notNull(),
    success: integer("success").default(0).notNull(),
    selfReportN: integer("self_report_n").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.unitId, t.moveFamily] })],
);

// Cohort Priors (Aggregated move success rates per concept across intel-enabled cohorts)
export const cohortPriors = pgTable(
  "cohort_priors",
  {
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    moveFamily: text("move_family").notNull(),
    n: integer("n").default(0).notNull(),
    studentsN: integer("students_n").default(0).notNull(),
    successRate: doublePrecision("success_rate").default(0).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.conceptId, t.moveFamily] })],
);

// Practice Status (Projection over E2 evidence only; never merges with mastery)
export const practiceStatus = pgTable(
  "practice_status",
  {
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    status: text("status").default("unexplored").notNull(), // unexplored | explored | practising | confident
    version: integer("version").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.conceptId] })],
);

// Learner Preferences (Optional interests and reading level)
export const learnerPrefs = pgTable("learner_prefs", {
  studentId: text("student_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  interests: text("interests")
    .array()
    .default(sql`ARRAY[]::text[]`)
    .notNull(),
  readingLevel: text("reading_level").default("standard").notNull(), // simple | standard
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// Background Jobs (Idempotent workers using SELECT ... FOR UPDATE SKIP LOCKED)
export const jobs = pgTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(), // plan_ahead | plan_refresh | author_topic | author_concept | regrade | priors_rollup | trust_eval | trust_nightly | trust_recheck | topic_regate | account_erasure
    dedupeKey: text("dedupe_key"),
    payload: jsonb("payload").default({}).notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    status: text("status").default("pending").notNull(), // pending | running | done | failed
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("jobs_status_run_after_idx").on(t.status, t.runAfter),
    uniqueIndex("jobs_active_dedupe_idx")
      .on(t.dedupeKey)
      .where(sql`${t.dedupeKey} IS NOT NULL AND ${t.status} IN ('pending', 'running')`),
  ],
);

// Generated Course Topic Metadata (§A19 topics mapped onto courses per §A20.2)
export const courseTopics = pgTable(
  "course_topics",
  {
    courseId: text("course_id")
      .primaryKey()
      .references(() => courses.id, { onDelete: "cascade" }),
    canonicalTitle: text("canonical_title").notNull(),
    slug: text("slug").notNull(),
    gradeBand: text("grade_band").default("other").notNull(), // "6".."12" | "college" | "other"
    locale: text("locale").default("en-IN").notNull(),
    createdFrom: text("created_from").default("student").notNull(), // "catalog" | "student"
    // E3.1 (B1): the strictest tier whose gate allowed this topic. Adult-tier topics are never shown
    // to, reused by or opened by under-18 learners.
    policyTier: text("policy_tier").default("under_18").notNull(),
    // E3.2: the topic gate prompt version this topic last passed. When the gate prompt changes, the
    // regate job re-gates every live generated topic and quarantines any that now fail.
    gatedPromptVersion: text("gated_prompt_version").default("gate-1.0").notNull(),
    authorPromptVersion: text("author_prompt_version").default("author-1.0").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("course_topics_dedupe_idx").on(t.slug, t.gradeBand, t.locale, t.authorPromptVersion),
    check("course_topics_created_from_check", sql`${t.createdFrom} IN ('catalog', 'student')`),
  ],
);

// Content Packs (Phase I6 authored & checked per-concept packs; §A12, §A19)
export const contentPacks = pgTable(
  "content_packs",
  {
    id: text("id").primaryKey(), // pck_ ULID
    courseId: text("course_id").references(() => courses.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    version: integer("version").default(1).notNull(),
    gradeBand: text("grade_band").default("other").notNull(),
    locale: text("locale").default("en-IN").notNull(),
    authorPromptVersion: text("author_prompt_version").default("author-1.0").notNull(),
    tier: text("tier").default("T3").notNull(), // T1 | T3 | T4
    reviewStatus: text("review_status").default("pending").notNull(), // pending | approved | quarantined | retired
    reviewedBy: text("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    critic: jsonb("critic").default({}).notNull(),
    // Content standard v1 (Session 16): { keyIdea, hook, sequence } of the concept kit.
    kit: jsonb("kit").default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("content_packs_concept_status_idx").on(t.conceptId, t.tier, t.reviewStatus),
    index("content_packs_course_idx").on(t.courseId),
    check("content_packs_tier_check", sql`${t.tier} IN ('T1', 'T3', 'T4')`),
    check(
      "content_packs_review_status_check",
      sql`${t.reviewStatus} IN ('pending', 'approved', 'quarantined', 'retired')`,
    ),
  ],
);

// Pack Items (Practice items inside a content pack; key is server-only per I9)
export const packItems = pgTable(
  "pack_items",
  {
    id: text("id").primaryKey(), // pki_ ULID
    packId: text("pack_id")
      .notNull()
      .references(() => contentPacks.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    itemRefId: text("item_ref_id").notNull(),
    kind: text("kind").notNull(), // choice | multi_select | order | match | cloze | quantity
    difficulty: smallint("difficulty").notNull(), // 1 | 2 | 3
    prompt: jsonb("prompt").notNull(),
    key: jsonb("key").notNull(),
    distractorMap: jsonb("distractor_map").default({}).notNull(),
    hints: jsonb("hints").notNull(),
    workedExample: jsonb("worked_example").notNull(),
    visual: jsonb("visual"),
    visualRole: text("visual_role").default("prompt").notNull(),
    // Content standard v1 (Session 16): question (fixed or pattern) | retrieval | challenge.
    role: text("role").default("question").notNull(),
    skill: text("skill"),
    targets: jsonb("targets").default([]).notNull(), // misconception codes the question targets
    // A number pattern (content standard §6): instances are made from it with a seed at serve
    // time and their answers computed by code. Server-only, like the key.
    pattern: jsonb("pattern"),
    solver: jsonb("solver").default({}).notNull(),
    critic: jsonb("critic").default({}).notNull(),
    tier: text("tier").default("T3").notNull(), // T1 | T3 | T4
    status: text("status").default("active").notNull(), // active | quarantined | retired
    reviewedBy: text("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    disputesN: integer("disputes_n").default(0).notNull(),
    // Earned trust (§A20.14, I21). Written only by apps/web/server/intel/trust-store.ts.
    trustStatus: text("trust_status").default("practice").notNull(), // practice | computed | graduated | promoted | quarantined | retired
    trustRuleVersion: text("trust_rule_version").default("trust-1.0").notNull(),
    trustChangedAt: timestamp("trust_changed_at", { withTimezone: true }).defaultNow().notNull(),
    trustStats: jsonb("trust_stats").default({}).notNull(), // the numbers behind the last change
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("pack_items_serve_idx").on(t.conceptId, t.status, t.tier, t.difficulty),
    index("pack_items_pack_idx").on(t.packId),
    check("pack_items_tier_check", sql`${t.tier} IN ('T1', 'T3', 'T4')`),
    check("pack_items_status_check", sql`${t.status} IN ('active', 'quarantined', 'retired')`),
    check("pack_items_difficulty_check", sql`${t.difficulty} >= 1 AND ${t.difficulty} <= 3`),
    check("pack_items_role_check", sql`${t.role} IN ('question', 'retrieval', 'challenge')`),
    check(
      "pack_items_trust_status_check",
      sql`${t.trustStatus} IN ('practice', 'computed', 'graduated', 'promoted', 'quarantined', 'retired')`,
    ),
  ],
);

// Pack item trust history (§A20.14, I21): one row per trust change, with its rule version and stats.
export const packItemTrustEvents = pgTable(
  "pack_item_trust_events",
  {
    id: text("id").primaryKey(), // pte_ ULID
    packItemId: text("pack_item_id")
      .notNull()
      .references(() => packItems.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"), // null for the status an item was stored with
    toStatus: text("to_status").notNull(),
    reason: text("reason").notNull(),
    ruleVersion: text("rule_version").notNull(),
    stats: jsonb("stats").default({}).notNull(),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("pack_item_trust_events_item_idx").on(t.packItemId, t.createdAt)],
);

// Pack Explanations (picture / everyday / steps routes per pack)
export const packExplanations = pgTable(
  "pack_explanations",
  {
    id: text("id").primaryKey(),
    packId: text("pack_id")
      .notNull()
      .references(() => contentPacks.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    route: text("route").notNull(), // picture | everyday | steps
    body: jsonb("body").notNull(),
    visual: jsonb("visual"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("pack_explanations_pack_route_idx").on(t.packId, t.route)],
);

// Pack Misconceptions (author-generated GMC-* records per pack)
export const packMisconceptions = pgTable(
  "pack_misconceptions",
  {
    id: text("id").primaryKey(),
    packId: text("pack_id")
      .notNull()
      .references(() => contentPacks.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    code: text("code").notNull(), // GMC-1, GMC-2...
    title: text("title").notNull(),
    studentFeedback: text("student_feedback").notNull(),
    teacherNote: text("teacher_note").notNull(),
    // Content standard v1: the true idea, and the question that catches the misconception.
    refutation: text("refutation"),
    diagnosticItemRef: text("diagnostic_item_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("pack_misconceptions_pack_code_idx").on(t.packId, t.code)],
);

// Class item approvals (E1.4, INTELLIGENCE §A20.14): a teacher's "Approve for my class" on an
// AI-made item from the class review queue. That class's learners' attempts on the item are E1 while
// it is in practice; the item's global trust never changes.
export const classItemApprovals = pgTable(
  "class_item_approvals",
  {
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
    packItemId: text("pack_item_id")
      .notNull()
      .references(() => packItems.id, { onDelete: "cascade" }),
    approvedBy: text("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.cohortId, t.packItemId] }),
    index("class_item_approvals_item_idx").on(t.packItemId),
  ],
);

// Item Disputes (unique per packItemId + studentId; 2 distinct students trigger quarantine)
export const disputes = pgTable(
  "disputes",
  {
    id: text("id").primaryKey(), // dsp_ ULID
    packItemId: text("pack_item_id")
      .notNull()
      .references(() => packItems.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemInstanceId: text("item_instance_id").references(() => itemInstances.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(), // answer_looks_wrong | question_unclear | not_ok_for_me
    // Who reported it (E1.4): a learner, or a teacher or staff member (`studentId` holds their user id).
    reporterRole: text("reporter_role").default("learner").notNull(), // learner | teacher | staff
    // open -> checked (the key re-check found the key right) | upheld (key wrong; item retired).
    status: text("status").default("open").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("disputes_pack_item_student_idx").on(t.packItemId, t.studentId),
    index("disputes_pack_item_idx").on(t.packItemId),
    check("disputes_status_check", sql`${t.status} IN ('open', 'checked', 'upheld')`),
    check(
      "disputes_reporter_role_check",
      sql`${t.reporterRole} IN ('learner', 'teacher', 'staff')`,
    ),
  ],
);

// Ops heartbeat (Session 10): every POST /api/ops/tick writes this one row, even when no job is
// due, so a managed database that pauses when idle always sees real activity.
export const opsHeartbeat = pgTable("ops_heartbeat", {
  id: text("id").primaryKey(), // always "tick"
  lastTickAt: timestamp("last_tick_at", { withTimezone: true }).notNull(),
  tickCount: integer("tick_count").default(0).notNull(),
  lastResult: jsonb("last_result").default({}).notNull(),
});

// Sign-up invites (Session 10): with SIGNUP_MODE=invite a new account needs one of these, or a
// class code. Staff create and revoke them in the console. Only the code's sha-256 is stored; the
// code itself is shown once, when it is made.
export const signupInvites = pgTable(
  "signup_invites",
  {
    id: text("id").primaryKey(), // inv_
    codeHash: text("code_hash").notNull().unique(),
    codeHint: text("code_hint").notNull(), // last 4 characters, to tell codes apart
    label: text("label").notNull(),
    maxUses: integer("max_uses").notNull(),
    usedCount: integer("used_count").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("signup_invites_max_uses_check", sql`${t.maxUses} >= 1`),
    check(
      "signup_invites_used_count_check",
      sql`${t.usedCount} >= 0 AND ${t.usedCount} <= ${t.maxUses}`,
    ),
  ],
);

// Step speed (Session 10): how long the server took to answer each "check my answer" (attempt) and
// "next" (advance) request, for the p50/p95 on /console/intel (budget: p95 <= 800 ms). No learner
// id: only the kind, the duration and when. Kept 30 days (ops/retention.ts).
export const stepTimings = pgTable(
  "step_timings",
  {
    id: text("id").primaryKey(), // stt_
    kind: text("kind").notNull(), // attempt | advance
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("step_timings_created_at_idx").on(t.createdAt),
    check("step_timings_kind_check", sql`${t.kind} IN ('attempt', 'advance')`),
  ],
);

// Session 12: educator review of curated content (lessons, templates, item-bank items), which lives
// in packages/content as code and data. A decision is keyed by the content's id and a hash of the
// content (server/content-review/catalog.ts), so it survives ops:migrate re-syncing content, and
// content that changes after approval (a new hash) is a draft again. Every decision is also an
// audit_log row (staff.content.review).
/**
 * Session 15: the premade topic catalog (content/catalog/plan.csv), one row per planned topic, and
 * its build state. Plan fields are synced from the file; build fields are written by
 * `pnpm catalog:build` and by the catalog file loader (ops:migrate). Trust statistics and reviews
 * stay with the items (keyed by item id) and content_reviews (kind catalog_topic, by content hash).
 */
export const catalogTopics = pgTable(
  "catalog_topics",
  {
    slug: text("slug").primaryKey(), // class-<level>-<title slug>
    level: text("level").notNull(), // "6".."12"
    subjectId: text("subject_id").notNull(), // a school category id
    title: text("title").notNull(),
    aliases: jsonb("aliases").$type<string[]>().default([]).notNull(),
    syllabusRef: text("syllabus_ref").default("").notNull(),
    priority: integer("priority").default(2).notNull(),
    planStatus: text("plan_status").default("draft").notNull(), // draft | checked | retired
    inPlan: boolean("in_plan").default(true).notNull(), // false once the row leaves plan.csv
    // Session 16 (A2): plan (built from the title) | curated (a staff-made catalog course, linked by
    // title and level; its content hash is computed from the database).
    source: text("source").default("plan").notNull(),
    courseId: text("course_id").references(() => courses.id, { onDelete: "set null" }),
    buildStatus: text("build_status").default("planned").notNull(), // planned | building | built | failed
    buildError: text("build_error"),
    buildCostMicroInr: integer("build_cost_micro_inr").default(0).notNull(),
    contentHash: text("content_hash"),
    builtAt: timestamp("built_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("catalog_topics_course_idx").on(t.courseId),
    check(
      "catalog_topics_build_status_check",
      sql`${t.buildStatus} IN ('planned', 'building', 'built', 'failed')`,
    ),
    check(
      "catalog_topics_plan_status_check",
      sql`${t.planStatus} IN ('draft', 'checked', 'retired')`,
    ),
    check("catalog_topics_source_check", sql`${t.source} IN ('plan', 'curated')`),
  ],
);

/**
 * Session 15: how each typed topic was served, for the share served from the catalog
 * (/console/catalog). No learner id and no text: the outcome and the time only.
 * catalog: a catalog topic opened (an exact match, or picked from "Ready now"); existing: another
 * learner's topic reused; generated: a new topic was generated; gated: the topic gate stopped it.
 */
export const typedTopicOutcomes = pgTable(
  "typed_topic_outcomes",
  {
    id: text("id").primaryKey(),
    outcome: text("outcome").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("typed_topic_outcomes_created_idx").on(t.createdAt),
    check(
      "typed_topic_outcomes_outcome_check",
      sql`${t.outcome} IN ('catalog', 'existing', 'generated', 'gated')`,
    ),
  ],
);

export const contentReviews = pgTable(
  "content_reviews",
  {
    kind: text("kind").notNull(), // lesson | template | bank_item | catalog_topic
    contentId: text("content_id").notNull(),
    contentHash: text("content_hash").notNull(), // sha256 hex
    status: text("status").notNull(), // approved | needs_changes
    note: text("note"),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.contentId, t.contentHash] }),
    check(
      "content_reviews_kind_check",
      sql`${t.kind} IN ('lesson', 'template', 'bank_item', 'catalog_topic')`,
    ),
    check("content_reviews_status_check", sql`${t.status} IN ('approved', 'needs_changes')`),
  ],
);

/** Pilot launch kit: in-app learner feedback (1-5 face rating + optional note, never sent to AI). */
export const learnerFeedback = pgTable(
  "learner_feedback",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    note: text("note"),
    route: text("route").notNull(),
    sessionId: text("session_id").references(() => learningSessions.id, { onDelete: "set null" }),
    appVersion: text("app_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("learner_feedback_created_idx").on(t.createdAt),
    index("learner_feedback_rating_created_idx").on(t.rating, t.createdAt),
    check("learner_feedback_rating_check", sql`${t.rating} >= 1 AND ${t.rating} <= 5`),
  ],
);

/** Pilot launch kit: cached aggregate pilot metrics snapshot (no PII/names; refreshed on 5-min tick or on view). */
export const pilotMetricsSnapshots = pgTable("pilot_metrics_snapshots", {
  id: text("id").primaryKey(),
  computedAt: timestamp("computed_at", { withTimezone: true }).defaultNow().notNull(),
  payload: jsonb("payload").notNull(),
});

/** Pilot launch kit: anonymous PWA install funnel counts (zero learner ID or PII). */
export const pwaEvents = pgTable(
  "pwa_events",
  {
    id: text("id").primaryKey(),
    eventType: text("event_type").notNull(), // prompt_shown | prompt_accepted | prompt_dismissed | app_installed
    platform: text("platform").notNull(), // chrome | ios | in_app | other
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("pwa_events_created_idx").on(t.createdAt),
    check(
      "pwa_events_event_type_check",
      sql`${t.eventType} IN ('prompt_shown', 'prompt_accepted', 'prompt_dismissed', 'app_installed')`,
    ),
    check("pwa_events_platform_check", sql`${t.platform} IN ('chrome', 'ios', 'in_app', 'other')`),
  ],
);

/** In-house error tracking: deduplicated error groups (server & client, zero PII). */
export const errorGroups = pgTable(
  "error_groups",
  {
    id: text("id").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    source: text("source").notNull(), // server | client
    name: text("name").notNull(),
    message: text("message").notNull(),
    firstSeen: timestamp("first_seen", { withTimezone: true }).defaultNow().notNull(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).defaultNow().notNull(),
    count: integer("count").default(1).notNull(),
    firstAppVersion: text("first_app_version").notNull(),
    lastAppVersion: text("last_app_version").notNull(),
    appVersions: jsonb("app_versions")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    topRoute: text("top_route").notNull(),
    status: text("status").default("open").notNull(), // open | resolved | ignored
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("error_groups_fingerprint_uidx").on(t.fingerprint),
    index("error_groups_status_last_seen_idx").on(t.status, t.lastSeen),
    index("error_groups_source_last_seen_idx").on(t.source, t.lastSeen),
    index("error_groups_first_seen_idx").on(t.firstSeen),
    check("error_groups_source_check", sql`${t.source} IN ('server', 'client')`),
    check("error_groups_status_check", sql`${t.status} IN ('open', 'resolved', 'ignored')`),
  ],
);

/** In-house error tracking: individual error occurrences (at most 50 per group, 30-day retention). */
export const errorEvents = pgTable(
  "error_events",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => errorGroups.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    route: text("route").notNull(),
    method: text("method"),
    statusCode: integer("status_code"),
    appVersion: text("app_version").notNull(),
    role: text("role").notNull(), // learner | staff | signed_out
    browserFamily: text("browser_family").notNull(),
    osFamily: text("os_family").notNull(),
    stack: text("stack").notNull(),
  },
  (t) => [
    index("error_events_group_occurred_idx").on(t.groupId, t.occurredAt),
    index("error_events_occurred_idx").on(t.occurredAt),
    check("error_events_role_check", sql`${t.role} IN ('learner', 'staff', 'signed_out')`),
  ],
);
