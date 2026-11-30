import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AI_NOTICE_V2_VERSION, ConsentScopeSchema, formatAiNoticeV2ConsentRef } from "./auth";
import { TeachingActionSchema } from "./domain";
import {
  ALL_SITUATIONS,
  ArcActionSchema,
  type ComponentSpec,
  ConceptSourceSchema,
  ContentTierSchema,
  EvidenceGradeSchema,
  LearnerSnapshotSchema,
  LessonPlanSchema,
  MOVE_FAMILIES,
  MoveFamilySchema,
  MoveSituationSchema,
  PracticeStatusSchema,
  SITUATION_CLASSES,
  SafetyClassSchema,
  SituationSchema,
  StoredPlanSchema,
  SubjectIdSchema,
  VerifiabilitySchema,
} from "./intel";
import { exportPlanJsonSchema } from "./plan-schema-exporter";
import { StepSchema } from "./step";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function readJsonFixture(relPath: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8"));
}

describe("intel contracts (§A4–§A9, §A19, §A20)", () => {
  it("validates curriculum, evidence grade, teaching action, and move-family enums", () => {
    for (const s of ["MATH", "SCI", "ENG", "SST", "EXPLORE"]) {
      expect(SubjectIdSchema.parse(s)).toBe(s);
    }
    expect(ConceptSourceSchema.parse("generated")).toBe("generated");
    expect(VerifiabilitySchema.parse("keyed")).toBe("keyed");
    expect(SafetyClassSchema.parse("curated_only")).toBe("curated_only");
    for (const tier of ["T1", "T2", "T3", "T4"]) expect(ContentTierSchema.parse(tier)).toBe(tier);
    for (const grade of ["E1", "E2", "E3"]) expect(EvidenceGradeSchema.parse(grade)).toBe(grade);
    for (const p of ["unexplored", "explored", "practising", "confident"]) {
      expect(PracticeStatusSchema.parse(p)).toBe(p);
    }

    expect(TeachingActionSchema.options).toHaveLength(18);
    expect(ArcActionSchema.options).toHaveLength(13);
    expect(MoveSituationSchema.options).toHaveLength(7);
    expect(ALL_SITUATIONS).toHaveLength(16);
    for (const sit of ALL_SITUATIONS) {
      expect(SituationSchema.parse(sit)).toBe(sit);
      expect(SITUATION_CLASSES[sit]).toBeDefined();
    }
    expect(MOVE_FAMILIES).toHaveLength(13);
    for (const family of MOVE_FAMILIES) expect(MoveFamilySchema.parse(family)).toBe(family);
  });

  it("includes ai_personalization consent scope and ai-notice-v2 consent helpers (§A20.4)", () => {
    expect(ConsentScopeSchema.parse("ai_personalization")).toBe("ai_personalization");
    expect(AI_NOTICE_V2_VERSION).toBe("ai-notice-v2");
    expect(formatAiNoticeV2ConsentRef("open")).toBe("ai-notice-v2+policy:open");
  });

  it("round-trips the §A7 learner snapshot fixture and §A9 lesson plan fixture", () => {
    const rawSnapshot = readJsonFixture("fixtures/intel/snapshot.json");
    const parsedSnapshot = LearnerSnapshotSchema.parse(rawSnapshot);
    expect(parsedSnapshot).toEqual(rawSnapshot);

    const rawPlan = readJsonFixture("fixtures/intel/plan.json");
    const parsedPlan = LessonPlanSchema.parse(rawPlan);
    expect(parsedPlan).toEqual(rawPlan);
  });

  it("accepts Class 6-12, college, and other gradeBand values on snapshots (§A20.3)", () => {
    const base = readJsonFixture("fixtures/intel/snapshot.json") as Record<string, unknown>;
    for (const gradeBand of [6, 9, 12, "college", "other"]) {
      expect(LearnerSnapshotSchema.safeParse({ ...base, gradeBand }).success).toBe(true);
    }
    expect(LearnerSnapshotSchema.safeParse({ ...base, gradeBand: 5 }).success).toBe(false);
    expect(LearnerSnapshotSchema.safeParse({ ...base, gradeBand: 13 }).success).toBe(false);
  });

  it("rejects every forbidden PII / unknown field and unsafe ID on LearnerSnapshot (§B3)", () => {
    const base = readJsonFixture("fixtures/intel/snapshot.json") as Record<string, unknown>;

    const forbiddenUnknownKeys = [
      "name",
      "displayName",
      "username",
      "cohort",
      "school",
      "email",
      "phone",
      "freeText",
      "teacherNotes",
      "flags",
      "consent",
    ];
    for (const key of forbiddenUnknownKeys) {
      expect(LearnerSnapshotSchema.safeParse({ ...base, [key]: "secret" }).success).toBe(false);
    }

    // Nested unknown keys must also fail because every sub-object is strict
    const focus = base.focus as Record<string, unknown>;
    expect(
      LearnerSnapshotSchema.safeParse({
        ...base,
        focus: { ...focus, rawAnswer: "3/4" },
      }).success,
    ).toBe(false);

    // Reject ISO timestamps and emails inside allowed string fields
    expect(
      LearnerSnapshotSchema.safeParse({
        ...base,
        focus: { ...focus, studentTitle: "2026-11-30T06:00:00Z" },
      }).success,
    ).toBe(false);
    expect(
      LearnerSnapshotSchema.safeParse({
        ...base,
        focus: { ...focus, studentTitle: "riya@example.com" },
      }).success,
    ).toBe(false);
    expect(
      LearnerSnapshotSchema.safeParse({
        ...base,
        focus: { ...focus, studentTitle: "+91 98765 43210" },
      }).success,
    ).toBe(false);

    // Reject any internal entity ID prefixes anywhere inside the snapshot
    for (const prefix of ["usr_", "stu_", "coh_", "ses_", "att_", "evt_", "dec_"]) {
      expect(
        LearnerSnapshotSchema.safeParse({
          ...base,
          ref: `${prefix}01J00000000000000000000001`,
        }).success,
      ).toBe(false);
      expect(
        LearnerSnapshotSchema.safeParse({
          ...base,
          focus: { ...focus, studentTitle: `Check ${prefix}01J00000000000000000000001` },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects invalid plans: unknown component, unknown ref, 11 beats, 6 screen components, 4 moves, fixed-situation moves", () => {
    const base = readJsonFixture("fixtures/intel/plan.json") as {
      arc: unknown[];
      moves: Record<string, unknown[]>;
    };

    // Unknown component
    const unknownComp = structuredClone(base);
    (unknownComp.arc[0] as { screen: { components: unknown[] } }).screen.components = [
      { c: "unknown.widget" },
    ];
    expect(LessonPlanSchema.safeParse(unknownComp).success).toBe(false);

    // Non-plannable / injected component inside plan
    const injectedComp = structuredClone(base);
    (injectedComp.arc[0] as { screen: { components: unknown[] } }).screen.components = [
      { c: "feedback.panel" },
    ];
    expect(LessonPlanSchema.safeParse(injectedComp).success).toBe(false);

    // Unknown ref
    const unknownRef = structuredClone(base);
    (unknownRef.arc[2] as { screen: { components: unknown[] } }).screen.components = [
      { c: "item.card", ref: "$secretAnswer" },
    ];
    expect(LessonPlanSchema.safeParse(unknownRef).success).toBe(false);

    // 11 beats (max 10)
    const elevenBeats = structuredClone(base);
    while (elevenBeats.arc.length < 11) {
      elevenBeats.arc.push(elevenBeats.arc[2]);
    }
    expect(LessonPlanSchema.safeParse(elevenBeats).success).toBe(false);

    // 6 components on one screen (max 5)
    const sixComponents = structuredClone(base);
    (sixComponents.arc[0] as { screen: { components: unknown[] } }).screen.components = [
      { c: "goal.banner" },
      { c: "goal.banner" },
      { c: "goal.banner" },
      { c: "goal.banner" },
      { c: "goal.banner" },
      { c: "goal.banner" },
    ];
    expect(LessonPlanSchema.safeParse(sixComponents).success).toBe(false);

    // 4 moves for one situation (max 3)
    const sampleMove = base.moves.first_miss?.[0];
    expect(sampleMove).toBeDefined();
    const fourMoves = structuredClone(base);
    fourMoves.moves.first_miss = [sampleMove, sampleMove, sampleMove, sampleMove];
    expect(LessonPlanSchema.safeParse(fourMoves).success).toBe(false);

    // Moves keyed by a fixed situation (or fixed_action situation)
    for (const badSit of [
      "escalate",
      "unparseable",
      "not_simplified",
      "help_hint",
      "session_start",
    ]) {
      const badMoves = structuredClone(base);
      badMoves.moves[badSit] = [sampleMove];
      expect(LessonPlanSchema.safeParse(badMoves).success).toBe(false);
    }
  });

  it("validates StoredPlan with worldId and contentVersion basis (§A20.1)", () => {
    const rawPlan = readJsonFixture("fixtures/intel/plan.json") as Record<string, unknown>;
    const stored = StoredPlanSchema.parse({
      ...rawPlan,
      planId: "pln_01J00000000000000000000001",
      policyVersion: "intel-1.0a",
      provider: "mock",
      model: "mock",
      promptVersion: "plan-1.0",
      basis: {
        studentId: "stu_01J00000000000000000000001",
        worldId: "wld_01J00000000000000000000001",
        conceptId: "MATH-FRAC-ADDUNLIKE",
        mode: "learn",
        contentVersion: 1,
        policyVersion: "intel-1.0a",
        promptVersion: "plan-1.0",
        focusStatus: "needs_support",
        activeMisconceptions: ["MC-ADD-ACROSS"],
        prerequisiteStatuses: [{ conceptId: "MATH-FRAC-EQUIV", status: "demonstrated" }],
        dueReviewConceptIds: ["MATH-FRAC-EQUIV"],
        interests: ["cricket"],
        readingLevel: "standard",
        accessibility: { reducedMotion: false, screenReader: false },
      },
    });
    expect(stored.basis.worldId).toBe("wld_01J00000000000000000000001");
    expect(stored.basis.contentVersion).toBe(1);
  });

  it("validates Step kind 'screen' and enforces I9 no secret keys on resolved content", () => {
    const validStep = StepSchema.parse({
      kind: "screen",
      stepSeq: 1,
      context: "explore",
      source: "rules",
      awaits: "answer",
      screen: {
        mood: "calm",
        components: [
          {
            c: "item.card",
            v: 1,
            props: {},
            content: {
              id: "itm_01J00000000000000000000001",
              conceptId: "GEN-VOLCANOES-1",
              prompt: [{ t: "text", v: "Which rock comes from cooled lava?" }],
              input: {
                kind: "choice",
                choices: [
                  { id: "a", label: [{ t: "text", v: "Basalt" }] },
                  { id: "b", label: [{ t: "text", v: "Limestone" }] },
                ],
              },
            },
          },
        ],
      },
    });
    expect(validStep.kind).toBe("screen");

    // Leaked answer/key/seed inside resolved component content must be rejected
    expect(
      StepSchema.safeParse({
        kind: "screen",
        stepSeq: 1,
        context: "explore",
        source: "rules",
        awaits: "answer",
        screen: {
          mood: "calm",
          components: [
            {
              c: "item.card",
              v: 1,
              props: {},
              content: {
                id: "itm_01J00000000000000000000001",
                conceptId: "GEN-VOLCANOES-1",
                prompt: [{ t: "text", v: "Which rock?" }],
                input: { kind: "choice" },
                key: "a",
              },
            },
          ],
        },
      }).success,
    ).toBe(false);
  });

  it("exports mode-filtered JSON Schema and keeps packages/contracts/generated/plan.learn.schema.json < 60 KB", () => {
    const learnSchemaPath = path.join(
      REPO_ROOT,
      "packages/contracts/generated/plan.learn.schema.json",
    );
    const bytes = fs.statSync(learnSchemaPath).size;
    expect(bytes).toBeGreaterThan(500);
    expect(bytes).toBeLessThan(60 * 1024);

    // Verify mode filtering excludes components disallowed in that mode
    const exploreOnlySpec: ComponentSpec<{
      kind: "hook" | "transition" | "encouragement";
      text: string;
    }> = {
      id: "text.frame",
      version: 1,
      role: "frame",
      plannable: true,
      props: z
        .object({ kind: z.enum(["hook", "transition", "encouragement"]), text: z.string() })
        .strict(),
      knobs: { kind: ["hook", "transition", "encouragement"] },
      textProps: { text: { maxWords: 30 } },
      refs: [],
      estSeconds: 5,
      modes: ["explore"],
      subjects: "*",
      a11y: { needs: [] },
      status: "stable",
    };
    const itemSpec: ComponentSpec<Record<string, never>> = {
      id: "item.card",
      version: 1,
      role: "item",
      plannable: true,
      props: z.object({}).strict(),
      knobs: {},
      refs: ["$item"],
      estSeconds: 45,
      modes: ["learn", "review", "explore"],
      subjects: "*",
      a11y: { needs: [] },
      status: "stable",
    };

    const learnJson = JSON.stringify(
      exportPlanJsonSchema("learn", [
        {
          id: "text.frame",
          plannable: true,
          modes: exploreOnlySpec.modes,
          props: exploreOnlySpec.props,
          refs: exploreOnlySpec.refs,
        },
        {
          id: "item.card",
          plannable: true,
          modes: itemSpec.modes,
          props: itemSpec.props,
          refs: itemSpec.refs,
        },
      ]),
    );
    const exploreJson = JSON.stringify(
      exportPlanJsonSchema("explore", [
        {
          id: "text.frame",
          plannable: true,
          modes: exploreOnlySpec.modes,
          props: exploreOnlySpec.props,
          refs: exploreOnlySpec.refs,
        },
        {
          id: "item.card",
          plannable: true,
          modes: itemSpec.modes,
          props: itemSpec.props,
          refs: itemSpec.refs,
        },
      ]),
    );

    expect(learnJson).not.toContain('"text.frame"');
    expect(exploreJson).toContain('"text.frame"');
  });
});
