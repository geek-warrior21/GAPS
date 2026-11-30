import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ExplainRephrasePropsSchema = z.object({}).strict();
export type ExplainRephraseProps = z.infer<typeof ExplainRephrasePropsSchema>;

export const spec: ComponentSpec<ExplainRephraseProps> = {
  id: "explain.rephrase",
  version: 1,
  role: "teach",
  plannable: true,
  props: ExplainRephrasePropsSchema,
  knobs: {},
  refs: [
    "$explanation.picture",
    "$explanation.everyday",
    "$explanation.steps",
    "$explanation.requested",
  ],
  estSeconds: 30,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "explain.card",
  status: "stable",
};

export const entry: RegisteredComponent<ExplainRephraseProps> = {
  spec,
  purpose: "Voice-rephrased explanation card when AI consent allows; falls back to explain.card",
  fixtures: [
    {
      id: "simpler-voice",
      label: "Simpler reading level rephrase",
      props: {},
      content: {
        title: "Said another way",
        body: [
          {
            t: "text",
            v: "Imagine folding a paper strip twice so every pocket matches in size before counting.",
          },
        ],
        source: "ai",
        ctaLabel: "Got it",
      },
    },
    {
      id: "everyday-rephrase",
      label: "Everyday example rephrase",
      props: {},
      content: {
        title: "Said another way",
        body: [
          {
            t: "text",
            v: "Just like matching two measuring cups of the same unit before adding water together.",
          },
        ],
        source: "authored",
        ctaLabel: "Try it myself",
      },
    },
  ],
};
