import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ButtonDisputePropsSchema = z
  .object({
    submitted: z.boolean().optional(),
  })
  .strict();

export type ButtonDisputeProps = z.infer<typeof ButtonDisputePropsSchema>;

export const spec: ComponentSpec<ButtonDisputeProps> = {
  id: "button.dispute",
  version: 1,
  role: "injected",
  plannable: false,
  props: ButtonDisputePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<ButtonDisputeProps> = {
  spec,
  purpose: "Server-injected dispute action on T3 items to flag unclear or off items",
  fixtures: [
    {
      id: "default-dispute",
      label: "Report issue button",
      props: { submitted: false },
      content: {
        itemInstanceId: "itm_01J00000000000000000000901",
      },
    },
    {
      id: "submitted-dispute",
      label: "Dispute already sent",
      props: { submitted: true },
      content: {
        itemInstanceId: "itm_01J00000000000000000000902",
        note: "Thanks for letting us know. We've paused this question for review.",
      },
    },
  ],
};
