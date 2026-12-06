ALTER TABLE "llm_calls" ADD COLUMN "request_id" text;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD COLUMN "http_status" integer;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD COLUMN "reasoning_tokens" integer;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD COLUMN "cached_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD COLUMN "retry_decision" text;