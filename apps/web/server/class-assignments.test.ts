import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditLog,
  cohorts,
  closeSqlClients,
  consentRecords,
  courses,
  courseTopics,
  eq,
  getDb,
  inArray,
  seedDatabase,
  studentState,
  teacherCohorts,
  users,
  worlds,
} from "@gaps/db";
import type { ClassAssignmentsResponse } from "@gaps/contracts";
import {
  GET as listHandler,
  POST as assignHandler,
} from "@/app/api/v1/teacher/cohorts/[id]/assignments/route";
import { DELETE as unassignHandler } from "@/app/api/v1/teacher/cohorts/[id]/assignments/[assignmentId]/route";
import { createAuthSession } from "./auth/session";
import { listAssignableCourses } from "./classes/assignments";
import { provisionMembership } from "./classes/membership";
import { listMyWorlds, patchWorld } from "./worlds/service";

import { answerUntilBelief } from "@/test/evidence";
/**
 * E5 (founder decision I6): teachers assign worlds and focus concepts to their class. Assignment,
 * late joiner, focus until demonstrated, unassign, and scoping (another teacher's class → 404).
 */

const db = getDb();
const SEEDED_COHORT = "coh_01J00000000000000000000001";
const tag = `${Date.now()}`;
const COHORT_A = `coh_asg_a_${tag}`;
const COHORT_B = `coh_asg_b_${tag}`;
const TEACHER_A = `usr_asg_ta_${tag}`;
const TEACHER_B = `usr_asg_tb_${tag}`;
const createdUsers: string[] = [TEACHER_A, TEACHER_B];
let seq = 0;
const LIST_COURSES = {
  catalogAi: `GEN-ASG-CAT-${tag}`,
  catalogAdult: `GEN-ASG-ADULT-${tag}`,
  typed: `GEN-ASG-TYPED-${tag}`,
} as const;

async function cookieFor(userId: string): Promise<string> {
  return `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;
}

function call(method: string, path: string, cookie: string, body?: unknown): Request {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function classLearner(cohortId: string): Promise<string> {
  seq += 1;
  const userId = `stu_asg_${tag}_${seq}`;
  createdUsers.push(userId);
  const [org] = await db
    .select({ orgId: cohorts.orgId })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId));
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    await tx.insert(users).values({
      id: userId,
      role: "student",
      orgId: org!.orgId,
      cohortId: null,
      displayName: `Assigned Learner ${seq}`,
      username: `asg_${tag}_${seq}`,
      pinHash: "hash",
      status: "active",
    });
    await provisionMembership(tx, { studentId: userId, cohortId, actorId: TEACHER_A });
  });
  await db.insert(studentState).values({ studentId: userId, stateVersion: 0, sparksTotal: 0 });
  await db.insert(consentRecords).values({
    id: `con_asg_${tag}_${seq}`,
    studentId: userId,
    scope: "core_learning",
    method: "school_paper",
    evidenceRef: "FORM-1",
    recordedBy: TEACHER_A,
    grantedAt: new Date(),
  });
  return userId;
}

async function worldFor(studentId: string, courseId: string) {
  const res = await listMyWorlds(studentId, db, { includeArchived: true });
  return res.worlds.find((w) => w.courseId === courseId);
}

describe("teachers assign worlds and focus concepts (E5, I6)", () => {
  let course: { courseId: string; concepts: { id: string }[] };

  beforeAll(async () => {
    await seedDatabase(db);
    const [seeded] = await db.select().from(cohorts).where(eq(cohorts.id, SEEDED_COHORT));
    await db.insert(cohorts).values([
      {
        id: COHORT_A,
        orgId: seeded!.orgId,
        name: `Assign A ${tag}`,
        grade: 6,
        joinCode: `AA${tag.slice(-6)}`,
      },
      {
        id: COHORT_B,
        orgId: seeded!.orgId,
        name: `Assign B ${tag}`,
        grade: 6,
        joinCode: `AB${tag.slice(-6)}`,
      },
    ]);
    await db.insert(users).values([
      {
        id: TEACHER_A,
        role: "teacher",
        orgId: seeded!.orgId,
        displayName: "Teacher A",
        status: "active",
      },
      {
        id: TEACHER_B,
        role: "teacher",
        orgId: seeded!.orgId,
        displayName: "Teacher B",
        status: "active",
      },
    ]);
    await db.insert(teacherCohorts).values([
      { teacherId: TEACHER_A, cohortId: COHORT_A },
      { teacherId: TEACHER_B, cohortId: COHORT_B },
    ]);
    const assignable = await listAssignableCourses(db);
    // The focus concept (concepts[1]) must be one a learner can demonstrate by answering (three
    // distinct items): curated fractions. Some science concepts have a single item today.
    const picked =
      assignable.find((c) => c.courseId === "MATH-FRACTIONS" && c.concepts.length >= 2) ??
      assignable.find((c) => c.concepts.length >= 2);
    expect(picked).toBeDefined();
    course = picked!;
  });

  afterAll(async () => {
    // Learners first (their consent rows name a teacher as recorder), then the teachers.
    await db.delete(users).where(
      inArray(
        users.id,
        createdUsers.filter((u) => u.startsWith("stu_")),
      ),
    );
    await db.delete(users).where(inArray(users.id, [TEACHER_A, TEACHER_B]));
    await db.delete(cohorts).where(inArray(cohorts.id, [COHORT_A, COHORT_B]));
    await db.delete(auditLog).where(inArray(auditLog.targetId, [COHORT_A, COHORT_B]));
    await db.delete(courses).where(inArray(courses.id, Object.values(LIST_COURSES)));
    await closeSqlClients();
  });

  it("assigns to every learner (existing worlds marked), late joiners get it, focus leads until demonstrated, no put-away, unassign keeps it", async () => {
    const fresh = await classLearner(COHORT_A);
    const hadIt = await classLearner(COHORT_A);
    await db.insert(worlds).values({
      id: `wld_asg_had_${tag}`,
      studentId: hadIt,
      courseId: course.courseId,
      origin: "browsed",
    });
    const focus = course.concepts[1]!.id;
    const teacher = await cookieFor(TEACHER_A);

    const res = await assignHandler(
      call("POST", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, teacher, {
        courseId: course.courseId,
        focusConceptId: focus,
      }),
      params(COHORT_A),
    );
    expect(res.status).toBe(201);
    const { assignment } = (await res.json()) as { assignment: { id: string } };

    const freshWorld = await worldFor(fresh, course.courseId);
    expect(freshWorld).toMatchObject({ origin: "class_assigned", assigned: true });
    const hadWorld = await worldFor(hadIt, course.courseId);
    expect(hadWorld).toMatchObject({ id: `wld_asg_had_${tag}`, origin: "browsed", assigned: true });

    // A learner who joins later gets it too.
    const late = await classLearner(COHORT_A);
    expect(await worldFor(late, course.courseId)).toMatchObject({ assigned: true });

    // Focus concept leads until demonstrated.
    expect(freshWorld?.next?.conceptId).toBe(focus);
    await answerUntilBelief(db, fresh, {
      worldId: freshWorld!.id,
      conceptId: focus,
      target: "demonstrated",
    });
    expect((await worldFor(fresh, course.courseId))?.next?.conceptId).not.toBe(focus);

    // A break is fine; putting it away is not while assigned.
    await expect(
      patchWorld(fresh, freshWorld!.id, { status: "archived" }, db),
    ).rejects.toMatchObject({
      code: "WORLD_ASSIGNED",
    });
    expect((await patchWorld(fresh, freshWorld!.id, { status: "paused" }, db)).status).toBe(
      "paused",
    );

    // Progress for the class: one row per learner.
    const listed = (await (
      await listHandler(
        call("GET", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, teacher),
        params(COHORT_A),
      )
    ).json()) as ClassAssignmentsResponse;
    const progress = listed.assignments.find((a) => a.id === assignment.id)!;
    expect(progress.learners.map((l) => l.studentId).sort()).toEqual([fresh, hadIt, late].sort());
    expect(progress.learners.find((l) => l.studentId === fresh)).toMatchObject({
      demonstrated: 1,
      focusDemonstrated: true,
    });

    // Unassign: the world stays as the learner's own and can be put away.
    const del = await unassignHandler(
      call("DELETE", `/api/v1/teacher/cohorts/${COHORT_A}/assignments/${assignment.id}`, teacher),
      { params: Promise.resolve({ id: COHORT_A, assignmentId: assignment.id }) },
    );
    expect(del.status).toBe(204);
    const kept = await worldFor(hadIt, course.courseId);
    expect(kept).toMatchObject({ id: `wld_asg_had_${tag}`, assigned: false });
    expect((await patchWorld(hadIt, kept!.id, { status: "archived" }, db)).status).toBe("archived");

    const audits = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.targetId, COHORT_A));
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(["class_world_assigned", "class_world_unassigned"]),
    );
  });

  it("teachers act only on their own classes: another teacher's class is 404, learners are refused", async () => {
    const otherTeacher = await cookieFor(TEACHER_B);
    const list = await listHandler(
      call("GET", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, otherTeacher),
      params(COHORT_A),
    );
    expect(list.status).toBe(404);
    const assign = await assignHandler(
      call("POST", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, otherTeacher, {
        courseId: course.courseId,
      }),
      params(COHORT_A),
    );
    expect(assign.status).toBe(404);

    // An assignment in class A cannot be removed through class B (or by teacher B).
    const own = await assignHandler(
      call("POST", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, await cookieFor(TEACHER_A), {
        courseId: course.courseId,
      }),
      params(COHORT_A),
    );
    const { assignment } = (await own.json()) as { assignment: { id: string } };
    const viaB = await unassignHandler(
      call(
        "DELETE",
        `/api/v1/teacher/cohorts/${COHORT_B}/assignments/${assignment.id}`,
        otherTeacher,
      ),
      { params: Promise.resolve({ id: COHORT_B, assignmentId: assignment.id }) },
    );
    expect(viaB.status).toBe(404);
    const byB = await unassignHandler(
      call(
        "DELETE",
        `/api/v1/teacher/cohorts/${COHORT_A}/assignments/${assignment.id}`,
        otherTeacher,
      ),
      { params: Promise.resolve({ id: COHORT_A, assignmentId: assignment.id }) },
    );
    expect(byB.status).toBe(404);

    const learner = await classLearner(COHORT_A);
    const asLearner = await listHandler(
      call("GET", `/api/v1/teacher/cohorts/${COHORT_A}/assignments`, await cookieFor(learner)),
      params(COHORT_A),
    );
    expect(asLearner.status).toBe(403);
  });

  it("the teacher's list: catalog courses in any category on the under-18 tier, AI-made labelled; never a learner's typed topic or an adult-tier topic (Session 3)", async () => {
    const rows = [
      { id: LIST_COURSES.catalogAi, createdFrom: "catalog", tier: "under_18" },
      { id: LIST_COURSES.catalogAdult, createdFrom: "catalog", tier: "adult" },
      { id: LIST_COURSES.typed, createdFrom: "student", tier: "under_18" },
    ] as const;
    for (const r of rows) {
      await db.insert(courses).values({
        id: r.id,
        kind: "generated",
        categoryId: "space",
        title: `Assign list ${r.id}`,
        studentTitle: `Assign list ${r.id}`,
        description: "Test course",
        icon: "leaf",
        status: "ready",
      });
      await db.insert(courseTopics).values({
        courseId: r.id,
        canonicalTitle: r.id,
        slug: r.id.toLowerCase(),
        createdFrom: r.createdFrom,
        policyTier: r.tier,
      });
    }
    const list = await listAssignableCourses(db);
    const ids = list.map((c) => c.courseId);
    expect(list.find((c) => c.courseId === LIST_COURSES.catalogAi)).toMatchObject({ aiMade: true });
    expect(ids).not.toContain(LIST_COURSES.catalogAdult);
    expect(ids).not.toContain(LIST_COURSES.typed);
    expect(list.find((c) => c.courseId === "MATH-FRACTIONS")).toMatchObject({ aiMade: false });
  });
});
