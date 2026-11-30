import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputNumberPropsSchema = z
  .object({
    keypad: z.enum(["compact", "full"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputNumberProps = z.infer<typeof InputNumberPropsSchema>;

export const spec: ComponentSpec<InputNumberProps> = {
  id: "input.number",
  version: 1,
  role: "input",
  plannable: false,
  props: InputNumberPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputNumberProps> = {
  spec,
  purpose: "Numeric keypad input bound by runtime for integer and whole-number items",
  fixtures: [
    {
      id: "empty-compact",
      label: "Empty number keypad (compact)",
      props: { keypad: "compact" },
      content: { value: "", kind: "number" },
    },
    {
      id: "entered-number",
      label: "Pre-filled integer answer",
      props: { keypad: "full" },
      content: { value: "24", kind: "number" },
    },
  ],
};
