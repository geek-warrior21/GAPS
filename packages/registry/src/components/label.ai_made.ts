import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const LabelAiMadePropsSchema = z
  .object({
    tier: z.enum(["T2", "T3"]).optional(),
  })
  .strict();

export type LabelAiMadeProps = z.infer<typeof LabelAiMadePropsSchema>;

export const spec: ComponentSpec<LabelAiMadeProps> = {
  id: "label.ai_made",
  version: 1,
  role: "injected",
  plannable: false,
  props: LabelAiMadePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<LabelAiMadeProps> = {
  spec,
  purpose: "Server-injected AI transparency badge attached to T3 content and AI text",
  fixtures: [
    {
      id: "pack-item-label",
      label: "Explore item AI label",
      props: { tier: "T3" },
      content: {
        text: "AI-created",
        detail: "Generated for practice — tell your teacher if something does not look right.",
      },
    },
    {
      id: "voice-rephrase-label",
      label: "AI-adapted explanation label",
      props: { tier: "T2" },
      content: {
        text: "AI-adapted note",
      },
    },
  ],
};
