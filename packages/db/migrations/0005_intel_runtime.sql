-- Phase I4: Runtime intelligence schema additions and E1/E2 backfill
ALTER TABLE "chapters" ADD COLUMN IF NOT EXISTS "subject_id" text;--> statement-breakpoint
UPDATE "chapters" ch
SET "subject_id" = c."subject_id"
FROM "courses" c
WHERE ch."course_id" = c."id"
  AND ch."subject_id" IS NULL;--> statement-breakpoint

ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "subject_id" text;--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'curated' NOT NULL;--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "verifiability" text DEFAULT 'exact' NOT NULL;--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "safety_class" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "objective" text;--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN IF NOT EXISTS "topic_id" text;--> statement-breakpoint
UPDATE "concepts" co
SET
  "subject_id" = COALESCE(ch."subject_id", c."subject_id"),
  "source" = CASE WHEN c."kind" = 'generated' THEN 'generated' ELSE 'curated' END,
  "verifiability" = CASE WHEN c."kind" = 'generated' THEN 'rubric' ELSE 'exact' END,
  "objective" = COALESCE(co."objective", co."description")
FROM "chapters" ch
JOIN "courses" c ON c."id" = ch."course_id"
WHERE co."chapter_id" = ch."id";--> statement-breakpoint

ALTER TABLE "cohorts" ADD COLUMN IF NOT EXISTS "intel_mode" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN IF NOT EXISTS "explore_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN IF NOT EXISTS "explore_requests_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN IF NOT EXISTS "allow_beta_components" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cohorts" DROP CONSTRAINT IF EXISTS "cohorts_grade_check";--> statement-breakpoint
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_grade_check" CHECK ("grade" >= 6 AND "grade" <= 12);--> statement-breakpoint
ALTER TABLE "cohorts" DROP CONSTRAINT IF EXISTS "cohorts_intel_mode_check";--> statement-breakpoint
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_intel_mode_check" CHECK ("intel_mode" IN ('off', 'shadow', 'on'));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "lesson_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"world_id" text,
	"concept_id" text NOT NULL,
	"mode" text NOT NULL,
	"basis" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"plan" jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"provider" text DEFAULT 'rules' NOT NULL,
	"model" text DEFAULT 'rules-1.0' NOT NULL,
	"prompt_version" text DEFAULT 'rules-1.0' NOT NULL,
	"validation" jsonb DEFAULT '{"ok":true,"errors":[]}'::jsonb NOT NULL,
	"repair_count" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"cost_micro_inr" numeric DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone
);--> statement-breakpoint
ALTER TABLE "lesson_plans" DROP CONSTRAINT IF EXISTS "lesson_plans_student_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plans" DROP CONSTRAINT IF EXISTS "lesson_plans_world_id_worlds_id_fk";--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plans" DROP CONSTRAINT IF EXISTS "lesson_plans_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lesson_plans_lookup_idx" ON "lesson_plans" USING btree ("student_id","world_id","mode","status","created_at");--> statement-breakpoint

ALTER TABLE "learning_sessions" ADD COLUMN IF NOT EXISTS "plan_id" text;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD COLUMN IF NOT EXISTS "beat_cursor" jsonb;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD COLUMN IF NOT EXISTS "move_uses" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD COLUMN IF NOT EXISTS "caps" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "learning_sessions" DROP CONSTRAINT IF EXISTS "learning_sessions_plan_id_lesson_plans_id_fk";--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD CONSTRAINT "learning_sessions_plan_id_lesson_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."lesson_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "item_instances" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'template' NOT NULL;--> statement-breakpoint
ALTER TABLE "item_instances" ADD COLUMN IF NOT EXISTS "pack_item_id" text;--> statement-breakpoint

ALTER TABLE "attempts" ADD COLUMN IF NOT EXISTS "evidence_grade" text DEFAULT 'E1' NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN IF NOT EXISTS "content_tier" text DEFAULT 'T1' NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN IF NOT EXISTS "assistance_source" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" DROP CONSTRAINT IF EXISTS "attempts_evidence_grade_check";--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_evidence_grade_check" CHECK ("evidence_grade" IN ('E1', 'E2', 'E3'));--> statement-breakpoint
ALTER TABLE "attempts" DROP CONSTRAINT IF EXISTS "attempts_content_tier_check";--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_content_tier_check" CHECK ("content_tier" IN ('T1', 'T2', 'T3'));--> statement-breakpoint

UPDATE "attempts" a
SET
  "evidence_grade" = 'E2',
  "content_tier" = 'T3'
FROM "concepts" co, "item_instances" ii
WHERE co."id" = a."concept_id"
  AND ii."id" = a."item_instance_id"
  AND (
    co."source" = 'generated'
    OR ii."template_id" LIKE 'dyn\_%'
  );--> statement-breakpoint

ALTER TABLE "decision_traces" ADD COLUMN IF NOT EXISTS "situation" text;--> statement-breakpoint
ALTER TABLE "decision_traces" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'rules_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "decision_traces" ADD COLUMN IF NOT EXISTS "plan_id" text;--> statement-breakpoint
ALTER TABLE "decision_traces" ADD COLUMN IF NOT EXISTS "beat_id" text;--> statement-breakpoint
ALTER TABLE "decision_traces" ADD COLUMN IF NOT EXISTS "move_id" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "decision_traces_session_created_idx" ON "decision_traces" USING btree ("session_id","created_at");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pedagogy_stats" (
	"student_id" text NOT NULL,
	"unit_id" text NOT NULL,
	"move_family" text NOT NULL,
	"tried" integer DEFAULT 0 NOT NULL,
	"success" integer DEFAULT 0 NOT NULL,
	"self_report_n" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pedagogy_stats_student_id_unit_id_move_family_pk" PRIMARY KEY("student_id","unit_id","move_family")
);--> statement-breakpoint
ALTER TABLE "pedagogy_stats" DROP CONSTRAINT IF EXISTS "pedagogy_stats_student_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "pedagogy_stats" ADD CONSTRAINT "pedagogy_stats_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedagogy_stats" DROP CONSTRAINT IF EXISTS "pedagogy_stats_unit_id_chapters_id_fk";--> statement-breakpoint
ALTER TABLE "pedagogy_stats" ADD CONSTRAINT "pedagogy_stats_unit_id_chapters_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "cohort_priors" (
	"concept_id" text NOT NULL,
	"move_family" text NOT NULL,
	"n" integer DEFAULT 0 NOT NULL,
	"students_n" integer DEFAULT 0 NOT NULL,
	"success_rate" double precision DEFAULT 0 NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cohort_priors_concept_id_move_family_pk" PRIMARY KEY("concept_id","move_family")
);--> statement-breakpoint
ALTER TABLE "cohort_priors" DROP CONSTRAINT IF EXISTS "cohort_priors_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "cohort_priors" ADD CONSTRAINT "cohort_priors_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "practice_status" (
	"student_id" text NOT NULL,
	"concept_id" text NOT NULL,
	"status" text DEFAULT 'unexplored' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_status_student_id_concept_id_pk" PRIMARY KEY("student_id","concept_id")
);--> statement-breakpoint
ALTER TABLE "practice_status" DROP CONSTRAINT IF EXISTS "practice_status_student_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "practice_status" ADD CONSTRAINT "practice_status_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_status" DROP CONSTRAINT IF EXISTS "practice_status_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "practice_status" ADD CONSTRAINT "practice_status_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "learner_prefs" (
	"student_id" text PRIMARY KEY NOT NULL,
	"interests" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"reading_level" text DEFAULT 'standard' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "learner_prefs" DROP CONSTRAINT IF EXISTS "learner_prefs_student_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "learner_prefs" ADD CONSTRAINT "learner_prefs_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobs_status_run_after_idx" ON "jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobs_active_dedupe_idx" ON "jobs" USING btree ("dedupe_key") WHERE "dedupe_key" IS NOT NULL AND "status" IN ('pending','running');--> statement-breakpoint

INSERT INTO "feature_flags" ("key", "value", "updated_by")
VALUES
  ('individual_intel_mode', '{"mode":"off"}'::jsonb, 'system'),
  ('intel_kill_switch', '{"enabled":false}'::jsonb, 'system')
ON CONFLICT ("key") DO NOTHING;
