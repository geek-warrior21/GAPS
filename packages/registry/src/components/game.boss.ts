import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const GameBossPropsSchema = z
  .object({
    playedToday: z.boolean().optional(),
  })
  .strict();

export type GameBossProps = z.infer<typeof GameBossPropsSchema>;

export const spec: ComponentSpec<GameBossProps> = {
  id: "game.boss",
  version: 1,
  role: "rules_only",
  plannable: false,
  props: GameBossPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["boss"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<GameBossProps> = {
  spec,
  purpose:
    "Rules-only unit Boss Battle card showing unlock progress, Battle button, or defeated badge",
  fixtures: [
    {
      id: "ready-boss",
      label: "Ready unit boss card",
      props: { playedToday: false },
      content: {
        boss: {
          unitId: "unit_sample_a",
          unitTitle: "Unit One: Building Blocks",
          worldId: "wld_01SAMPLEA",
          name: "The Gatekeeper",
          title: "Unit One Boss: The Gatekeeper",
          unlocked: true,
          unlockRule: "Practise at least 3 Unit One skills to unlock",
          status: "ready",
          totalConcepts: 5,
          developingOrMasteredCount: 4,
          lastResult: null,
        },
      },
    },
    {
      id: "locked-boss",
      label: "Locked unit boss card",
      props: { playedToday: false },
      content: {
        boss: {
          unitId: "unit_sample_b",
          unitTitle: "Unit Two: Combining Ideas",
          worldId: "wld_01SAMPLEA",
          name: "The Catalyst",
          title: "Unit Two Boss: The Catalyst",
          unlocked: false,
          unlockRule: "Explore 2 more skills in this unit to unlock.",
          status: "locked",
          totalConcepts: 4,
          developingOrMasteredCount: 1,
          lastResult: null,
        },
      },
    },
    {
      id: "defeated-boss",
      label: "Defeated boss card",
      props: { playedToday: true },
      content: {
        boss: {
          unitId: "unit_sample_c",
          unitTitle: "Unit Three: Everyday Puzzles",
          worldId: "wld_01SAMPLEA",
          name: "The Final Riddle",
          title: "Unit Three Boss: The Final Riddle",
          unlocked: true,
          unlockRule: "Completed",
          status: "defeated",
          totalConcepts: 3,
          developingOrMasteredCount: 3,
          lastResult: {
            correctN: 7,
            totalN: 8,
            status: "defeated",
            at: "2026-11-29T10:00:00.000Z",
          },
        },
      },
    },
  ],
};
