import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import { wordBoundedString, type RegisteredComponent } from "../types";

export const CelebrateMomentPropsSchema = z
  .object({
    intensity: z.enum(["small", "big"]),
    line: wordBoundedString(20),
  })
  .strict();

export type CelebrateMomentProps = z.infer<typeof CelebrateMomentPropsSchema>;

export const spec: ComponentSpec<CelebrateMomentProps> = {
  id: "celebrate.moment",
  version: 1,
  role: "meta",
  plannable: true,
  props: CelebrateMomentPropsSchema,
  knobs: {
    intensity: ["small", "big"],
  },
  textProps: {
    line: { maxWords: 20 },
  },
  refs: [],
  estSeconds: 8,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["staticVariant"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<CelebrateMomentProps> = {
  spec,
  purpose: "Encouraging milestone celebration (reduced motion downgrades big to static small)",
  fixtures: [
    {
      id: "small-moment",
      label: "Subtle progress milestone",
      props: {
        intensity: "small",
        line: "Nice rhythm. Checking piece size carefully paid off.",
      },
    },
    {
      id: "big-moment",
      label: "Concept demonstrated celebration",
      props: {
        intensity: "big",
        line: "You solved that cleanly on your own. Ready for the next step.",
      },
      content: {
        sparksAwarded: 20,
        skillTitle: "Comparing equal shares",
      },
    },
  ],
};
