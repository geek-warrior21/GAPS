import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import { wordBoundedString, type RegisteredComponent } from "../types";

export const TextFramePropsSchema = z
  .object({
    kind: z.enum(["hook", "transition", "encouragement"]),
    text: wordBoundedString(30),
  })
  .strict();

export type TextFrameProps = z.infer<typeof TextFramePropsSchema>;

export const spec: ComponentSpec<TextFrameProps> = {
  id: "text.frame",
  version: 1,
  role: "frame",
  plannable: true,
  props: TextFramePropsSchema,
  knobs: {
    kind: ["hook", "transition", "encouragement"],
  },
  textProps: {
    text: { maxWords: 30 },
  },
  refs: [],
  estSeconds: 5,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  status: "stable",
};

export const entry: RegisteredComponent<TextFrameProps> = {
  spec,
  purpose: "Short hook, transition, or encouraging framing line (<= 30 words)",
  fixtures: [
    {
      id: "hook",
      label: "Hook opening line",
      props: {
        kind: "hook",
        text: "Share four equal slices fairly among friends. Today you will spot matching parts with ease.",
      },
    },
    {
      id: "transition",
      label: "Beat transition line",
      props: {
        kind: "transition",
        text: "Let us warm up with one quick skill before trying something new.",
      },
    },
    {
      id: "encouragement",
      label: "Encouragement frame",
      props: {
        kind: "encouragement",
        text: "Take your time. Notice each detail before checking your answer.",
      },
    },
  ],
};
