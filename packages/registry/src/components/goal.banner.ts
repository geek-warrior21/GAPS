import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const GoalBannerPropsSchema = z.object({}).strict();
export type GoalBannerProps = z.infer<typeof GoalBannerPropsSchema>;

export interface GoalBannerContent {
  readonly studentGoal: string;
}

export const spec: ComponentSpec<GoalBannerProps> = {
  id: "goal.banner",
  version: 1,
  role: "frame",
  plannable: true,
  props: GoalBannerPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 3,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<GoalBannerProps> = {
  spec,
  purpose: "Displays plan.studentGoal banner at session start (<= 15 words)",
  fixtures: [
    {
      id: "learn-goal",
      label: "Learn goal banner",
      props: {},
      content: {
        studentGoal: "Compare equal shares calmly using visual models",
      },
    },
    {
      id: "review-goal",
      label: "Review goal banner",
      props: {},
      content: {
        studentGoal: "Refresh how equal groups fit together",
      },
    },
  ],
};
