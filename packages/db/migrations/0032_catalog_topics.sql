CREATE TABLE "catalog_topics" (
	"slug" text PRIMARY KEY NOT NULL,
	"level" text NOT NULL,
	"subject_id" text NOT NULL,
	"title" text NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"syllabus_ref" text DEFAULT '' NOT NULL,
	"priority" integer DEFAULT 2 NOT NULL,
	"plan_status" text DEFAULT 'draft' NOT NULL,
	"in_plan" boolean DEFAULT true NOT NULL,
	"course_id" text,
	"build_status" text DEFAULT 'planned' NOT NULL,
	"build_error" text,
	"build_cost_micro_inr" integer DEFAULT 0 NOT NULL,
	"content_hash" text,
	"built_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_topics_build_status_check" CHECK ("catalog_topics"."build_status" IN ('planned', 'building', 'built', 'failed')),
	CONSTRAINT "catalog_topics_plan_status_check" CHECK ("catalog_topics"."plan_status" IN ('draft', 'checked', 'retired'))
);
--> statement-breakpoint
ALTER TABLE "catalog_topics" ADD CONSTRAINT "catalog_topics_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_topics_course_idx" ON "catalog_topics" USING btree ("course_id");