import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ReflectHelpedMostPropsSchema = z.object({}).strict();
export type ReflectHelpedMostProps = z.infer<typeof ReflectHelpedMostPropsSchema>;

export const spec: ComponentSpec<ReflectHelpedMostProps> = {
  id: "reflect.helped_most",
  version: 1,
  role: "reflect",
  plannable: true,
  props: ReflectHelpedMostPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 15,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<ReflectHelpedMostProps> = {
  spec,
  purpose: "Asks which study move helped most this session (E3 pedagogy feedback)",
  fixtures: [
    {
      id: "two-options",
      label: "Two help choices",
      props: {},
      content: {
        question: "What helped you most just now?",
        options: [
          { id: "picture", label: "The picture" },
          { id: "hint", label: "The short hint" },
        ],
      },
    },
    {
      id: "four-options",
      label: "Four help choices",
      props: {},
      content: {
        question: "Which part made things click?",
        options: [
          { id: "picture", label: "Visual diagram" },
          { id: "everyday", label: "Everyday story" },
          { id: "example", label: "Worked example" },
          { id: "steps", label: "Step breakdown" },
        ],
        selectedOptionId: "example",
      },
    },
  ],
};
