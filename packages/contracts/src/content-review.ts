import { z } from "zod";
import { ResolvedScreenSchema } from "./step";

// Session 12: staff-only contracts for the curated content review queue (/console/review). A
// subpath (@gaps/contracts/content-review), not re-exported from the index, so student routes do
// not bundle them (check:bundle).

export const CURATED_CONTENT_KINDS = ["lesson", "template", "bank_item"] as const;
export type CuratedContentKind = (typeof CURATED_CONTENT_KINDS)[number];

/**
 * reviewed: approved for its current content (or reviewed in the content files); draft: never
 * decided; needs_changes: a reviewer asked for changes to this exact content; changed: approved
 * once, but the content has changed since, so it is a draft again; retired: never served.
 */
export const CONTENT_REVIEW_STATES = [
  "reviewed",
  "draft",
  "needs_changes",
  "changed",
  "retired",
] as const;
export type ContentReviewState = (typeof CONTENT_REVIEW_STATES)[number];

export const ContentReviewDecisionSchema = z.object({
  reviewerName: z.string(),
  at: z.string(),
  note: z.string().nullable(),
});

export const ContentReviewEntrySchema = z.object({
  kind: z.enum(CURATED_CONTENT_KINDS),
  id: z.string(),
  title: z.string(),
  contentHash: z.string(),
  state: z.enum(CONTENT_REVIEW_STATES),
  /** The latest decision on this exact content, if any. */
  decision: ContentReviewDecisionSchema.nullable(),
});
export type ContentReviewEntry = z.infer<typeof ContentReviewEntrySchema>;

const CountsSchema = z.object({ reviewed: z.number().int(), draft: z.number().int() });

export const ContentReviewQueueSchema = z.object({
  counts: CountsSchema,
  courses: z.array(
    z.object({
      courseId: z.string(),
      title: z.string(),
      counts: CountsSchema,
      concepts: z.array(
        z.object({
          conceptId: z.string(),
          title: z.string(),
          counts: CountsSchema,
          entries: z.array(ContentReviewEntrySchema),
        }),
      ),
    }),
  ),
});
export type ContentReviewQueue = z.infer<typeof ContentReviewQueueSchema>;

/** One sample as a learner sees it, with its key and what the verifier says about that key. */
export const ContentReviewSampleSchema = z.object({
  label: z.string(),
  screen: ResolvedScreenSchema,
  correctAnswer: z.string(),
  /** The verifier's outcome when the correct answer is given ("correct" is expected). */
  verifierOutcome: z.string(),
  verifierVersion: z.string(),
});
export type ContentReviewSample = z.infer<typeof ContentReviewSampleSchema>;

export const ContentReviewDetailSchema = z.object({
  entry: ContentReviewEntrySchema,
  conceptId: z.string(),
  conceptTitle: z.string(),
  samples: z.array(ContentReviewSampleSchema),
});
export type ContentReviewDetail = z.infer<typeof ContentReviewDetailSchema>;

export const CONTENT_REVIEW_NOTE_MAX = 1000;

export const ContentReviewDecisionRequestSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), contentHash: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({
    decision: z.literal("needs_changes"),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    note: z.string().trim().min(1).max(CONTENT_REVIEW_NOTE_MAX),
  }),
]);
export type ContentReviewDecisionRequest = z.infer<typeof ContentReviewDecisionRequestSchema>;
