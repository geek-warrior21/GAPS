import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualNumberLinePropsSchema = z
  .object({
    interactive: z.boolean().optional(),
    labels: z.enum(["all", "ends"]).optional(),
    animate: z.boolean().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualNumberLineProps = z.infer<typeof VisualNumberLinePropsSchema>;

export const spec: ComponentSpec<VisualNumberLineProps> = {
  id: "visual.number_line",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualNumberLinePropsSchema,
  knobs: {
    interactive: [true, false],
    labels: ["all", "ends"],
    animate: [true, false],
  },
  refs: ["$visual.current", "$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["textAlternative", "staticVariant"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualNumberLineProps> = {
  spec,
  purpose: "Horizontal scale from min to max with equal divisions, markers, and jumps",
  fixtures: [
    {
      id: "marked-scale",
      label: "Static marked scale",
      props: {
        interactive: false,
        labels: "all",
        animate: false,
        textAlternative: "Number line from 0 to 1 in 4 steps with a marker at 3/4.",
      },
      content: {
        type: "number_line",
        min: 0,
        max: 1,
        divisions: 4,
        markers: [{ value: { n: 3, d: 4 }, label: "3/4" }],
      },
    },
    {
      id: "interactive-hops",
      label: "Interactive hop scale",
      props: {
        interactive: true,
        labels: "ends",
        animate: true,
        textAlternative: "Interactive scale from 0 to 2 divided into 8 steps showing one hop.",
      },
      content: {
        type: "number_line",
        min: 0,
        max: 2,
        divisions: 8,
        jumps: [{ from: { n: 1, d: 2 }, to: { n: 5, d: 4 }, label: "+3/4" }],
      },
    },
  ],
};
