import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MockProvider,
  providerTermsEnv,
  type GenerateRequest,
  type GenerateResult,
  type LLMProvider,
} from "@gaps/ai";
import { ClassSettingsSchema, todayInKolkata } from "@gaps/contracts";
import {
  and,
  auditLog,
  authSessions,
  classMemberships,
  cohorts,
  consentRecords,
  eq,
  events,
  getDb,
  gte,
  inArray,
  jobs,
  llmCalls,
  studentState,
  teacherCohorts,
  topicChecks,
  typedTopicOutcomes,
  users,
  worlds,
} from "@gaps/db";
import { GET, POST } from "@/app/api/v1/teacher/cohorts/[id]/settings/route";
import { deleteCatalogRows } from "../test/catalog";
import { createAuthSession } from "./auth/session";
import { provisionMembership } from "./classes/membership";
import { catalogSearchOnlyFor } from "./explore/tier";
import { createWorldForStudent, whenCourseGenerationSettled } from "./worlds/service";

/**
 * Session 16 (A1): learners who are, or may be, under 13 in a class get the reviewed catalog and
 * their teacher's assignments, and no typed-topic generation, unless their teacher turns on
 * "Typed topics for under-13s" for that class.
 */

const db = getDb();
const SEEDED_COHORT = "coh_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const tag = `${Date.now()}`;
const COHORT_A = `coh_u13a_${tag}`;
const COHORT_B = `coh_u13b_${tag}`;
const TEACHER_A = `usr_u13_ta_${tag}`;
const TEACHER_B = `usr_u13_tb_${tag}`;
const students: string[] = [];
const sessionIds: string[] = [];
const generatedCourses: string[] = [];
const startedAt = new Date();
const env = {
  LLM_PROVIDER: "mock",
  LEARNER_AGE_POLICY: "open",
  AI_MONTHLY_BUDGET_INR: "1000000",
  ...providerTermsEnv("mock"),
} as Record<string, string | undefined>;

/** Counts every model call (gate, topic map, author, solvers, critic). */
class CountingProvider implements LLMProvider {
  readonly name = "mock" as const;
  readonly purposes: string[] = [];
  private readonly inner = new MockProvider();
  async generate<T>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
    this.purposes.push(req.purpose);
    return this.inner.generate(req);
  }
  moderate(text: string) {
    return this.inner.moderate(text);
  }
}

async function cookieFor(userId: string): Promise<string> {
  const { token } = await createAuthSession(userId, "personal", db);
  sessionIds.push(createHash("sha256").update(token).digest("hex"));
  return `gaps_session=${token}`;
}

/** A provisioned class learner of this age (null: no birth date), with AI consent. */
async function classLearner(cohortId: string, age: number | null, name: string): Promise<string> {
  const id = `stu_u13_${tag}_${name}`;
  students.push(id);
  const today = todayInKolkata();
  const month = today.month > 2 ? today.month - 2 : today.month + 10;
  const birthYear = age === null ? null : today.month > 2 ? today.year - age : today.year - age - 1;
  const [org] = await db
    .select({ orgId: cohorts.orgId })
    .from(cohorts)
    .where(eq(cohorts.id, cohortId));
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    await tx.insert(users).values({
      id,
      role: "student",
      orgId: org!.orgId,
      displayName: `Under13 ${name}`,
      username: `u13_${tag}_${name}`,
      pinHash: "hash",
      status: "active",
      birthYear,
      birthMonth: age === null ? null : month,
    });
    await provisionMembership(tx, { studentId: id, cohortId, actorId: TEACHER_A });
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0 });
  for (const scope of ["core_learning", "ai_free_text"] as const) {
    await db.insert(consentRecords).values({
      id: `con_u13_${tag}_${name}_${scope}`,
      studentId: id,
      scope,
      method: "school_paper",
      evidenceRef: "FORM-U13",
      recordedBy: TEACHER_A,
      grantedAt: new Date(),
    });
  }
  return id;
}

const typed = (studentId: string, provider: CountingProvider, topicText: string) =>
  createWorldForStudent(studentId, { topicText, origin: "typed" } as never, db, {
    provider,
    env,
  });

/** Types a topic and expects it to generate: the gate runs first and the world is made. */
async function expectGenerates(studentId: string, topicText: string): Promise<void> {
  const provider = new CountingProvider();
  const res = await typed(studentId, provider, topicText);
  expect(provider.purposes[0]).toBe("topic_gate");
  expect(res.gated).toBe(false);
  if (!res.gated) {
    generatedCourses.push(res.world.courseId);
    await whenCourseGenerationSettled(res.world.courseId);
  }
}

/** Types a topic and expects a refusal before any model call. */
async function expectNoGeneration(studentId: string, topicText: string): Promise<void> {
  const provider = new CountingProvider();
  await expect(typed(studentId, provider, topicText)).rejects.toMatchObject({ statusCode: 403 });
  expect(provider.purposes).toEqual([]);
}

const req = (method: string, cohortId: string, cookie?: string, body?: unknown) =>
  new Request(`http://localhost/api/v1/teacher/cohorts/${cohortId}/settings`, {
    method,
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost",
      ...(cookie ? { cookie } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("Session 16 (A1): under-13 class learners use the catalog", () => {
  let kidA = "";
  let unknownAgeA = "";
  let teenA = "";
  let kidB = "";

  beforeAll(async () => {
    const [seeded] = await db.select().from(cohorts).where(eq(cohorts.id, SEEDED_COHORT));
    const classSettings = {
      orgId: seeded!.orgId,
      grade: 7,
      aiEnabled: true,
      exploreEnabled: true,
      exploreRequestsEnabled: true,
    };
    await db.insert(cohorts).values([
      { id: COHORT_A, name: `Under13 A ${tag}`, joinCode: `UA${tag.slice(-6)}`, ...classSettings },
      { id: COHORT_B, name: `Under13 B ${tag}`, joinCode: `UB${tag.slice(-6)}`, ...classSettings },
    ]);
    await db.insert(users).values([
      {
        id: TEACHER_A,
        role: "teacher",
        orgId: seeded!.orgId,
        displayName: "U13 A",
        status: "active",
      },
      {
        id: TEACHER_B,
        role: "teacher",
        orgId: seeded!.orgId,
        displayName: "U13 B",
        status: "active",
      },
    ]);
    await db.insert(teacherCohorts).values([
      { teacherId: TEACHER_A, cohortId: COHORT_A },
      { teacherId: TEACHER_B, cohortId: COHORT_B },
    ]);
    kidA = await classLearner(COHORT_A, 11, "kida");
    unknownAgeA = await classLearner(COHORT_A, null, "unknowna");
    teenA = await classLearner(COHORT_A, 15, "teena");
    kidB = await classLearner(COHORT_B, 11, "kidb");
  });

  afterAll(async () => {
    if (sessionIds.length > 0) {
      await db.delete(authSessions).where(inArray(authSessions.id, sessionIds));
    }
    await db.delete(worlds).where(inArray(worlds.studentId, students));
    await db.delete(events).where(inArray(events.studentId, students));
    if (generatedCourses.length > 0) {
      await db.delete(jobs).where(
        inArray(
          jobs.dedupeKey,
          generatedCourses.map((c) => `author:${c}`),
        ),
      );
      await deleteCatalogRows(db, [], generatedCourses);
    }
    await db.delete(topicChecks).where(gte(topicChecks.createdAt, startedAt));
    await db.delete(llmCalls).where(gte(llmCalls.createdAt, startedAt));
    await db.delete(typedTopicOutcomes).where(gte(typedTopicOutcomes.createdAt, startedAt));
    await db.delete(auditLog).where(inArray(auditLog.targetId, [COHORT_A, COHORT_B]));
    await db.delete(consentRecords).where(inArray(consentRecords.studentId, students));
    await db.delete(classMemberships).where(inArray(classMemberships.studentId, students));
    await db.delete(studentState).where(inArray(studentState.studentId, students));
    await db.delete(users).where(inArray(users.id, students));
    await db.delete(teacherCohorts).where(inArray(teacherCohorts.cohortId, [COHORT_A, COHORT_B]));
    await db.delete(cohorts).where(inArray(cohorts.id, [COHORT_A, COHORT_B]));
    await db.delete(users).where(inArray(users.id, [TEACHER_A, TEACHER_B]));
  });

  it("one rule: in a class, under 13 (or unknown age) searches the catalog unless the class allows typed topics", () => {
    const inClass = (under13TypedTopics: boolean, catalogOnly = false) => ({
      kind: "provisioned" as const,
      cohort: { catalogOnly, under13TypedTopics } as never,
    });
    const today = todayInKolkata();
    const born = (age: number) => ({ birthYear: today.year - age - 1, birthMonth: today.month });
    const unknown = { birthYear: null, birthMonth: null };
    expect(catalogSearchOnlyFor(inClass(false), born(11), today)).toBe(true);
    expect(catalogSearchOnlyFor(inClass(false), unknown, today)).toBe(true);
    expect(catalogSearchOnlyFor(inClass(false), born(15), today)).toBe(false);
    expect(catalogSearchOnlyFor(inClass(true), born(11), today)).toBe(false);
    expect(catalogSearchOnlyFor(inClass(true), unknown, today)).toBe(false);
    // A catalog_only class searches the catalog whatever the setting or age.
    expect(catalogSearchOnlyFor(inClass(true, true), born(15), today)).toBe(true);
    // Without a class, nothing changes (A3).
    const none = { kind: "none" as const, cohort: null };
    expect(catalogSearchOnlyFor(none, born(11), today)).toBe(true);
    expect(catalogSearchOnlyFor(none, born(15), today)).toBe(false);
  });

  it("off (the default) blocks generation for under-13 class learners; teens still generate", async () => {
    await expectNoGeneration(kidA, "Volcanoes of Mars");
    await expectNoGeneration(unknownAgeA, "Volcanoes of Mars");
    await expectGenerates(teenA, "Tides of Neptune");
  });

  it("on (the teacher's switch, audit-logged) allows it for that class only", async () => {
    const teacherA = await cookieFor(TEACHER_A);
    const read = await GET(req("GET", COHORT_A, teacherA), params(COHORT_A));
    expect(ClassSettingsSchema.parse(await read.json())).toEqual({ under13TypedTopics: false });

    const on = await POST(
      req("POST", COHORT_A, teacherA, { under13TypedTopics: true }),
      params(COHORT_A),
    );
    expect(on.status).toBe(200);
    expect(ClassSettingsSchema.parse(await on.json())).toEqual({ under13TypedTopics: true });
    const audit = await db
      .select({ action: auditLog.action, actorId: auditLog.actorId, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(eq(auditLog.targetId, COHORT_A), eq(auditLog.action, "class_under13_typed_topics")),
      );
    expect(audit).toEqual([
      {
        action: "class_under13_typed_topics",
        actorId: TEACHER_A,
        metadata: { from: false, to: true },
      },
    ]);

    await expectGenerates(kidA, "Rings of Saturn");
    // The other class is unaffected.
    await expectNoGeneration(kidB, "Rings of Saturn");
    const [b] = await db
      .select({ under13TypedTopics: cohorts.under13TypedTopics })
      .from(cohorts)
      .where(eq(cohorts.id, COHORT_B));
    expect(b?.under13TypedTopics).toBe(false);

    // Off again: blocked again.
    const off = await POST(
      req("POST", COHORT_A, teacherA, { under13TypedTopics: false }),
      params(COHORT_A),
    );
    expect(off.status).toBe(200);
    await expectNoGeneration(kidA, "Moons of Jupiter");
  });

  it("is for the class's teachers and staff: 401 anonymous, 403 learner, 404 another teacher", async () => {
    const learner = await cookieFor(SEED_STUDENT_ID);
    const otherTeacher = await cookieFor(TEACHER_B);
    const teacherA = await cookieFor(TEACHER_A);
    const staff = await cookieFor(STAFF_ID);
    const body = { under13TypedTopics: false };
    const calls: Array<[string, (cookie?: string) => Promise<Response>]> = [
      ["GET", (c) => GET(req("GET", COHORT_A, c), params(COHORT_A))],
      ["POST", (c) => POST(req("POST", COHORT_A, c, body), params(COHORT_A))],
    ];
    for (const [label, call] of calls) {
      expect((await call()).status, `${label} anonymous`).toBe(401);
      expect((await call(learner)).status, `${label} learner`).toBe(403);
      expect((await call(otherTeacher)).status, `${label} another class's teacher`).toBe(404);
      expect((await call(teacherA)).status, `${label} the class's teacher`).toBe(200);
      expect((await call(staff)).status, `${label} staff`).toBe(200);
    }
    // A bad body is refused.
    const bad = await POST(
      req("POST", COHORT_A, teacherA, { under13TypedTopics: "yes" }),
      params(COHORT_A),
    );
    expect(bad.status).toBe(400);
  });
});
