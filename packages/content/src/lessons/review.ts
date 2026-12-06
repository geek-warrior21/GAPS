import type { ContentReview } from "@gaps/contracts";

/**
 * Review record for the fixed authored lessons.
 *
 * These lessons were drafted by an AI engineering agent. Session 13: reviews are
 * not recorded in this file; staff approve lessons in /console/review, which
 * stores a content_reviews row for the lesson's current content hash. Production
 * serves a lesson only with that approval; elsewhere drafts are served where
 * explicitly allowed (local demo).
 */
export const LESSON_DRAFT_REVIEW: ContentReview = {
  status: "draft",
  version: 1,
  authoredBy: "ai-drafted:gem",
  notes: "Awaiting educator review of explanations, simulations, checks and remediation.",
};
