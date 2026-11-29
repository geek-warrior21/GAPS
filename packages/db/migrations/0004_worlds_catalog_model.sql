CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"group" text NOT NULL,
	"title" text NOT NULL,
	"icon" text NOT NULL,
	"colour" text NOT NULL,
	"ord" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"category_id" text NOT NULL,
	"subject_id" text,
	"title" text NOT NULL,
	"student_title" text NOT NULL,
	"description" varchar(140) NOT NULL,
	"icon" text NOT NULL,
	"grade_min" integer,
	"grade_max" integer,
	"status" text NOT NULL,
	"generated_topic_ref" text,
	"content_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "worlds" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"course_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"origin" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"focus_concept_id" text,
	"start_concept_id" text,
	"quick_check_done_at" timestamp with time zone,
	"last_opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "boss_battles" RENAME COLUMN "chapter_id" TO "unit_id";--> statement-breakpoint
ALTER TABLE "boss_battles" DROP CONSTRAINT "boss_battles_chapter_id_chapters_id_fk";
--> statement-breakpoint
ALTER TABLE "student_state" DROP CONSTRAINT "student_state_focus_concept_id_concepts_id_fk";
--> statement-breakpoint
ALTER TABLE "student_state" DROP CONSTRAINT "student_state_start_concept_id_concepts_id_fk";
--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "world_id" text;--> statement-breakpoint
ALTER TABLE "boss_battles" ADD COLUMN "world_id" text;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "course_id" text;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD COLUMN "world_id" text;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_focus_concept_id_concepts_id_fk" FOREIGN KEY ("focus_concept_id") REFERENCES "public"."concepts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worlds" ADD CONSTRAINT "worlds_start_concept_id_concepts_id_fk" FOREIGN KEY ("start_concept_id") REFERENCES "public"."concepts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "worlds_student_course_active_idx" ON "worlds" USING btree ("student_id","course_id") WHERE status <> 'archived';--> statement-breakpoint
CREATE INDEX "worlds_student_status_opened_idx" ON "worlds" USING btree ("student_id","status","last_opened_at" DESC NULLS LAST);--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "chapters") OR EXISTS (SELECT 1 FROM "student_state") THEN
		INSERT INTO "categories" ("id", "group", "title", "icon", "colour", "ord")
		VALUES
			('school-maths', 'school', 'Maths', 'calculator', 'primary', 1),
			('school-science', 'school', 'Science', 'flask', 'green', 2)
		ON CONFLICT ("id") DO NOTHING;

		INSERT INTO "courses" ("id", "kind", "category_id", "subject_id", "title", "student_title", "description", "icon", "grade_min", "grade_max", "status", "content_version")
		VALUES
			('MATH-FRACTIONS', 'curated', 'school-maths', 'MATH', 'Fractions', 'Fractions', 'Build fractions from equal parts to equivalence, comparing, adding, multiplying, and dividing.', 'fractions', 6, 8, 'ready', 1),
			('SCI-ELECTRICITY', 'curated', 'school-science', 'SCI', 'Electricity & Circuits', 'Electricity & Circuits', 'Investigate closed loops, switches, and materials that conduct or insulate electric current.', 'bolt', 6, 8, 'ready', 1)
		ON CONFLICT ("id") DO NOTHING;

		UPDATE "chapters"
		SET "course_id" = CASE
			WHEN "id" = 'SCI-ELEC' OR "strand" = 'electricity' THEN 'SCI-ELECTRICITY'
			ELSE 'MATH-FRACTIONS'
		END
		WHERE "course_id" IS NULL;

		INSERT INTO "worlds" (
			"id",
			"student_id",
			"course_id",
			"status",
			"origin",
			"pinned",
			"focus_concept_id",
			"start_concept_id",
			"quick_check_done_at",
			"last_opened_at"
		)
		SELECT
			'wld_0' || substr(upper(md5(ss."student_id" || ':' || COALESCE(focus_ch."course_id", 'MATH-FRACTIONS'))), 1, 25),
			ss."student_id",
			COALESCE(focus_ch."course_id", 'MATH-FRACTIONS'),
			'active',
			'migrated',
			false,
			ss."focus_concept_id",
			ss."start_concept_id",
			ss."quick_check_done_at",
			(
				SELECT MAX(a."created_at")
				FROM "attempts" a
				JOIN "concepts" co ON co."id" = a."concept_id"
				JOIN "chapters" ch ON ch."id" = co."chapter_id"
				WHERE a."student_id" = ss."student_id"
					AND ch."course_id" = COALESCE(focus_ch."course_id", 'MATH-FRACTIONS')
			)
		FROM "student_state" ss
		LEFT JOIN "concepts" focus_co ON focus_co."id" = ss."focus_concept_id"
		LEFT JOIN "chapters" focus_ch ON focus_ch."id" = focus_co."chapter_id"
		WHERE ss."focus_concept_id" IS NOT NULL
			OR ss."start_concept_id" IS NOT NULL
			OR ss."quick_check_done_at" IS NOT NULL
		ON CONFLICT DO NOTHING;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "chapters" ALTER COLUMN "course_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_battles" ADD CONSTRAINT "boss_battles_unit_id_chapters_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."chapters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_battles" ADD CONSTRAINT "boss_battles_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD CONSTRAINT "learning_sessions_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_state" DROP COLUMN "focus_concept_id";--> statement-breakpoint
ALTER TABLE "student_state" DROP COLUMN "start_concept_id";--> statement-breakpoint
ALTER TABLE "student_state" DROP COLUMN "quick_check_done_at";