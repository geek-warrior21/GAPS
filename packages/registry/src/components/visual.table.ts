import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualTablePropsSchema = z
  .object({
    highlight: z.number().int().nonnegative().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualTableProps = z.infer<typeof VisualTablePropsSchema>;

export interface VisualTableContent {
  readonly caption?: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export const spec: ComponentSpec<VisualTableProps> = {
  id: "visual.table",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualTablePropsSchema,
  knobs: {},
  refs: ["$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["textAlternative"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualTableProps> = {
  spec,
  purpose: "Structured comparison table with optional row highlight index",
  fixtures: [
    {
      id: "plain-table",
      label: "Three-row comparison table",
      props: {
        textAlternative: "Table comparing three materials by hardness and state.",
      },
      content: {
        caption: "Material properties",
        columns: ["Sample", "State", "Flexibility"],
        rows: [
          ["Copper strip", "Solid", "Bends smoothly"],
          ["Wooden stick", "Solid", "Rigid"],
          ["Drinking water", "Liquid", "Flows to fill shape"],
        ],
      } satisfies VisualTableContent,
    },
    {
      id: "highlighted-row",
      label: "Highlighted row table",
      props: {
        highlight: 1,
        textAlternative: "Distance and time table with second row highlighted.",
      },
      content: {
        caption: "Walk log",
        columns: ["Stage", "Distance", "Minutes"],
        rows: [
          ["Gate to park", "400 m", "5 min"],
          ["Park lap", "800 m", "10 min"],
          ["Return walk", "400 m", "5 min"],
        ],
      } satisfies VisualTableContent,
    },
  ],
};
