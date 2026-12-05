-- G3 (E4.3): self-serve deletion. A learner's account is erased when the 72-hour cool-down ends.
ALTER TABLE "users" ADD COLUMN "deletion_scheduled_for" timestamp with time zone;
