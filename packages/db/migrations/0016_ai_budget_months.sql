-- E2.4 (H5): one row per IST month holding month-to-date AI spend, kept in step with llm_calls.
CREATE TABLE "ai_budget_months" (
	"month" text PRIMARY KEY NOT NULL,
	"spent_micro_inr" numeric DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
