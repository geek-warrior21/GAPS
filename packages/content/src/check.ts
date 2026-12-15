import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CatalogPlanError, parseCatalogPlan } from "./catalog-plan";
import { templateSourceManifestProblems } from "./template-source-manifest";
import { type AnswerSpec, type Rational, type RichText, eq } from "@gaps/domain";
import { CATEGORIES, type CategoryDefinition } from "./categories";
import { CHAPTERS } from "./chapters";
import { CONCEPTS } from "./concepts";
import { CURATED_COURSES, type CourseDefinition } from "./courses";
import { EDGES } from "./edges";
import { EXPLANATIONS } from "./explanations";
import { ICON_SET } from "./icons";
import { generateItem } from "./index";
import { CURRICULUM_TOPICS, LESSON_REGISTRY } from "./lessons";
import { MISCONCEPTIONS, MISCONCEPTIONS_BY_ID } from "./misconceptions";
import { SCIENCE_CHAPTERS, SCIENCE_CONCEPTS } from "./science";
import {
  LEARNER_LEVEL_KEYS,
  SUGGESTIONS_BY_LEVEL,
  type LearnerLevelKey,
  type SuggestionPick,
} from "./suggestions";
import { TEMPLATES, TEMPLATES_BY_CONCEPT } from "./templates";
import type {
  ChapterDefinition,
  ConceptDefinition,
  ConceptExplanation,
  EdgeDefinition,
  Template,
} from "./types";
import { LessonPlanSchema, TopicFileSchema, validateTopicFileV2 } from "@gaps/contracts";

export interface CheckFailure {
  readonly templateId?: string;
  readonly conceptId?: string;
  readonly check: string;
  readonly message: string;
}

export interface ContentCheckResult {
  readonly ok: boolean;
  readonly templatesChecked: number;
  readonly seedsTestedPerTemplate: number;
  readonly failures: readonly CheckFailure[];
}

export function richTextToString(rt: RichText): string {
  return rt
    .map((seg) => {
      switch (seg.t) {
        case "text":
        case "math":
          return seg.v;
        case "frac":
          return `${seg.n}/${seg.d}`;
        case "mixed":
          return `${seg.w} ${seg.n}/${seg.d}`;
        case "blank":
          return "___";
      }
    })
    .join(" ");
}

export function extractNumbers(text: string): Set<string> {
  const matches = text.match(/\b\d+(?:\.\d+)?\b/g);
  return new Set(matches ?? []);
}

export function extractAnswerNumbers(ans: AnswerSpec): string[] {
  switch (ans.kind) {
    case "rational": {
      const numbers: string[] = [];
      numbers.push(ans.value.n.toString());
      if (ans.value.d !== 1n) {
        numbers.push(ans.value.d.toString());
      }
      return numbers;
    }
    case "integer":
      return [ans.value.toString()];
    case "decimal": {
      const whole = ans.value.n / ans.value.d;
      const rem = ans.value.n % ans.value.d;
      return [whole.toString(), `${whole}.${rem.toString()}`];
    }
    case "comparison":
    case "choice":
    case "order":
      return [];
  }
}

export interface CatalogCheckInput {
  readonly icons?: readonly string[];
  readonly categories?: readonly CategoryDefinition[];
  readonly courses?: readonly CourseDefinition[];
  readonly units?: readonly ChapterDefinition[];
  readonly concepts?: readonly ConceptDefinition[];
  readonly edges?: readonly EdgeDefinition[];
  readonly explanations?: Readonly<Record<string, ConceptExplanation>>;
  readonly suggestionsByLevel?: Readonly<Record<LearnerLevelKey, readonly SuggestionPick[]>>;
}

export function checkCatalog(input: CatalogCheckInput = {}): CheckFailure[] {
  const failures: CheckFailure[] = [];
  const icons = input.icons ?? ICON_SET;
  const categories = input.categories ?? CATEGORIES;
  const courses = input.courses ?? CURATED_COURSES;
  const units = input.units ?? [...CHAPTERS, ...SCIENCE_CHAPTERS];
  const concepts = input.concepts ?? [...CONCEPTS, ...SCIENCE_CONCEPTS];
  const edges = input.edges ?? EDGES;
  const explanations = input.explanations ?? EXPLANATIONS;
  const suggestionsByLevel = input.suggestionsByLevel ?? SUGGESTIONS_BY_LEVEL;

  const iconSet = new Set<string>(icons);
  if (iconSet.size === 0 || iconSet.size !== icons.length) {
    failures.push({
      check: "icon-set",
      message: "Icon set must be non-empty with unique ids.",
    });
  }

  // Categories check
  const categoriesById = new Map<string, CategoryDefinition>();
  for (const cat of categories) {
    if (categoriesById.has(cat.id)) {
      failures.push({
        check: "category-unique",
        message: `Duplicate category id ${cat.id}`,
      });
    }
    categoriesById.set(cat.id, cat);
    if (!iconSet.has(cat.icon)) {
      failures.push({
        check: "category-icon",
        message: `Category ${cat.id} references unknown icon '${cat.icon}'`,
      });
    }
    if (!cat.colour || cat.colour.trim().length === 0) {
      failures.push({
        check: "category-colour",
        message: `Category ${cat.id} is missing a design token colour`,
      });
    }
  }

  // Courses check
  const coursesById = new Map<string, CourseDefinition>();
  for (const course of courses) {
    if (coursesById.has(course.id)) {
      failures.push({
        check: "course-unique",
        message: `Duplicate course id ${course.id}`,
      });
    }
    coursesById.set(course.id, course);
    if (!categoriesById.has(course.categoryId)) {
      failures.push({
        check: "course-category",
        message: `Course ${course.id} references unknown category '${course.categoryId}'`,
      });
    }
    if (!iconSet.has(course.icon)) {
      failures.push({
        check: "course-icon",
        message: `Course ${course.id} references unknown icon '${course.icon}'`,
      });
    }
    if (course.description.length > 140) {
      failures.push({
        check: "course-description",
        message: `Course ${course.id} description exceeds 140 characters (${course.description.length})`,
      });
    }
  }

  // Units (chapters table) check
  const unitsById = new Map<string, ChapterDefinition>();
  for (const unit of units) {
    if (unitsById.has(unit.id)) {
      failures.push({
        check: "unit-unique",
        message: `Duplicate unit id ${unit.id}`,
      });
    }
    unitsById.set(unit.id, unit);
    if (!coursesById.has(unit.courseId)) {
      failures.push({
        check: "unit-course",
        message: `Unit ${unit.id} references unknown course '${unit.courseId}'`,
      });
    }
    if (unit.ord < 1) {
      failures.push({
        check: "unit-order",
        message: `Unit ${unit.id} must have ord >= 1`,
      });
    }
  }

  // Concepts -> exactly one unit -> existing course, explanations & activity coverage
  const lessonConceptIds = new Set(CURRICULUM_TOPICS.map((t) => t.conceptId));
  const conceptsById = new Map<string, ConceptDefinition>();
  for (const c of concepts) {
    if (conceptsById.has(c.id)) {
      failures.push({
        conceptId: c.id,
        check: "concept-unique",
        message: `Concept ${c.id} appears more than once`,
      });
    }
    conceptsById.set(c.id, c);

    const unit = unitsById.get(c.chapterId);
    if (!unit || !coursesById.has(unit.courseId)) {
      failures.push({
        conceptId: c.id,
        check: "concept-course",
        message: `Concept ${c.id} does not belong to an existing unit of an existing course (unit=${c.chapterId})`,
      });
    }

    const exp = explanations[c.id];
    if (!exp || exp.picture.length === 0 || exp.everyday.length === 0 || exp.steps.length === 0) {
      failures.push({
        conceptId: c.id,
        check: "explanation-routes",
        message: `Concept ${c.id} missing 3-route explanations`,
      });
    }

    const tList = TEMPLATES_BY_CONCEPT[c.id] ?? [];
    if (tList.length > 0 && tList.length < 2) {
      failures.push({
        conceptId: c.id,
        check: "template-count",
        message: `Concept ${c.id} has only ${tList.length} templates (minimum 2 required)`,
      });
    } else if (tList.length === 0 && !lessonConceptIds.has(c.id)) {
      failures.push({
        conceptId: c.id,
        check: "template-count",
        message: `Concept ${c.id} has neither >= 2 templates nor an interactive lesson`,
      });
    }
  }

  // Suggestions check
  for (const level of LEARNER_LEVEL_KEYS) {
    const picks = suggestionsByLevel[level] ?? [];
    const explorePicks = picks.filter((p) => p.kind === "explore_topic");
    if (explorePicks.length < 3 || explorePicks.length > 6) {
      failures.push({
        check: "suggestion-count",
        message: `Level ${level} expected 3-6 explore suggestions, found ${explorePicks.length}`,
      });
    }
    for (const pick of picks) {
      if (pick.kind === "course") {
        if (!coursesById.has(pick.courseId)) {
          failures.push({
            check: "suggestion-course",
            message: `Suggestion ${pick.id} references unknown course '${pick.courseId}'`,
          });
        }
      } else {
        if (!categoriesById.has(pick.categoryId)) {
          failures.push({
            check: "suggestion-category",
            message: `Suggestion ${pick.id} references unknown category '${pick.categoryId}'`,
          });
        }
        if (!iconSet.has(pick.icon)) {
          failures.push({
            check: "suggestion-icon",
            message: `Suggestion ${pick.id} references unknown icon '${pick.icon}'`,
          });
        }
        if (pick.description.length > 140) {
          failures.push({
            check: "suggestion-description",
            message: `Suggestion ${pick.id} description exceeds 140 characters`,
          });
        }
      }
    }
  }

  // Edges + topological ordering + acyclicity across all concepts
  for (const edge of edges) {
    if (!conceptsById.has(edge.prereqId)) {
      failures.push({
        check: "edge-validity",
        message: `Edge prerequisite ${edge.prereqId} not found in concepts`,
      });
    }
    if (!conceptsById.has(edge.conceptId)) {
      failures.push({
        check: "edge-validity",
        message: `Edge target ${edge.conceptId} not found in concepts`,
      });
    }
    const prereq = conceptsById.get(edge.prereqId);
    const concept = conceptsById.get(edge.conceptId);
    if (prereq && concept && prereq.topoOrder >= concept.topoOrder) {
      failures.push({
        check: "topo-order",
        message: `Prerequisite ${edge.prereqId} (topoOrder ${prereq.topoOrder}) must precede ${edge.conceptId} (topoOrder ${concept.topoOrder})`,
      });
    }
  }

  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const c of concepts) {
    inDegree.set(c.id, 0);
    adj.set(c.id, []);
  }
  for (const e of edges) {
    if (inDegree.has(e.conceptId) && adj.has(e.prereqId)) {
      inDegree.set(e.conceptId, (inDegree.get(e.conceptId) ?? 0) + 1);
      adj.get(e.prereqId)?.push(e.conceptId);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  let visited = 0;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visited++;
    for (const neighbor of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(neighbor) ?? 1) - 1;
      inDegree.set(neighbor, nextDeg);
      if (nextDeg === 0) queue.push(neighbor);
    }
  }

  if (visited !== concepts.length) {
    failures.push({
      check: "graph-acyclicity",
      message: `Cycle detected in prerequisite graph! Visited ${visited} of ${concepts.length} concepts`,
    });
  }

  return failures;
}

export function checkGraphAcyclicity(): CheckFailure[] {
  return checkCatalog();
}

export function checkMisconceptionsCatalog(): CheckFailure[] {
  const failures: CheckFailure[] = [];
  const allConceptIds = new Set([...CONCEPTS, ...SCIENCE_CONCEPTS].map((c) => c.id));

  for (const mc of MISCONCEPTIONS) {
    for (const cid of mc.conceptIds) {
      if (!allConceptIds.has(cid)) {
        failures.push({
          check: "misconception-concept",
          message: `Misconception ${mc.id} references non-existent concept ${cid}`,
        });
      }
    }
  }

  return failures;
}

export function checkTemplate<P>(template: Template<P>, numSeeds = 500): CheckFailure[] {
  const failures: CheckFailure[] = [];
  if (template.visual && template.visualRole !== "prompt" && template.visualRole !== "scaffold") {
    failures.push({
      templateId: template.id,
      conceptId: template.conceptId,
      check: "template-visual-role",
      message: `Template ${template.id} defines visual() without visualRole ('prompt' | 'scaffold')`,
    });
  }
  const distinctPrompts = new Set<string>();
  const distinctAnswers = new Set<string>();

  for (let s = 1; s <= numSeeds; s++) {
    const seed = s * 7919;
    let item;
    try {
      item = generateItem(template, seed, 50);
    } catch (err: unknown) {
      failures.push({
        templateId: template.id,
        conceptId: template.conceptId,
        check: "seed-generation",
        message: `Failed generating item with seed ${seed}: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    const promptText = richTextToString(item.prompt);
    distinctPrompts.add(promptText);

    // Answer well-formedness
    const ans = item.answer;
    if (ans.kind === "rational") {
      if (ans.value.d === 0n) {
        failures.push({
          templateId: template.id,
          conceptId: template.conceptId,
          check: "answer-well-formed",
          message: `Zero denominator in rational answer: ${ans.value.n}/${ans.value.d}`,
        });
      }
      distinctAnswers.add(`${ans.value.n}/${ans.value.d}`);
    } else if (ans.kind === "integer") {
      distinctAnswers.add(ans.value.toString());
    } else if (ans.kind === "comparison") {
      distinctAnswers.add(ans.value);
    } else if (ans.kind === "choice") {
      distinctAnswers.add(ans.value);
    }

    // Misconceptions check
    const mcs = item.misconceptions;
    if (mcs) {
      const mcEntries = Object.entries(mcs) as [string, Rational | string][];
      const seenValues = new Map<string, string>();

      for (const [mcId, mcVal] of mcEntries) {
        // Verify misconception exists in catalog
        if (!MISCONCEPTIONS_BY_ID[mcId]) {
          failures.push({
            templateId: template.id,
            conceptId: template.conceptId,
            check: "misconception-exists",
            message: `Template references uncatalogued misconception ${mcId}`,
          });
        }

        // Check if misconception equals correct answer
        if (ans.kind === "rational" && typeof mcVal === "object" && "n" in mcVal) {
          if (eq(ans.value, mcVal)) {
            failures.push({
              templateId: template.id,
              conceptId: template.conceptId,
              check: "misconception-equals-answer",
              message: `Misconception ${mcId} produced answer value ${mcVal.n}/${mcVal.d} on seed ${seed}`,
            });
          }
        } else if (ans.kind === "integer" && typeof mcVal === "object" && "n" in mcVal) {
          if (mcVal.d === 1n && ans.value === mcVal.n) {
            failures.push({
              templateId: template.id,
              conceptId: template.conceptId,
              check: "misconception-equals-answer",
              message: `Misconception ${mcId} produced answer value ${mcVal.n} on seed ${seed}`,
            });
          }
        }

        // Check collision between misconceptions
        const valKey =
          typeof mcVal === "object" && "n" in mcVal ? `${mcVal.n}/${mcVal.d}` : String(mcVal);
        const existing = seenValues.get(valKey);
        if (existing) {
          failures.push({
            templateId: template.id,
            conceptId: template.conceptId,
            check: "misconception-collision",
            message: `Misconceptions ${existing} and ${mcId} both produced value ${valKey} on seed ${seed}`,
          });
        } else {
          seenValues.set(valKey, mcId);
        }
      }
    }

    // Hint leak check
    const promptNumbers = extractNumbers(promptText);
    const ansNumbers = extractAnswerNumbers(ans);

    // Check hint rungs
    for (let r = 0; r < item.hints.length; r++) {
      const hint = item.hints[r];
      if (!hint) continue;
      const hintText = richTextToString(hint);
      const hintNumbers = extractNumbers(hintText);
      for (const ansNum of ansNumbers) {
        // Numbers 0 and 1 are common in step language/unit fractions, but if a larger or distinct answer appears:
        if (ansNum !== "0" && ansNum !== "1") {
          if (hintNumbers.has(ansNum) && !promptNumbers.has(ansNum)) {
            failures.push({
              templateId: template.id,
              conceptId: template.conceptId,
              check: "hint-leak",
              message: `Hint rung ${r + 1} leaks answer number '${ansNum}' not present in prompt: "${hintText}"`,
            });
          }
        }
      }
    }

    // Worked example parameters check
    const exResultText = item.workedExample.result
      ? richTextToString(item.workedExample.result)
      : "";
    if (exResultText && exResultText === promptText) {
      failures.push({
        templateId: template.id,
        conceptId: template.conceptId,
        check: "worked-example-distinct",
        message: `Worked example produced identical text to item prompt on seed ${seed}`,
      });
    }
  }

  // Minimum distinct items check (>= 20 distinct)
  if (distinctPrompts.size < 20 && distinctAnswers.size < 20) {
    failures.push({
      templateId: template.id,
      conceptId: template.conceptId,
      check: "distinct-items",
      message: `Template generated only ${distinctPrompts.size} distinct prompts and ${distinctAnswers.size} distinct answers over ${numSeeds} seeds (minimum 20 required)`,
    });
  }

  return failures;
}

/**
 * Every registered lesson must match the lesson schema and carry a well-formed
 * review record. This checks the record's shape (a "reviewed" lesson must name
 * its reviewer and time); it cannot and does not vouch that a review happened.
 */
export function checkLessons(): CheckFailure[] {
  const failures: CheckFailure[] = [];
  for (const [lessonId, lesson] of Object.entries(LESSON_REGISTRY)) {
    const parsed = LessonPlanSchema.safeParse(lesson);
    if (!parsed.success) {
      failures.push({
        check: "lesson-schema",
        message: `Lesson ${lessonId}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      });
      continue;
    }
    if (!parsed.data.review) {
      failures.push({
        check: "lesson-review",
        message: `Lesson ${lessonId} has no review metadata (status, version, authoredBy).`,
      });
    }
  }
  return failures;
}

export function summarizeLessonReview(): { reviewed: string[]; unreviewed: string[] } {
  const reviewed: string[] = [];
  const unreviewed: string[] = [];
  for (const [lessonId, lesson] of Object.entries(LESSON_REGISTRY)) {
    (lesson.review?.status === "reviewed" ? reviewed : unreviewed).push(lessonId);
  }
  return { reviewed, unreviewed };
}

export function runContentCheck(options?: {
  numSeeds?: number;
  verbose?: boolean;
}): ContentCheckResult {
  const numSeeds = options?.numSeeds ?? 500;
  const verbose = options?.verbose ?? false;
  const allFailures: CheckFailure[] = [];

  if (verbose) {
    process.stdout.write("Checking prerequisite graph and concept definitions...\n");
  }

  allFailures.push(...checkGraphAcyclicity());
  allFailures.push(...checkMisconceptionsCatalog());
  allFailures.push(...checkLessons());

  if (verbose) {
    process.stdout.write(`Checking ${TEMPLATES.length} templates with ${numSeeds} seeds each...\n`);
  }

  let checkedCount = 0;
  for (const t of TEMPLATES) {
    const templateFailures = checkTemplate(t, numSeeds);
    allFailures.push(...templateFailures);
    checkedCount++;
    if (verbose && checkedCount % 10 === 0) {
      process.stdout.write(`  Checked ${checkedCount}/${TEMPLATES.length} templates...\n`);
    }
  }

  return {
    ok: allFailures.length === 0,
    templatesChecked: checkedCount,
    seedsTestedPerTemplate: numSeeds,
    failures: allFailures,
  };
}

const isEntrypoint =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

function catalogPlanFailures(): CheckFailure[] {
  const file = path.resolve(import.meta.dirname, "../../../content/catalog/plan.csv");
  try {
    const topics = parseCatalogPlan(readFileSync(file, "utf8"));
    process.stdout.write(`Catalog plan: ${topics.length} topics.\n`);
    return [];
  } catch (err) {
    const problems = err instanceof CatalogPlanError ? err.problems : [String(err)];
    return problems.map((message) => ({ check: "catalog-plan", message }));
  }
}

function topicFilesFailures(): { failures: CheckFailure[]; v1Count: number; v2Count: number } {
  const failures: CheckFailure[] = [];
  let v1Count = 0;
  let v2Count = 0;
  const repoRoot = path.resolve(import.meta.dirname, "../../..");
  const dirs = [
    path.join(repoRoot, "content/catalog/topics"),
    path.join(repoRoot, "fixtures/content-v2"),
  ];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(repoRoot, full);
      let raw: unknown;
      try {
        raw = JSON.parse(readFileSync(full, "utf8"));
      } catch (err) {
        failures.push({
          check: "topic-file-json",
          templateId: rel,
          message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }
      const std =
        raw && typeof raw === "object" ? (raw as Record<string, unknown>).standard : undefined;
      if (std === 2) {
        v2Count += 1;
        for (const msg of validateTopicFileV2(raw)) {
          failures.push({ check: "content-standard-v2", templateId: rel, message: msg });
        }
      } else {
        v1Count += 1;
        const parsed = TopicFileSchema.safeParse(raw);
        if (!parsed.success) {
          failures.push({
            check: "content-standard-v1",
            templateId: rel,
            message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          });
        }
      }
    }
  }
  process.stdout.write(`Topic files: ${v1Count} at v1, ${v2Count} at v2.\n`);
  return { failures, v1Count, v2Count };
}

if (isEntrypoint) {
  process.stdout.write("Running Gaps content:check validation...\n");
  const base = runContentCheck({ numSeeds: 500, verbose: true });
  // Session 13: the template source manifest (part of every template's review hash) is current.
  const manifestFailures: CheckFailure[] = (
    await templateSourceManifestProblems(TEMPLATES.map((t) => t.id))
  ).map((message) => ({ check: "template-source-manifest", message }));
  // Session 15: the premade topic catalog plan parses (known levels and subjects, no duplicates).
  manifestFailures.push(...catalogPlanFailures());
  // Content Standard v1/v2 topic files + v2 fixtures check.
  manifestFailures.push(...topicFilesFailures().failures);
  const result =
    manifestFailures.length === 0
      ? base
      : { ...base, ok: false, failures: [...base.failures, ...manifestFailures] };
  if (result.ok) {
    process.stdout.write(
      `\n✓ content:check PASSED: ${result.templatesChecked} templates verified across ${result.seedsTestedPerTemplate} seeds each (all acyclic, distinct >= 20, zero hint leaks, well-formed answers).\n`,
    );
    const lessons = summarizeLessonReview();
    process.stdout.write(
      `  Lessons: ${lessons.reviewed.length} reviewed, ${lessons.unreviewed.length} marked draft in the files (production serves a lesson once approved in /console/review)${
        lessons.unreviewed.length > 0 ? `: ${lessons.unreviewed.join(", ")}` : ""
      }.\n`,
    );
    process.exitCode = 0;
  } else {
    process.stderr.write(`\n✗ content:check FAILED with ${result.failures.length} errors:\n`);
    for (const f of result.failures.slice(0, 25)) {
      process.stderr.write(
        `  - [${f.check}] ${f.templateId ?? f.conceptId ?? "general"}: ${f.message}\n`,
      );
    }
    if (result.failures.length > 25) {
      process.stderr.write(`  ... and ${result.failures.length - 25} more failures\n`);
    }
    process.exitCode = 1;
  }
}
