import { z } from "zod";
import { SessionIdSchema } from "./domain";

export const FEEDBACK_NOTE_MAX = 500;

export const FeedbackRatingSchema = z.number().int().min(1).max(5);

export const CreateFeedbackRequestSchema = z.object({
  rating: FeedbackRatingSchema,
  note: z
    .string()
    .trim()
    .max(FEEDBACK_NOTE_MAX)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  route: z.string().trim().min(1).max(120),
  sessionId: SessionIdSchema.optional(),
});
export type CreateFeedbackRequest = z.infer<typeof CreateFeedbackRequestSchema>;

export const CreateFeedbackResponseSchema = z.object({
  ok: z.literal(true),
  id: z.string().min(1),
});
export type CreateFeedbackResponse = z.infer<typeof CreateFeedbackResponseSchema>;

export const AdminFeedbackFilterSchema = z.object({
  rating: FeedbackRatingSchema.optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type AdminFeedbackFilter = z.infer<typeof AdminFeedbackFilterSchema>;

export const FeedbackItemDtoSchema = z.object({
  id: z.string().min(1),
  rating: FeedbackRatingSchema,
  note: z.string().nullable(),
  route: z.string().min(1),
  sessionId: z.string().nullable(),
  appVersion: z.string().min(1),
  createdAt: z.string().datetime(),
});
export type FeedbackItemDto = z.infer<typeof FeedbackItemDtoSchema>;

export const AdminFeedbackListResponseSchema = z.object({
  items: z.array(FeedbackItemDtoSchema),
});
export type AdminFeedbackListResponse = z.infer<typeof AdminFeedbackListResponseSchema>;
