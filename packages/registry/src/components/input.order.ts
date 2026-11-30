import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputOrderPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputOrderProps = z.infer<typeof InputOrderPropsSchema>;

export const spec: ComponentSpec<InputOrderProps> = {
  id: "input.order",
  version: 1,
  role: "input",
  plannable: false,
  props: InputOrderPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputOrderProps> = {
  spec,
  purpose: "Reorderable card list with accessible Move Up / Move Down buttons",
  fixtures: [
    {
      id: "three-tokens",
      label: "Order three cards",
      props: {},
      content: {
        kind: "order",
        choices: [
          { id: "o1", label: [{ t: "text", v: "Seed settles into damp soil" }] },
          { id: "o2", label: [{ t: "text", v: "Shoot climbs toward daylight" }] },
          { id: "o3", label: [{ t: "text", v: "Root pushes gently downward" }] },
        ],
      },
    },
    {
      id: "numeric-sequence",
      label: "Order numeric cards",
      props: {},
      content: {
        kind: "order",
        choices: [
          { id: "n2", label: [{ t: "frac", n: 1, d: 2 }] },
          { id: "n1", label: [{ t: "frac", n: 1, d: 4 }] },
          { id: "n3", label: [{ t: "frac", n: 3, d: 4 }] },
        ],
      },
    },
  ],
};
