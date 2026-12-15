import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const MethodOffAppTaskPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type MethodOffAppTaskProps = z.infer<typeof MethodOffAppTaskPropsSchema>;

export const spec: ComponentSpec<MethodOffAppTaskProps> = {
  id: "method.off_app_task",
  version: 1,
  role: "input",
  plannable: false,
  props: MethodOffAppTaskPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 60,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<MethodOffAppTaskProps> = {
  spec,
  purpose:
    "Unscored (E3) off-app task card showing steps, time, optional safety note, and per-learner check-in (Did it / Partly / Not yet)",
  fixtures: [
    {
      id: "task-basic",
      label: "Off-app task with check-in",
      props: {},
      content: {
        prompt: "Try this off-screen practice and check in when ready.",
        steps: [
          "Sketch a short notice on plain paper.",
          "Make the main heading twice as tall as the details.",
          "Hold it at arm's length to check readability.",
        ],
        minutes: 15,
        value: "",
      },
    },
    {
      id: "task-with-safety",
      label: "Off-app task with adult safety note",
      props: {},
      content: {
        prompt: "Practise this hands-on task with an adult nearby.",
        steps: [
          "Set up a clear workspace with an adult present.",
          "Complete the two-minute observation step.",
          "Write down one thing you noticed.",
        ],
        minutes: 10,
        safetyNote: "Do this activity with an adult present and keep tools safely on the table.",
        value: '{"status":"partly"}',
      },
    },
  ],
};
