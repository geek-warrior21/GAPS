import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualAreaModelPropsSchema = z
  .object({
    interactive: z.boolean().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualAreaModelProps = z.infer<typeof VisualAreaModelPropsSchema>;

export const spec: ComponentSpec<VisualAreaModelProps> = {
  id: "visual.area_model",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualAreaModelPropsSchema,
  knobs: {
    interactive: [true, false],
  },
  refs: ["$visual.current", "$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: ["MATH", "EXPLORE"],
  a11y: { needs: ["textAlternative", "staticVariant"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualAreaModelProps> = {
  spec,
  purpose: "Grid area diagram showing overlapping row and column regions",
  fixtures: [
    {
      id: "overlap-grid",
      label: "Static overlapping grid",
      props: {
        interactive: false,
        textAlternative: "A 3 by 4 grid with 2 shaded rows and 3 shaded columns overlapping.",
      },
      content: {
        type: "area_model",
        rows: 3,
        cols: 4,
        shadedRows: 2,
        shadedCols: 3,
      },
    },
    {
      id: "interactive-grid",
      label: "Interactive grid",
      props: {
        interactive: true,
        textAlternative: "Interactive 2 by 5 grid showing 1 shaded row and 2 shaded columns.",
      },
      content: {
        type: "area_model",
        rows: 2,
        cols: 5,
        shadedRows: 1,
        shadedCols: 2,
      },
    },
  ],
};
