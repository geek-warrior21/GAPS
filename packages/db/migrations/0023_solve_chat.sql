-- E4.2 (founder decision B7): Solve With Me chat state on the V0.1 solve_threads table.
ALTER TABLE "solve_threads" ADD COLUMN "mode" text DEFAULT 'chat' NOT NULL;--> statement-breakpoint
ALTER TABLE "solve_threads" ADD COLUMN "phase" text DEFAULT 'recall' NOT NULL;--> statement-breakpoint
ALTER TABLE "solve_threads" ADD COLUMN "recall_hints" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "solve_threads" ADD COLUMN "prompt_version" text;--> statement-breakpoint
ALTER TABLE "solve_threads" ADD COLUMN "revealed_at" timestamp with time zone;
