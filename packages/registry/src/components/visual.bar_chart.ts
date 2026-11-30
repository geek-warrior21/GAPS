import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualBarChartPropsSchema = z
  .object({
    highlight: z.number().int().nonnegative().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualBarChartProps = z.infer<typeof VisualBarChartPropsSchema>;

export interface VisualBarChartContent {
  readonly title: string;
  readonly unit?: string;
  readonly bars: readonly { readonly label: string; readonly value: number }[];
}

export const spec: ComponentSpec<VisualBarChartProps> = {
  id: "visual.bar_chart",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualBarChartPropsSchema,
  knobs: {},
  refs: ["$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["textAlternative"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualBarChartProps> = {
  spec,
  purpose: "Accessible bar chart with numeric labels and optional bar highlight",
  fixtures: [
    {
      id: "monthly-rainfall",
      label: "Rainfall bar chart",
      props: {
        textAlternative: "Bar chart comparing rainfall across four months.",
      },
      content: {
        title: "Monthly rainfall",
        unit: "mm",
        bars: [
          { label: "Jun", value: 45 },
          { label: "Jul", value: 110 },
          { label: "Aug", value: 95 },
          { label: "Sep", value: 60 },
        ],
      } satisfies VisualBarChartContent,
    },
    {
      id: "highlighted-bar",
      label: "Highlighted bar chart",
      props: {
        highlight: 2,
        textAlternative: "Book tally chart highlighting Wednesday with 9 books.",
      },
      content: {
        title: "Books read per day",
        bars: [
          { label: "Mon", value: 4 },
          { label: "Tue", value: 6 },
          { label: "Wed", value: 9 },
          { label: "Thu", value: 5 },
        ],
      } satisfies VisualBarChartContent,
    },
  ],
};
