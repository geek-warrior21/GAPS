CREATE TABLE "ops_heartbeat" (
	"id" text PRIMARY KEY NOT NULL,
	"last_tick_at" timestamp with time zone NOT NULL,
	"tick_count" integer DEFAULT 0 NOT NULL,
	"last_result" jsonb DEFAULT '{}'::jsonb NOT NULL
);
