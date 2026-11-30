import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const VisualTimelinePropsSchema = z
  .object({
    highlight: z.number().int().nonnegative().optional(),
    textAlternative: z.string().optional(),
  })
  .strict();

export type VisualTimelineProps = z.infer<typeof VisualTimelinePropsSchema>;

export interface VisualTimelineContent {
  readonly title: string;
  readonly events: readonly { readonly label: string; readonly detail: string }[];
}

export const spec: ComponentSpec<VisualTimelineProps> = {
  id: "visual.timeline",
  version: 1,
  role: "visual",
  plannable: true,
  props: VisualTimelinePropsSchema,
  knobs: {},
  refs: ["$visual.explanation"],
  estSeconds: 20,
  modes: ["learn", "review", "explore"],
  subjects: "*",
  a11y: { needs: ["textAlternative"] },
  fallbackId: "text.frame",
  status: "stable",
};

export const entry: RegisteredComponent<VisualTimelineProps> = {
  spec,
  purpose: "Ordered sequence timeline with optional active stage highlight",
  fixtures: [
    {
      id: "plant-growth",
      label: "Three-stage timeline",
      props: {
        textAlternative: "Three sequential stages of seed sprouting.",
      },
      content: {
        title: "Seed growth stages",
        events: [
          { label: "Day 1", detail: "Seed takes in water and swells." },
          { label: "Day 4", detail: "Tiny root pushes downward." },
          { label: "Day 9", detail: "First green leaves open toward sunlight." },
        ],
      } satisfies VisualTimelineContent,
    },
    {
      id: "highlighted-event",
      label: "Highlighted stage timeline",
      props: {
        highlight: 1,
        textAlternative: "Story plot sequence with the turning point highlighted.",
      },
      content: {
        title: "Story sequence",
        events: [
          { label: "Opening", detail: "Characters meet at the station." },
          { label: "Turning point", detail: "The lost map turns up inside a book." },
          { label: "Resolution", detail: "Everyone reaches the trail together." },
        ],
      } satisfies VisualTimelineContent,
    },
  ],
};
