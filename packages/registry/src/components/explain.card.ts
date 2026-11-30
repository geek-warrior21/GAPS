import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ExplainCardPropsSchema = z
  .object({
    length: z.enum(["short", "full"]).optional(),
    withVisual: z.boolean().optional(),
  })
  .strict();

export type ExplainCardProps = z.infer<typeof ExplainCardPropsSchema>;

export const spec: ComponentSpec<ExplainCardProps> = {
  id: "explain.card",
  version: 1,
  role: "teach",
  plannable: true,
  props: ExplainCardPropsSchema,
  knobs: {
    length: ["short", "full"],
    withVisual: [true, false],
  },
  refs: [
    "$explanation.picture",
    "$explanation.everyday",
    "$explanation.steps",
    "$explanation.requested",
  ],
  estSeconds: 30,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<ExplainCardProps> = {
  spec,
  purpose: "Authored or pack explanation card across picture, everyday, or steps routes",
  fixtures: [
    {
      id: "short-picture",
      label: "Short visual explanation",
      props: { length: "short", withVisual: true },
      content: {
        title: "Another way to see it",
        body: [
          {
            t: "text",
            v: "Split one bar into equal pieces. Count how many pieces are shaded out of the whole bar.",
          },
        ],
        visual: {
          type: "fraction_bar",
          bars: [{ parts: 4, shaded: 3 }],
        },
        ctaLabel: "Try it myself",
      },
    },
    {
      id: "full-everyday",
      label: "Full everyday analogy",
      props: { length: "full", withVisual: false },
      content: {
        title: "See it in daily life",
        body: [
          {
            t: "text",
            v: "Think of sharing a flatbread cut into 6 equal strips. Keeping the strips the same size makes comparing amounts simple.",
          },
        ],
        ctaLabel: "Try it myself",
      },
    },
    {
      id: "steps-route",
      label: "Step-by-step explanation",
      props: { length: "full", withVisual: true },
      content: {
        title: "One step at a time",
        body: [{ t: "text", v: "First match the piece size, then combine the counts cleanly." }],
        visual: {
          type: "number_line",
          min: 0,
          max: 1,
          divisions: 4,
          markers: [{ value: { n: 2, d: 4 }, label: "2/4" }],
        },
        ctaLabel: "Try it myself",
      },
    },
  ],
};
