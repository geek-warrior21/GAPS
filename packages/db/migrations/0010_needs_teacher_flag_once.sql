-- F3: an escalation (R8) asks the class teacher once: at most one open needs_teacher flag per
-- learner and source (concept). No code raised needs_teacher flags before, so no duplicates exist.
CREATE UNIQUE INDEX "flags_open_needs_teacher_idx" ON "flags" USING btree ("student_id","source_type","source_id") WHERE kind = 'needs_teacher' AND status = 'open';