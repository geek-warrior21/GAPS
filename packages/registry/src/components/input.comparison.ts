import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputComparisonPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputComparisonProps = z.infer<typeof InputComparisonPropsSchema>;

export const spec: ComponentSpec<InputComparisonProps> = {
  id: "input.comparison",
  version: 1,
  role: "input",
  plannable: false,
  props: InputComparisonPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputComparisonProps> = {
  spec,
  purpose: "Large accessible three-button selector (<, =, >) for comparison items",
  fixtures: [
    {
      id: "unselected",
      label: "Unselected comparison",
      props: {},
      content: { value: "", kind: "comparison" },
    },
    {
      id: "selected-less",
      label: "Selected less-than comparison",
      props: {},
      content: { value: "<", kind: "comparison" },
    },
  ],
};
