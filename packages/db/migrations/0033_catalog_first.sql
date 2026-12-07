CREATE TABLE "typed_topic_outcomes" (
	"id" text PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "typed_topic_outcomes_outcome_check" CHECK ("typed_topic_outcomes"."outcome" IN ('catalog', 'existing', 'generated', 'gated'))
);
--> statement-breakpoint
ALTER TABLE "content_reviews" DROP CONSTRAINT "content_reviews_kind_check";--> statement-breakpoint
CREATE INDEX "typed_topic_outcomes_created_idx" ON "typed_topic_outcomes" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_kind_check" CHECK ("content_reviews"."kind" IN ('lesson', 'template', 'bank_item', 'catalog_topic'));