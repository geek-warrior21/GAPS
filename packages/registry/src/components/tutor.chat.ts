import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const TutorChatPropsSchema = z
  .object({
    aiEnabled: z.boolean().optional(),
  })
  .strict();

export type TutorChatProps = z.infer<typeof TutorChatPropsSchema>;

export const spec: ComponentSpec<TutorChatProps> = {
  id: "tutor.chat",
  version: 1,
  role: "rules_only",
  plannable: false,
  props: TutorChatPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "solve_followup"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<TutorChatProps> = {
  spec,
  purpose: "Rules-only contextual study helper drawer with safe quick prompts",
  fixtures: [
    {
      id: "guided-tutor",
      label: "Contextual helper conversation",
      props: { aiEnabled: false },
      content: {
        remainingTurns: 8,
        messages: [
          {
            id: "msg_1",
            role: "student",
            text: "How should I begin reading this diagram?",
            createdAt: "2026-11-30T06:00:00.000Z",
          },
          {
            id: "msg_2",
            role: "tutor",
            text: "Start by checking how many equal sections form one complete row.",
            createdAt: "2026-11-30T06:00:02.000Z",
          },
        ],
      },
    },
    {
      id: "ai-tutor",
      label: "AI tutor response with visual",
      props: { aiEnabled: true },
      content: {
        remainingTurns: 6,
        messages: [
          {
            id: "msg_3",
            role: "tutor",
            text: "Notice both shaded sections cover the same proportion of their strip.",
            createdAt: "2026-11-30T06:01:00.000Z",
          },
        ],
      },
    },
  ],
};
