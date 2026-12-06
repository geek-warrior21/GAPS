import { z } from "zod";

/**
 * Learner text the server sends: an en.json key path ("openTopic.gateBlocked") and its
 * parameters ({examples} → "examples"). The screen renders it from its own messages group, so the
 * text lives in en.json only (Session 9). Responses keep their plain text field alongside.
 */
export const MessageRefSchema = z.object({
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)+$/),
  params: z.record(z.string(), z.string()).default({}),
});
export type MessageRef = z.infer<typeof MessageRefSchema>;
