CREATE TABLE "step_timings" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "step_timings_kind_check" CHECK ("step_timings"."kind" IN ('attempt', 'advance'))
);
--> statement-breakpoint
CREATE INDEX "step_timings_created_at_idx" ON "step_timings" USING btree ("created_at");