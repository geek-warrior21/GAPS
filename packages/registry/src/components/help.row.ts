import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const HelpRowPropsSchema = z
  .object({
    allowAiRephrase: z.boolean().optional(),
  })
  .strict();

export type HelpRowProps = z.infer<typeof HelpRowPropsSchema>;

export const spec: ComponentSpec<HelpRowProps> = {
  id: "help.row",
  version: 1,
  role: "rules_only",
  plannable: false,
  props: HelpRowPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<HelpRowProps> = {
  spec,
  purpose:
    "Learner help controls beside an item (hint, another way, worked example); requesting help raises the attempt's assistance level by the V0.1 rules",
  fixtures: [
    {
      id: "menu-closed",
      label: "Help controls",
      props: {},
      content: { menuOpen: false },
    },
    {
      id: "menu-open",
      label: "Another way menu open",
      props: {},
      content: { menuOpen: true },
    },
  ],
};
