import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const WorkedExampleStepperPropsSchema = z
  .object({
    reveal: z.enum(["all", "stepwise"]).optional(),
    selfExplain: z.boolean().optional(),
    withVisual: z.boolean().optional(),
    mode: z
      .enum(["show", "fill_step", "fade_complete", "order_steps", "pick_reason", "error_spot"])
      .optional(),
    allowPeek: z.boolean().optional(),
  })
  .strict();

export type WorkedExampleStepperProps = z.infer<typeof WorkedExampleStepperPropsSchema>;

export const spec: ComponentSpec<WorkedExampleStepperProps> = {
  id: "worked_example.stepper",
  version: 2,
  role: "scaffold",
  plannable: true,
  props: WorkedExampleStepperPropsSchema,
  knobs: {
    reveal: ["all", "stepwise"],
    selfExplain: [true, false],
    withVisual: [true, false],
    mode: ["show", "fill_step", "fade_complete", "order_steps", "pick_reason", "error_spot"],
    allowPeek: [true, false],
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
    "Worked-model stepper supporting complete show (A/spare), fill-a-step, B/C fade completion, step ordering, pick-a-reason, error spotting, and peek-at-model help",
  fixtures: [
    {
      id: "stepwise-basic",
      label: "Show complete worked model (A / spare)",
      props: { reveal: "stepwise", selfExplain: false, withVisual: false, mode: "show" },
      content: {
        title: "Here is a worked model",
        steps: [
          [{ t: "text", v: "First identify the known values from the problem statement." }],
          [{ t: "text", v: "Next apply the matching rule one step at a time." }],
          [{ t: "text", v: "Finally check that the result fits the original goal." }],
        ],
        result: [{ t: "text", v: "Final check complete" }],
      },
    },
    {
      id: "fade-complete-peek",
      label: "Fade completion (B/C) with peek-at-model link",
      props: { mode: "fade_complete", allowPeek: true },
      content: {
        title: "Complete the final step",
        mode: "fade_complete",
        allowPeek: true,
        prompt: "Fill in the missing last step of this model.",
        steps: [
          { id: "s1", text: "Step 1: Group matching items together." },
          { id: "s2", text: "Step 2: Apply the balancing rule to both sides." },
          { id: "s3", text: "Step 3: Write the final value.", blank: true },
        ],
        options: [
          { id: "o1", label: "Record the balanced value and verify it." },
          { id: "o2", label: "Skip verification and change only one side." },
          { id: "o3", label: "Reverse the first step without checking." },
        ],
        value: "",
      },
    },
    {
      id: "order-steps-mode",
      label: "Order the steps",
      props: { mode: "order_steps", allowPeek: true },
      content: {
        title: "Put these model steps in order",
        mode: "order_steps",
        allowPeek: true,
        steps: [
          { id: "s1", text: "State the starting condition clearly." },
          { id: "s2", text: "Carry out the core transformation." },
          { id: "s3", text: "Check the outcome against the starting goal." },
        ],
        value: "",
      },
    },
    {
      id: "error-spot-mode",
      label: "Spot the step with the slip (errorSpot)",
      props: { mode: "error_spot" },
      content: {
        title: "Find the step that went off track",
        mode: "error_spot",
        steps: [
          { id: "e1", text: "Step 1: List the given quantities accurately." },
          { id: "e2", text: "Step 2: Combine both values with the matching rule." },
          { id: "e3", text: "Step 3: Copy the sign unchanged without checking." },
        ],
        options: [
          { id: "e1", label: "Step 1" },
          { id: "e2", label: "Step 2" },
          { id: "e3", label: "Step 3" },
        ],
        value: "",
      },
    },
  ],
};
