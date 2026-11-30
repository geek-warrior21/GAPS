import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputQuantityPropsSchema = z
  .object({
    keypad: z.enum(["compact", "full"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputQuantityProps = z.infer<typeof InputQuantityPropsSchema>;

export const spec: ComponentSpec<InputQuantityProps> = {
  id: "input.quantity",
  version: 1,
  role: "input",
  plannable: false,
  props: InputQuantityPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "input.number",
  status: "stable",
};

export const entry: RegisteredComponent<InputQuantityProps> = {
  spec,
  purpose: "Numeric input paired with unit selector for quantity + unit answers",
  fixtures: [
    {
      id: "length-quantity",
      label: "Length quantity selector",
      props: { keypad: "full" },
      content: {
        value: "250",
        unit: "m",
        units: ["cm", "m", "km"],
      },
    },
    {
      id: "mass-quantity",
      label: "Mass quantity selector",
      props: { keypad: "compact" },
      content: {
        value: "",
        unit: "g",
        units: ["mg", "g", "kg"],
      },
    },
  ],
};
