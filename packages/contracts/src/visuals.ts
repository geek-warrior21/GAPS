import { z } from "zod";

export const RichTextSegmentSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("text"), v: z.string() }),
  z.object({ t: z.literal("frac"), n: z.number().int(), d: z.number().int().positive() }),
  z.object({
    t: z.literal("mixed"),
    w: z.number().int(),
    n: z.number().int().nonnegative(),
    d: z.number().int().positive(),
  }),
  z.object({ t: z.literal("blank") }),
  z.object({ t: z.literal("math"), v: z.string() }),
]);

export const RichTextSchema = z.array(RichTextSegmentSchema);

const SerializedRationalSchema = z.object({
  n: z.number().int(),
  d: z.number().int().positive(),
});

export const VisualSpecSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("fraction_bar"),
    bars: z.array(
      z.object({
        parts: z.number().int().positive(),
        shaded: z.number().int().nonnegative(),
        label: z.string().optional(),
        highlightUnknown: z.boolean().optional(),
      }),
    ),
  }),
  z.object({
    type: z.literal("number_line"),
    min: z.number().int(),
    max: z.number().int(),
    divisions: z.number().int().positive(),
    markers: z
      .array(
        z.object({
          value: SerializedRationalSchema,
          label: z.string().optional(),
        }),
      )
      .optional(),
    jumps: z
      .array(
        z.object({
          from: SerializedRationalSchema,
          to: SerializedRationalSchema,
          label: z.string().optional(),
        }),
      )
      .optional(),
  }),
  z.object({
    type: z.literal("area_model"),
    rows: z.number().int().positive(),
    cols: z.number().int().positive(),
    shadedRows: z.number().int().nonnegative(),
    shadedCols: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("table"),
    caption: z.string().optional(),
    columns: z.array(z.string().min(1)).min(1),
    rows: z.array(z.array(z.string())).min(1),
  }),
  z.object({
    type: z.literal("bar_chart"),
    title: z.string().min(1),
    unit: z.string().optional(),
    bars: z.array(z.object({ label: z.string().min(1), value: z.number() })).min(1),
  }),
  z.object({
    type: z.literal("timeline"),
    title: z.string().min(1),
    events: z.array(z.object({ label: z.string().min(1), detail: z.string().min(1) })).min(1),
  }),
  z.object({
    type: z.literal("flow"),
    title: z.string().min(1),
    nodes: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).min(1),
    edges: z.array(
      z.object({
        from: z.string().min(1),
        to: z.string().min(1),
        label: z.string().optional(),
      }),
    ),
  }),
]);
