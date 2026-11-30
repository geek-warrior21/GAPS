import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ReflectConfidencePropsSchema = z.object({}).strict();
export type ReflectConfidenceProps = z.infer<typeof ReflectConfidencePropsSchema>;

export const spec: ComponentSpec<ReflectConfidenceProps> = {
  id: "reflect.confidence",
  version: 1,
  role: "reflect",
  plannable: true,
  props: ReflectConfidencePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 15,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<ReflectConfidenceProps> = {
  spec,
  purpose: "Three-choice confidence check (E3 signal, never alters beliefs)",
  fixtures: [
    {
      id: "default-prompt",
      label: "Unanswered confidence check",
      props: {},
      content: {
        question: "How clear does this idea feel right now?",
      },
    },
    {
      id: "selected-choice",
      label: "Selected confidence choice",
      props: {},
      content: {
        question: "How clear does this idea feel right now?",
        selectedValue: "steady",
      },
    },
  ],
};
