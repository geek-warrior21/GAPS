-- I7 follow-up A4: staff TOTP replay protection. The last accepted 30-second step per account;
-- a code for that step or any earlier one is refused. (Dated after the reverted Gem 0008 that some
-- development databases recorded at 1796170000000, so it still applies there.)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totp_last_step" integer;
