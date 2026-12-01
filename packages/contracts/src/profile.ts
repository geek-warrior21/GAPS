import { z } from "zod";
import { InterestIdSchema, ReadingLevelSchema } from "./intel";

export const UpdateLearnerPrefsRequestSchema = z
  .object({
    interests: z
      .array(InterestIdSchema)
      .max(3)
      .refine((arr) => new Set(arr).size === arr.length, "Interests must be unique"),
    readingLevel: ReadingLevelSchema,
  })
  .strict();
export type UpdateLearnerPrefsRequest = z.infer<typeof UpdateLearnerPrefsRequestSchema>;

export const LearnerPrefsOptionSchema = z.object({
  id: InterestIdSchema,
  label: z.string(),
});

export const LearnerPrefsResponseSchema = z.object({
  interests: z.array(InterestIdSchema).max(3),
  readingLevel: ReadingLevelSchema,
  interestOptions: z.array(LearnerPrefsOptionSchema),
});
export type LearnerPrefsResponse = z.infer<typeof LearnerPrefsResponseSchema>;
