import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TopicFileV2Schema,
  type ItemV2,
  type KnowledgeType,
  type TopicFileConceptV2,
  type TopicFileV2,
} from "@gaps/contracts";
import type { AuthorPipelineRunner } from "../pipelines/author";
import type { GenerateRequest, GenerateResult, ModerationResult } from "../types";

export const V2_AUTHOR_FAULT_FIXTURE_NAMES = [
  "v2_model_step_wrong",
  "v2_buggy_equals_key",
  "v2_too_few_items_after_drops",
  "v2_type_mismatch",
] as const;
export type V2AuthorFaultFixtureName = (typeof V2_AUTHOR_FAULT_FIXTURE_NAMES)[number];

const FIXTURE_FILE_BY_TYPE: Readonly<Record<KnowledgeType, string>> = {
  procedure: "procedure-quadratics.json",
  concept: "concept-electric-current.json",
  interpretation: "interpretation-household-budget.json",
  skill: "skill-graphic-design-contrast.json",
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function loadBaseFixtureForType(knowledgeType: KnowledgeType): TopicFileV2 {
  const filePath = path.join(REPO_ROOT, "fixtures/content-v2", FIXTURE_FILE_BY_TYPE[knowledgeType]);
  return TopicFileV2Schema.parse(JSON.parse(readFileSync(filePath, "utf8")) as unknown);
}

function cloneConceptForKey(
  base: TopicFileConceptV2,
  key: string,
  idx: number,
): TopicFileConceptV2 {
  const cloned = JSON.parse(JSON.stringify(base)) as TopicFileConceptV2;
  return {
    ...cloned,
    key,
    title: idx === 0 ? base.title : `${base.title} Part ${idx + 1}`,
    studentTitle: idx === 0 ? base.studentTitle : `${base.studentTitle} ${idx + 1}`,
    prerequisites: idx === 0 ? [] : [`c${idx}`],
  };
}

function solveV2ItemDeterministically(item: ItemV2): unknown {
  switch (item.kind) {
    case "choice":
    case "exemplar_compare":
      return item.key;
    case "multi_select":
    case "order":
      return [...item.key];
    case "match":
      return { ...item.key };
    case "cloze":
      return item.blanks.map((b) => b[0] ?? "");
    case "quantity":
      return { value: item.value, unit: item.acceptedUnits[0] ?? "" };
    case "worked_step":
      return Array.isArray(item.key) ? [...item.key] : item.key;
    case "text_pick":
      return Array.isArray(item.key)
        ? [...item.key]
        : typeof item.key === "string"
          ? [item.key]
          : { ...item.key };
    case "answer_reason":
      return { answerId: item.answerKey, reasonId: item.reasonKey };
    case "checklist_plan":
    case "off_app_task":
      return "";
  }
}

/**
 * Deterministic mock runner for Content Standard v2 author pipeline (C4 + split C5 + C6 + C7).
 * Supports one passing 3-concept chapter per knowledgeType (`procedure`, `concept`,
 * `interpretation`, `skill`) plus the 4 Part 4 failure fixtures.
 */
export function createMockV2AuthorRunner(options: {
  readonly knowledgeType: KnowledgeType;
  readonly fault?: V2AuthorFaultFixtureName;
}): AuthorPipelineRunner & { readonly recordedCalls: GenerateRequest<unknown>[] } {
  const baseFile = loadBaseFixtureForType(options.knowledgeType);
  const baseConcept = baseFile.concepts[0]!;
  const concepts = [
    cloneConceptForKey(baseConcept, "c1", 0),
    cloneConceptForKey(baseConcept, "c2", 1),
    cloneConceptForKey(baseConcept, "c3", 2),
  ];
  const itemById = new Map<string, ItemV2>();
  for (const item of baseConcept.items) {
    itemById.set(item.id, item);
  }

  const recordedCalls: GenerateRequest<unknown>[] = [];

  return {
    recordedCalls,
    async moderate(_text: string): Promise<ModerationResult> {
      return { ok: true, flagged: false, categories: [] };
    },
    async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
      recordedCalls.push(req as GenerateRequest<unknown>);

      if (req.purpose === "topic_map") {
        const payload = {
          topic: baseFile.title,
          categoryId: "how-things-work",
          icon: "sparkles",
          concepts: concepts.map((c) => ({
            key: c.key,
            title: c.title,
            studentTitle: c.studentTitle,
            objective: c.objective,
            knowledgeType: c.knowledgeType,
            verifiability: c.verifiability,
            prerequisites: [...c.prerequisites],
            minutes: c.minutes,
          })),
        };
        const parsed = req.schema.safeParse(payload);
        if (!parsed.success) return { ok: false, reason: "invalid_output" };
        return { ok: true, value: parsed.data, usage: { inTok: 800, outTok: 500 } };
      }

      if (req.purpose === "author") {
        const isCoreCall = req.system.includes("Part 1 (core teaching kit");
        if (isCoreCall) {
          const wrongType: KnowledgeType =
            options.knowledgeType === "procedure" ? "concept" : "procedure";
          const payload = {
            knowledgeType:
              options.fault === "v2_type_mismatch" ? wrongType : baseConcept.knowledgeType,
            ...(baseConcept.involvesBodyOrTools !== undefined
              ? { involvesBodyOrTools: baseConcept.involvesBodyOrTools }
              : {}),
            keyIdea: baseConcept.keyIdea,
            hook: baseConcept.hook,
            explanations: baseConcept.explanations,
            misconceptions: baseConcept.misconceptions,
            model: baseConcept.model,
          };
          const parsed = req.schema.safeParse(payload);
          if (!parsed.success) return { ok: false, reason: "invalid_output" };
          return { ok: true, value: parsed.data, usage: { inTok: 1500, outTok: 2800 } };
        }

        // Part 2 (items call)
        const items = JSON.parse(JSON.stringify(baseConcept.items)) as ItemV2[];
        if (options.fault === "v2_buggy_equals_key") {
          const exactItem = items.find((i) => i.kind === "quantity" || i.kind === "cloze");
          if (exactItem && exactItem.kind === "quantity" && exactItem.buggyAnswers[0]) {
            exactItem.buggyAnswers[0] = {
              value: exactItem.value,
              misconceptionId: exactItem.buggyAnswers[0].misconceptionId,
            };
          } else if (exactItem && exactItem.kind === "cloze" && exactItem.buggyAnswers[0]) {
            exactItem.buggyAnswers[0] = {
              value: exactItem.blanks[0]?.[0] ?? "",
              misconceptionId: exactItem.buggyAnswers[0].misconceptionId,
            };
          }
        }
        const payload = { items };
        const parsed = req.schema.safeParse(payload);
        if (!parsed.success) return { ok: false, reason: "invalid_output" };
        return { ok: true, value: parsed.data, usage: { inTok: 1800, outTok: 3500 } };
      }

      if (req.purpose === "solve_check") {
        const idMatch = /^Question\s*\(([^)]+)\):/m.exec(req.input);
        const itemId = idMatch?.[1]?.trim() ?? "";
        const item = itemById.get(itemId);
        if (options.fault === "v2_too_few_items_after_drops" && item?.role === "solo") {
          const payload = { answer: "__wrong__", ambiguous: true, issue: "Forced mock drop" };
          const parsed = req.schema.safeParse(payload);
          if (!parsed.success) return { ok: false, reason: "invalid_output" };
          return { ok: true, value: parsed.data, usage: { inTok: 300, outTok: 80 } };
        }
        const ans = item ? solveV2ItemDeterministically(item) : "opt_a";
        const payload = { answer: ans, ambiguous: false, issue: null };
        const parsed = req.schema.safeParse(payload);
        if (!parsed.success) return { ok: false, reason: "invalid_output" };
        return { ok: true, value: parsed.data, usage: { inTok: 300, outTok: 80 } };
      }

      if (req.purpose === "critic") {
        if (options.fault === "v2_model_step_wrong") {
          const payload = {
            elements: [
              {
                ref: "model:A",
                pass: false,
                codes: ["MODEL_STEP_WRONG"],
                note: "Worked model A step 2 has an arithmetic sign error.",
              },
            ],
            packLevel: { pass: true, codes: [], note: "ok" },
          };
          const parsed = req.schema.safeParse(payload);
          if (!parsed.success) return { ok: false, reason: "invalid_output" };
          return { ok: true, value: parsed.data, usage: { inTok: 3200, outTok: 400 } };
        }
        const payload = {
          elements: [
            { ref: "model:block", pass: true, codes: [], note: "Model steps and fade verified." },
          ],
          packLevel: { pass: true, codes: [], note: "Pack passes Content Standard v2." },
        };
        const parsed = req.schema.safeParse(payload);
        if (!parsed.success) return { ok: false, reason: "invalid_output" };
        return { ok: true, value: parsed.data, usage: { inTok: 3200, outTok: 400 } };
      }

      return { ok: false, reason: "error" };
    },
  };
}
