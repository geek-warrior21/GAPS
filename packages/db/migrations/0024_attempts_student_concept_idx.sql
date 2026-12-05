-- I8 finding: belief replays and the replay audit read a learner's attempts per concept; without
-- this index every read scans the whole attempts table.
CREATE INDEX "attempts_student_concept_created_idx" ON "attempts" USING btree ("student_id","concept_id","created_at");