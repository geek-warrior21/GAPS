CREATE TABLE "learner_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"rating" integer NOT NULL,
	"note" text,
	"route" text NOT NULL,
	"session_id" text,
	"app_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learner_feedback_rating_check" CHECK ("learner_feedback"."rating" >= 1 AND "learner_feedback"."rating" <= 5)
);
--> statement-breakpoint
ALTER TABLE "learner_feedback" ADD CONSTRAINT "learner_feedback_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_feedback" ADD CONSTRAINT "learner_feedback_session_id_learning_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."learning_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learner_feedback_created_idx" ON "learner_feedback" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "learner_feedback_rating_created_idx" ON "learner_feedback" USING btree ("rating","created_at");