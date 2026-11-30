import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import { wordBoundedString, type RegisteredComponent } from "../types";

export const SummaryCardPropsSchema = z
  .object({
    line: wordBoundedString(20),
  })
  .strict();

export type SummaryCardProps = z.infer<typeof SummaryCardPropsSchema>;

export const spec: ComponentSpec<SummaryCardProps> = {
  id: "summary.card",
  version: 1,
  role: "meta",
  plannable: true,
  props: SummaryCardPropsSchema,
  knobs: {},
  textProps: {
    line: { maxWords: 20 },
  },
  refs: ["$summary"],
  estSeconds: 10,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<SummaryCardProps> = {
  spec,
  purpose: "Session wrap-up summary combining factual session counts and one short closing line",
  fixtures: [
    {
      id: "practice-summary",
      label: "Steady session summary",
      props: {
        line: "Every question today gave your brain a calm workout.",
      },
      content: {
        itemsDone: 5,
        changedSkills: [
          { conceptId: "SAMPLE-SKILL-01", title: "Equal parts", status: "developing" },
        ],
        sparksEarned: 35,
        nextConceptTitle: "Comparing equal groups",
        nextConceptStatus: "not_assessed",
      },
    },
    {
      id: "lit-up-summary",
      label: "Skill demonstrated summary",
      props: {
        line: "You stayed steady and worked carefully from start to finish.",
      },
      content: {
        itemsDone: 6,
        changedSkills: [
          { conceptId: "SAMPLE-SKILL-01", title: "Equal parts", status: "demonstrated" },
          { conceptId: "SAMPLE-SKILL-02", title: "Number scales", status: "retained" },
        ],
        sparksEarned: 65,
      },
    },
  ],
};
