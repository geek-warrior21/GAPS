import { z } from "zod";
import { ReadingLevelSchema } from "@gaps/contracts/intel";
import type { ComponentCatalogMeta } from "../types";

const PropsRecord: Readonly<Record<string, ComponentCatalogMeta>> = {
  "text.frame": {
    id: "text.frame",
    role: "frame",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 5,
    refs: [],
    knobs: { kind: ["hook", "transition", "encouragement"] },
    textProps: { text: { maxWords: 30 } },
    a11yNeeds: [],
  },
  "goal.banner": {
    id: "goal.banner",
    role: "frame",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 3,
    refs: [],
    knobs: {},
    a11yNeeds: [],
  },
  "item.card": {
    id: "item.card",
    role: "item",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
    subjects: "*",
    estSeconds: 45,
    refs: ["$item", "$reviewItem", "$prereqItem", "$challengeItem"],
    knobs: {
      simplestReminder: [true, false],
      mixedToggle: [true, false],
      keypad: ["compact", "full"],
    },
    a11yNeeds: [],
  },
  "visual.fraction_bar": {
    id: "visual.fraction_bar",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: ["MATH", "EXPLORE"],
    estSeconds: 20,
    refs: ["$visual.current", "$visual.explanation"],
    knobs: {
      interactive: [true, false],
      highlight: ["parts", "whole", "compare"],
      animate: [true, false],
    },
    a11yNeeds: ["textAlternative"],
  },
  "visual.number_line": {
    id: "visual.number_line",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 20,
    refs: ["$visual.current", "$visual.explanation"],
    knobs: {
      interactive: [true, false],
      labels: ["all", "ends"],
      animate: [true, false],
    },
    a11yNeeds: ["textAlternative"],
  },
  "visual.area_model": {
    id: "visual.area_model",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: ["MATH", "EXPLORE"],
    estSeconds: 20,
    refs: ["$visual.current", "$visual.explanation"],
    knobs: { interactive: [true, false] },
    a11yNeeds: ["textAlternative"],
  },
  "visual.table": {
    id: "visual.table",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 20,
    refs: ["$visual.explanation"],
    knobs: {},
    a11yNeeds: ["textAlternative"],
  },
  "visual.bar_chart": {
    id: "visual.bar_chart",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 20,
    refs: ["$visual.explanation"],
    knobs: {},
    a11yNeeds: ["textAlternative"],
  },
  "visual.timeline": {
    id: "visual.timeline",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 20,
    refs: ["$visual.explanation"],
    knobs: {},
    a11yNeeds: ["textAlternative"],
  },
  "visual.flow": {
    id: "visual.flow",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 20,
    refs: ["$visual.explanation"],
    knobs: {},
    a11yNeeds: ["textAlternative"],
  },
  "media.image": {
    id: "media.image",
    role: "visual",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 15,
    refs: ["$media.<assetId>"],
    knobs: {},
    a11yNeeds: ["altText"],
  },
  "explain.card": {
    id: "explain.card",
    role: "teach",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 30,
    refs: [
      "$explanation.picture",
      "$explanation.everyday",
      "$explanation.steps",
      "$explanation.requested",
    ],
    knobs: {
      length: ["short", "full"],
      withVisual: [true, false],
    },
    a11yNeeds: [],
  },
  "explain.rephrase": {
    id: "explain.rephrase",
    role: "teach",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 30,
    refs: [
      "$explanation.picture",
      "$explanation.everyday",
      "$explanation.steps",
      "$explanation.requested",
    ],
    knobs: {},
    a11yNeeds: [],
  },
  "explain.refutation": {
    id: "explain.refutation",
    role: "teach",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 30,
    refs: ["$misconception.<id>"],
    knobs: { showCounterexample: [true, false] },
    a11yNeeds: [],
  },
  "hint.card": {
    id: "hint.card",
    role: "scaffold",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 15,
    refs: ["$hint.next"],
    knobs: { withVisual: [true, false] },
    a11yNeeds: [],
  },
  "worked_example.stepper": {
    id: "worked_example.stepper",
    role: "scaffold",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 60,
    refs: ["$workedExample"],
    knobs: {
      reveal: ["all", "stepwise"],
      selfExplain: [true, false],
      withVisual: [true, false],
    },
    a11yNeeds: [],
  },
  "reflect.confidence": {
    id: "reflect.confidence",
    role: "reflect",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 15,
    refs: [],
    knobs: {},
    a11yNeeds: [],
  },
  "reflect.helped_most": {
    id: "reflect.helped_most",
    role: "reflect",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 15,
    refs: [],
    knobs: {},
    a11yNeeds: [],
  },
  "celebrate.moment": {
    id: "celebrate.moment",
    role: "meta",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 8,
    refs: [],
    knobs: { intensity: ["small", "big"] },
    textProps: { line: { maxWords: 20 } },
    a11yNeeds: ["staticVariant"],
  },
  "nudge.toast": {
    id: "nudge.toast",
    role: "meta",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 8,
    refs: [],
    knobs: {},
    textProps: { line: { maxWords: 20 } },
    a11yNeeds: [],
  },
  "break.offer": {
    id: "break.offer",
    role: "meta",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 10,
    refs: [],
    knobs: {},
    a11yNeeds: [],
  },
  "summary.card": {
    id: "summary.card",
    role: "meta",
    plannable: true,
    status: "stable",
    modes: ["learn", "review", "explore"],
    subjects: "*",
    estSeconds: 10,
    refs: ["$summary"],
    knobs: {},
    textProps: { line: { maxWords: 20 } },
    a11yNeeds: [],
  },
};

export const BUILTIN_COMPONENT_CATALOG: Readonly<Record<string, ComponentCatalogMeta>> =
  PropsRecord;

const EmptyPropsSchema = z.object({}).strict();

const COMPONENT_PROP_VALIDATORS: Readonly<Record<string, z.ZodType<unknown>>> = {
  "text.frame": z
    .object({
      kind: z.enum(["hook", "transition", "encouragement"]),
      text: z.string().min(1),
    })
    .strict(),
  "goal.banner": EmptyPropsSchema,
  "item.card": z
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
    .strict(),
  "visual.fraction_bar": z
    .object({
      interactive: z.boolean().optional(),
      highlight: z.enum(["parts", "whole", "compare"]).optional(),
      animate: z.boolean().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.number_line": z
    .object({
      interactive: z.boolean().optional(),
      labels: z.enum(["all", "ends"]).optional(),
      animate: z.boolean().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.area_model": z
    .object({
      interactive: z.boolean().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.table": z
    .object({
      highlight: z.number().int().nonnegative().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.bar_chart": z
    .object({
      highlight: z.number().int().nonnegative().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.timeline": z
    .object({
      highlight: z.number().int().nonnegative().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "visual.flow": z
    .object({
      highlight: z.number().int().nonnegative().optional(),
      textAlternative: z.string().optional(),
    })
    .strict(),
  "media.image": z.object({ altText: z.string().min(1).optional() }).strict(),
  "explain.card": z
    .object({
      length: z.enum(["short", "full"]).optional(),
      withVisual: z.boolean().optional(),
    })
    .strict(),
  "explain.rephrase": EmptyPropsSchema,
  "explain.refutation": z
    .object({
      showCounterexample: z.boolean().optional(),
    })
    .strict(),
  "hint.card": z.object({ withVisual: z.boolean().optional() }).strict(),
  "worked_example.stepper": z
    .object({
      reveal: z.enum(["all", "stepwise"]).optional(),
      selfExplain: z.boolean().optional(),
      withVisual: z.boolean().optional(),
    })
    .strict(),
  "reflect.confidence": EmptyPropsSchema,
  "reflect.helped_most": EmptyPropsSchema,
  "celebrate.moment": z
    .object({
      intensity: z.enum(["small", "big"]),
      line: z.string().min(1),
    })
    .strict(),
  "nudge.toast": z
    .object({
      line: z.string().min(1),
    })
    .strict(),
  "break.offer": EmptyPropsSchema,
  "summary.card": z
    .object({
      line: z.string().min(1),
    })
    .strict(),
};

export function validateComponentProps(
  componentId: string,
  props: Record<string, unknown> | undefined,
): { readonly ok: boolean; readonly message?: string } {
  const schema = COMPONENT_PROP_VALIDATORS[componentId];
  if (!schema) return { ok: false, message: `No props validator for ${componentId}` };
  const parsed = schema.safeParse(props ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues.map((i) => i.message).join("; "),
    };
  }
  return { ok: true };
}

export { ReadingLevelSchema };
