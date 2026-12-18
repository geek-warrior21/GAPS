CREATE TABLE "error_events" (
	"id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"route" text NOT NULL,
	"method" text,
	"status_code" integer,
	"app_version" text NOT NULL,
	"role" text NOT NULL,
	"browser_family" text NOT NULL,
	"os_family" text NOT NULL,
	"stack" text NOT NULL,
	CONSTRAINT "error_events_role_check" CHECK ("error_events"."role" IN ('learner', 'staff', 'signed_out'))
);
--> statement-breakpoint
CREATE TABLE "error_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"source" text NOT NULL,
	"name" text NOT NULL,
	"message" text NOT NULL,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"first_app_version" text NOT NULL,
	"last_app_version" text NOT NULL,
	"app_versions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"top_route" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reopened_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "error_groups_source_check" CHECK ("error_groups"."source" IN ('server', 'client')),
	CONSTRAINT "error_groups_status_check" CHECK ("error_groups"."status" IN ('open', 'resolved', 'ignored'))
);
--> statement-breakpoint
ALTER TABLE "error_events" ADD CONSTRAINT "error_events_group_id_error_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."error_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "error_events_group_occurred_idx" ON "error_events" USING btree ("group_id","occurred_at");--> statement-breakpoint
CREATE INDEX "error_events_occurred_idx" ON "error_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "error_groups_fingerprint_uidx" ON "error_groups" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "error_groups_status_last_seen_idx" ON "error_groups" USING btree ("status","last_seen");--> statement-breakpoint
CREATE INDEX "error_groups_source_last_seen_idx" ON "error_groups" USING btree ("source","last_seen");--> statement-breakpoint
CREATE INDEX "error_groups_first_seen_idx" ON "error_groups" USING btree ("first_seen");