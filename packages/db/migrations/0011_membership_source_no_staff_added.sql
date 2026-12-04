-- Class join follow-up F7: no code ever wrote the `staff_added` membership source, so it is
-- removed. Adding the narrower check fails if a staff_added row exists, rather than dropping it.
ALTER TABLE "class_memberships" DROP CONSTRAINT "class_memberships_source_check";--> statement-breakpoint
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_source_check" CHECK ("class_memberships"."source" IN ('provisioned', 'self_join'));