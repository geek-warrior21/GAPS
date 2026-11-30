import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputDecimalPropsSchema = z
  .object({
    keypad: z.enum(["compact", "full"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputDecimalProps = z.infer<typeof InputDecimalPropsSchema>;

export const spec: ComponentSpec<InputDecimalProps> = {
  id: "input.decimal",
  version: 1,
  role: "input",
  plannable: false,
  props: InputDecimalPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputDecimalProps> = {
  spec,
  purpose: "Decimal keypad input bound by runtime for base-ten decimal items",
  fixtures: [
    {
      id: "empty-decimal",
      label: "Empty decimal pad",
      props: { keypad: "full" },
      content: { value: "", kind: "decimal" },
    },
    {
      id: "entered-decimal",
      label: "Decimal value entered",
      props: { keypad: "full" },
      content: { value: "0.75", kind: "decimal" },
    },
  ],
};
