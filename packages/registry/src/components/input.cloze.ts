import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputClozePropsSchema = z
  .object({
    wordBank: z.array(z.string().min(1)).max(12).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputClozeProps = z.infer<typeof InputClozePropsSchema>;

export const spec: ComponentSpec<InputClozeProps> = {
  id: "input.cloze",
  version: 1,
  role: "input",
  plannable: false,
  props: InputClozePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "input.choice",
  status: "stable",
};

export const entry: RegisteredComponent<InputClozeProps> = {
  spec,
  purpose: "Fill-in-the-blank sentence control with optional word bank chips",
  fixtures: [
    {
      id: "with-word-bank",
      label: "Cloze sentence with word bank",
      props: { wordBank: ["evaporates", "freezes", "sinks"] },
      content: {
        before: "Under warm sunlight, liquid water gently ",
        after: " into invisible vapor.",
        blankValue: "",
      },
    },
    {
      id: "direct-fill",
      label: "Direct word blank",
      props: {},
      content: {
        before: "A balanced sentence needs a matching ",
        after: " before checking.",
        blankValue: "verb",
      },
    },
  ],
};
