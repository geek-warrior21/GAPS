import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputMatchPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputMatchProps = z.infer<typeof InputMatchPropsSchema>;

export const spec: ComponentSpec<InputMatchProps> = {
  id: "input.match",
  version: 1,
  role: "input",
  plannable: false,
  props: InputMatchPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "input.choice",
  status: "stable",
};

export const entry: RegisteredComponent<InputMatchProps> = {
  spec,
  purpose: "Accessible pair-matching selector linking left prompts to right options",
  fixtures: [
    {
      id: "unmatched-pairs",
      label: "Empty pair matching board",
      props: {},
      content: {
        leftItems: [
          { id: "l1", label: "Thermometer" },
          { id: "l2", label: "Ruler" },
          { id: "l3", label: "Balance scale" },
        ],
        rightOptions: [
          { id: "r1", label: "Length" },
          { id: "r2", label: "Mass" },
          { id: "r3", label: "Temperature" },
        ],
        matches: {},
      },
    },
    {
      id: "matched-pairs",
      label: "Paired options example",
      props: {},
      content: {
        leftItems: [
          { id: "l1", label: "Solid" },
          { id: "l2", label: "Liquid" },
        ],
        rightOptions: [
          { id: "r1", label: "Takes shape of container" },
          { id: "r2", label: "Keeps fixed shape" },
        ],
        matches: { l1: "r2", l2: "r1" },
      },
    },
  ],
};
