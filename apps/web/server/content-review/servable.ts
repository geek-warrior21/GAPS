import type { LessonPlan } from "@gaps/contracts";
import { TEMPLATES, type Template } from "@gaps/content";
import { getBankItems, type BankItem } from "@gaps/content/item-bank";
import { areDraftsServable, type RuntimeEnv, runtimeEnv } from "../runtime-policy";
import { lessonItemSpec } from "../session/curated-items";
import { isApprovedInDb } from "./approvals";
import {
  bankItemContentHash,
  bankItemFileState,
  lessonContentHash,
  lessonFileState,
  servedLessons,
  templateContentHash,
  templateSourceHash,
  templateFileState,
} from "./catalog";

/**
 * Non-negotiable 10 for curated content (Session 13): served in production only with a
 * content_reviews approval for its current content hash, made by staff in /console/review. A review
 * status written in the content files does not count (the database row is the review record);
 * "retired" in the files still means never. Outside production, drafts are served where
 * runtime-policy allows (local development, the test harness).
 */

export function isTemplateServable(
  template: Template<unknown>,
  env: RuntimeEnv = runtimeEnv(),
): boolean {
  const state = templateFileState(template);
  if (state === "retired") return false;
  if (areDraftsServable(env)) return true;
  // Fail closed: a template the source manifest does not name has no reviewable source.
  if (templateSourceHash(template.id) === null) return false;
  return isApprovedInDb("template", template.id, templateContentHash(template));
}

export function isLessonServable(lesson: LessonPlan, env: RuntimeEnv = runtimeEnv()): boolean {
  const state = lessonFileState(lesson);
  if (state === "retired") return false;
  if (areDraftsServable(env)) return true;
  return isApprovedInDb("lesson", lesson.lessonId, lessonContentHash(lesson));
}

export function isBankItemServable(item: BankItem, env: RuntimeEnv = runtimeEnv()): boolean {
  const state = bankItemFileState(item);
  if (state === "retired") return false;
  if (areDraftsServable(env)) return true;
  return isApprovedInDb("bank_item", item.itemId, bankItemContentHash(item));
}

/** The concept's item-bank items that may be served here. */
export function servableBankItems(conceptId: string, env?: RuntimeEnv): readonly BankItem[] {
  return getBankItems(conceptId).filter((item) => isBankItemServable(item, env));
}

/** Whether a learner can practise this curated concept here (templates, bank or lesson check). */
export function curatedConceptHasPractice(conceptId: string, env?: RuntimeEnv): boolean {
  if (TEMPLATES.some((t) => t.conceptId === conceptId && isTemplateServable(t, env))) return true;
  if (servableBankItems(conceptId, env).length > 0) return true;
  return servedLessons().some(
    (l) =>
      l.conceptId === conceptId &&
      lessonItemSpec(l.lesson, conceptId) !== null &&
      isLessonServable(l.lesson, env),
  );
}
