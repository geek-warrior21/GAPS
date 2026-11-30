import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputFractionPropsSchema = z
  .object({
    simplestReminder: z.boolean().optional(),
    mixedToggle: z.boolean().optional(),
    keypad: z.enum(["compact", "full"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputFractionProps = z.infer<typeof InputFractionPropsSchema>;

export const spec: ComponentSpec<InputFractionProps> = {
  id: "input.fraction",
  version: 1,
  role: "input",
  plannable: false,
  props: InputFractionPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputFractionProps> = {
  spec,
  purpose: "Stacked part-over-whole keypad with optional mixed-number toggle",
  fixtures: [
    {
      id: "ratio-entry",
      label: "Stacked ratio entry with reminder",
      props: { simplestReminder: true, keypad: "full" },
      content: { value: "3/4", kind: "fraction" },
    },
    {
      id: "mixed-entry",
      label: "Mixed number entry toggle",
      props: { mixedToggle: true, keypad: "full" },
      content: { value: "2 1/3", kind: "mixed" },
    },
  ],
};
