ALTER TABLE "content_packs" ADD COLUMN "kit" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "role" text DEFAULT 'question' NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "targets" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pack_items" ADD COLUMN "pattern" jsonb;--> statement-breakpoint
ALTER TABLE "pack_misconceptions" ADD COLUMN "refutation" text;--> statement-breakpoint
ALTER TABLE "pack_misconceptions" ADD COLUMN "diagnostic_item_ref" text;--> statement-breakpoint
ALTER TABLE "pack_items" ADD CONSTRAINT "pack_items_role_check" CHECK ("pack_items"."role" IN ('question', 'retrieval', 'challenge'));