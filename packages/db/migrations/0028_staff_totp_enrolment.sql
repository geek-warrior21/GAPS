ALTER TABLE "users" ADD COLUMN "totp_enrolled_at" timestamp with time zone;--> statement-breakpoint
-- Staff admins who already have a TOTP secret enrolled before this column existed.
UPDATE "users" SET "totp_enrolled_at" = now() WHERE "totp_secret_enc" IS NOT NULL AND "totp_enrolled_at" IS NULL;
