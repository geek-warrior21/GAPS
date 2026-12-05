-- E3.2/E3.3: staff-written alternatives for restricted topics (B2), the gate version each generated
-- topic last passed, and pg_trgm for the in-Gaps catalog search (full text plus trigram).
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "restricted_alternatives" (
	"restricted_key" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_topics" ADD COLUMN "gated_prompt_version" text DEFAULT 'gate-1.0' NOT NULL;--> statement-breakpoint
ALTER TABLE "restricted_alternatives" ADD CONSTRAINT "restricted_alternatives_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;