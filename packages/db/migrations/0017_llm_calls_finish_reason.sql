-- E2 follow-ups: the provider finish_reason per call ("length" = cut off by the output cap).
ALTER TABLE "llm_calls" ADD COLUMN "finish_reason" text;