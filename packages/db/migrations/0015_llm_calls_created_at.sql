-- E2.4 (H5): month-to-date AI spend is summed from llm_calls by created_at before every model call.
CREATE INDEX "llm_calls_created_at_idx" ON "llm_calls" USING btree ("created_at");