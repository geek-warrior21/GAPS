import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualFractionBarPropsSchema = z
  .object({
    interactive: z.boolean().optional(),
    highlight: z.enum(["parts", "whole", "compare"]).optional(),
    animate: z.boolean().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualFractionBarProps = z.infer<typeof VisualFractionBarPropsSchema>;

export const spec: ComponentSpec<VisualFractionBarProps> = {
  id: "visual.fraction_bar",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualFractionBarPropsSchema,
  knobs: {
    interactive: [true, false],
    highlight: ["parts", "whole", "compare"],
    animate: [true, false],
  },
  refs: ["$visual.current", "$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: ["MATH", "EXPLORE"],
  a11y: { needs: ["textAlternative", "staticVariant"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualFractionBarProps> = {
  spec,
  purpose: "Segmented horizontal bar visual showing equal parts or bar comparisons",
  fixtures: [
    {
      id: "single-bar",
      label: "Static single bar",
      props: {
        interactive: false,
        highlight: "parts",
        animate: false,
        textAlternative: "One bar split into 5 equal parts with 2 parts shaded.",
      },
      content: {
        type: "fraction_bar",
        bars: [{ parts: 5, shaded: 2, label: "First strip" }],
      },
    },
    {
      id: "compare-bars",
      label: "Comparison bars",
      props: {
        interactive: false,
        highlight: "compare",
        animate: true,
        textAlternative: "Top bar has 3 of 4 shaded; bottom bar has 6 of 8 shaded.",
      },
      content: {
        type: "fraction_bar",
        bars: [
          { parts: 4, shaded: 3, label: "Bar A" },
          { parts: 8, shaded: 6, label: "Bar B" },
        ],
      },
    },
    {
      id: "interactive-bar",
      label: "Interactive slice bar",
      props: {
        interactive: true,
        highlight: "whole",
        animate: false,
        textAlternative: "Adjustable 4-part bar currently showing 1 shaded slice.",
      },
      content: {
        type: "fraction_bar",
        bars: [{ parts: 4, shaded: 1, label: "Adjust slices" }],
      },
    },
  ],
};
