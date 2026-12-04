-- E1.4 (INTELLIGENCE §A20.14): disputes record who reported them and the outcome of the
-- automatic key re-check. Existing disputes stay open; the nightly trust job re-checks items
-- quarantined by disputes.
ALTER TABLE "disputes" ADD COLUMN "reporter_role" text DEFAULT 'learner' NOT NULL;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_status_check" CHECK ("disputes"."status" IN ('open', 'checked', 'upheld'));--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_reporter_role_check" CHECK ("disputes"."reporter_role" IN ('learner', 'teacher', 'staff'));