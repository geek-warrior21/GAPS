CREATE TABLE "pwa_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"platform" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pwa_events_event_type_check" CHECK ("pwa_events"."event_type" IN ('prompt_shown', 'prompt_accepted', 'prompt_dismissed', 'app_installed')),
	CONSTRAINT "pwa_events_platform_check" CHECK ("pwa_events"."platform" IN ('chrome', 'ios', 'in_app', 'other'))
);
--> statement-breakpoint
CREATE INDEX "pwa_events_created_idx" ON "pwa_events" USING btree ("created_at");