import { z } from "zod";
import type { ComponentSpec } from "@gaps/contracts/intel";
import type { RegisteredComponent } from "../types";

export const InputTextReaderPropsSchema = z
  .object({
    mode: z.enum(["pick_claim", "pick_evidence", "order_events", "match_cause_effect"]).optional(),
    disabled: z.boolean().optional(),
  })
  .strict();

export type InputTextReaderProps = z.infer<typeof InputTextReaderPropsSchema>;

export const spec: ComponentSpec<InputTextReaderProps> = {
  id: "input.text_reader",
  version: 1,
  role: "input",
  plannable: false,
  props: InputTextReaderPropsSchema,
  knobs: {},
  refs: [],
  estSeconds: 0,
  modes: ["learn", "review", "explore", "quest", "quick_check"],
  subjects: "*",
  a11y: { needs: [] },
  fallbackId: "item.card",
  status: "stable",
};

export const entry: RegisteredComponent<InputTextReaderProps> = {
  spec,
  purpose:
    "Text reader with selectable sentence ids for picking claims, picking evidence, ordering events, and matching cause and effect",
  fixtures: [
    {
      id: "pick-evidence",
      label: "Pick evidence sentences",
      props: { mode: "pick_evidence" },
      content: {
        mode: "pick_evidence",
        textId: "t-sample",
        attribution: "Original classroom case",
        prompt: "Select the sentence that explains how the team avoided borrowing.",
        sentences: [
          { id: "s1", text: "The club started the month with a small planned reserve." },
          { id: "s2", text: "An unexpected repair arrived halfway through the week." },
          { id: "s3", text: "They paused optional snacks and paid for the repair with no loan." },
        ],
        value: "",
      },
    },
    {
      id: "pick-claim",
      label: "Pick supported claim",
      props: { mode: "pick_claim" },
      content: {
        mode: "pick_claim",
        textId: "t-sample",
        attribution: "Original classroom case",
        prompt: "Which claim is directly supported by the passage?",
        sentences: [
          { id: "s1", text: "The library extended evening hours for two weeks." },
          { id: "s2", text: "Daily visitor counts doubled after 5 pm." },
        ],
        options: [
          { id: "a", label: "Evening visits doubled after hours were extended." },
          { id: "b", label: "The library moved to a new building." },
          { id: "c", label: "Morning visits dropped to zero." },
        ],
        value: "",
      },
    },
    {
      id: "order-events",
      label: "Order events from text",
      props: { mode: "order_events" },
      content: {
        mode: "order_events",
        textId: "t-sample",
        prompt: "Put the three events from the passage in sequence.",
        sentences: [
          { id: "s1", text: "First the group measured the baseline." },
          { id: "s2", text: "Next they tested one change at a time." },
          { id: "s3", text: "Finally they recorded the new measurement." },
        ],
        options: [
          { id: "o1", label: "Measure the baseline" },
          { id: "o2", label: "Test one change" },
          { id: "o3", label: "Record the outcome" },
        ],
        value: "",
      },
    },
  ],
};
