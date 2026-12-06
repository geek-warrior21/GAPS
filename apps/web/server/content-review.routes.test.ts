import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { LESSON_REGISTRY, TEMPLATES } from "@gaps/content";
import { TEMPLATE_SOURCE_MANIFEST } from "@gaps/content/template-sources";
import { sourceHash } from "../../../packages/content/src/template-source-manifest";
import { and, auditLog, contentReviews, eq, getDb, getItemInstance, inArray } from "@gaps/db";
import type { ContentReviewDetail, ContentReviewQueue } from "@gaps/contracts/content-review";
import { GET as queueGet } from "@/app/api/v1/admin/content-review/route";
import {
  GET as detailGet,
  POST as detailPost,
} from "@/app/api/v1/admin/content-review/[kind]/[id]/route";
import { createAuthSession } from "./auth/session";
import { resetContentApprovalsCache } from "./content-review/approvals";
import {
  lessonContentHash,
  resetContentHashCache,
  templateContentHash,
  templateSourceHash,
} from "./content-review/catalog";
import { curatedConceptHasPractice } from "./content-review/servable";
import { getHealthSnapshot } from "./health";
import { createStepFromItem } from "./session/engine";

/**
 * Session 12: the curated content review queue. Production serves only reviewed content; an
 * approval in /console/review counts for the exact content (hash) it was made on.
 */

const db = getDb();
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const LESSON_ID = "lesson-sci-circuits-1";
const LESSON_CONCEPT = "SCI-ELEC-CIRCUITS";

const cookieFor = async (userId: string) =>
  `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;

function req(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init.cookie ? { cookie: init.cookie } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

const params = (kind: string, id: string) => ({ params: Promise.resolve({ kind, id }) });
const detailPath = (kind: string, id: string) => `/api/v1/admin/content-review/${kind}/${id}`;

async function detail(cookie: string, kind: string, id: string): Promise<ContentReviewDetail> {
  const res = await detailGet(req(detailPath(kind, id), { cookie }), params(kind, id));
  expect(res.status).toBe(200);
  return (await res.json()) as ContentReviewDetail;
}

/** Content this file has reviewed: the only content_reviews rows it removes (Session 14). */
const reviewed = new Map<string, Set<string>>();

function decide(cookie: string, kind: string, id: string, body: unknown) {
  reviewed.set(kind, (reviewed.get(kind) ?? new Set()).add(id));
  return detailPost(req(detailPath(kind, id), { method: "POST", cookie, body }), params(kind, id));
}

const asProduction = () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "https://gaps.example");
  vi.stubEnv("PLAYWRIGHT_TEST", "");
  vi.stubEnv("CONTENT_SERVE_DRAFTS", "true"); // must make no difference
};

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const [kind, ids] of reviewed) {
    await db
      .delete(contentReviews)
      .where(and(eq(contentReviews.kind, kind), inArray(contentReviews.contentId, [...ids])));
  }
  reviewed.clear();
  resetContentApprovalsCache();
});

describe("Curated content review (Session 12)", () => {
  it("drafts are never served in production: no practice, and the health count is zero", async () => {
    asProduction();
    expect(TEMPLATES.every((t) => t.review.status === "draft")).toBe(true);
    await expect(createStepFromItem(db, "MATH-FRAC-PART", 1)).rejects.toMatchObject({
      message: "Practice for this topic is not available yet.",
    });
    await expect(createStepFromItem(db, LESSON_CONCEPT, 1)).rejects.toBeDefined();
    const health = await getHealthSnapshot();
    expect(health.body.practice).toEqual({ concepts: 0, total: expect.any(Number) });
  });

  it("approving a template serves it in production, records reviewer, time and hash, and is audited", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const template = TEMPLATES.find((t) => t.conceptId === "MATH-FRAC-PART")!;
    const before = await detail(staff, "template", template.id);
    expect(before.entry.state).toBe("draft");
    // Five samples, each as a learner sees it, with its key and the verifier's verdict on it.
    expect(before.samples).toHaveLength(5);
    for (const s of before.samples) {
      expect(s.screen.components.some((c) => c.c === "item.card")).toBe(true);
      expect(JSON.stringify(s.screen)).not.toContain('"answer"');
      expect(s.correctAnswer).not.toBe("");
      expect(s.verifierOutcome).toBe("correct");
    }

    const res = await decide(staff, "template", template.id, {
      decision: "approve",
      contentHash: before.entry.contentHash,
    });
    expect(res.status).toBe(200);
    const after = (await res.json()) as ContentReviewDetail;
    expect(after.entry.state).toBe("reviewed");
    expect(after.entry.decision?.reviewerName).toBeTruthy();

    const [row] = await db
      .select()
      .from(contentReviews)
      .where(and(eq(contentReviews.kind, "template"), eq(contentReviews.contentId, template.id)));
    expect(row).toMatchObject({
      status: "approved",
      reviewedBy: SEED_STAFF_ID,
      contentHash: before.entry.contentHash,
    });
    expect(row!.reviewedAt).toBeInstanceOf(Date);
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "staff.content.review"), eq(auditLog.targetId, template.id)));
    expect(audits.length).toBeGreaterThan(0);

    asProduction();
    const served = await createStepFromItem(db, "MATH-FRAC-PART", 1);
    const inst = await getItemInstance(db, served.itemInstanceId);
    // Only the approved template is served; the other drafts of the concept stay unserved.
    expect(inst?.templateId).toBe(template.id);
    expect(curatedConceptHasPractice("MATH-FRAC-PART")).toBe(true);
    expect((await getHealthSnapshot()).body.practice?.concepts).toBe(1);
  });

  it("a review status survives a cold start: approvals are read back from the database", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const before = await detail(staff, "lesson", LESSON_ID);
    await decide(staff, "lesson", LESSON_ID, {
      decision: "approve",
      contentHash: before.entry.contentHash,
    });
    resetContentApprovalsCache(); // a new process, or after ops:migrate re-synced content
    asProduction();
    const served = await createStepFromItem(db, LESSON_CONCEPT, 1);
    expect((await getItemInstance(db, served.itemInstanceId))?.templateId).toMatch(
      /^tpl_lesson_(check|predict)_/,
    );
  });

  it("content that changes after approval (a different hash) is a draft again and is not served", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const lesson = LESSON_REGISTRY[LESSON_ID]!;
    const approved = await detail(staff, "lesson", LESSON_ID);
    expect(
      (
        await decide(staff, "lesson", LESSON_ID, {
          decision: "approve",
          contentHash: approved.entry.contentHash,
        })
      ).status,
    ).toBe(200);

    const originalTitle = lesson.title;
    try {
      lesson.title = `${originalTitle} (edited)`;
      resetContentHashCache(); // content is immutable at runtime; this test edits it in place
      const changed = await detail(staff, "lesson", LESSON_ID);
      expect(changed.entry.contentHash).not.toBe(approved.entry.contentHash);
      expect(changed.entry.state).toBe("changed");

      // A decision made on the old content is refused.
      const stale = await decide(staff, "lesson", LESSON_ID, {
        decision: "approve",
        contentHash: approved.entry.contentHash,
      });
      expect(stale.status).toBe(409);
      expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
        "CONTENT_CHANGED",
      );

      asProduction();
      await expect(createStepFromItem(db, LESSON_CONCEPT, 1)).rejects.toBeDefined();
    } finally {
      lesson.title = originalTitle;
      resetContentHashCache();
    }
  });

  it("editing a template's source reverts its approval even when its output at the hashed seeds is unchanged (Session 13)", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const template = TEMPLATES.find((t) => t.conceptId === "MATH-FRAC-PART")!;
    const before = await detail(staff, "template", template.id);
    await decide(staff, "template", template.id, {
      decision: "approve",
      contentHash: before.entry.contentHash,
    });
    asProduction();
    await expect(createStepFromItem(db, "MATH-FRAC-PART", 1)).resolves.toBeDefined();

    // The edit: a comment added to the template's source file. The 40-seed output, id and version
    // are untouched; only the source hash the build step writes to the manifest changes.
    // The test edits the shipped manifest in place (its type is read-only for application code).
    const manifest = TEMPLATE_SOURCE_MANIFEST as {
      files: Record<string, string>;
      templates: Record<string, string>;
    };
    const file = manifest.templates[template.id]!;
    const source = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../../packages/content/src/templates", file),
      "utf8",
    );
    expect(sourceHash(source)).toBe(templateSourceHash(template.id));
    const edited = sourceHash(`${source}\n// reviewed wording note\n`);
    expect(edited).not.toBe(templateSourceHash(template.id));
    const original = manifest.files[file]!;
    try {
      manifest.files[file] = edited; // what the next build ships
      const after = await detail(staff, "template", template.id);
      expect(after.entry.contentHash).not.toBe(before.entry.contentHash);
      expect(after.entry.state).toBe("changed");
      expect(after.samples.map((x) => x.correctAnswer)).toEqual(
        before.samples.map((x) => x.correctAnswer),
      );
      await expect(createStepFromItem(db, "MATH-FRAC-PART", 1)).rejects.toMatchObject({
        message: "Practice for this topic is not available yet.",
      });
    } finally {
      manifest.files[file] = original;
    }
  });

  it("content hashes are memoized: computed once per process per content version, not per request (Session 13)", () => {
    const template = TEMPLATES.find((t) => t.conceptId === "MATH-FRAC-PART")!;
    const first = templateContentHash(template);
    const generate = vi.spyOn(template, "generate");
    try {
      expect(templateContentHash(template)).toBe(first);
      expect(generate).not.toHaveBeenCalled();
    } finally {
      generate.mockRestore();
    }
    const lesson = LESSON_REGISTRY[LESSON_ID]!;
    expect(lessonContentHash(lesson)).toBe(lessonContentHash(lesson));
  });

  it("needs changes keeps content unserved and requires a note", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const before = await detail(staff, "lesson", LESSON_ID);
    const noNote = await decide(staff, "lesson", LESSON_ID, {
      decision: "needs_changes",
      contentHash: before.entry.contentHash,
    });
    expect(noNote.status).toBe(400);
    const res = await decide(staff, "lesson", LESSON_ID, {
      decision: "needs_changes",
      contentHash: before.entry.contentHash,
      note: "The second choice is ambiguous.",
    });
    const after = (await res.json()) as ContentReviewDetail;
    expect(after.entry.state).toBe("needs_changes");
    expect(after.entry.decision?.note).toBe("The second choice is ambiguous.");
    asProduction();
    await expect(createStepFromItem(db, LESSON_CONCEPT, 1)).rejects.toBeDefined();
  });

  it("the queue groups every curated entry by course and concept with counts", async () => {
    const staff = await cookieFor(SEED_STAFF_ID);
    const res = await queueGet(req("/api/v1/admin/content-review", { cookie: staff }));
    const queue = (await res.json()) as ContentReviewQueue;
    const entries = queue.courses.flatMap((c) => c.concepts.flatMap((k) => k.entries));
    expect(entries.filter((e) => e.kind === "template")).toHaveLength(TEMPLATES.length);
    expect(entries.some((e) => e.kind === "lesson" && e.id === LESSON_ID)).toBe(true);
    expect(entries.some((e) => e.kind === "bank_item")).toBe(true);
    expect(queue.counts).toEqual({ reviewed: 0, draft: entries.length });
  });

  it("is staff-only: 401 anonymous, 403 learner and teacher, staff_admin allowed", async () => {
    const student = await cookieFor(SEED_STUDENT_ID);
    const teacher = await cookieFor(SEED_TEACHER_ID);
    const staff = await cookieFor(SEED_STAFF_ID);
    const hash = (await detail(staff, "lesson", LESSON_ID)).entry.contentHash;
    const calls: Array<[string, (cookie?: string) => Promise<Response>, number]> = [
      ["GET queue", (c) => queueGet(req("/api/v1/admin/content-review", { cookie: c })), 200],
      [
        "GET detail",
        (c) =>
          detailGet(
            req(detailPath("lesson", LESSON_ID), { cookie: c }),
            params("lesson", LESSON_ID),
          ),
        200,
      ],
      [
        "POST decision",
        (c) => decide(c ?? "", "lesson", LESSON_ID, { decision: "approve", contentHash: hash }),
        200,
      ],
    ];
    for (const [label, call, ok] of calls) {
      expect((await call()).status, `${label} anonymous`).toBe(401);
      expect((await call(student)).status, `${label} learner`).toBe(403);
      expect((await call(teacher)).status, `${label} teacher`).toBe(403);
      expect((await call(staff)).status, `${label} staff_admin`).toBe(ok);
    }
  });
});
