import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputMultiSelectPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputMultiSelectProps = z.infer<typeof InputMultiSelectPropsSchema>;

export const spec: ComponentSpec<InputMultiSelectProps> = {
  id: "input.multi_select",
  version: 1,
  role: "input",
  plannable: false,
  props: InputMultiSelectPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "input.choice",
  status: "stable",
};

export const entry: RegisteredComponent<InputMultiSelectProps> = {
  spec,
  purpose: "Multi-select checkbox cards for Explore/pack items with multiple valid answers",
  fixtures: [
    {
      id: "none-checked",
      label: "Multi-select options",
      props: {},
      content: {
        selectedIds: [],
        choices: [
          { id: "m1", label: [{ t: "text", v: "Roots absorb water from soil" }] },
          { id: "m2", label: [{ t: "text", v: "Leaves capture sunlight" }] },
          { id: "m3", label: [{ t: "text", v: "Stones carry sap upward" }] },
        ],
      },
    },
    {
      id: "two-checked",
      label: "Two checkboxes selected",
      props: {},
      content: {
        selectedIds: ["m1", "m2"],
        choices: [
          { id: "m1", label: [{ t: "text", v: "Needs light energy" }] },
          { id: "m2", label: [{ t: "text", v: "Needs water" }] },
          { id: "m3", label: [{ t: "text", v: "Happens only underground" }] },
        ],
      },
    },
  ],
};
