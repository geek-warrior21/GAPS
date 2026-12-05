-- E3.1 (B1): topic tiers on gate checks (with the gate prompt version) and on generated topics.
ALTER TABLE "course_topics" ADD COLUMN "policy_tier" text DEFAULT 'under_18' NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_checks" ADD COLUMN "tier" text DEFAULT 'under_18' NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_checks" ADD COLUMN "prompt_version" text DEFAULT 'gate-1.0' NOT NULL;