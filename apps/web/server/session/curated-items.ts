import type { ItemViewDto, LessonPlan, RichTextDto, VisualSpecDto } from "@gaps/contracts";
import { generateItem, type Template } from "@gaps/content";
import type { BankItem } from "@gaps/content/item-bank";
import type { AnswerSpec } from "@gaps/domain";
import { SERVER_TEXT } from "../server-text";

/**
 * The curated items a learner can be shown, built from the content files: a template at a seed,
 * an item-bank item, or a lesson's check. One builder per source, shared by the session engine
 * (which stores and serves them) and the content review queue (Session 12, which shows reviewers
 * exactly what a learner sees, with the key).
 */

export function serializeForDb(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "bigint") return obj.toString();
  if (Array.isArray(obj)) return obj.map(serializeForDb);
  if (typeof obj === "object") {
    const res: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      res[k] = serializeForDb(v);
    }
    return res;
  }
  return obj;
}

export interface CuratedItemSpec {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly seed: number;
  /** Serialised for the database and the client (bigints as strings). */
  readonly prompt: RichTextDto;
  readonly input: ItemViewDto["input"];
  readonly visual: VisualSpecDto | null;
  /** The key, unserialised (the verifier's form). */
  readonly answer: AnswerSpec;
  readonly misconceptionAnswers: Record<string, unknown>;
  readonly hints: unknown;
  readonly workedExample: unknown;
}

const text = (v: string): RichTextDto => [{ t: "text", v }] as RichTextDto;

function choiceItem(params: {
  readonly templateId: string;
  readonly seed: number;
  readonly prompt: string;
  readonly choices: ReadonlyArray<{ readonly id: string; readonly text: string }>;
  readonly correctId: string;
  readonly explanation: string;
  readonly result: string;
}): CuratedItemSpec {
  const choices = params.choices.map((c) => ({ id: c.id, label: text(c.text) }));
  return {
    templateId: params.templateId,
    templateVersion: 1,
    seed: params.seed,
    prompt: text(params.prompt),
    input: { kind: "choice", choices } as ItemViewDto["input"],
    visual: null,
    answer: { kind: "choice", value: params.correctId, options: choices } as AnswerSpec,
    misconceptionAnswers: {},
    hints: [text(params.explanation)],
    workedExample: { steps: [text(params.explanation)], result: text(params.result) },
  };
}

/** A curated template at one seed (each seed is a distinct variant). */
export function templateItemSpec(template: Template<unknown>, seed: number): CuratedItemSpec {
  const gen = generateItem(template, seed);
  return {
    templateId: template.id,
    templateVersion: template.version,
    seed,
    prompt: serializeForDb(gen.prompt) as RichTextDto,
    input: serializeForDb(gen.input) as ItemViewDto["input"],
    visual: (serializeForDb(gen.visual) as VisualSpecDto | undefined) ?? null,
    answer: gen.answer,
    misconceptionAnswers: serializeForDb(gen.misconceptions) as Record<string, unknown>,
    hints: serializeForDb(gen.hints),
    workedExample: serializeForDb(gen.workedExample),
  };
}

/** One authored item-bank question. */
export function bankItemSpec(item: BankItem): CuratedItemSpec {
  return choiceItem({
    templateId: item.templateId,
    seed: item.seed,
    prompt: item.prompt,
    choices: item.choices,
    correctId: item.correctChoiceId,
    explanation: item.explanation,
    result: SERVER_TEXT.lookAtParts,
  });
}

/**
 * The item a lesson gives a learner for its concept: its multiple-choice independent check, else
 * its predict-and-observe question. Null when the lesson has neither.
 */
export function lessonItemSpec(lesson: LessonPlan, conceptId: string): CuratedItemSpec | null {
  const check = lesson.activities.find(
    (a) => a.config.type === "independent_check" && a.config.questionType === "choice",
  );
  if (check && check.config.type === "independent_check" && check.config.choices) {
    const cfg = check.config;
    return choiceItem({
      templateId: `tpl_lesson_check_${conceptId}`,
      seed: 1,
      prompt: cfg.prompt,
      choices: cfg.choices!,
      correctId: cfg.correctAnswer,
      explanation: cfg.explanation,
      result: SERVER_TEXT.useRuleToCheck,
    });
  }
  const predict = lesson.activities.find((a) => a.config.type === "predict_and_observe");
  if (predict && predict.config.type === "predict_and_observe") {
    const cfg = predict.config;
    const expected = cfg.predictionChoices.find((c) => c.isExpected) ?? cfg.predictionChoices[0]!;
    return choiceItem({
      templateId: `tpl_lesson_predict_${conceptId}`,
      seed: 1,
      prompt: cfg.prompt,
      choices: cfg.predictionChoices,
      correctId: expected.id,
      explanation: cfg.observationReveal.explanation,
      result: SERVER_TEXT.observeCauseEffect,
    });
  }
  return null;
}

/** The item view the client gets (no key), as the engine builds it. */
export function curatedItemView(
  spec: CuratedItemSpec,
  itemId: string,
  conceptId: string,
): ItemViewDto {
  return {
    id: itemId,
    conceptId,
    prompt: spec.prompt,
    input: spec.input,
    ...(spec.visual ? { visual: spec.visual } : {}),
  } as ItemViewDto;
}
