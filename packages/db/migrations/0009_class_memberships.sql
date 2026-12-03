-- Class join (Part 1): class memberships are the source of truth for which class a learner is in.
-- users.cohort_id stays as a cache of the active membership; only the membership service writes it.
-- cohorts gain an invite code (separate from join_code, which PIN sign-in uses) and a joining switch.
CREATE TABLE "class_memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"cohort_id" text NOT NULL,
	"source" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"end_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_memberships_source_check" CHECK ("class_memberships"."source" IN ('provisioned', 'self_join', 'staff_added')),
	CONSTRAINT "class_memberships_end_reason_check" CHECK ("class_memberships"."end_reason" IS NULL OR "class_memberships"."end_reason" IN ('left', 'removed', 'class_deleted')),
	CONSTRAINT "class_memberships_ended_check" CHECK (("class_memberships"."ended_at" IS NULL) = ("class_memberships"."end_reason" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN "self_join_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN "invite_code_rotated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_memberships_active_student_idx" ON "class_memberships" USING btree ("student_id") WHERE ended_at IS NULL;--> statement-breakpoint
CREATE INDEX "class_memberships_cohort_ended_idx" ON "class_memberships" USING btree ("cohort_id","ended_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cohorts_invite_code_idx" ON "cohorts" USING btree ("invite_code");--> statement-breakpoint
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_invite_code_format_check" CHECK ("cohorts"."invite_code" IS NULL OR "cohorts"."invite_code" ~ '^[A-HJ-NP-Z2-9]{6}$');
--> statement-breakpoint
-- Backfill: one provisioned membership for every student who has a class today, joined when the
-- account was created. Idempotent: a student who already has an active membership is skipped.
-- The id is a ULID whose time part is the account's created_at and whose random part is derived
-- from the user id.
INSERT INTO "class_memberships" ("id", "student_id", "cohort_id", "source", "joined_at")
SELECT
	'cmb_' || (
		SELECT string_agg(
			substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (((floor(extract(epoch FROM u."created_at") * 1000)::bigint) >> (5 * (9 - i))) & 31)::int + 1, 1),
			'' ORDER BY i
		)
		FROM generate_series(0, 9) AS i
	) || (
		SELECT string_agg(
			substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (get_byte(decode(md5(u."id"), 'hex'), j) & 31) + 1, 1),
			'' ORDER BY j
		)
		FROM generate_series(0, 15) AS j
	),
	u."id",
	u."cohort_id",
	'provisioned',
	u."created_at"
FROM "users" u
WHERE u."role" = 'student'
	AND u."cohort_id" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM "class_memberships" m WHERE m."student_id" = u."id" AND m."ended_at" IS NULL
	);
