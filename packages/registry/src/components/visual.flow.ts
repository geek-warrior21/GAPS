import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualFlowPropsSchema = z
  .object({
    highlight: z.number().int().nonnegative().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualFlowProps = z.infer<typeof VisualFlowPropsSchema>;

export interface VisualFlowContent {
  readonly title: string;
  readonly nodes: readonly { readonly id: string; readonly label: string }[];
  readonly edges: readonly {
    readonly from: string;
    readonly to: string;
    readonly label?: string;
  }[];
}

export const spec: ComponentSpec<VisualFlowProps> = {
  id: "visual.flow",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualFlowPropsSchema,
  knobs: {},
  refs: ["$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["textAlternative"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualFlowProps> = {
  spec,
  purpose: "Labelled boxes and directional steps for natural or logical processes",
  fixtures: [
    {
      id: "rain-cycle",
      label: "Water movement flow",
      props: {
        highlight: 1,
        textAlternative: "Four-step flow from warm surface water to vapor, clouds, and rain.",
      },
      content: {
        title: "How water moves",
        nodes: [
          { id: "n1", label: "Warm surface water" },
          { id: "n2", label: "Rising vapor cools" },
          { id: "n3", label: "Tiny drops form clouds" },
          { id: "n4", label: "Rain falls back" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "evaporates" },
          { from: "n2", to: "n3", label: "cools" },
          { from: "n3", to: "n4", label: "falls" },
        ],
      } satisfies VisualFlowContent,
    },
    {
      id: "energy-chain",
      label: "Simple chain diagram",
      props: {
        textAlternative: "Three-box process showing input, change, and result.",
      },
      content: {
        title: "Cause and effect",
        nodes: [
          { id: "a", label: "Stored energy" },
          { id: "b", label: "Motion starts" },
          { id: "c", label: "Bell rings" },
        ],
        edges: [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
        ],
      } satisfies VisualFlowContent,
    },
  ],
};
