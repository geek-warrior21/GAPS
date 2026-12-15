import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputAnswerReasonPropsSchema = z
  .object({
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputAnswerReasonProps = z.infer<typeof InputAnswerReasonPropsSchema>;

export const spec: ComponentSpec<InputAnswerReasonProps> = {
  id: "input.answer_reason",
  version: 1,
  role: "input",
  plannable: false,
  props: InputAnswerReasonPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputAnswerReasonProps> = {
  spec,
  purpose:
    "Two-part input pairing one answer selection with one reason selection (both must match)",
  fixtures: [
    {
      id: "empty-pair",
      label: "Answer and reason pair (unselected)",
      props: {},
      content: {
        prompt: "Choose the right outcome and the reason that backs it up.",
        answerOptions: [
          { id: "a1", label: "Both readings stay equal." },
          { id: "a2", label: "The second reading drops to half." },
        ],
        reasonOptions: [
          { id: "r1", label: "A single unbroken path carries the same flow everywhere." },
          { id: "r2", label: "Half of the flow disappears midway." },
        ],
        value: "",
      },
    },
    {
      id: "selected-pair",
      label: "Answer and reason pair (selected)",
      props: {},
      content: {
        prompt: "Choose the better plan and why.",
        answerOptions: [
          { id: "a1", label: "Pause optional spending first." },
          { id: "a2", label: "Skip essential fixed bills." },
        ],
        reasonOptions: [
          { id: "r1", label: "Essential needs stay covered without taking on debt." },
          { id: "r2", label: "Optional spending always costs more than fixed bills." },
        ],
        value: '{"answer":"a1","reason":"r1"}',
      },
    },
  ],
};
