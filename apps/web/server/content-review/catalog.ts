import { createHash } from "node:crypto";
import type { ContentReview, LessonPlan } from "@gaps/contracts";
import type { ContentReviewState, CuratedContentKind } from "@gaps/contracts/content-review";
import {
  CHAPTERS,
  CONCEPTS,
  CURATED_COURSES,
  CURRICULUM_TOPICS,
  LESSON_REGISTRY,
  SCIENCE_CHAPTERS,
  SCIENCE_CONCEPTS,
  TEMPLATES,
  type Template,
} from "@gaps/content";
import { getBankItems, getItemReview, type BankItem } from "@gaps/content/item-bank";
import { isReviewed } from "../runtime-policy";
import { lessonItemSpec, serializeForDb, templateItemSpec } from "../session/curated-items";

/**
 * Session 12: the curated content a learner can be served (packages/content), each entry with a
 * content hash. A review decision is stored against (kind, id, hash), so an approval holds only
 * for the exact content that was reviewed.
 *
 * - Lessons and item-bank items are data: the hash covers the whole record (its own review record
 *   aside).
 * - Templates are code. Their source text differs between builds (minification), so the hash
 *   covers what they produce instead: id, version, concept, difficulty and the full generated item
 *   (prompt, input, key, misconception answers, hints, worked example, visual) at seeds
 *   1..TEMPLATE_HASH_SEEDS. A change to what learners see or how answers are keyed changes it.
 */

export const TEMPLATE_HASH_SEEDS = 40;

/** JSON with sorted keys, bigints as "123n" and functions left out: the same value, the same text. */
export function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "bigint") return JSON.stringify(`${value}n`);
  if (typeof value === "function") return "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && typeof v !== "function")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const templateHashes = new Map<string, string>();

export function templateContentHash(template: Template<unknown>): string {
  const cached = templateHashes.get(template.id);
  if (cached) return cached;
  const samples: unknown[] = [];
  for (let seed = 1; seed <= TEMPLATE_HASH_SEEDS; seed += 1) {
    try {
      const spec = templateItemSpec(template, seed);
      samples.push({ ...spec, answer: serializeForDb(spec.answer) });
    } catch (err) {
      samples.push({ seed, error: err instanceof Error ? err.message : String(err) });
    }
  }
  const hash = sha256(
    stableStringify({
      id: template.id,
      version: template.version,
      conceptId: template.conceptId,
      difficulty: template.difficulty,
      visualRole: template.visualRole ?? null,
      samples,
    }),
  );
  templateHashes.set(template.id, hash);
  return hash;
}

export function lessonContentHash(lesson: LessonPlan): string {
  const { review: _review, ...content } = lesson as LessonPlan & { review?: unknown };
  void _review;
  return sha256(stableStringify(content));
}

export function bankItemContentHash(item: BankItem): string {
  return sha256(stableStringify(item));
}

export interface CuratedEntry {
  readonly kind: CuratedContentKind;
  readonly id: string;
  readonly title: string;
  readonly conceptId: string;
  /**
   * Review status written in the content files. Only "retired" has an effect (never served); a
   * "reviewed" here does not make content servable (Session 13: content_reviews is the record).
   */
  readonly fileState: Extract<ContentReviewState, "reviewed" | "draft" | "retired">;
  readonly hash: () => string;
}

function fileStateOf(review: ContentReview | undefined): CuratedEntry["fileState"] {
  if (review?.status === "retired") return "retired";
  return isReviewed(review) ? "reviewed" : "draft";
}

export function templateFileState(t: Template<unknown>): CuratedEntry["fileState"] {
  const { status, by, at } = t.review;
  if (status === "retired") return "retired";
  return status === "reviewed" && Boolean(by) && Boolean(at) ? "reviewed" : "draft";
}

export const lessonFileState = (lesson: LessonPlan) => fileStateOf(lesson.review);
export const bankItemFileState = (item: BankItem) => fileStateOf(getItemReview(item.itemId));

export const ALL_CURATED_CONCEPTS = [...CONCEPTS, ...SCIENCE_CONCEPTS];
const ALL_CHAPTERS = [...CHAPTERS, ...SCIENCE_CHAPTERS];

export function courseOfConcept(conceptId: string): { courseId: string; title: string } | null {
  const concept = ALL_CURATED_CONCEPTS.find((c) => c.id === conceptId);
  const chapter = concept ? ALL_CHAPTERS.find((ch) => ch.id === concept.chapterId) : undefined;
  const course = chapter ? CURATED_COURSES.find((c) => c.id === chapter.courseId) : undefined;
  return course ? { courseId: course.id, title: course.title } : null;
}

/** The lessons a learner can meet: a topic's default lesson that gives an item for its concept. */
export function servedLessons(): ReadonlyArray<{ lesson: LessonPlan; conceptId: string }> {
  const out: Array<{ lesson: LessonPlan; conceptId: string }> = [];
  for (const topic of CURRICULUM_TOPICS) {
    const lesson = LESSON_REGISTRY[topic.defaultLessonId];
    const conceptId = topic.conceptId;
    if (lesson && conceptId && lessonItemSpec(lesson, conceptId)) {
      out.push({ lesson, conceptId });
    }
  }
  return out;
}

/** Every curated entry the review queue lists, in content order. */
export function curatedEntries(): readonly CuratedEntry[] {
  const entries: CuratedEntry[] = [];
  for (const { lesson, conceptId } of servedLessons()) {
    entries.push({
      kind: "lesson",
      id: lesson.lessonId,
      title: lesson.title,
      conceptId,
      fileState: lessonFileState(lesson),
      hash: () => lessonContentHash(lesson),
    });
  }
  for (const t of TEMPLATES) {
    entries.push({
      kind: "template",
      id: t.id,
      title: `${t.id} (difficulty ${t.difficulty})`,
      conceptId: t.conceptId,
      fileState: templateFileState(t),
      hash: () => templateContentHash(t),
    });
  }
  for (const concept of ALL_CURATED_CONCEPTS) {
    for (const item of getBankItems(concept.id)) {
      entries.push({
        kind: "bank_item",
        id: item.itemId,
        title: item.title,
        conceptId: item.objectiveId,
        fileState: bankItemFileState(item),
        hash: () => bankItemContentHash(item),
      });
    }
  }
  return entries;
}
