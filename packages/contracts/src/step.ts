import { z } from "zod";
import { AttemptModeSchema, ConceptIdSchema, ItemInstanceIdSchema } from "./domain";
import { ComponentIdSchema } from "./intel";
import { RichTextSchema, RichTextSegmentSchema, VisualSpecSchema } from "./visuals";

export { RichTextSchema, RichTextSegmentSchema, VisualSpecSchema };

/** Client-safe item payload; strict object excludes answers, misconceptions, and seeds (I9). */
export const ItemViewSchema = z
  .object({
    id: ItemInstanceIdSchema,
    conceptId: ConceptIdSchema,
    prompt: RichTextSchema,
    visual: VisualSpecSchema.optional(),
    input: z.object({
      kind: z.enum([
        "number",
        "fraction",
        "mixed",
        "decimal",
        "comparison",
        "choice",
        "multi_select",
        "order",
        "match",
        "cloze",
        "quantity",
      ]),
      choices: z
        .array(
          z.object({
            id: z.string().min(1),
            label: RichTextSchema,
          }),
        )
        .optional(),
      leftItems: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
          }),
        )
        .optional(),
      rightOptions: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
          }),
        )
        .optional(),
      wordBank: z.array(z.string().min(1)).optional(),
      blankCount: z.number().int().positive().max(6).optional(),
      units: z.array(z.string().min(1)).optional(),
    }),
  })
  .strict();

export const SessionSummarySchema = z.object({
  itemsAttempted: z.number().int().nonnegative(),
  sparksEarned: z.number().int().nonnegative(),
  conceptsUpdated: z.array(ConceptIdSchema),
  comebackUnlocked: z.boolean(),
  note: z.string(),
});

const FORBIDDEN_CONTENT_KEYS = new Set([
  "answer",
  "answerSpec",
  "key",
  "misconceptions",
  "misconceptionAnswers",
  "distractorMap",
  "seed",
]);

function hasForbiddenSecretKey(val: unknown): boolean {
  if (!val || typeof val !== "object") return false;
  if (Array.isArray(val)) return val.some(hasForbiddenSecretKey);
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (FORBIDDEN_CONTENT_KEYS.has(k)) return true;
    if (hasForbiddenSecretKey(v)) return true;
  }
  return false;
}

export const ResolvedScreenComponentSchema = z
  .object({
    c: ComponentIdSchema,
    v: z.number().int().positive(),
    props: z.unknown(),
    content: z.unknown().optional(),
  })
  .superRefine((comp, ctx) => {
    if (comp.content === undefined) return;
    if (hasForbiddenSecretKey(comp.content)) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Resolved screen component content must not contain answer keys or seeds (I9)",
      });
      return;
    }
    if (comp.c === "item.card" && typeof comp.content === "object" && comp.content !== null) {
      const obj = comp.content as Record<string, unknown>;
      const candidate = "item" in obj ? obj.item : obj;
      const parsed = ItemViewSchema.safeParse(candidate);
      if (!parsed.success) {
        ctx.addIssue({
          code: "custom",
          path: ["content"],
          message: "item.card content must conform to client-safe ItemViewSchema (I9)",
        });
      }
    }
  });

export const ResolvedScreenSchema = z.object({
  mood: z.enum(["calm", "playful", "focused"]),
  components: z.array(ResolvedScreenComponentSchema),
});

export const StepSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("screen"),
    stepSeq: z.number().int().nonnegative(),
    context: AttemptModeSchema,
    screen: ResolvedScreenSchema,
    source: z.enum(["plan", "rules"]),
    awaits: z.enum(["answer", "continue", "choice"]),
  }),
  z.object({
    kind: z.literal("item"),
    stepSeq: z.number().int().nonnegative(),
    context: z.enum(["learn", "review", "quest", "boss", "quick_check", "diagnostic"]),
    item: ItemViewSchema,
    help: z.array(z.enum(["hint", "explain", "worked_example"])),
    preShownHint: RichTextSchema.optional(),
  }),
  z.object({
    kind: z.literal("feedback_then_retry"),
    stepSeq: z.number().int().nonnegative(),
    message: RichTextSchema,
    hint: RichTextSchema.optional(),
    item: ItemViewSchema,
  }),
  z.object({
    kind: z.literal("explanation"),
    stepSeq: z.number().int().nonnegative(),
    route: z.enum(["picture", "everyday", "steps", "rephrase"]),
    body: RichTextSchema,
    visual: VisualSpecSchema.optional(),
    source: z.enum(["authored", "ai"]),
    then: z.enum(["retry", "continue"]),
  }),
  z.object({
    kind: z.literal("worked_example"),
    stepSeq: z.number().int().nonnegative(),
    steps: z.array(RichTextSchema),
    result: RichTextSchema,
  }),
  z.object({
    kind: z.literal("clarify"),
    stepSeq: z.number().int().nonnegative(),
    message: RichTextSchema,
    item: ItemViewSchema,
  }),
  z.object({
    kind: z.literal("summary"),
    stepSeq: z.number().int().nonnegative(),
    summary: SessionSummarySchema,
  }),
  z.object({
    kind: z.literal("blocked"),
    reason: z.enum(["consent_pending", "locked", "boss_locked"]),
  }),
]);

export type RichTextDto = z.infer<typeof RichTextSchema>;
export type VisualSpecDto = z.infer<typeof VisualSpecSchema>;
export type ItemViewDto = z.infer<typeof ItemViewSchema>;
export type SessionSummaryDto = z.infer<typeof SessionSummarySchema>;
export type ResolvedScreenComponentDto = z.infer<typeof ResolvedScreenComponentSchema>;
export type ResolvedScreenDto = z.infer<typeof ResolvedScreenSchema>;
export type StepDto = z.infer<typeof StepSchema>;
