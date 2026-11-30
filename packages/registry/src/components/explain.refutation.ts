import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ExplainRefutationPropsSchema = z
  .object({
    showCounterexample: z.boolean().optional(),
  })
  .strict();

export type ExplainRefutationProps = z.infer<typeof ExplainRefutationPropsSchema>;

export const spec: ComponentSpec<ExplainRefutationProps> = {
  id: "explain.refutation",
  version: 1,
  role: "teach",
  plannable: true,
  props: ExplainRefutationPropsSchema,
  knobs: {
    showCounterexample: [true, false],
  },
  refs: ["$misconception.<id>"],
  estSeconds: 30,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "explain.card",
  status: "stable",
};

export const entry: RegisteredComponent<ExplainRefutationProps> = {
  spec,
  purpose: "Refutes a named misconception: tempting answer, why it slips, and true idea",
  fixtures: [
    {
      id: "with-counterexample",
      label: "Refutation with counterexample",
      props: { showCounterexample: true },
      content: {
        temptingIdea: "Adding both top and bottom numbers straight across gives 2/4.",
        whyItSlips:
          "Combining two halves already makes 1 whole strip, whereas 2/4 is still only half.",
        trueIdea: "Keep piece size steady before adding counts together.",
        ctaLabel: "Try again",
      },
    },
    {
      id: "concise-refutation",
      label: "Refutation without counterexample",
      props: { showCounterexample: false },
      content: {
        temptingIdea: "Assuming bigger outer numbers always mean larger pieces.",
        whyItSlips: "Sharing among more equal parts makes each single piece smaller.",
        trueIdea: "Check both the part count and piece size side by side.",
        ctaLabel: "Continue",
      },
    },
  ],
};
