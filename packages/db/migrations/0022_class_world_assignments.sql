-- I6 (E5): teachers assign worlds and focus concepts to their class.
CREATE TABLE "class_world_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"cohort_id" text NOT NULL,
	"course_id" text NOT NULL,
	"focus_concept_id" text,
	"assigned_by" text NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unassigned_at" timestamp with time zone,
	"unassigned_by" text
);
--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "assignment_id" text;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "assigned_focus_concept_id" text;--> statement-breakpoint
ALTER TABLE "class_world_assignments" ADD CONSTRAINT "class_world_assignments_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_world_assignments" ADD CONSTRAINT "class_world_assignments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_world_assignments" ADD CONSTRAINT "class_world_assignments_focus_concept_id_concepts_id_fk" FOREIGN KEY ("focus_concept_id") REFERENCES "public"."concepts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_world_assignments_active_idx" ON "class_world_assignments" USING btree ("cohort_id","course_id") WHERE unassigned_at IS NULL;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_assignment_id_class_world_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."class_world_assignments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_assigned_focus_concept_id_concepts_id_fk" FOREIGN KEY ("assigned_focus_concept_id") REFERENCES "public"."concepts"("id") ON DELETE no action ON UPDATE no action;
