import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ProgressDotsPropsSchema = z
  .object({
    mode: z.enum(["dots", "boss_hp"]).optional(),
  })
  .strict();

export type ProgressDotsProps = z.infer<typeof ProgressDotsPropsSchema>;

export const spec: ComponentSpec<ProgressDotsProps> = {
  id: "progress.dots",
  version: 1,
  role: "injected",
  plannable: false,
  props: ProgressDotsPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<ProgressDotsProps> = {
  spec,
  purpose: "Server-injected session progress dots or boss health meter",
  fixtures: [
    {
      id: "session-dots",
      label: "Session progress strip",
      props: { mode: "dots" },
      content: {
        current: 2,
        total: 6,
        title: "Equal sharing",
      },
    },
    {
      id: "boss-hp",
      label: "Boss battle HP strip",
      props: { mode: "boss_hp" },
      content: {
        current: 5,
        total: 8,
        bossHp: 4,
        title: "Unit Challenge",
      },
    },
  ],
};
