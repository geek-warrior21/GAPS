CREATE TABLE "signup_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"code_hint" text NOT NULL,
	"label" text NOT NULL,
	"max_uses" integer NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_invites_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "signup_invites_max_uses_check" CHECK ("signup_invites"."max_uses" >= 1),
	CONSTRAINT "signup_invites_used_count_check" CHECK ("signup_invites"."used_count" >= 0 AND "signup_invites"."used_count" <= "signup_invites"."max_uses")
);
--> statement-breakpoint
ALTER TABLE "signup_invites" ADD CONSTRAINT "signup_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;