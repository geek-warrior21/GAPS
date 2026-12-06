CREATE TABLE "content_reviews" (
	"kind" text NOT NULL,
	"content_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"reviewed_by" text NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_reviews_kind_content_id_content_hash_pk" PRIMARY KEY("kind","content_id","content_hash"),
	CONSTRAINT "content_reviews_kind_check" CHECK ("content_reviews"."kind" IN ('lesson', 'template', 'bank_item')),
	CONSTRAINT "content_reviews_status_check" CHECK ("content_reviews"."status" IN ('approved', 'needs_changes'))
);
