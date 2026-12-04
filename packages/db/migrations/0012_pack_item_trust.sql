-- E1.1 earned trust (INTELLIGENCE §A20.14, invariant I21): a trust status on every AI-made
-- item, and its history. Backfill: retired and quarantined items keep that status; promoted items
-- (item or pack tier T1) become `promoted`; every other item becomes `practice`. Each item gets
-- one history row (reason `backfill`) so its history starts with the status it was given.
CREATE TABLE "pack_item_trust_events" (
	"id" text PRIMARY KEY NOT NULL,
	"pack_item_id" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"rule_version" text NOT NULL,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "trust_status" text DEFAULT 'practice' NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "trust_rule_version" text DEFAULT 'trust-1.0' NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "trust_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "trust_stats" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_item_trust_events" ADD CONSTRAINT "pack_item_trust_events_pack_item_id_pack_items_id_fk" FOREIGN KEY ("pack_item_id") REFERENCES "public"."pack_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_item_trust_events" ADD CONSTRAINT "pack_item_trust_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pack_item_trust_events_item_idx" ON "pack_item_trust_events" USING btree ("pack_item_id","created_at");--> statement-breakpoint
ALTER TABLE "pack_items" ADD CONSTRAINT "pack_items_trust_status_check" CHECK ("pack_items"."trust_status" IN ('practice', 'computed', 'graduated', 'promoted', 'quarantined', 'retired'));--> statement-breakpoint
UPDATE "pack_items" AS pi SET "trust_status" = CASE
    WHEN pi."status" = 'retired' THEN 'retired'
    WHEN pi."status" = 'quarantined' THEN 'quarantined'
    WHEN pi."tier" = 'T1' OR EXISTS (
      SELECT 1 FROM "content_packs" AS cp WHERE cp."id" = pi."pack_id" AND cp."tier" = 'T1'
    ) THEN 'promoted'
    ELSE 'practice'
  END;--> statement-breakpoint
INSERT INTO "pack_item_trust_events" ("id", "pack_item_id", "from_status", "to_status", "reason", "rule_version", "stats", "created_at")
SELECT 'pte_bf_' || pi."id", pi."id", NULL, pi."trust_status", 'backfill', 'trust-1.0', '{}'::jsonb, now()
FROM "pack_items" AS pi
ON CONFLICT ("id") DO NOTHING;
