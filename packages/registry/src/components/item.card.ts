import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const ItemCardPropsSchema = z
  .object({
    inputAids: z
      .object({
        simplestReminder: z.boolean().optional(),
        mixedToggle: z.boolean().optional(),
        keypad: z.enum(["compact", "full"]).optional(),
        wordBank: z.array(z.string().min(1)).max(12).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type ItemCardProps = z.infer<typeof ItemCardPropsSchema>;

export const spec: ComponentSpec<ItemCardProps> = {
  id: "item.card",
  version: 1,
  role: "item",
  plannable: true,
  props: ItemCardPropsSchema,
  knobs: {
    simplestReminder: [true, false],
    mixedToggle: [true, false],
    keypad: ["compact", "full"],
  },
  refs: ["$item", "$reviewItem", "$prereqItem", "$challengeItem"],
  estSeconds: 45,
  modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  status: "stable",
};

export const entry: RegisteredComponent<ItemCardProps> = {
  spec,
  purpose: "Renders resolved item prompt, optional prompt visual, and bound input",
  fixtures: [
    {
      id: "basic-number",
      label: "Numeric question item",
      props: { inputAids: { keypad: "compact" } },
      content: {
        item: {
          id: "itm_01J00000000000000000000101",
          conceptId: "SAMPLE-SKILL-01",
          prompt: [
            {
              t: "text",
              v: "A basket holds 12 apples shared equally into 3 bags. How many apples go in each bag?",
            },
          ],
          input: { kind: "number" },
        },
        visualRole: "prompt",
        context: "learn",
      },
    },
    {
      id: "visual-with-aids",
      label: "Bar model item with aids",
      props: { inputAids: { simplestReminder: true, keypad: "full" } },
      content: {
        item: {
          id: "itm_01J00000000000000000000102",
          conceptId: "SAMPLE-SKILL-02",
          prompt: [{ t: "text", v: "What shaded part of the whole bar is shown below?" }],
          visual: {
            type: "fraction_bar",
            bars: [{ parts: 4, shaded: 3 }],
          },
          input: { kind: "fraction" },
        },
        visualRole: "prompt",
        context: "learn",
      },
    },
    {
      id: "choice-with-wordbank",
      label: "Choice question item",
      props: { inputAids: { wordBank: ["equal", "balanced", "steady"] } },
      content: {
        item: {
          id: "itm_01J00000000000000000000103",
          conceptId: "SAMPLE-SKILL-03",
          prompt: [{ t: "text", v: "Which change moves liquid directly into gas on a sunny day?" }],
          input: {
            kind: "choice",
            choices: [
              { id: "c1", label: [{ t: "text", v: "Evaporation" }] },
              { id: "c2", label: [{ t: "text", v: "Freezing" }] },
              { id: "c3", label: [{ t: "text", v: "Melting" }] },
            ],
          },
        },
        context: "explore",
      },
    },
  ],
};
