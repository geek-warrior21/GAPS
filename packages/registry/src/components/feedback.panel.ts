import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const FeedbackPanelPropsSchema = z
  .object({
    voice: z.enum(["brief", "detailed"]).optional(),
  })
  .strict();

export type FeedbackPanelProps = z.infer<typeof FeedbackPanelPropsSchema>;

export const spec: ComponentSpec<FeedbackPanelProps> = {
  id: "feedback.panel",
  version: 2,
  role: "injected",
  plannable: false,
  props: FeedbackPanelPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<FeedbackPanelProps> = {
  spec,
  purpose:
    "Server-injected attempt outcome panel (correct, not yet, clarify, not simplified, boss, and side-by-side misconception refutation + contrast)",
  fixtures: [
    {
      id: "correct-independent",
      label: "Correct independent feedback",
      props: { voice: "detailed" },
      content: {
        variant: "correct",
        assisted: false,
        sparksAwarded: 10,
      },
    },
    {
      id: "not-yet-hint",
      label: "Not yet with hint",
      props: { voice: "detailed" },
      content: {
        variant: "not_yet",
        heading: "Not yet. Here is a hint.",
        message:
          "Compare the total equal divisions across the strip before counting shaded pieces.",
        previousAnswer: "2/5",
        hintRungUsed: 1,
      },
    },
    {
      id: "not-simplified",
      label: "Not simplified reminder",
      props: { voice: "brief" },
      content: {
        variant: "not_simplified",
        message: "That is equal to the answer! Can you write it in simplest form?",
      },
    },
    {
      id: "misconception-contrast",
      label: "Misconception refutation and side-by-side contrast",
      props: { voice: "detailed" },
      content: {
        variant: "not_yet",
        heading: "Not yet — look closely at this common slip.",
        refutation: {
          expect: "Copying the sign directly from the bracket looks quick.",
          actually: "Moving a term across the equals sign reverses its sign.",
          because: "Substituting the reversed sign is what makes the bracket equal zero.",
        },
        contrast: {
          wrong: "Writing the bracket number directly without reversing its sign.",
          right: "Solving the bracket equal to zero to find the exact opposite sign.",
        },
      },
    },
  ],
};
