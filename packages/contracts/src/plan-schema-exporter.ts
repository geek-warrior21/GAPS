import { z } from "zod";
import { ConceptIdSchema, MisconceptionIdSchema } from "./domain";
import {
  ActionParamsSchema,
  ArcActionSchema,
  BeatExitSchema,
  BeatPurposeSchema,
  type ComponentSpec,
  InterestIdSchema,
  type Mode,
  MoveWhenSchema,
  type PlannableComponentId,
  type PlannerMode,
  PlannerModeSchema,
  ReadingLevelSchema,
  RefSchema,
  type RefPattern,
  TeachingActionSchema,
} from "./intel";

export interface PlanRegistryEntry {
  readonly id: PlannableComponentId;
  readonly plannable: boolean;
  readonly modes: readonly Mode[];
  readonly props: z.ZodType<unknown>;
  readonly refs: readonly RefPattern[];
}

/**
 * Minimal 2-component stub registry used in Phase I1 until I3 ships @gaps/registry.
 */
export const STUB_PLANNER_REGISTRY_COMPONENTS: readonly PlanRegistryEntry[] = [
  {
    id: "text.frame",
    plannable: true,
    modes: ["learn", "review", "explore"],
    props: z
      .object({
        kind: z.enum(["hook", "transition", "encouragement"]),
        text: z.string().min(1).max(240),
      })
      .strict(),
    refs: [],
  },
  {
    id: "item.card",
    plannable: true,
    modes: ["learn", "review", "explore", "quest", "boss", "quick_check"],
    props: z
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
    refs: ["$item", "$reviewItem", "$prereqItem", "$challengeItem"],
  },
];

export function toPlanRegistryEntries(
  specs: readonly ComponentSpec<unknown>[],
): PlanRegistryEntry[] {
  return specs
    .filter((s) => s.plannable)
    .map((s) => ({
      id: s.id as PlannableComponentId,
      plannable: s.plannable,
      modes: s.modes,
      props: s.props,
      refs: s.refs,
    }));
}

function buildDirectiveSchema(entry: PlanRegistryEntry): z.ZodObject<{
  c: z.ZodLiteral<PlannableComponentId>;
  props: z.ZodOptional<z.ZodType<unknown>>;
  ref: z.ZodOptional<typeof RefSchema>;
}> {
  return z
    .object({
      c: z.literal(entry.id),
      props: entry.props.optional(),
      ref: RefSchema.optional(),
    })
    .strict();
}

export function buildModeFilteredPlanSchema(
  mode: PlannerMode,
  registry: readonly PlanRegistryEntry[] = STUB_PLANNER_REGISTRY_COMPONENTS,
): z.ZodType<unknown> {
  const eligible = registry.filter((entry) => entry.plannable && entry.modes.includes(mode));

  const directiveOptions: z.ZodType<unknown>[] = eligible.map((entry) =>
    buildDirectiveSchema(entry),
  );
  const directiveSchema: z.ZodType<unknown> =
    directiveOptions.length === 0
      ? z.never()
      : directiveOptions.length === 1
        ? directiveOptions[0]!
        : z.union([directiveOptions[0]!, directiveOptions[1]!, ...directiveOptions.slice(2)]);

  const screenSchema = z
    .object({
      components: z.array(directiveSchema).min(1).max(5),
    })
    .strict();

  const beatSchema = z
    .object({
      id: z.string().min(1).max(64),
      purpose: BeatPurposeSchema,
      action: ArcActionSchema,
      params: ActionParamsSchema.optional(),
      screen: screenSchema,
      until: BeatExitSchema,
    })
    .strict();

  const moveSchema = z
    .object({
      id: z.string().min(1).max(64),
      when: MoveWhenSchema.optional(),
      action: TeachingActionSchema,
      params: ActionParamsSchema.optional(),
      screen: screenSchema,
      maxUses: z.number().int().positive().max(10).optional(),
    })
    .strict();

  return z
    .object({
      schema: z.literal("gaps.plan/1"),
      scope: z
        .object({
          conceptId: ConceptIdSchema,
          mode: z.literal(mode),
        })
        .strict(),
      intent: z.string().min(1).max(600),
      studentGoal: z.string().min(1).max(200),
      voice: z
        .object({
          mood: z.enum(["calm", "playful", "focused"]),
          theme: InterestIdSchema.nullable(),
          readingLevel: ReadingLevelSchema,
          feedback: z.enum(["brief", "detailed"]),
        })
        .strict(),
      itemPolicy: z
        .object({
          difficultyStart: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          stepUpAfter: z.union([z.literal(2), z.literal(3)]),
          stepDownAfterMisses: z.union([z.literal(2), z.literal(3)]),
          preferTemplates: z.array(z.string().min(1).max(160)).max(20),
        })
        .strict(),
      pacing: z
        .object({
          reflectEveryItems: z.number().int().min(5).max(30),
          maxExplanations: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          breakAfterMisses: z.union([z.literal(3), z.literal(4)]),
        })
        .strict(),
      arc: z.array(beatSchema).min(2).max(10),
      moves: z
        .object({
          repeated_miss_prereq: z.array(moveSchema).max(3).optional(),
          first_miss_misconception: z.array(moveSchema).max(3).optional(),
          first_miss: z.array(moveSchema).max(3).optional(),
          second_miss: z.array(moveSchema).max(3).optional(),
          idle: z.array(moveSchema).max(3).optional(),
          independent_correct: z.array(moveSchema).max(3).optional(),
          concept_demonstrated: z.array(moveSchema).max(3).optional(),
        })
        .strict(),
      presentation: z
        .object({
          help_hint: screenSchema.optional(),
          help_explain: screenSchema.optional(),
          budget_reached: screenSchema.optional(),
          cold_concept: screenSchema.optional(),
          assisted_correct: screenSchema.optional(),
        })
        .strict(),
    })
    .strict();
}

export function exportPlanJsonSchema(
  mode: PlannerMode,
  registry: readonly PlanRegistryEntry[] = STUB_PLANNER_REGISTRY_COMPONENTS,
): Record<string, unknown> {
  // Zod v4 native JSON Schema exporter inlines component prop definitions directly.
  const schema = buildModeFilteredPlanSchema(mode, registry);
  return z.toJSONSchema(schema, {
    target: "draft-2020-12",
    reused: "ref",
  }) as Record<string, unknown>;
}

export { PlannerModeSchema, MisconceptionIdSchema };
