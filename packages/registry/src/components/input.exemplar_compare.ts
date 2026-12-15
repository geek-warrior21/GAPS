import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputExemplarComparePropsSchema = z
  .object({
    mode: z.enum(["pick_better", "pick_fix", "spot_mistake"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputExemplarCompareProps = z.infer<typeof InputExemplarComparePropsSchema>;

export const spec: ComponentSpec<InputExemplarCompareProps> = {
  id: "input.exemplar_compare",
  version: 1,
  role: "input",
  plannable: false,
  props: InputExemplarComparePropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputExemplarCompareProps> = {
  spec,
  purpose:
    "Good-vs-weak exemplar comparison card supporting pick-the-better-one, pick-the-fix, and spot-the-mistake modes",
  fixtures: [
    {
      id: "pick-better",
      label: "Pick the stronger exemplar",
      props: { mode: "pick_better" },
      content: {
        mode: "pick_better",
        exemplarId: "ex-1",
        prompt: "Which notice is easier to read from across a hallway?",
        exampleA: "Deep navy large headline on a solid cream card with neat spacing.",
        exampleB: "Pale yellow small headline over a busy patterned photo.",
        options: [
          { id: "a", label: "Example A" },
          { id: "b", label: "Example B" },
        ],
        value: "",
      },
    },
    {
      id: "pick-fix",
      label: "Pick the best fix for a weak exemplar",
      props: { mode: "pick_fix" },
      content: {
        mode: "pick_fix",
        exemplarId: "ex-2",
        prompt: "Pick the single fix that improves Example B most.",
        exampleA: "Clear large title with concise supporting lines below.",
        exampleB: "Every line printed at the exact same small height in light grey.",
        options: [
          { id: "a", label: "Double the title height and darken the ink." },
          { id: "b", label: "Make the ink even lighter." },
          { id: "c", label: "Remove all spacing between lines." },
        ],
        value: "",
      },
    },
    {
      id: "spot-mistake",
      label: "Spot the beginner mistake",
      props: { mode: "spot_mistake" },
      content: {
        mode: "spot_mistake",
        exemplarId: "ex-3",
        prompt: "What is the main weakness in Example B?",
        exampleB: "Low-contrast letters stacked tightly with no headline hierarchy.",
        options: [
          { id: "a", label: "Too little brightness contrast and no clear hierarchy." },
          { id: "b", label: "The headline stands out too clearly." },
        ],
        value: "",
      },
    },
  ],
};
