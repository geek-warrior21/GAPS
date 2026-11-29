CREATE TABLE "topic_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"canonical_title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "flags" ALTER COLUMN "cohort_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "student_state" ADD COLUMN "learner_level" text;--> statement-breakpoint
ALTER TABLE "student_state" ADD COLUMN "onboarded_at" timestamp with time zone;--> statement-breakpoint
INSERT INTO "student_state" ("student_id", "onboarded_at")
SELECT "id", NOW() FROM "users" WHERE "role" = 'student'
ON CONFLICT ("student_id") DO UPDATE SET "onboarded_at" = COALESCE("student_state"."onboarded_at", NOW());