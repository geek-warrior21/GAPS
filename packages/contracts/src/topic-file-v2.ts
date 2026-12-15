import { z } from "zod";
import {
  CONCEPT_KEY_RE,
  CURATED_CONCEPT_ID_RE,
  TOPIC_MAX_DEPTH,
  TOPIC_PREREQUISITE_PREFIX,
  TOPIC_SLUG_RE,
  TopicFileChecksSchema,
  TopicFileProvenanceSchema,
} from "./topic-file";

/**
 * Content Standard v2 for Show–Guide–Solo (method-1.0).
 *
 * v1 files (`standard: 1`) continue to validate via `TopicFileSchema`.
 * v2 files (`standard: 2`) validate via `TopicFileV2Schema` + `validateTopicFileV2`.
 */

export const TOPIC_FILE_STANDARD_V2 = 2 as const;

export const KNOWLEDGE_TYPES = ["procedure", "concept", "interpretation", "skill"] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const ITEM_ROLES_V2 = [
  "probe",
  "why",
  "guided",
  "solo",
  "review",
  "errorSpot",
  "challenge",
] as const;
export type ItemRoleV2 = (typeof ITEM_ROLES_V2)[number];

export const CONTENT_RIGHTS = ["original", "public-domain", "adapted"] as const;
export type ContentRights = (typeof CONTENT_RIGHTS)[number];

export const EXPLANATION_ROUTES = ["picture", "everyday", "steps"] as const;
export type ExplanationRoute = (typeof EXPLANATION_ROUTES)[number];

export const INTERPRETATION_TEXT_ROLES = ["main", "practice", "contrast", "solo"] as const;
export const INTERPRETATION_TEXT_KINDS = ["source", "case", "story", "poem", "data"] as const;
export type InterpretationTextKind = (typeof INTERPRETATION_TEXT_KINDS)[number];

/** Exact 4-move sets per interpretation text kind (Content Standard v2). */
export const INTERPRETATION_MOVE_SETS: Readonly<
  Record<InterpretationTextKind, readonly [string, string, string, string]>
> = {
  source: [
    "who made it, when and why",
    "what was happening then",
    "what it says and leaves out",
    "does another source agree?",
  ],
  case: ["situation", "problem", "options", "choice and result"],
  story: ["who is speaking", "what happens", "what it means", "how it is said"],
  poem: ["who is speaking", "what happens", "what it means", "how it is said"],
  data: ["what is measured", "what changes", "compared with what", "what is the claim"],
};

/** Registered v2 item kinds that have both a Screen renderer and a deterministic grader. */
export const REGISTERED_V2_ITEM_KINDS = [
  "choice",
  "multi_select",
  "order",
  "match",
  "cloze",
  "quantity",
  "worked_step",
  "text_pick",
  "exemplar_compare",
  "answer_reason",
  "checklist_plan",
  "off_app_task",
] as const;
export type ItemKindV2 = (typeof REGISTERED_V2_ITEM_KINDS)[number];

export const V2_ROLE_MINIMUMS: Readonly<Record<ItemRoleV2, number>> = {
  probe: 1,
  why: 1,
  guided: 2,
  solo: 5,
  errorSpot: 1,
  review: 2,
  challenge: 1,
};

export const V2_MIN_ITEMS = 17;
export const V2_MAX_ITEMS = 24;

/** Every visual in v2 carries a required screen-reader `alt` string. */
export const VisualWithAltSchema = z
  .object({
    type: z.string().min(1).max(64),
    alt: z.string().min(1).max(240),
    params: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type VisualWithAlt = z.infer<typeof VisualWithAltSchema>;

export const HookV2Schema = z
  .object({
    line: z.string().min(1).max(240),
    visual: VisualWithAltSchema.optional(),
  })
  .strict();

export const ExplanationV2Schema = z
  .object({
    route: z.enum(EXPLANATION_ROUTES),
    body: z.string().min(1).max(800),
    visual: VisualWithAltSchema.optional(),
  })
  .strict();

export const MisconceptionV2Schema = z
  .object({
    id: z.string().min(1).max(48),
    title: z.string().min(1).max(160),
    teacherNote: z.string().min(1).max(240).optional(),
    refutation: z
      .object({
        expect: z.string().min(1).max(240),
        actually: z.string().min(1).max(240),
        because: z.string().min(1).max(240),
      })
      .strict(),
    contrast: z
      .object({
        wrong: z.string().min(1).max(240),
        right: z.string().min(1).max(240),
        visual: VisualWithAltSchema.optional(),
      })
      .strict(),
  })
  .strict();
export type MisconceptionV2 = z.infer<typeof MisconceptionV2Schema>;

export const BlankOptionSchema = z
  .object({
    id: z.string().min(1).max(32),
    label: z.string().min(1).max(200),
    correct: z.boolean().optional(),
  })
  .strict();

export const BuggyAnswerSchema = z
  .object({
    value: z.string().min(1).max(120),
    misconceptionId: z.string().min(1).max(48),
  })
  .strict();

// ── Model blocks per knowledgeType ─────────────────────────────────────────────────────────────

export const ProcedureStepSchema = z
  .object({
    action: z.string().min(1).max(240),
    reason: z.string().min(1).max(240),
    visual: VisualWithAltSchema.optional(),
    blankAnswer: z.string().min(1).max(120).optional(),
    blankOptions: z.array(BlankOptionSchema).min(3).max(4).optional(),
  })
  .strict();

export const ProcedureWorkedExampleSchema = z
  .object({
    id: z.string().min(1).max(48),
    problem: z.string().min(1).max(400),
    steps: z.array(ProcedureStepSchema).min(3).max(10),
    result: z.string().min(1).max(160),
  })
  .strict();

export const ProcedureModelSchema = z
  .object({
    type: z.literal("procedure"),
    /** Ordered as [A (complete), B (last 1 blank), C (last 2 blank), spare (complete for R3)]. */
    workedExamples: z.tuple([
      ProcedureWorkedExampleSchema,
      ProcedureWorkedExampleSchema,
      ProcedureWorkedExampleSchema,
      ProcedureWorkedExampleSchema,
    ]),
    proofVariant: z
      .object({
        heuristicMoves: z.array(z.string().min(1).max(240)).min(1),
        proofSteps: z.array(z.string().min(1).max(240)).min(2),
        stepJustifications: z.array(z.string().min(1).max(240)).min(2),
        flawedProof: z.string().min(1).max(600),
      })
      .strict()
      .optional(),
  })
  .strict();

export const ConceptFrameSchema = z
  .object({
    text: z.string().min(1).max(400),
    visual: VisualWithAltSchema.optional(),
  })
  .strict();

export const ConceptStepSchema = z
  .object({
    observation: z.string().min(1).max(240),
    reason: z.string().min(1).max(240),
    blankAnswer: z.string().min(1).max(120).optional(),
    options: z.array(BlankOptionSchema).min(3).max(4).optional(),
  })
  .strict();

export const ConceptPracticeCaseSchema = z
  .object({
    id: z.string().min(1).max(48),
    situation: z.string().min(1).max(400),
    steps: z.array(ConceptStepSchema).min(3).max(8),
    visual: VisualWithAltSchema.optional(),
  })
  .strict();

export const ConceptModelSchema = z
  .object({
    type: z.literal("concept"),
    /** `animationPartId` is reserved for the motion kit and rejected by .strict(). */
    phenomenon: z
      .object({
        visual: VisualWithAltSchema,
        pauseAt: z.string().min(1).max(80).optional(),
        caption: z.string().min(1).max(240),
      })
      .strict()
      .optional(),
    frames: z
      .object({
        real: ConceptFrameSchema,
        simplified: ConceptFrameSchema,
        rule: ConceptFrameSchema,
      })
      .strict(),
    workedExplanation: z
      .array(
        z
          .object({
            observation: z.string().min(1).max(240),
            reason: z.string().min(1).max(240),
          })
          .strict(),
      )
      .min(3)
      .max(8),
    /** Ordered as [B (last 1 blank), C (last 2 blank), spare (complete for R3)]. */
    practiceCases: z.tuple([
      ConceptPracticeCaseSchema,
      ConceptPracticeCaseSchema,
      ConceptPracticeCaseSchema,
    ]),
  })
  .strict();

export const WalkthroughMoveSchema = z
  .object({
    move: z.string().min(1).max(120),
    answer: z.string().min(1).max(300),
    blankAnswer: z.string().min(1).max(160).optional(),
    options: z.array(BlankOptionSchema).min(3).max(4).optional(),
  })
  .strict();

export const InterpretationTextSchema = z
  .object({
    id: z.string().min(1).max(48),
    role: z.enum(INTERPRETATION_TEXT_ROLES),
    kind: z.enum(INTERPRETATION_TEXT_KINDS),
    body: z.string().min(1).max(1800),
    sentences: z
      .array(z.object({ id: z.string().min(1).max(32), text: z.string().min(1).max(400) }).strict())
      .min(1)
      .max(20),
    attribution: z.string().min(1).max(200),
    rights: z.enum(CONTENT_RIGHTS),
    source: z.string().min(1).max(240).optional(),
    /** Required on contrast text: what it has in common with the main text. */
    sharedIdea: z.string().min(1).max(240).optional(),
    /** Required on main, practice and contrast texts (4 moves for the text's kind). */
    walkthrough: z.array(WalkthroughMoveSchema).length(4).optional(),
  })
  .strict();

export const InterpretationModelSchema = z
  .object({
    type: z.literal("interpretation"),
    texts: z.array(InterpretationTextSchema).length(4),
    claims: z
      .array(
        z
          .object({
            claim: z.string().min(1).max(240),
            textId: z.string().min(1).max(48),
            sentenceIds: z.array(z.string().min(1).max(32)).min(1),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    keyTerms: z
      .array(
        z.object({ term: z.string().min(1).max(80), meaning: z.string().min(1).max(240) }).strict(),
      )
      .min(1)
      .max(12),
    openTask: z
      .object({
        prompt: z.string().min(1).max(400),
        modelAnswer: z.string().min(1).max(600),
        checklist: z.tuple([
          z.string().min(1).max(160),
          z.string().min(1).max(160),
          z.string().min(1).max(160),
        ]),
      })
      .strict(),
  })
  .strict();

export const SkillExemplarPairSchema = z
  .object({
    id: z.string().min(1).max(48),
    good: z.string().min(1).max(500),
    weak: z.string().min(1).max(500),
    flawTags: z.array(z.string().min(1).max(48)).min(1).max(6),
    rights: z.enum(CONTENT_RIGHTS),
    source: z.string().min(1).max(240).optional(),
    goodVisual: VisualWithAltSchema.optional(),
    weakVisual: VisualWithAltSchema.optional(),
  })
  .strict();

export const SkillDemoMoveSchema = z
  .object({
    principle: z.string().min(1).max(160),
    visual: VisualWithAltSchema.optional(),
    caption: z.string().min(1).max(240),
    blankAnswer: z.string().min(1).max(160).optional(),
    options: z.array(BlankOptionSchema).min(3).max(4).optional(),
  })
  .strict();

export const SkillModelSchema = z
  .object({
    type: z.literal("skill"),
    /** 3 pairs: pair 1 for SHOW, pair 2 for GUIDE, pair 3 for SOLO. */
    exemplars: z.tuple([SkillExemplarPairSchema, SkillExemplarPairSchema, SkillExemplarPairSchema]),
    demoMoves: z.array(SkillDemoMoveSchema).min(3).max(5),
    offAppTask: z
      .object({
        steps: z.array(z.string().min(1).max(240)).min(2).max(8),
        minutes: z.number().int().positive().max(180).optional(),
        days: z.number().int().positive().max(30).optional(),
        safetyNote: z.string().min(1).max(300).optional(),
      })
      .strict(),
    checklist: z.array(z.string().min(1).max(200)).min(3).max(6),
    ifThenTemplates: z.array(z.string().min(1).max(240)).min(3).max(8),
  })
  .strict();

export const ConceptModelV2Schema = z.discriminatedUnion("type", [
  ProcedureModelSchema,
  ConceptModelSchema,
  InterpretationModelSchema,
  SkillModelSchema,
]);
export type ConceptModelV2 = z.infer<typeof ConceptModelV2Schema>;

// ── Items v2 ───────────────────────────────────────────────────────────────────────────────────

const OptionV2Schema = z
  .object({
    id: z.string().min(1).max(40),
    label: z.string().min(1).max(240),
  })
  .strict();

const ItemV2CommonFields = {
  id: z.string().min(1).max(48),
  role: z.enum(ITEM_ROLES_V2),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  prompt: z.string().min(1).max(500),
  hints: z.tuple([
    z.string().min(1).max(240),
    z.string().min(1).max(240),
    z.string().min(1).max(240),
  ]),
  transfer: z.boolean().optional(),
  variantGroup: z.string().min(1).max(48).optional(),
  pairWith: z.string().min(1).max(48).optional(),
  visual: VisualWithAltSchema.optional(),
};

export const ItemV2Schema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("choice"),
      ...ItemV2CommonFields,
      options: z.array(OptionV2Schema).min(2).max(6),
      key: z.string().min(1).max(40),
      distractorMap: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("multi_select"),
      ...ItemV2CommonFields,
      options: z.array(OptionV2Schema).min(2).max(6),
      key: z.array(z.string().min(1).max(40)).min(1),
      distractorMap: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("order"),
      ...ItemV2CommonFields,
      options: z.array(OptionV2Schema).min(2).max(6),
      key: z.array(z.string().min(1).max(40)).min(2).max(6),
    })
    .strict(),
  z
    .object({
      kind: z.literal("match"),
      ...ItemV2CommonFields,
      leftItems: z.array(OptionV2Schema).min(2).max(5),
      rightOptions: z.array(OptionV2Schema).min(2).max(5),
      key: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("cloze"),
      ...ItemV2CommonFields,
      before: z.string().max(400),
      after: z.string().max(400),
      blanks: z
        .array(z.array(z.string().min(1).max(100)).min(1))
        .min(1)
        .max(3),
      buggyAnswers: z.array(BuggyAnswerSchema).min(1).max(8),
    })
    .strict(),
  z
    .object({
      kind: z.literal("quantity"),
      ...ItemV2CommonFields,
      value: z.string().min(1).max(80),
      acceptedUnits: z.array(z.string().min(1).max(32)).max(8),
      expression: z.string().min(1).max(160).optional(),
      buggyAnswers: z.array(BuggyAnswerSchema).min(1).max(8),
    })
    .strict(),
  // ── 6 Show–Guide–Solo v2 item kinds ──────────────────────────────────────────────────────────
  z
    .object({
      kind: z.literal("worked_step"),
      ...ItemV2CommonFields,
      mode: z.enum([
        "show",
        "fill_step",
        "fade_complete",
        "order_steps",
        "pick_reason",
        "error_spot",
      ]),
      steps: z
        .array(
          z
            .object({
              id: z.string().min(1).max(32),
              text: z.string().min(1).max(240),
              blank: z.boolean().optional(),
            })
            .strict(),
        )
        .min(2)
        .max(10),
      options: z.array(OptionV2Schema).min(2).max(6).optional(),
      key: z.union([z.string().min(1).max(120), z.array(z.string().min(1).max(40)).min(1)]),
      buggyAnswers: z.array(BuggyAnswerSchema).max(8).optional(),
      distractorMap: z.record(z.string(), z.string()).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("text_pick"),
      ...ItemV2CommonFields,
      mode: z.enum(["pick_claim", "pick_evidence", "order_events", "match_cause_effect"]),
      textId: z.string().min(1).max(48),
      options: z.array(OptionV2Schema).min(2).max(6).optional(),
      leftItems: z.array(OptionV2Schema).min(2).max(5).optional(),
      rightOptions: z.array(OptionV2Schema).min(2).max(5).optional(),
      key: z.union([
        z.string().min(1).max(40),
        z.array(z.string().min(1).max(40)).min(1),
        z.record(z.string(), z.string()),
      ]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("exemplar_compare"),
      ...ItemV2CommonFields,
      mode: z.enum(["pick_better", "pick_fix", "spot_mistake"]),
      exemplarId: z.string().min(1).max(48),
      options: z.array(OptionV2Schema).min(2).max(6),
      key: z.string().min(1).max(40),
      distractorMap: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal("answer_reason"),
      ...ItemV2CommonFields,
      answerOptions: z.array(OptionV2Schema).min(2).max(6),
      reasonOptions: z.array(OptionV2Schema).min(2).max(6),
      answerKey: z.string().min(1).max(40),
      reasonKey: z.string().min(1).max(40),
      distractorMap: z.record(z.string(), z.string()).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("checklist_plan"),
      ...ItemV2CommonFields,
      mode: z.enum(["self_check", "if_then_plan"]),
      checklist: z.array(z.string().min(1).max(200)).min(3).max(6),
      ifThenTemplates: z.array(z.string().min(1).max(240)).min(1).max(8).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("off_app_task"),
      ...ItemV2CommonFields,
      steps: z.array(z.string().min(1).max(240)).min(2).max(8),
      minutes: z.number().int().positive().max(180).optional(),
      days: z.number().int().positive().max(30).optional(),
      safetyNote: z.string().min(1).max(300).optional(),
    })
    .strict(),
]);
export type ItemV2 = z.infer<typeof ItemV2Schema>;

export const TopicFileConceptV2Schema = z
  .object({
    key: z.string().min(1).max(32).regex(CONCEPT_KEY_RE),
    title: z.string().min(1).max(120),
    studentTitle: z.string().min(1).max(120),
    objective: z.string().min(1).max(200),
    knowledgeType: z.enum(KNOWLEDGE_TYPES),
    involvesBodyOrTools: z.boolean().optional(),
    verifiability: z.enum(["keyed", "open"]),
    prerequisites: z.array(z.string().min(1).max(130)).max(6),
    minutes: z.union([z.literal(5), z.literal(10), z.literal(15)]),
    keyIdea: z.string().min(1).max(300),
    hook: HookV2Schema,
    explanations: z.array(ExplanationV2Schema).length(3),
    misconceptions: z.array(MisconceptionV2Schema).min(2).max(6),
    model: ConceptModelV2Schema,
    items: z.array(ItemV2Schema).min(V2_MIN_ITEMS).max(V2_MAX_ITEMS),
  })
  .strict();
export type TopicFileConceptV2 = z.infer<typeof TopicFileConceptV2Schema>;

export const TopicFileV2Schema = z
  .object({
    standard: z.literal(TOPIC_FILE_STANDARD_V2),
    slug: z.string().min(1).max(120).regex(TOPIC_SLUG_RE),
    level: z.string().min(1).max(20),
    subject: z.string().min(1).max(64),
    title: z.string().min(1).max(140),
    syllabusRef: z.string().max(200),
    source: z.enum(["plan", "curated", "fixture"]),
    icon: z.string().min(1).max(64).optional(),
    provenance: TopicFileProvenanceSchema,
    concepts: z.array(TopicFileConceptV2Schema).min(1).max(10),
    checks: TopicFileChecksSchema.optional(),
    review: z
      .object({
        reviewedBy: z.string().min(1).max(120),
        reviewedAt: z.string().min(1).max(64),
        note: z.string().max(500).optional(),
      })
      .strict()
      .optional(),
    contentHash: z.string().max(80).optional(),
  })
  .strict();
export type TopicFileV2 = z.infer<typeof TopicFileV2Schema>;

// ── v2 validation rules ────────────────────────────────────────────────────────────────────────

const PLACEHOLDER_RE = /<<[^>]+>>/;

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );
}

function jaccardSimilarity(a: string, b: string): number {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter += 1;
  return inter / (sa.size + sb.size - inter);
}

function checkBlankableStep(
  where: string,
  blankAnswer: string | undefined,
  options: readonly z.infer<typeof BlankOptionSchema>[] | undefined,
  problems: string[],
): void {
  const hasAnswer = typeof blankAnswer === "string" && blankAnswer.trim().length > 0;
  const hasOptions = Array.isArray(options) && options.length >= 3 && options.length <= 4;
  if (!hasAnswer && !hasOptions) {
    problems.push(`${where}: blankable step/move needs blankAnswer or 3–4 options.`);
    return;
  }
  if (hasOptions) {
    const rightCount = options.filter((o) => o.correct === true).length;
    if (rightCount !== 1) {
      problems.push(`${where}: options must mark exactly 1 right option (found ${rightCount}).`);
    }
  }
}

function normalizeAnswer(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Validates a Content Standard v2 topic file (schema + all semantic/pedagogical rules).
 * Returns an empty array when valid, or human-readable problem strings.
 */
export function validateTopicFileV2(raw: unknown): string[] {
  const problems: string[] = [];

  // Placeholder check across the whole serialized payload before/alongside schema check.
  const serialized = JSON.stringify(raw);
  if (serialized && PLACEHOLDER_RE.test(serialized)) {
    problems.push("File still contains an unfilled <<...>> template placeholder.");
  }

  const parsed = TopicFileV2Schema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      problems.push(`Schema ${issue.path.join(".") || "root"}: ${issue.message}`);
    }
    return problems;
  }

  const file = parsed.data;
  const depth = new Map<string, number>();

  for (let ci = 0; ci < file.concepts.length; ci += 1) {
    const c = file.concepts[ci]!;
    const where = `Concept "${c.key}"`;

    // Prerequisite graph & depth
    if (depth.has(c.key)) problems.push(`${where}: duplicate concept key.`);
    let d = 1;
    for (const p of c.prerequisites) {
      if (p.startsWith(TOPIC_PREREQUISITE_PREFIX)) continue;
      if (CURATED_CONCEPT_ID_RE.test(p)) continue;
      const before = depth.get(p);
      if (before === undefined) {
        problems.push(`${where}: prerequisite "${p}" must appear earlier in the file.`);
      } else {
        d = Math.max(d, before + 1);
      }
    }
    if (d > TOPIC_MAX_DEPTH) {
      problems.push(`${where}: prerequisite depth ${d} exceeds ${TOPIC_MAX_DEPTH}.`);
    }
    depth.set(c.key, d);

    // Hook word limit
    if (wordCount(c.hook.line) > 20) {
      problems.push(`${where}: hook.line has ${wordCount(c.hook.line)} words (max 20).`);
    }

    // All three explanation routes required
    const routes = new Set(c.explanations.map((e) => e.route));
    for (const r of EXPLANATION_ROUTES) {
      if (!routes.has(r)) problems.push(`${where}: missing explanation route "${r}".`);
    }

    // Misconception word limits & lookup map
    const miscIds = new Set<string>();
    for (const m of c.misconceptions) {
      if (miscIds.has(m.id)) problems.push(`${where}: duplicate misconception id "${m.id}".`);
      miscIds.add(m.id);
      const refWords =
        wordCount(m.refutation.expect) +
        wordCount(m.refutation.actually) +
        wordCount(m.refutation.because);
      if (refWords > 50) {
        problems.push(
          `${where} misconception "${m.id}": refutation has ${refWords} words (max 50).`,
        );
      }
      if (wordCount(m.contrast.wrong) > 30) {
        problems.push(
          `${where} misconception "${m.id}": contrast.wrong has ${wordCount(m.contrast.wrong)} words (max 30).`,
        );
      }
      if (wordCount(m.contrast.right) > 30) {
        problems.push(
          `${where} misconception "${m.id}": contrast.right has ${wordCount(m.contrast.right)} words (max 30).`,
        );
      }
    }

    // Skill involvesBodyOrTools + safetyNote
    if (c.knowledgeType === "skill") {
      if (typeof c.involvesBodyOrTools !== "boolean") {
        problems.push(`${where}: involvesBodyOrTools is required on skill concepts.`);
      }
    }

    // Model block matches knowledgeType
    if (c.model.type !== c.knowledgeType) {
      problems.push(
        `${where}: model.type "${c.model.type}" does not match knowledgeType "${c.knowledgeType}".`,
      );
    }

    // Collect model source texts for similarity check against items
    const modelTexts: string[] = [];
    const textSentenceMap = new Map<string, Set<string>>();
    const exemplarIds = new Set<string>();

    if (c.model.type === "procedure") {
      const [, modelB, modelC] = c.model.workedExamples;
      for (const we of c.model.workedExamples) modelTexts.push(we.problem);
      const bLast = modelB.steps[modelB.steps.length - 1]!;
      checkBlankableStep(
        `${where} model B last step`,
        bLast.blankAnswer,
        bLast.blankOptions,
        problems,
      );
      const cSecondLast = modelC.steps[modelC.steps.length - 2]!;
      const cLast = modelC.steps[modelC.steps.length - 1]!;
      checkBlankableStep(
        `${where} model C second-last step`,
        cSecondLast.blankAnswer,
        cSecondLast.blankOptions,
        problems,
      );
      checkBlankableStep(
        `${where} model C last step`,
        cLast.blankAnswer,
        cLast.blankOptions,
        problems,
      );
    } else if (c.model.type === "concept") {
      if (c.model.phenomenon && wordCount(c.model.phenomenon.caption) > 20) {
        problems.push(
          `${where}: phenomenon.caption has ${wordCount(c.model.phenomenon.caption)} words (max 20).`,
        );
      }
      const [caseB, caseC] = c.model.practiceCases;
      for (const pc of c.model.practiceCases) modelTexts.push(pc.situation);
      const bLast = caseB.steps[caseB.steps.length - 1]!;
      checkBlankableStep(
        `${where} practiceCase B last step`,
        bLast.blankAnswer,
        bLast.options,
        problems,
      );
      const cSecondLast = caseC.steps[caseC.steps.length - 2]!;
      const cLast = caseC.steps[caseC.steps.length - 1]!;
      checkBlankableStep(
        `${where} practiceCase C second-last step`,
        cSecondLast.blankAnswer,
        cSecondLast.options,
        problems,
      );
      checkBlankableStep(
        `${where} practiceCase C last step`,
        cLast.blankAnswer,
        cLast.options,
        problems,
      );
    } else if (c.model.type === "interpretation") {
      const rolesSeen = new Set<string>();
      const maxWordsByRole: Record<string, number> = {
        main: 200,
        practice: 150,
        contrast: 120,
        solo: 150,
      };
      for (const t of c.model.texts) {
        rolesSeen.add(t.role);
        modelTexts.push(t.body);
        const sIds = new Set(t.sentences.map((s) => s.id));
        textSentenceMap.set(t.id, sIds);
        const wc = wordCount(t.body);
        const limit = maxWordsByRole[t.role] ?? 200;
        if (wc > limit) {
          problems.push(`${where} text "${t.id}" (${t.role}): ${wc} words exceeds max ${limit}.`);
        }
        if (t.rights !== "original" && !t.source) {
          problems.push(
            `${where} text "${t.id}": source is required when rights is "${t.rights}".`,
          );
        }
        if (t.role === "contrast" && !t.sharedIdea) {
          problems.push(`${where} text "${t.id}": contrast text must include sharedIdea.`);
        }
        if (t.role === "main" || t.role === "practice" || t.role === "contrast") {
          if (!t.walkthrough || t.walkthrough.length !== 4) {
            problems.push(`${where} text "${t.id}": walkthrough with 4 moves is required.`);
          } else {
            const expectedMoves = INTERPRETATION_MOVE_SETS[t.kind];
            for (let mi = 0; mi < 4; mi += 1) {
              if (t.walkthrough[mi]!.move.toLowerCase() !== expectedMoves[mi]!.toLowerCase()) {
                problems.push(
                  `${where} text "${t.id}" walkthrough move ${mi + 1}: expected "${expectedMoves[mi]}", got "${t.walkthrough[mi]!.move}".`,
                );
              }
            }
            if (t.role === "practice") {
              const last = t.walkthrough[3]!;
              checkBlankableStep(
                `${where} practice text move 4`,
                last.blankAnswer,
                last.options,
                problems,
              );
            }
            if (t.role === "contrast") {
              checkBlankableStep(
                `${where} contrast text move 3`,
                t.walkthrough[2]!.blankAnswer,
                t.walkthrough[2]!.options,
                problems,
              );
              checkBlankableStep(
                `${where} contrast text move 4`,
                t.walkthrough[3]!.blankAnswer,
                t.walkthrough[3]!.options,
                problems,
              );
            }
          }
        }
      }
      for (const reqRole of INTERPRETATION_TEXT_ROLES) {
        if (!rolesSeen.has(reqRole)) {
          problems.push(`${where}: missing interpretation text with role "${reqRole}".`);
        }
      }
      for (const cl of c.model.claims) {
        const sIds = textSentenceMap.get(cl.textId);
        if (!sIds) {
          problems.push(`${where}: claim references unknown textId "${cl.textId}".`);
          continue;
        }
        for (const sid of cl.sentenceIds) {
          if (!sIds.has(sid)) {
            problems.push(
              `${where}: claim references unknown sentenceId "${sid}" in text "${cl.textId}".`,
            );
          }
        }
      }
    } else if (c.model.type === "skill") {
      for (const ex of c.model.exemplars) {
        exemplarIds.add(ex.id);
        if (ex.rights !== "original" && !ex.source) {
          problems.push(
            `${where} exemplar "${ex.id}": source is required when rights is "${ex.rights}".`,
          );
        }
        for (const tag of ex.flawTags) {
          if (!miscIds.has(tag)) {
            problems.push(
              `${where} exemplar "${ex.id}": flawTag "${tag}" does not match any misconception.`,
            );
          }
        }
      }
      const moves = c.model.demoMoves;
      checkBlankableStep(
        `${where} skill demoMoves second-last`,
        moves[moves.length - 2]!.blankAnswer,
        moves[moves.length - 2]!.options,
        problems,
      );
      checkBlankableStep(
        `${where} skill demoMoves last`,
        moves[moves.length - 1]!.blankAnswer,
        moves[moves.length - 1]!.options,
        problems,
      );
      if (c.involvesBodyOrTools === true && !c.model.offAppTask.safetyNote?.trim()) {
        problems.push(
          `${where}: offAppTask.safetyNote is required when involvesBodyOrTools is true.`,
        );
      }
      if (!c.model.offAppTask.minutes && !c.model.offAppTask.days) {
        problems.push(`${where}: offAppTask must specify minutes or days.`);
      }
    }

    // Items checks: unique IDs, role minimums, transfer, twins, difficulty tiers, buggyAnswers,
    // distractorMap, sentence ids, similarity vs model texts, hint leak guard.
    const seenItemIds = new Set<string>();
    const roleCounts: Record<ItemRoleV2, number> = {
      probe: 0,
      why: 0,
      guided: 0,
      solo: 0,
      review: 0,
      errorSpot: 0,
      challenge: 0,
    };
    const diffCounts: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
    const groupCounts = new Map<string, number>();
    let soloTransferCount = 0;

    for (const item of c.items) {
      if (seenItemIds.has(item.id)) {
        problems.push(`${where}: duplicate item id "${item.id}".`);
      }
      seenItemIds.add(item.id);
      roleCounts[item.role] += 1;
      diffCounts[item.difficulty] += 1;
      if (item.role === "solo" && item.transfer === true) soloTransferCount += 1;
      if (item.variantGroup) {
        groupCounts.set(item.variantGroup, (groupCounts.get(item.variantGroup) ?? 0) + 1);
      }

      // Similarity vs model texts
      for (const mt of modelTexts) {
        if (jaccardSimilarity(item.prompt, mt) >= 0.85) {
          problems.push(`${where} item "${item.id}": prompt duplicates a worked model/text.`);
        }
      }

      // Distractor map misconception references
      if ("distractorMap" in item && item.distractorMap) {
        for (const [optId, target] of Object.entries(item.distractorMap)) {
          if (target !== "careless" && !miscIds.has(target)) {
            problems.push(
              `${where} item "${item.id}": distractorMap["${optId}"] references unknown misconception "${target}".`,
            );
          }
        }
      }

      // Buggy answers: misconception exists and value never equals the key
      if ("buggyAnswers" in item && item.buggyAnswers) {
        const keyValues = new Set<string>();
        if (item.kind === "quantity") keyValues.add(normalizeAnswer(item.value));
        else if (item.kind === "cloze") {
          for (const b of item.blanks) for (const ans of b) keyValues.add(normalizeAnswer(ans));
        } else if (item.kind === "worked_step" && typeof item.key === "string") {
          keyValues.add(normalizeAnswer(item.key));
        }
        for (const ba of item.buggyAnswers) {
          if (!miscIds.has(ba.misconceptionId)) {
            problems.push(
              `${where} item "${item.id}": buggyAnswer misconceptionId "${ba.misconceptionId}" does not exist.`,
            );
          }
          if (keyValues.has(normalizeAnswer(ba.value))) {
            problems.push(
              `${where} item "${item.id}": buggyAnswer "${ba.value}" equals the correct key.`,
            );
          }
        }
      }

      // Sentence ID check on text_pick items
      if (item.kind === "text_pick") {
        const sIds = textSentenceMap.get(item.textId);
        if (!sIds) {
          problems.push(`${where} item "${item.id}": references unknown textId "${item.textId}".`);
        } else if (item.mode === "pick_evidence") {
          const picked = Array.isArray(item.key)
            ? item.key
            : typeof item.key === "string"
              ? [item.key]
              : [];
          for (const sid of picked) {
            if (!sIds.has(sid)) {
              problems.push(
                `${where} item "${item.id}": sentence id "${sid}" does not exist in text "${item.textId}".`,
              );
            }
          }
        }
      }

      // Exemplar ID check on exemplar_compare items
      if (
        item.kind === "exemplar_compare" &&
        exemplarIds.size > 0 &&
        !exemplarIds.has(item.exemplarId)
      ) {
        problems.push(
          `${where} item "${item.id}": references unknown exemplarId "${item.exemplarId}".`,
        );
      }

      // Hint leak guard: no hint may contain the exact answer string
      const answerLiterals: string[] = [];
      if (item.kind === "quantity") answerLiterals.push(item.value);
      else if (item.kind === "cloze") {
        for (const b of item.blanks) answerLiterals.push(...b);
      }
      for (let hi = 0; hi < item.hints.length; hi += 1) {
        const hLower = item.hints[hi]!.toLowerCase();
        for (const lit of answerLiterals) {
          const clean = lit.trim().toLowerCase();
          if (
            clean.length >= 2 &&
            new RegExp(`\\b${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(hLower)
          ) {
            problems.push(`${where} item "${item.id}" hint ${hi + 1}: leaks the answer "${lit}".`);
          }
        }
      }
    }

    // Role minimums
    for (const role of ITEM_ROLES_V2) {
      if (roleCounts[role] < V2_ROLE_MINIMUMS[role]) {
        problems.push(
          `${where}: role "${role}" has ${roleCounts[role]} items (minimum ${V2_ROLE_MINIMUMS[role]}).`,
        );
      }
    }
    if (soloTransferCount < 1) {
      problems.push(`${where}: at least 1 solo item must have transfer: true.`);
    }

    // Difficulty tier minimums (>= 3 per difficulty 1, 2, 3)
    for (const tier of [1, 2, 3] as const) {
      if (diffCounts[tier] < 3) {
        problems.push(`${where}: difficulty ${tier} has ${diffCounts[tier]} items (minimum 3).`);
      }
    }

    // Twin check: every guided item and at least 2 solo items must have a twin in the same variantGroup
    for (const item of c.items) {
      if (item.role === "guided") {
        const count = item.variantGroup ? (groupCounts.get(item.variantGroup) ?? 0) : 0;
        if (count < 2) {
          problems.push(
            `${where} guided item "${item.id}": must share a variantGroup with at least one twin.`,
          );
        }
      }
    }
    const soloWithTwin = c.items.filter(
      (i) => i.role === "solo" && i.variantGroup && (groupCounts.get(i.variantGroup) ?? 0) >= 2,
    ).length;
    if (soloWithTwin < 2) {
      problems.push(
        `${where}: at least 2 solo items must have twins in a variantGroup (found ${soloWithTwin}).`,
      );
    }
  }

  return problems;
}
