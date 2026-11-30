import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import { wordBoundedString, type RegisteredComponent } from "../types";

export const NudgeToastPropsSchema = z
  .object({
    line: wordBoundedString(20),
  })
  .strict();

export type NudgeToastProps = z.infer<typeof NudgeToastPropsSchema>;

export const spec: ComponentSpec<NudgeToastProps> = {
  id: "nudge.toast",
  version: 1,
  role: "meta",
  plannable: true,
  props: NudgeToastPropsSchema,
  knobs: {},
  textProps: {
    line: { maxWords: 20 },
  },
  refs: [],
  estSeconds: 8,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<NudgeToastProps> = {
  spec,
  purpose: "Calm idle nudge inviting a hint or picture (no timer/urgency copy)",
  fixtures: [
    {
      id: "hint-nudge",
      label: "Offer hint gently",
      props: {
        line: "Taking your time? Tap Hint whenever you want a small clue.",
      },
    },
    {
      id: "picture-nudge",
      label: "Offer visual clue",
      props: {
        line: "A picture can help organize the pieces. Would you like to view one?",
      },
    },
  ],
};
