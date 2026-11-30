import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const GameQuestSlotPropsSchema = z
  .object({
    compact: z.boolean().optional(),
  })
  .strict();

export type GameQuestSlotProps = z.infer<typeof GameQuestSlotPropsSchema>;

export const spec: ComponentSpec<GameQuestSlotProps> = {
  id: "game.quest_slot",
  version: 1,
  role: "rules_only",
  plannable: false,
  props: GameQuestSlotPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["quest"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<GameQuestSlotProps> = {
  spec,
  purpose: "Rules-only Daily Quest mission slot card with world tag and completion pill",
  fixtures: [
    {
      id: "pending-quest",
      label: "Active quest slot",
      props: {},
      content: {
        slot: {
          slotId: "s1",
          title: "Practise core skill",
          kind: "learn",
          conceptId: "SAMPLE-SKILL-01",
          completed: false,
          worldId: "wld_01SAMPLEA",
          worldTitle: "Foundations World",
          worldIcon: "compass",
          worldColour: "primary",
        },
      },
    },
    {
      id: "done-quest",
      label: "Completed quest slot",
      props: { compact: true },
      content: {
        slot: {
          slotId: "s2",
          title: "Quick warm-up check",
          kind: "review",
          conceptId: "SAMPLE-SKILL-02",
          completed: true,
          worldId: "wld_01SAMPLEB",
          worldTitle: "Observation World",
          worldIcon: "globe",
          worldColour: "green",
        },
      },
    },
  ],
};
