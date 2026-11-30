import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const BreakOfferPropsSchema = z.object({}).strict();
export type BreakOfferProps = z.infer<typeof BreakOfferPropsSchema>;

export const spec: ComponentSpec<BreakOfferProps> = {
  id: "break.offer",
  version: 1,
  role: "meta",
  plannable: true,
  props: BreakOfferPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 10,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<BreakOfferProps> = {
  spec,
  purpose: "Fixed-copy pause prompt offering Keep going, Take a 2-minute break, or Switch topic",
  fixtures: [
    {
      id: "default-break-offer",
      label: "Standard break choice card",
      props: {},
    },
    {
      id: "escalation-break-offer",
      label: "Break choice with helpful note",
      props: {},
      content: {
        note: "A short pause lets new ideas settle comfortably.",
      },
    },
  ],
};
