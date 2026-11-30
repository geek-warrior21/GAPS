-- Phase I6: Author pipeline, Explore course topic metadata, content packs, disputes & quarantine

CREATE TABLE IF NOT EXISTS "course_topics" (
	"course_id" text PRIMARY KEY NOT NULL,
	"canonical_title" text NOT NULL,
	"slug" text NOT NULL,
	"grade_band" text DEFAULT 'other' NOT NULL,
	"locale" text DEFAULT 'en-IN' NOT NULL,
	"created_from" text DEFAULT 'student' NOT NULL,
	"author_prompt_version" text DEFAULT 'author-1.0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_topics_created_from_check" CHECK ("course_topics"."created_from" IN ('catalog', 'student'))
);--> statement-breakpoint
ALTER TABLE "course_topics" DROP CONSTRAINT IF EXISTS "course_topics_course_id_courses_id_fk";--> statement-breakpoint
ALTER TABLE "course_topics" ADD CONSTRAINT "course_topics_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_topics_dedupe_idx" ON "course_topics" USING btree ("slug","grade_band","locale","author_prompt_version");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "content_packs" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text,
	"concept_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"grade_band" text DEFAULT 'other' NOT NULL,
	"locale" text DEFAULT 'en-IN' NOT NULL,
	"author_prompt_version" text DEFAULT 'author-1.0' NOT NULL,
	"tier" text DEFAULT 'T3' NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"critic" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_packs_tier_check" CHECK ("content_packs"."tier" IN ('T1', 'T3', 'T4')),
	CONSTRAINT "content_packs_review_status_check" CHECK ("content_packs"."review_status" IN ('pending', 'approved', 'quarantined', 'retired'))
);--> statement-breakpoint
ALTER TABLE "content_packs" DROP CONSTRAINT IF EXISTS "content_packs_course_id_courses_id_fk";--> statement-breakpoint
ALTER TABLE "content_packs" ADD CONSTRAINT "content_packs_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_packs" DROP CONSTRAINT IF EXISTS "content_packs_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "content_packs" ADD CONSTRAINT "content_packs_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_packs" DROP CONSTRAINT IF EXISTS "content_packs_reviewed_by_users_id_fk";--> statement-breakpoint
ALTER TABLE "content_packs" ADD CONSTRAINT "content_packs_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_packs_concept_status_idx" ON "content_packs" USING btree ("concept_id","tier","review_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_packs_course_idx" ON "content_packs" USING btree ("course_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pack_items" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_id" text NOT NULL,
	"concept_id" text NOT NULL,
	"item_ref_id" text NOT NULL,
	"kind" text NOT NULL,
	"difficulty" smallint NOT NULL,
	"prompt" jsonb NOT NULL,
	"key" jsonb NOT NULL,
	"distractor_map" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hints" jsonb NOT NULL,
	"worked_example" jsonb NOT NULL,
	"visual" jsonb,
	"visual_role" text DEFAULT 'prompt' NOT NULL,
	"solver" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"critic" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tier" text DEFAULT 'T3' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"disputes_n" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pack_items_tier_check" CHECK ("pack_items"."tier" IN ('T1', 'T3', 'T4')),
	CONSTRAINT "pack_items_status_check" CHECK ("pack_items"."status" IN ('active', 'quarantined', 'retired')),
	CONSTRAINT "pack_items_difficulty_check" CHECK ("pack_items"."difficulty" >= 1 AND "pack_items"."difficulty" <= 3)
);--> statement-breakpoint
ALTER TABLE "pack_items" DROP CONSTRAINT IF EXISTS "pack_items_pack_id_content_packs_id_fk";--> statement-breakpoint
ALTER TABLE "pack_items" ADD CONSTRAINT "pack_items_pack_id_content_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."content_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_items" DROP CONSTRAINT IF EXISTS "pack_items_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "pack_items" ADD CONSTRAINT "pack_items_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_items" DROP CONSTRAINT IF EXISTS "pack_items_reviewed_by_users_id_fk";--> statement-breakpoint
ALTER TABLE "pack_items" ADD CONSTRAINT "pack_items_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_items_serve_idx" ON "pack_items" USING btree ("concept_id","status","tier","difficulty");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pack_items_pack_idx" ON "pack_items" USING btree ("pack_id");--> statement-breakpoint

ALTER TABLE "item_instances" DROP CONSTRAINT IF EXISTS "item_instances_pack_item_id_pack_items_id_fk";--> statement-breakpoint
ALTER TABLE "item_instances" ADD CONSTRAINT "item_instances_pack_item_id_pack_items_id_fk" FOREIGN KEY ("pack_item_id") REFERENCES "public"."pack_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "item_instances_pack_item_idx" ON "item_instances" USING btree ("pack_item_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pack_explanations" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_id" text NOT NULL,
	"concept_id" text NOT NULL,
	"route" text NOT NULL,
	"body" jsonb NOT NULL,
	"visual" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "pack_explanations" DROP CONSTRAINT IF EXISTS "pack_explanations_pack_id_content_packs_id_fk";--> statement-breakpoint
ALTER TABLE "pack_explanations" ADD CONSTRAINT "pack_explanations_pack_id_content_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."content_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_explanations" DROP CONSTRAINT IF EXISTS "pack_explanations_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "pack_explanations" ADD CONSTRAINT "pack_explanations_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pack_explanations_pack_route_idx" ON "pack_explanations" USING btree ("pack_id","route");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pack_misconceptions" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_id" text NOT NULL,
	"concept_id" text NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"student_feedback" text NOT NULL,
	"teacher_note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "pack_misconceptions" DROP CONSTRAINT IF EXISTS "pack_misconceptions_pack_id_content_packs_id_fk";--> statement-breakpoint
ALTER TABLE "pack_misconceptions" ADD CONSTRAINT "pack_misconceptions_pack_id_content_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."content_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_misconceptions" DROP CONSTRAINT IF EXISTS "pack_misconceptions_concept_id_concepts_id_fk";--> statement-breakpoint
ALTER TABLE "pack_misconceptions" ADD CONSTRAINT "pack_misconceptions_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pack_misconceptions_pack_code_idx" ON "pack_misconceptions" USING btree ("pack_id","code");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "disputes" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_item_id" text NOT NULL,
	"student_id" text NOT NULL,
	"item_instance_id" text,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT IF EXISTS "disputes_pack_item_id_pack_items_id_fk";--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_pack_item_id_pack_items_id_fk" FOREIGN KEY ("pack_item_id") REFERENCES "public"."pack_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT IF EXISTS "disputes_student_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT IF EXISTS "disputes_item_instance_id_item_instances_id_fk";--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_item_instance_id_item_instances_id_fk" FOREIGN KEY ("item_instance_id") REFERENCES "public"."item_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "disputes_pack_item_student_idx" ON "disputes" USING btree ("pack_item_id","student_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "disputes_pack_item_idx" ON "disputes" USING btree ("pack_item_id");
