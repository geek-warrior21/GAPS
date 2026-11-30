import { createHash } from "node:crypto";
import {
  CATEGORIES,
  CHAPTERS,
  CONCEPTS,
  CURATED_COURSES,
  EDGES,
  MISCONCEPTIONS,
  SCIENCE_CHAPTERS,
  SCIENCE_CONCEPTS,
  TEMPLATES,
} from "@gaps/content";
import { getDb, type DbClient } from "./client";
import {
  categories,
  chapters,
  conceptEdges,
  concepts,
  courses,
  misconceptions,
  templates,
} from "./schema";

export function computeContentHash(data: unknown): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16);
}

export async function syncContent(db: DbClient = getDb()): Promise<{
  categoriesCount: number;
  coursesCount: number;
  chaptersCount: number;
  conceptsCount: number;
  edgesCount: number;
  misconceptionsCount: number;
  templatesCount: number;
}> {
  // 0a. Categories
  for (const cat of CATEGORIES) {
    await db
      .insert(categories)
      .values({
        id: cat.id,
        group: cat.group,
        title: cat.title,
        icon: cat.icon,
        colour: cat.colour,
        ord: cat.ord,
      })
      .onConflictDoUpdate({
        target: categories.id,
        set: {
          group: cat.group,
          title: cat.title,
          icon: cat.icon,
          colour: cat.colour,
          ord: cat.ord,
        },
      });
  }

  // 0b. Curated Courses
  for (const course of CURATED_COURSES) {
    await db
      .insert(courses)
      .values({
        id: course.id,
        kind: course.kind,
        categoryId: course.categoryId,
        subjectId: course.subjectId,
        title: course.title,
        studentTitle: course.studentTitle,
        description: course.description,
        icon: course.icon,
        gradeMin: course.gradeMin,
        gradeMax: course.gradeMax,
        status: course.status,
        generatedTopicRef: course.generatedTopicRef,
        contentVersion: course.contentVersion,
      })
      .onConflictDoUpdate({
        target: courses.id,
        set: {
          kind: course.kind,
          categoryId: course.categoryId,
          subjectId: course.subjectId,
          title: course.title,
          studentTitle: course.studentTitle,
          description: course.description,
          icon: course.icon,
          gradeMin: course.gradeMin,
          gradeMax: course.gradeMax,
          status: course.status,
          generatedTopicRef: course.generatedTopicRef,
          contentVersion: course.contentVersion,
        },
      });
  }

  // 1. Units (chapters table: Maths + Science)
  const courseSubjectById = new Map(CURATED_COURSES.map((c) => [c.id, c.subjectId]));
  const allChapters = [...CHAPTERS, ...SCIENCE_CHAPTERS];
  const chapterSubjectById = new Map<string, string | null>();
  for (const c of allChapters) {
    const subjectId = courseSubjectById.get(c.courseId) ?? null;
    chapterSubjectById.set(c.id, subjectId);
    await db
      .insert(chapters)
      .values({
        id: c.id,
        courseId: c.courseId,
        subjectId,
        strand: c.strand,
        title: c.title,
        ord: c.ord,
      })
      .onConflictDoUpdate({
        target: chapters.id,
        set: {
          courseId: c.courseId,
          subjectId,
          strand: c.strand,
          title: c.title,
          ord: c.ord,
        },
      });
  }

  // 2. Concepts (Maths + Science)
  const allConcepts = [...CONCEPTS, ...SCIENCE_CONCEPTS];
  for (const c of allConcepts) {
    const subjectId = chapterSubjectById.get(c.chapterId) ?? null;
    await db
      .insert(concepts)
      .values({
        id: c.id,
        chapterId: c.chapterId,
        subjectId,
        source: "curated",
        verifiability: "exact",
        safetyClass: "standard",
        objective: c.description,
        title: c.title,
        studentTitle: c.studentTitle,
        description: c.description,
        gradeMin: c.gradeMin,
        gradeMax: c.gradeMax,
        topoOrder: c.topoOrder,
      })
      .onConflictDoUpdate({
        target: concepts.id,
        set: {
          chapterId: c.chapterId,
          subjectId,
          source: "curated",
          verifiability: "exact",
          safetyClass: "standard",
          objective: c.description,
          title: c.title,
          studentTitle: c.studentTitle,
          description: c.description,
          gradeMin: c.gradeMin,
          gradeMax: c.gradeMax,
          topoOrder: c.topoOrder,
        },
      });
  }

  // 3. Edges
  for (const e of EDGES) {
    await db
      .insert(conceptEdges)
      .values({
        prereqId: e.prereqId,
        conceptId: e.conceptId,
      })
      .onConflictDoNothing();
  }

  // 4. Misconceptions
  for (const m of MISCONCEPTIONS) {
    await db
      .insert(misconceptions)
      .values({
        id: m.id,
        conceptIds: [...m.conceptIds],
        title: m.title,
        studentFeedback: m.studentFeedback,
        teacherNote: m.teacherNote,
      })
      .onConflictDoUpdate({
        target: misconceptions.id,
        set: {
          conceptIds: [...m.conceptIds],
          title: m.title,
          studentFeedback: m.studentFeedback,
          teacherNote: m.teacherNote,
        },
      });
  }

  // 5. Templates
  for (const t of TEMPLATES) {
    // Determine answerKind
    const hash = computeContentHash({
      id: t.id,
      version: t.version,
      difficulty: t.difficulty,
    });

    await db
      .insert(templates)
      .values({
        id: t.id,
        version: t.version,
        conceptId: t.conceptId,
        difficulty: t.difficulty,
        answerKind: "rational",
        reviewStatus: t.review.status,
        reviewedBy: t.review.by,
        reviewedAt: t.review.at ? new Date(t.review.at) : undefined,
        contentHash: hash,
      })
      .onConflictDoUpdate({
        target: [templates.id, templates.version],
        set: {
          conceptId: t.conceptId,
          difficulty: t.difficulty,
          answerKind: "rational",
          reviewStatus: t.review.status,
          reviewedBy: t.review.by,
          reviewedAt: t.review.at ? new Date(t.review.at) : undefined,
          contentHash: hash,
        },
      });
  }

  return {
    categoriesCount: CATEGORIES.length,
    coursesCount: CURATED_COURSES.length,
    chaptersCount: allChapters.length,
    conceptsCount: allConcepts.length,
    edgesCount: EDGES.length,
    misconceptionsCount: MISCONCEPTIONS.length,
    templatesCount: TEMPLATES.length,
  };
}
