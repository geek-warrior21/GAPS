import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const MethodChecklistPlanPropsSchema = z
  .object({
    mode: z.enum(["self_check", "if_then_plan"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type MethodChecklistPlanProps = z.infer<typeof MethodChecklistPlanPropsSchema>;

export const spec: ComponentSpec<MethodChecklistPlanProps> = {
  id: "method.checklist_plan",
  version: 1,
  role: "input",
  plannable: false,
  props: MethodChecklistPlanPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 45,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<MethodChecklistPlanProps> = {
  spec,
  purpose: "Unscored (E3) self-check checklist and if–then implementation plan card",
  fixtures: [
    {
      id: "self-check",
      label: "Self-check checklist",
      props: { mode: "self_check" },
      content: {
        mode: "self_check",
        prompt: "Check each observable point on your draft.",
        checklist: [
          "Text and background have strong light-dark contrast.",
          "Main headline is clearly larger than supporting details.",
          "Key message reads easily from arm's length.",
        ],
        value: "",
      },
    },
    {
      id: "if-then-plan",
      label: "Checklist with if–then plan picker",
      props: { mode: "if_then_plan" },
      content: {
        mode: "if_then_plan",
        prompt: "Tick what you checked and pick one if–then plan for next time.",
        checklist: [
          "Every step is listed in clear order.",
          "Final result is checked against the starting goal.",
          "Layout stays readable at a glance.",
        ],
        ifThenTemplates: [
          "If a step feels rushed, then I will pause and verify the starting rule.",
          "If every line looks equally loud, then I will double the main heading.",
          "If I spot a snag, then I will test one small fix first.",
        ],
        value: "",
      },
    },
  ],
};
