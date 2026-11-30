import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputChoicePropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputChoiceProps = z.infer<typeof InputChoicePropsSchema>;

export const spec: ComponentSpec<InputChoiceProps> = {
  id: "input.choice",
  version: 1,
  role: "input",
  plannable: false,
  props: InputChoicePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputChoiceProps> = {
  spec,
  purpose: "Single-select radio card group bound by runtime for choice items",
  fixtures: [
    {
      id: "three-options",
      label: "Three single-select options",
      props: {},
      content: {
        value: "",
        kind: "choice",
        choices: [
          { id: "a", label: [{ t: "text", v: "Liquid warms into vapor" }] },
          { id: "b", label: [{ t: "text", v: "Solid melts under shade" }] },
          { id: "c", label: [{ t: "text", v: "Vapor cools into liquid droplets" }] },
        ],
      },
    },
    {
      id: "selected-option",
      label: "Pre-selected radio card",
      props: {},
      content: {
        value: "c",
        kind: "choice",
        choices: [
          { id: "a", label: [{ t: "text", v: "Morning breeze" }] },
          { id: "b", label: [{ t: "text", v: "Dry leaf" }] },
          { id: "c", label: [{ t: "text", v: "Condensation on a cold glass" }] },
        ],
      },
    },
  ],
};
