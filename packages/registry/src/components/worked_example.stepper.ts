import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const WorkedExampleStepperPropsSchema = z
  .object({
    reveal: z.enum(["all", "stepwise"]).optional(),
    selfExplain: z.boolean().optional(),
    withVisual: z.boolean().optional(),
  })
  .strict();

export type WorkedExampleStepperProps = z.infer<typeof WorkedExampleStepperPropsSchema>;

export const spec: ComponentSpec<WorkedExampleStepperProps> = {
  id: "worked_example.stepper",
  version: 1,
  role: "scaffold",
  plannable: true,
  props: WorkedExampleStepperPropsSchema,
  knobs: {
    reveal: ["all", "stepwise"],
    selfExplain: [true, false],
    withVisual: [true, false],
  },
  refs: ["$workedExample"],
  estSeconds: 60,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "explain.card",
  status: "stable",
};

export const entry: RegisteredComponent<WorkedExampleStepperProps> = {
  spec,
  purpose:
    "Worked example stepper supporting all-at-once or stepwise reveal and self-explain prompt",
  fixtures: [
    {
      id: "stepwise-basic",
      label: "Stepwise worked example",
      props: { reveal: "stepwise", selfExplain: false, withVisual: false },
      content: {
        title: "Here's one worked out",
        steps: [
          [{ t: "text", v: "First count how many equal sections form one whole." }],
          [{ t: "text", v: "Next count the shaded pieces: 3 of 4." }],
        ],
        result: [
          { t: "text", v: "Result: " },
          { t: "frac", n: 3, d: 4 },
        ],
      },
    },
    {
      id: "all-with-self-explain",
      label: "All steps with self-explain choice",
      props: { reveal: "all", selfExplain: true, withVisual: true },
      content: {
        title: "Step through carefully",
        steps: [
          [{ t: "text", v: "Match both strips to 6 equal sections." }],
          [{ t: "text", v: "Combine the shaded sections: 2 + 3 = 5." }],
        ],
        result: [
          { t: "text", v: "Total shaded: " },
          { t: "frac", n: 5, d: 6 },
        ],
        visual: {
          type: "fraction_bar",
          bars: [
            { parts: 6, shaded: 2 },
            { parts: 6, shaded: 3 },
          ],
        },
        selfExplainPrompt: "Why did we convert both strips to 6 equal sections first?",
        selfExplainChoices: [
          "So every piece has the same size before adding",
          "Because 6 is always the final answer",
          "To make the strips look longer",
        ],
      },
    },
  ],
};
