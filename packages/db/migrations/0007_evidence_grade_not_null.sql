UPDATE "attempts" AS a
SET "evidence_grade" = CASE
  WHEN a."mode" = 'explore' OR a."content_tier" = 'T3' THEN 'E2'
  WHEN EXISTS (
    SELECT 1 FROM "concepts" AS c
    WHERE c."id" = a."concept_id" AND c."source" = 'generated'
  ) THEN 'E2'
  ELSE 'E1'
END
WHERE a."evidence_grade" IS NULL;
--> statement-breakpoint
DO $$
DECLARE
  remaining_nulls integer;
BEGIN
  SELECT COUNT(*) INTO remaining_nulls FROM "attempts" WHERE "evidence_grade" IS NULL;
  IF remaining_nulls > 0 THEN
    RAISE EXCEPTION 'attempts.evidence_grade still has % NULL row(s) after backfill', remaining_nulls;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "attempts" ALTER COLUMN "evidence_grade" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "attempts" ALTER COLUMN "evidence_grade" DROP DEFAULT;
