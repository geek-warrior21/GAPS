-- E1.4 (INTELLIGENCE §A20.14): "Approve for my class" on an AI-made item. Grades that class's
-- learners' attempts on the item E1 while it is in practice; never changes the item's global trust.
CREATE TABLE "class_item_approvals" (
	"cohort_id" text NOT NULL,
	"pack_item_id" text NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_item_approvals_cohort_id_pack_item_id_pk" PRIMARY KEY("cohort_id","pack_item_id")
);
--> statement-breakpoint
ALTER TABLE "class_item_approvals" ADD CONSTRAINT "class_item_approvals_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_item_approvals" ADD CONSTRAINT "class_item_approvals_pack_item_id_pack_items_id_fk" FOREIGN KEY ("pack_item_id") REFERENCES "public"."pack_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_item_approvals" ADD CONSTRAINT "class_item_approvals_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_item_approvals_item_idx" ON "class_item_approvals" USING btree ("pack_item_id");