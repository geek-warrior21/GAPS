import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const HintCardPropsSchema = z
  .object({
    withVisual: z.boolean().optional(),
  })
  .strict();

export type HintCardProps = z.infer<typeof HintCardPropsSchema>;

export const spec: ComponentSpec<HintCardProps> = {
  id: "hint.card",
  version: 1,
  role: "scaffold",
  plannable: true,
  props: HintCardPropsSchema,
  knobs: {
    withVisual: [true, false],
  },
  refs: ["$hint.next"],
  estSeconds: 15,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<HintCardProps> = {
  spec,
  purpose: "Progressive scaffold hint card with optional supporting visual",
  fixtures: [
    {
      id: "text-hint",
      label: "Text hint card",
      props: { withVisual: false },
      content: {
        rung: 1,
        segments: [
          { t: "text", v: "Start by counting the total equal sections across the full strip." },
        ],
      },
    },
    {
      id: "visual-hint",
      label: "Hint with bar visual",
      props: { withVisual: true },
      content: {
        rung: 2,
        segments: [{ t: "text", v: "Look at how the shaded blocks line up with the top marker." }],
        visual: {
          type: "fraction_bar",
          bars: [{ parts: 6, shaded: 4 }],
        },
      },
    },
  ],
};
