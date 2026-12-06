import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MockProvider, providerTermsEnv } from "@gaps/ai";
import { CLASS_CODE_PATTERN, todayInKolkata, type StepDto } from "@gaps/contracts";
import {
  and,
  attempts,
  auditLog,
  categories,
  chapters,
  classMemberships,
  cohorts,
  conceptBeliefs,
  concepts,
  consentRecords,
  contentPacks,
  courses,
  createOrUnarchiveWorld,
  eq,
  events,
  featureFlags,
  findMembershipCacheMismatches,
  flags,
  getDb,
  hashPin,
  inArray,
  isNull,
  itemInstances,
  jobs,
  learningSessions,
  organizations,
  packItems,
  practiceStatus,
  sparksLedger,
  sql,
  studentState,
  teacherCohorts,
  topicChecks,
  userIdentities,
  users,
  verifyStudentReplay,
  worlds,
} from "@gaps/db";
import { format, makeUlid, type AnswerSpec } from "@gaps/domain";
import { POST as lookupHandler } from "@/app/api/v1/classes/lookup/route";
import { POST as joinHandler } from "@/app/api/v1/classes/join/route";
import { POST as leaveHandler } from "@/app/api/v1/classes/leave/route";
import { POST as noticeSeenHandler } from "@/app/api/v1/classes/notice/seen/route";
import { GET as meHandler } from "@/app/api/v1/me/route";
import {
  GET as teacherInviteGet,
  POST as teacherInvitePost,
} from "@/app/api/v1/teacher/cohorts/[id]/invite/route";
import { POST as teacherRemove } from "@/app/api/v1/teacher/cohorts/[id]/students/[studentId]/remove/route";
import {
  GET as adminInviteGet,
  POST as adminInvitePost,
} from "@/app/api/v1/admin/cohorts/[id]/invite/route";
import { POST as adminRemove } from "@/app/api/v1/admin/cohorts/[id]/students/[studentId]/remove/route";
import { GET as teacherCohortsHandler } from "@/app/api/v1/teacher/cohorts/route";
import { GET as teacherOverviewHandler } from "@/app/api/v1/teacher/cohorts/[id]/overview/route";
import { GET as teacherStudentHandler } from "@/app/api/v1/teacher/cohorts/[id]/students/[studentId]/route";
import { GET as teacherFlagsHandler } from "@/app/api/v1/teacher/flags/route";
import { GET as rosterHandler } from "@/app/api/v1/cohorts/[cohortId]/roster/route";
import { GET as evidenceHandler } from "@/app/api/v1/gapmap/[conceptId]/evidence/route";
import { POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { POST as startSessionHandler } from "@/app/api/v1/sessions/start/route";
import { POST as attemptHandler } from "@/app/api/v1/sessions/[sessionId]/attempt/route";
import { POST as advanceHandler } from "@/app/api/v1/sessions/[sessionId]/advance/route";
import {
  checkPlannerAiPermission,
  checkStudentAiPermission,
  createModelCaller,
} from "./ai/gateway";
import { assertCanAccessStudent } from "./auth/guard";
import { resolveLearnerSchool } from "./classes/school";
import { runTopicSafetyGate } from "./open-topic/topic-gate";
import { classCodeAddressLimiter, classCodeLearnerLimiter } from "./auth/rate-limit";
import { loginStudent } from "./auth/service";
import { createAuthSession } from "./auth/session";
import { cryptoRng } from "./auth/learner";
import { getLearnerClassContext } from "./classes/context";
import {
  CLASS_NOT_FOUND_MESSAGE,
  ClassJoinError,
  joinClass,
  leaveClass,
  manageClassInvite,
  provisionMembership,
} from "./classes/membership";
import { resolveStudentIntelContext } from "./intel/plan-store";
import { planForStudentWorld } from "./intel/planner";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { log } from "./log";
import { escalateLearner } from "./session/escalation";
import { classTeacherCohortFor } from "./classes/teacher-context";
import { aiMadeLabel } from "./copy";
import { submitItemDispute } from "./intel/disputes";
import messages from "@/messages/en.json" with { type: "json" };
import { createStepFromItem, deserializeAnswerSpec } from "./session/engine";
import { getItemInstance } from "@gaps/db";

import { projectStoredEvidence } from "@/test/evidence";
/**
 * Class join (Part 1): memberships, invite codes, join and leave, the stricter AI rule for
 * self-joined learners, and the teacher's school-subject scope.
 */

const db = getDb();
const tag = makeUlid(Date.now(), cryptoRng).slice(-8).toLowerCase();
const id = (prefix: string) => `${prefix}_${makeUlid(Date.now(), cryptoRng)}`;

const ORG = id("org");
const OTHER_ORG = id("org");
const COHORT_A = id("coh");
const COHORT_B = id("coh");
const COHORT_OTHER_ORG = id("coh");
const SCHOOL_COURSE = "MATH-FRACTIONS";
const SCHOOL_CONCEPT = "MATH-FRAC-EQUIV";

const created = {
  users: [] as string[],
  cohorts: [COHORT_A, COHORT_B, COHORT_OTHER_ORG],
  orgs: [ORG, OTHER_ORG],
  courses: [] as string[],
  chapters: [] as string[],
  concepts: [] as string[],
  items: [] as string[],
  packs: [] as string[],
};

function req(
  urlPath: string,
  opts: { method?: string; cookie?: string; body?: unknown; ip?: string } = {},
): Request {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  headers["x-forwarded-for"] = opts.ip ?? "10.9.0.1";
  return new Request(`http://localhost${urlPath}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const p1 = (cohortId: string) => ({ params: Promise.resolve({ id: cohortId }) });
const p2 = (cohortId: string, studentId: string) => ({
  params: Promise.resolve({ id: cohortId, studentId }),
});

async function cookieFor(userId: string): Promise<string> {
  return `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;
}

/** A stored (birthYear, birthMonth) whose derived age is `age` all this month. */
function birthFor(age: number): { birthYear: number; birthMonth: number } {
  const today = todayInKolkata();
  const month = today.month > 2 ? today.month - 2 : today.month + 10;
  const year = today.month > 2 ? today.year - age : today.year - age - 1;
  return { birthYear: year, birthMonth: month };
}

/** A self-signed-up learner (email or Google) with core consent, like /signup makes. */
async function selfLearner(opts: { google?: boolean; age?: number } = {}): Promise<string> {
  const userId = id("stu");
  created.users.push(userId);
  await db.insert(users).values({
    id: userId,
    role: "student",
    orgId: null,
    cohortId: null,
    displayName: opts.google ? "Google Learner" : "Email Learner",
    email: `cj-${userId.toLowerCase()}@example.test`,
    passwordHash: opts.google ? null : "scrypt$test",
    status: "active",
    ...birthFor(opts.age ?? 20),
  });
  await db.insert(studentState).values({ studentId: userId, stateVersion: 0, sparksTotal: 0 });
  await db.insert(consentRecords).values({
    id: id("con"),
    studentId: userId,
    scope: "core_learning",
    method: "self_online",
    evidenceRef: "signup-notice-v1+policy:open",
    recordedBy: userId,
    grantedAt: new Date(),
  });
  if (opts.google) {
    await db.insert(userIdentities).values({
      id: id("uid"),
      userId,
      provider: "google",
      providerSubject: `sub-${userId}`,
    });
  }
  return userId;
}

/** A staff-provisioned class student (class code + username + PIN), through the service. */
async function provisionedStudent(cohortId: string, username: string): Promise<string> {
  const userId = id("stu");
  created.users.push(userId);
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    await tx.insert(users).values({
      id: userId,
      role: "student",
      orgId: ORG,
      cohortId: null,
      displayName: `Class ${username}`,
      username,
      pinHash: hashPin("246810"),
      status: "active",
    });
    await provisionMembership(tx, { studentId: userId, cohortId, actorId: STAFF });
  });
  await db.insert(studentState).values({ studentId: userId, stateVersion: 0, sparksTotal: 0 });
  await db.insert(consentRecords).values({
    id: id("con"),
    studentId: userId,
    scope: "core_learning",
    method: "school_paper",
    evidenceRef: "FORM-1",
    recordedBy: STAFF,
    grantedAt: new Date(),
  });
  return userId;
}

const TEACHER_A = id("usr");
const TEACHER_B = id("usr");
const STAFF = id("usr");
const STAFF_OTHER_ORG = id("usr");

async function enableJoining(cohortId: string): Promise<string> {
  const staff = await staffPrincipal();
  const invite = await manageClassInvite(staff, cohortId, "enable", db);
  return invite.inviteCode!;
}

async function staffPrincipal() {
  return {
    userId: STAFF,
    role: "staff_admin" as const,
    displayName: "Staff",
    username: null,
    email: null,
    orgId: ORG,
    cohortId: null,
    status: "active" as const,
    consents: [],
  };
}

async function activeMemberships(studentId: string) {
  return db
    .select()
    .from(classMemberships)
    .where(and(eq(classMemberships.studentId, studentId), isNull(classMemberships.endedAt)));
}

async function expectCacheInStep(studentIds: readonly string[]) {
  expect(await findMembershipCacheMismatches(db, studentIds)).toEqual([]);
}

const savedFlags = new Map<string, unknown>();
async function setFlag(key: string, value: Record<string, unknown>) {
  if (!savedFlags.has(key)) {
    const [row] = await db
      .select({ value: featureFlags.value })
      .from(featureFlags)
      .where(eq(featureFlags.key, key));
    savedFlags.set(key, row?.value ?? null);
  }
  await db
    .insert(featureFlags)
    .values({ key, value, updatedBy: STAFF })
    .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: STAFF } });
}

beforeAll(async () => {
  await db.insert(organizations).values([
    { id: ORG, name: `Hill School ${tag}`, region: "IN" },
    { id: OTHER_ORG, name: `River School ${tag}`, region: "IN" },
  ]);
  const joinCodeBase = tag.slice(-4).toUpperCase();
  await db.insert(cohorts).values([
    { id: COHORT_A, orgId: ORG, name: `9B ${tag}`, grade: 9, joinCode: `JA${joinCodeBase}` },
    { id: COHORT_B, orgId: ORG, name: `10C ${tag}`, grade: 10, joinCode: `JB${joinCodeBase}` },
    {
      id: COHORT_OTHER_ORG,
      orgId: OTHER_ORG,
      name: `8A ${tag}`,
      grade: 8,
      joinCode: `JC${joinCodeBase}`,
    },
  ]);
  created.users.push(TEACHER_A, TEACHER_B, STAFF, STAFF_OTHER_ORG);
  await db.insert(users).values([
    {
      id: TEACHER_A,
      role: "teacher",
      orgId: ORG,
      displayName: "Teacher A",
      email: `ta-${tag}@example.test`,
      status: "active",
    },
    {
      id: TEACHER_B,
      role: "teacher",
      orgId: ORG,
      displayName: "Teacher B",
      email: `tb-${tag}@example.test`,
      status: "active",
    },
    {
      id: STAFF,
      role: "staff_admin",
      orgId: ORG,
      displayName: "Staff",
      email: `staff-${tag}@example.test`,
      status: "active",
    },
    {
      id: STAFF_OTHER_ORG,
      role: "staff_admin",
      orgId: OTHER_ORG,
      displayName: "Other Staff",
      email: `staff2-${tag}@example.test`,
      status: "active",
    },
  ]);
  await db.insert(teacherCohorts).values([
    { teacherId: TEACHER_A, cohortId: COHORT_A },
    { teacherId: TEACHER_B, cohortId: COHORT_B },
  ]);
  classCodeLearnerLimiter.reset();
  classCodeAddressLimiter.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
  classCodeLearnerLimiter.reset();
  classCodeAddressLimiter.reset();
});

afterAll(async () => {
  for (const [key, value] of savedFlags) {
    if (value === null) await db.delete(featureFlags).where(eq(featureFlags.key, key));
    else
      await db
        .update(featureFlags)
        .set({ value: value as Record<string, unknown> })
        .where(eq(featureFlags.key, key));
  }
  if (created.users.length > 0) {
    await db.delete(jobs).where(inArray(sql`${jobs.payload}->>'studentId'`, created.users));
    await db.delete(auditLog).where(inArray(auditLog.actorId, created.users));
    await db.delete(flags).where(inArray(flags.studentId, created.users));
    await db.delete(consentRecords).where(
      sql`${consentRecords.studentId} IN (${sql.join(
        created.users.map((u) => sql`${u}`),
        sql`, `,
      )}) OR ${consentRecords.recordedBy} IN (${sql.join(
        created.users.map((u) => sql`${u}`),
        sql`, `,
      )}) OR ${consentRecords.revokedBy} IN (${sql.join(
        created.users.map((u) => sql`${u}`),
        sql`, `,
      )})`,
    );
    await db.delete(users).where(inArray(users.id, created.users));
  }
  if (created.items.length > 0)
    await db.delete(itemInstances).where(inArray(itemInstances.id, created.items));
  // Items the engine made on the test's generated concepts (F4 builds a real step).
  if (created.concepts.length > 0)
    await db.delete(itemInstances).where(inArray(itemInstances.conceptId, created.concepts));
  if (created.packs.length > 0) {
    await db.delete(packItems).where(inArray(packItems.packId, created.packs));
    await db.delete(contentPacks).where(inArray(contentPacks.id, created.packs));
  }
  if (created.concepts.length > 0)
    await db.delete(concepts).where(inArray(concepts.id, created.concepts));
  if (created.chapters.length > 0)
    await db.delete(chapters).where(inArray(chapters.id, created.chapters));
  if (created.courses.length > 0)
    await db.delete(courses).where(inArray(courses.id, created.courses));
  await db.delete(cohorts).where(inArray(cohorts.id, created.cohorts));
  await db.delete(organizations).where(inArray(organizations.id, created.orgs));
});

describe("migration 0009: memberships backfill", () => {
  const sqlText = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../packages/db/migrations/0009_class_memberships.sql"),
    "utf8",
  );
  const backfill = sqlText.slice(sqlText.lastIndexOf("--> statement-breakpoint") + 24);

  it("gives a student with a class and no membership one provisioned row joined at created_at; running it again adds nothing", async () => {
    const legacy = id("stu");
    created.users.push(legacy);
    const createdAt = new Date("2026-06-01T04:30:00.000Z");
    await db.insert(users).values({
      id: legacy,
      role: "student",
      orgId: ORG,
      cohortId: COHORT_B,
      displayName: "Legacy",
      username: `legacy_${tag}`,
      pinHash: "hash",
      status: "active",
      createdAt,
    });

    await db.execute(sql.raw(backfill));
    const rows = await db
      .select()
      .from(classMemberships)
      .where(eq(classMemberships.studentId, legacy));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ cohortId: COHORT_B, source: "provisioned", endedAt: null });
    expect(rows[0]!.joinedAt.toISOString()).toBe(createdAt.toISOString());
    expect(rows[0]!.id).toMatch(/^cmb_[0-9A-HJKMNP-TV-Z]{26}$/);

    const count = async () =>
      (
        (await db.execute(
          sql`SELECT count(*)::int AS n FROM class_memberships`,
        )) as unknown as Array<{
          n: number;
        }>
      )[0]!.n;
    const before = await count();
    await db.execute(sql.raw(backfill));
    expect(await count()).toBe(before);
    await expectCacheInStep([legacy]);
  });

  it("the seeded class students each have one active provisioned membership matching the cache", async () => {
    const seeded = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.cohortId, "coh_01J00000000000000000000001"));
    expect(seeded.length).toBeGreaterThan(0);
    await expectCacheInStep(seeded.map((s) => s.id));
  });
});

describe("authorization matrix for every new endpoint × role", () => {
  it("allows only the right roles, and 404s other classes' and students' ids", async () => {
    const code = await enableJoining(COHORT_A);
    await manageClassInvite(
      { ...(await staffPrincipal()), orgId: OTHER_ORG, userId: STAFF_OTHER_ORG },
      COHORT_OTHER_ORG,
      "enable",
      db,
    );
    const provisioned = await provisionedStudent(COHORT_A, `prov_${tag}`);
    const provisionedB = await provisionedStudent(COHORT_B, `provb_${tag}`);
    const email = await selfLearner();
    const google = await selfLearner({ google: true });
    const joiner = await selfLearner();
    await joinClass(joiner, code, db);

    const roles = {
      provisioned: await cookieFor(provisioned),
      email: await cookieFor(email),
      google: await cookieFor(google),
      teacherOfClass: await cookieFor(TEACHER_A),
      teacherOfOther: await cookieFor(TEACHER_B),
      staff: await cookieFor(STAFF),
      staffOtherOrg: await cookieFor(STAFF_OTHER_ORG),
      anonymous: "",
    } as const;
    type Role = keyof typeof roles;

    const status = async (call: (cookie: string) => Promise<Response>, role: Role) =>
      (await call(roles[role])).status;

    const matrix: Array<{
      label: string;
      call: (cookie: string) => Promise<Response>;
      expected: Record<Role, number>;
    }> = [
      {
        label: "POST /classes/lookup",
        call: (cookie) => lookupHandler(req("/api/v1/classes/lookup", { cookie, body: { code } })),
        expected: {
          provisioned: 403,
          email: 200,
          google: 200,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 403,
          staffOtherOrg: 403,
          anonymous: 401,
        },
      },
      {
        label: "POST /classes/join (non-learner roles)",
        call: (cookie) => joinHandler(req("/api/v1/classes/join", { cookie, body: { code } })),
        expected: {
          provisioned: 403,
          email: 200,
          google: 200,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 403,
          staffOtherOrg: 403,
          anonymous: 401,
        },
      },
      {
        label: "GET /me",
        call: (cookie) => meHandler(req("/api/v1/me", { cookie })),
        expected: {
          provisioned: 200,
          email: 200,
          google: 200,
          teacherOfClass: 200,
          teacherOfOther: 200,
          staff: 200,
          staffOtherOrg: 200,
          anonymous: 401,
        },
      },
      {
        label: "GET /teacher/cohorts/{id}/invite",
        call: (cookie) =>
          teacherInviteGet(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/invite`, { cookie }),
            p1(COHORT_A),
          ),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 200,
          teacherOfOther: 404,
          staff: 200,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "POST /teacher/cohorts/{id}/invite",
        call: (cookie) =>
          teacherInvitePost(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/invite`, {
              cookie,
              body: { action: "enable" },
            }),
            p1(COHORT_A),
          ),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 200,
          teacherOfOther: 404,
          staff: 200,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "GET /admin/cohorts/{id}/invite",
        call: (cookie) =>
          adminInviteGet(req(`/api/v1/admin/cohorts/${COHORT_A}/invite`, { cookie }), p1(COHORT_A)),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 200,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "POST /admin/cohorts/{id}/invite",
        call: (cookie) =>
          adminInvitePost(
            req(`/api/v1/admin/cohorts/${COHORT_A}/invite`, { cookie, body: { action: "enable" } }),
            p1(COHORT_A),
          ),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 200,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "POST /teacher/cohorts/{id}/students/{studentId}/remove (non-removing roles)",
        call: (cookie) =>
          teacherRemove(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${joiner}/remove`, {
              cookie,
              body: {},
            }),
            p2(COHORT_A, joiner),
          ),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 204,
          teacherOfOther: 404,
          staff: 204,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "POST /admin/cohorts/{id}/students/{studentId}/remove",
        call: (cookie) =>
          adminRemove(
            req(`/api/v1/admin/cohorts/${COHORT_A}/students/${joiner}/remove`, {
              cookie,
              body: {},
            }),
            p2(COHORT_A, joiner),
          ),
        expected: {
          provisioned: 403,
          email: 403,
          google: 403,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 204,
          staffOtherOrg: 404,
          anonymous: 401,
        },
      },
      {
        label: "POST /classes/notice/seen",
        call: (cookie) =>
          noticeSeenHandler(req("/api/v1/classes/notice/seen", { cookie, body: {} })),
        expected: {
          provisioned: 204,
          email: 204,
          google: 204,
          teacherOfClass: 403,
          teacherOfOther: 403,
          staff: 403,
          staffOtherOrg: 403,
          anonymous: 401,
        },
      },
    ];

    for (const row of matrix) {
      for (const role of Object.keys(roles) as Role[]) {
        const expected = row.expected[role];
        // State-changing successes are checked once below, where their effects are asserted.
        if (expected === 204 && row.label.includes("remove")) continue;
        if (expected === 200 && row.label.startsWith("POST /classes/join")) continue;
        expect(await status(row.call, role), `${row.label} as ${role}`).toBe(expected);
      }
    }

    // POST /classes/leave: provisioned → NOT_SELF_JOINED; not in a class → 404; staff roles → 403.
    const leave = (cookie: string) =>
      leaveHandler(req("/api/v1/classes/leave", { cookie, body: {} }));
    const provLeave = await leave(roles.provisioned);
    expect(provLeave.status).toBe(403);
    expect(((await provLeave.json()) as { error: { code: string } }).error.code).toBe(
      "NOT_SELF_JOINED",
    );
    expect((await leave(roles.email)).status).toBe(404);
    for (const r of ["teacherOfClass", "teacherOfOther", "staff", "staffOtherOrg"] as const) {
      expect((await leave(roles[r])).status, `leave as ${r}`).toBe(403);
    }
    expect((await leave("")).status).toBe(401);

    // A provisioned student cannot use join either, with the specific code.
    const provJoin = await joinHandler(
      req("/api/v1/classes/join", { cookie: roles.provisioned, body: { code } }),
    );
    expect(((await provJoin.json()) as { error: { code: string } }).error.code).toBe(
      "NOT_SELF_SIGNUP",
    );

    // IDOR: another class's student through this class's path, and another org's class.
    expect(
      (
        await teacherRemove(
          req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${provisionedB}/remove`, {
            cookie: roles.teacherOfClass,
            body: {},
          }),
          p2(COHORT_A, provisionedB),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await teacherRemove(
          req(`/api/v1/teacher/cohorts/${COHORT_B}/students/${joiner}/remove`, {
            cookie: roles.teacherOfClass,
            body: {},
          }),
          p2(COHORT_B, joiner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await adminInviteGet(
          req(`/api/v1/admin/cohorts/${COHORT_OTHER_ORG}/invite`, { cookie: roles.staff }),
          p1(COHORT_OTHER_ORG),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await adminRemove(
          req(`/api/v1/admin/cohorts/${COHORT_A}/students/${id("stu")}/remove`, {
            cookie: roles.staff,
            body: {},
          }),
          p2(COHORT_A, "stu_missing"),
        )
      ).status,
    ).toBe(404);

    // The teacher may remove a self-joined student (204) but not a provisioned one.
    const teacherProv = await teacherRemove(
      req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${provisioned}/remove`, {
        cookie: roles.teacherOfClass,
        body: {},
      }),
      p2(COHORT_A, provisioned),
    );
    expect(teacherProv.status).toBe(403);
    expect(((await teacherProv.json()) as { error: { code: string } }).error.code).toBe(
      "PROVISIONED_STAFF_ONLY",
    );
    expect(
      (
        await teacherRemove(
          req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${joiner}/remove`, {
            cookie: roles.teacherOfClass,
            body: {},
          }),
          p2(COHORT_A, joiner),
        )
      ).status,
    ).toBe(204);
    expect(await activeMemberships(joiner)).toHaveLength(0);

    // Staff may remove a provisioned student; their PIN sign-in then has no class.
    expect(
      (
        await adminRemove(
          req(`/api/v1/admin/cohorts/${COHORT_B}/students/${provisionedB}/remove`, {
            cookie: roles.staff,
            body: {},
          }),
          p2(COHORT_B, provisionedB),
        )
      ).status,
    ).toBe(204);
    await expectCacheInStep([provisioned, provisionedB, email, google, joiner]);

    // GET /me carries the class for class learners only.
    const meProv = (await (
      await meHandler(req("/api/v1/me", { cookie: roles.provisioned }))
    ).json()) as {
      user: { class?: { name: string; schoolName: string; canLeave: boolean } };
    };
    expect(meProv.user.class).toEqual({
      name: `9B ${tag}`,
      schoolName: `Hill School ${tag}`,
      canLeave: false,
    });
    const meEmail = (await (
      await meHandler(req("/api/v1/me", { cookie: roles.email }))
    ).json()) as {
      user: { class?: unknown };
    };
    expect(meEmail.user.class).toBeUndefined();
  });
});

describe("join, leave, rejoin, codes and limits", () => {
  it("join → leave → join again; ALREADY_IN_CLASS; one generic CLASS_NOT_FOUND for unknown, disabled and rotated codes", async () => {
    const code = await enableJoining(COHORT_B);
    const learner = await selfLearner({ google: true });
    const cookie = await cookieFor(learner);

    const unknown = await lookupHandler(
      req("/api/v1/classes/lookup", { cookie, body: { code: "ZZZZZ2" } }),
    );
    expect(unknown.status).toBe(404);
    const unknownBody = (await unknown.json()) as { error: { code: string; message: string } };
    expect(unknownBody.error).toEqual({
      code: "CLASS_NOT_FOUND",
      message: CLASS_NOT_FOUND_MESSAGE,
      messageKey: "serverErrors.classNotFound",
    });

    const preview = await lookupHandler(
      req("/api/v1/classes/lookup", { cookie, body: { code: code.toLowerCase() } }),
    );
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      className: `10C ${tag}`,
      schoolName: `Hill School ${tag}`,
      grade: 10,
    });
    expect(await activeMemberships(learner)).toHaveLength(0);

    const joined = await joinHandler(req("/api/v1/classes/join", { cookie, body: { code } }));
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({
      class: { name: `10C ${tag}`, schoolName: `Hill School ${tag}`, grade: 10 },
    });
    const [m1] = await activeMemberships(learner);
    expect(m1).toMatchObject({ cohortId: COHORT_B, source: "self_join" });
    await expectCacheInStep([learner]);
    expect((await getLearnerClassContext(learner, db)).kind).toBe("self_join");

    const [sharing] = await db
      .select()
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, learner),
          eq(consentRecords.scope, "class_sharing"),
          isNull(consentRecords.revokedAt),
        ),
      );
    expect(sharing).toMatchObject({
      method: "self_online",
      evidenceRef: `class-join-notice-v1+cohort:${COHORT_B}+policy:open`,
    });
    const joinedEvents = await db
      .select()
      .from(events)
      .where(and(eq(events.studentId, learner), eq(events.type, "class_joined")));
    expect(joinedEvents).toHaveLength(1);
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, learner), eq(auditLog.action, "class_joined")));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain(code);

    const again = await joinHandler(req("/api/v1/classes/join", { cookie, body: { code } }));
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe(
      "ALREADY_IN_CLASS",
    );

    const me = (await (await meHandler(req("/api/v1/me", { cookie }))).json()) as {
      user: { class?: { canLeave: boolean } };
    };
    expect(me.user.class?.canLeave).toBe(true);

    expect((await leaveHandler(req("/api/v1/classes/leave", { cookie, body: {} }))).status).toBe(
      204,
    );
    expect(await activeMemberships(learner)).toHaveLength(0);
    await expectCacheInStep([learner]);
    const [ended] = await db.select().from(classMemberships).where(eq(classMemberships.id, m1!.id));
    expect(ended).toMatchObject({ endReason: "left", endedBy: learner });

    // Rejoin: a new membership row.
    expect(
      (await joinHandler(req("/api/v1/classes/join", { cookie, body: { code } }))).status,
    ).toBe(200);
    const all = await db
      .select()
      .from(classMemberships)
      .where(eq(classMemberships.studentId, learner));
    expect(all).toHaveLength(2);
    expect((await activeMemberships(learner))[0]!.id).not.toBe(m1!.id);
    expect((await leaveHandler(req("/api/v1/classes/leave", { cookie, body: {} }))).status).toBe(
      204,
    );

    // Disabled code: same answer as unknown.
    await manageClassInvite(await staffPrincipal(), COHORT_B, "disable", db);
    const disabled = await lookupHandler(req("/api/v1/classes/lookup", { cookie, body: { code } }));
    expect(disabled.status).toBe(404);
    expect(await disabled.json()).toEqual(unknownBody);

    // Rotated code: the old one gets the same answer as unknown.
    await manageClassInvite(await staffPrincipal(), COHORT_B, "enable", db);
    const rotated = await manageClassInvite(await staffPrincipal(), COHORT_B, "rotate", db);
    expect(rotated.inviteCode).not.toBe(code);
    expect(rotated.inviteCode).toMatch(CLASS_CODE_PATTERN);
    const old = await joinHandler(req("/api/v1/classes/join", { cookie, body: { code } }));
    expect(old.status).toBe(404);
    expect(await old.json()).toEqual(unknownBody);
  });

  it("after a rotate the old invite code fails and PIN sign-in with the unchanged join_code still works", async () => {
    const before = await enableJoining(COHORT_A);
    const [cohortBefore] = await db.select().from(cohorts).where(eq(cohorts.id, COHORT_A));
    const username = `pin_${tag}`;
    await provisionedStudent(COHORT_A, username);

    const after = await manageClassInvite(await staffPrincipal(), COHORT_A, "rotate", db);
    expect(after.inviteCode).not.toBe(before);
    expect(after.joinUrl).toMatch(new RegExp(`/join/${after.inviteCode}$`));
    const [cohortAfter] = await db.select().from(cohorts).where(eq(cohorts.id, COHORT_A));
    expect(cohortAfter!.joinCode).toBe(cohortBefore!.joinCode);
    expect(cohortAfter!.inviteCode).not.toBe(cohortAfter!.joinCode);
    expect(cohortAfter!.inviteCodeRotatedAt).not.toBeNull();

    const learner = await selfLearner();
    await expect(joinClass(learner, before, db)).rejects.toMatchObject({
      code: "CLASS_NOT_FOUND",
    });
    const login = await loginStudent(
      { joinCode: cohortAfter!.joinCode, username, pin: "246810", deviceKind: "shared" },
      db,
    );
    expect(login.user.username).toBe(username);
  });

  it("a full class answers CLASS_FULL", async () => {
    const code = await enableJoining(COHORT_A);
    const members = (
      await db
        .select({ id: classMemberships.id })
        .from(classMemberships)
        .where(and(eq(classMemberships.cohortId, COHORT_A), isNull(classMemberships.endedAt)))
    ).length;
    const learner = await selfLearner();
    await expect(
      joinClass(learner, code, db, { CLASS_MAX_LEARNERS: String(members) }),
    ).rejects.toMatchObject({ code: "CLASS_FULL", statusCode: 409 });
    expect(await activeMemberships(learner)).toHaveLength(0);
  });

  it("two parallel joins by the same learner leave exactly one active membership", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    const results = await Promise.allSettled([
      joinClass(learner, code, db),
      joinClass(learner, code, db),
      joinClass(learner, code, db),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) {
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(ClassJoinError);
        expect((r.reason as ClassJoinError).code).toBe("ALREADY_IN_CLASS");
      }
    }
    expect(await activeMemberships(learner)).toHaveLength(1);
    await expectCacheInStep([learner]);
    await leaveClass(learner, db);
  });

  it("the limiter refuses the 11th failed code for a learner, ignores successful lookups, caps an address at 30, and never logs the code", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    const cookie = await cookieFor(learner);
    const logged: string[] = [];
    for (const level of ["info", "warn", "error"] as const) {
      vi.spyOn(log, level).mockImplementation((event, meta) => {
        logged.push(JSON.stringify({ event, meta }));
      });
    }
    const typo = (i: number) => `QQQQ${"23456789ABCDEFGH"[i]}${"23456789"[i % 8]}`;
    const lookup = (c: string, ip = "10.9.0.2") =>
      lookupHandler(req("/api/v1/classes/lookup", { cookie, body: { code: c }, ip }));

    for (let i = 0; i < 9; i++) expect((await lookup(typo(i))).status).toBe(404);
    for (let i = 0; i < 5; i++) expect((await lookup(code)).status).toBe(200);
    expect((await lookup(typo(9))).status).toBe(404);
    const limited = await lookup(typo(10));
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { error: { code: string } }).error.code).toBe("RATE_LIMITED");
    // Join shares the limiter, and even a good code waits.
    expect(
      (await joinHandler(req("/api/v1/classes/join", { cookie, body: { code }, ip: "10.9.0.2" })))
        .status,
    ).toBe(429);

    for (const typed of [code, typo(0), typo(9), typo(10)]) {
      expect(logged.join("\n")).not.toContain(typed);
    }

    // Address limit: 30 failed codes from one address, whoever sends them.
    classCodeLearnerLimiter.reset();
    classCodeAddressLimiter.reset();
    const sharedIp = "10.9.0.3";
    for (let n = 0; n < 3; n++) {
      const other = await cookieFor(await selfLearner());
      for (let i = 0; i < 10; i++) {
        const res = await lookupHandler(
          req("/api/v1/classes/lookup", { cookie: other, body: { code: typo(i) }, ip: sharedIp }),
        );
        expect(res.status).toBe(404);
      }
    }
    const fresh = await cookieFor(await selfLearner());
    expect(
      (
        await lookupHandler(
          req("/api/v1/classes/lookup", { cookie: fresh, body: { code }, ip: sharedIp }),
        )
      ).status,
    ).toBe(429);
  });
});

// ---------------------------------------------------------------------------------------------
// Real learning data for the "nothing else changes" checks.

function correctAnswer(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "rational":
      return format(spec.value, spec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return spec.value.toString();
    case "decimal": {
      if (spec.value.n % spec.value.d === 0n) return (spec.value.n / spec.value.d).toString();
      return String(Number(spec.value.n) / Number(spec.value.d));
    }
    case "comparison":
    case "choice":
      return spec.value;
    case "order":
      return spec.value.map((r) => format(r, "improper")).join(", ");
  }
}

/** Adds a school world and answers a few items through the real session engine. */
async function learnInSchoolWorld(cookie: string): Promise<string> {
  const worldRes = await createWorldHandler(
    req("/api/v1/worlds", { cookie, body: { courseId: SCHOOL_COURSE, origin: "suggested" } }),
  );
  expect(worldRes.status).toBe(201);
  const worldId = ((await worldRes.json()) as { world: { id: string } }).world.id;
  const start = await startSessionHandler(
    req("/api/v1/sessions/start", {
      cookie,
      body: { mode: "learn", worldId, focusConceptId: SCHOOL_CONCEPT, budgetS: 900 },
    }),
  );
  expect(start.status).toBe(201);
  const body = (await start.json()) as { session: { id: string }; initialStep: StepDto };
  const sessionId = body.session.id;
  let step: StepDto | null = body.initialStep;
  for (let answered = 0; answered < 3 && step;) {
    const item = extractItemViewFromStep(step);
    if (!item) {
      const adv = await advanceHandler(
        req(`/api/v1/sessions/${sessionId}/advance`, { cookie, body: {} }),
        { params: Promise.resolve({ sessionId }) },
      );
      step = ((await adv.json()) as { step: StepDto }).step;
      continue;
    }
    const stored = await getItemInstance(db, item.id);
    const res = await attemptHandler(
      req(`/api/v1/sessions/${sessionId}/attempt`, {
        cookie,
        body: {
          clientAttemptId: crypto.randomUUID(),
          itemInstanceId: item.id,
          rawAnswer: correctAnswer(deserializeAnswerSpec(stored!.answer)),
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1500,
        },
      }),
      { params: Promise.resolve({ sessionId }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { nextStep?: StepDto | null; sessionCompleted?: boolean };
    answered += 1;
    step = json.sessionCompleted ? null : (json.nextStep ?? null);
  }
  return sessionId;
}

async function learnerSnapshot(studentId: string) {
  const [beliefs, worldRows, sparks, attemptRows, practice] = await Promise.all([
    db
      .select()
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, studentId))
      .orderBy(conceptBeliefs.conceptId),
    db.select().from(worlds).where(eq(worlds.studentId, studentId)).orderBy(worlds.id),
    db
      .select()
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, studentId))
      .orderBy(sparksLedger.id),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(attempts)
      .where(eq(attempts.studentId, studentId)),
    db.select().from(practiceStatus).where(eq(practiceStatus.studentId, studentId)),
  ]);
  const replay = await verifyStudentReplay(studentId, db);
  return {
    beliefs,
    worlds: worldRows.map((w) => ({ ...w, lastOpenedAt: null })),
    sparks,
    attempts: attemptRows[0]!.n,
    practice,
    replayOk: replay.ok,
    replayMismatches: replay.mismatches,
  };
}

describe("after leave or remove", () => {
  it("the teacher gets 404, needs_teacher flags close (safety stays), class_sharing ends; beliefs, worlds and Sparks are unchanged", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner({ google: true });
    const cookie = await cookieFor(learner);
    await joinClass(learner, code, db);
    const sessionId = await learnInSchoolWorld(cookie);

    const needsTeacher = id("flg");
    const safety = id("flg");
    await db.insert(flags).values([
      {
        id: needsTeacher,
        cohortId: COHORT_A,
        studentId: learner,
        kind: "needs_teacher",
        sourceType: "learning_session",
        sourceId: sessionId,
        summary: "Asked for help",
        status: "open",
      },
      {
        id: safety,
        cohortId: COHORT_A,
        studentId: learner,
        kind: "safety",
        sourceType: "topic_gate",
        sourceId: id("tck"),
        summary: "Safety check",
        status: "open",
      },
    ]);

    const teacherCookie = await cookieFor(TEACHER_A);
    const detail = () =>
      teacherStudentHandler(
        req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${learner}`, { cookie: teacherCookie }),
        p2(COHORT_A, learner),
      );
    expect((await detail()).status).toBe(200);

    const before = await learnerSnapshot(learner);
    expect(before.attempts).toBeGreaterThan(0);
    expect(before.sparks.length).toBeGreaterThan(0);
    expect(before.replayOk).toBe(true);

    expect((await leaveHandler(req("/api/v1/classes/leave", { cookie, body: {} }))).status).toBe(
      204,
    );

    expect((await detail()).status).toBe(404);
    const [nt] = await db.select().from(flags).where(eq(flags.id, needsTeacher));
    expect(nt).toMatchObject({ status: "resolved", resolutionNote: "learner left the class" });
    const [sf] = await db.select().from(flags).where(eq(flags.id, safety));
    expect(sf).toMatchObject({ status: "open", cohortId: COHORT_A });
    const activeSharing = await db
      .select()
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, learner),
          eq(consentRecords.scope, "class_sharing"),
          isNull(consentRecords.revokedAt),
        ),
      );
    expect(activeSharing).toHaveLength(0);
    expect(await learnerSnapshot(learner)).toEqual(before);

    // Rejoin, then the teacher removes them: same effects, and a one-time Home notice.
    await joinClass(learner, code, db);
    expect((await detail()).status).toBe(200);
    expect(
      (
        await teacherRemove(
          req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${learner}/remove`, {
            cookie: teacherCookie,
            body: {},
          }),
          p2(COHORT_A, learner),
        )
      ).status,
    ).toBe(204);
    expect((await detail()).status).toBe(404);
    expect(await learnerSnapshot(learner)).toEqual(before);
    await expectCacheInStep([learner]);

    const me = async () =>
      (await (await meHandler(req("/api/v1/me", { cookie }))).json()) as {
        user: { class?: unknown; classNotice?: { className: string } };
      };
    const first = await me();
    expect(first.user.class).toBeUndefined();
    expect(first.user.classNotice).toEqual({ className: `9B ${tag}` });
    expect(
      (await noticeSeenHandler(req("/api/v1/classes/notice/seen", { cookie, body: {} }))).status,
    ).toBe(204);
    expect((await me()).user.classNotice).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------

describe("teacher scope: school-subject worlds only", () => {
  it("no explore course, world, concept id or title reaches any teacher endpoint, for self-joined and provisioned learners", async () => {
    const code = await enableJoining(COHORT_A);
    const selfJoined = await selfLearner();
    await joinClass(selfJoined, code, db);
    const provisioned = await provisionedStudent(COHORT_A, `scope_${tag}`);

    const [exploreCategory] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.group, "explore"))
      .limit(1);
    const exploreCourse = `GEN-CJ-${tag.toUpperCase()}`;
    const exploreChapter = `${exploreCourse}-U1`;
    const exploreConcept = `${exploreCourse}-C1`;
    const exploreTitle = `Volcano Secrets ${tag}`;
    const exploreConceptTitle = `Magma Mystery ${tag}`;
    created.courses.push(exploreCourse);
    created.chapters.push(exploreChapter);
    created.concepts.push(exploreConcept);
    await db.insert(courses).values({
      id: exploreCourse,
      kind: "generated",
      categoryId: exploreCategory!.id,
      title: exploreTitle,
      studentTitle: exploreTitle,
      description: "Typed topic",
      icon: "compass",
      status: "ready",
    });
    await db.insert(chapters).values({
      id: exploreChapter,
      courseId: exploreCourse,
      strand: "explore",
      title: `${exploreTitle} unit`,
      ord: 1,
    });
    await db.insert(concepts).values({
      id: exploreConcept,
      chapterId: exploreChapter,
      source: "generated",
      title: exploreConceptTitle,
      studentTitle: exploreConceptTitle,
      description: "Generated concept",
      gradeMin: 6,
      gradeMax: 12,
      topoOrder: 1,
    });
    const itemId = id("itm");
    created.items.push(itemId);
    await db.insert(itemInstances).values({
      id: itemId,
      templateId: `${exploreConcept}-T`,
      templateVersion: 1,
      seed: 1,
      conceptId: exploreConcept,
      prompt: { stem: exploreConceptTitle },
      answer: { kind: "choice", value: "a" },
      hints: [],
      workedExample: {},
    });

    const exploreIds: string[] = [exploreCourse, exploreChapter, exploreConcept];
    for (const learner of [selfJoined, provisioned]) {
      const schoolWorld = id("wld");
      const exploreWorld = id("wld");
      const schoolSession = id("ses");
      const exploreSession = id("ses");
      exploreIds.push(exploreWorld, exploreSession);
      await createOrUnarchiveWorld(db, {
        id: schoolWorld,
        studentId: learner,
        courseId: SCHOOL_COURSE,
        origin: "suggested",
        lastOpenedAt: new Date(),
      });
      await createOrUnarchiveWorld(db, {
        id: exploreWorld,
        studentId: learner,
        courseId: exploreCourse,
        origin: "typed",
        lastOpenedAt: new Date(),
      });
      await db.insert(learningSessions).values([
        {
          id: schoolSession,
          studentId: learner,
          worldId: schoolWorld,
          mode: "learn",
          focusConceptId: SCHOOL_CONCEPT,
          status: "completed",
          startedAt: new Date(Date.now() - 60_000),
          plan: { intent: "School plan intent" },
        },
        {
          id: exploreSession,
          studentId: learner,
          worldId: exploreWorld,
          mode: "explore",
          focusConceptId: exploreConcept,
          status: "completed",
          plan: { intent: `Explore ${exploreTitle}` },
        },
      ]);
      const exploreAttempt = id("att");
      exploreIds.push(exploreAttempt);
      await db.insert(attempts).values({
        id: exploreAttempt,
        sessionId: exploreSession,
        studentId: learner,
        worldId: exploreWorld,
        clientAttemptId: crypto.randomUUID(),
        stepSeq: 1,
        itemInstanceId: itemId,
        conceptId: exploreConcept,
        rawAnswer: "a",
        outcome: "correct",
        evidenceGrade: "E2",
        contentTier: "T3",
        mode: "explore",
      });
      // An unaided first-try answer on a checked item gives the explore concept a belief too, so
      // the leak check covers a belief and a practice status. Both are derived from the stored
      // attempts, never written by hand.
      const exploreE1Attempt = id("att");
      exploreIds.push(exploreE1Attempt);
      await db.insert(attempts).values({
        id: exploreE1Attempt,
        sessionId: exploreSession,
        studentId: learner,
        worldId: exploreWorld,
        clientAttemptId: crypto.randomUUID(),
        stepSeq: 2,
        itemInstanceId: itemId,
        conceptId: exploreConcept,
        rawAnswer: "a",
        outcome: "correct",
        assistanceLevel: 0,
        tryNo: 1,
        evidenceGrade: "E1",
        contentTier: "T3",
        mode: "explore",
      });
      await projectStoredEvidence(db, learner, [exploreConcept]);
      expect(
        (
          await db
            .select()
            .from(conceptBeliefs)
            .where(
              and(
                eq(conceptBeliefs.studentId, learner),
                eq(conceptBeliefs.conceptId, exploreConcept),
              ),
            )
        ).length,
      ).toBe(1);
      expect(
        (
          await db
            .select()
            .from(practiceStatus)
            .where(
              and(
                eq(practiceStatus.studentId, learner),
                eq(practiceStatus.conceptId, exploreConcept),
              ),
            )
        ).length,
      ).toBe(1);
      const exploreFlag = id("flg");
      exploreIds.push(exploreFlag);
      await db.insert(flags).values([
        {
          id: exploreFlag,
          cohortId: COHORT_A,
          studentId: learner,
          kind: "needs_teacher",
          sourceType: "learning_session",
          sourceId: exploreSession,
          summary: "Review request",
          status: "open",
        },
        {
          id: id("flg"),
          cohortId: COHORT_A,
          studentId: learner,
          kind: "needs_teacher",
          sourceType: "learning_session",
          sourceId: schoolSession,
          summary: "Review request",
          status: "open",
        },
      ]);
    }

    for (const cookieOwner of [TEACHER_A, STAFF]) {
      const cookie = await cookieFor(cookieOwner);
      const responses: Array<{ label: string; res: Response }> = [
        {
          label: "cohorts",
          res: await teacherCohortsHandler(req("/api/v1/teacher/cohorts", { cookie })),
        },
        {
          label: "overview",
          res: await teacherOverviewHandler(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/overview`, { cookie }),
            p1(COHORT_A),
          ),
        },
        {
          label: "flags",
          res: await teacherFlagsHandler(req("/api/v1/teacher/flags?status=open", { cookie })),
        },
        {
          label: "roster",
          res: await rosterHandler(req(`/api/v1/cohorts/${COHORT_A}/roster`, { cookie }), {
            params: Promise.resolve({ cohortId: COHORT_A }),
          }),
        },
        {
          label: "invite",
          res: await teacherInviteGet(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/invite`, { cookie }),
            p1(COHORT_A),
          ),
        },
      ];
      for (const learner of [selfJoined, provisioned]) {
        responses.push({
          label: `student ${learner}`,
          res: await teacherStudentHandler(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/students/${learner}`, { cookie }),
            p2(COHORT_A, learner),
          ),
        });
      }

      for (const { label, res } of responses) {
        expect(res.status, label).toBe(200);
        const text = await res.text();
        for (const forbidden of [...exploreIds, exploreTitle, exploreConceptTitle]) {
          expect(text, `${label} leaks ${forbidden}`).not.toContain(forbidden);
        }
        if (label.startsWith("student")) {
          const json = JSON.parse(text) as {
            sessions: Array<{ worldTitle: string | null; plan: { intent: string | null } }>;
            beliefs: Array<{ conceptId: string }>;
            openFlags: unknown[];
          };
          // The school world's session, its "Why this lesson?" intent and its flag stay.
          expect(json.sessions.map((s) => s.plan.intent)).toContain("School plan intent");
          expect(json.openFlags).toHaveLength(1);
        }
        if (label === "overview") {
          const json = JSON.parse(text) as {
            concepts: Array<{ id: string }>;
            students: Array<{ id: string; lastActiveAt: string | null; openFlagsCount: number }>;
          };
          expect(json.concepts.map((c) => c.id)).toContain(SCHOOL_CONCEPT);
          for (const learner of [selfJoined, provisioned]) {
            const row = json.students.find((s) => s.id === learner);
            expect(row?.openFlagsCount, `overview flags for ${learner}`).toBe(1);
          }
        }
      }
    }

    // "Why this status?" for an explore concept: 404 for the teacher; a school concept shows.
    const teacherCookie = await cookieFor(TEACHER_A);
    expect(
      (
        await evidenceHandler(
          req(`/api/v1/gapmap/${exploreConcept}/evidence?studentId=${selfJoined}`, {
            cookie: teacherCookie,
          }),
          { params: Promise.resolve({ conceptId: exploreConcept }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await evidenceHandler(
          req(`/api/v1/gapmap/${SCHOOL_CONCEPT}/evidence?studentId=${selfJoined}`, {
            cookie: teacherCookie,
          }),
          { params: Promise.resolve({ conceptId: SCHOOL_CONCEPT }) },
        )
      ).status,
    ).toBe(200);

    // The explore review flag is hidden from the teacher, so they cannot resolve it either.
    await leaveClass(selfJoined, db);
  });
});

// ---------------------------------------------------------------------------------------------

describe("AI and intel gates for self-joined learners", () => {
  const env = {
    LLM_PROVIDER: "mock",
    ...providerTermsEnv("mock"),
    LEARNER_AGE_POLICY: "open",
  } as Record<string, string | undefined>;

  async function cohortWithMode(
    mode: "off" | "shadow" | "on",
  ): Promise<{ id: string; code: string }> {
    const cohortId = id("coh");
    created.cohorts.push(cohortId);
    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG,
      name: `Gate ${mode} ${tag}`,
      grade: 9,
      joinCode: `G${makeUlid(Date.now(), cryptoRng).slice(-9)}`,
      intelMode: mode,
      aiEnabled: true,
      exploreEnabled: true,
      exploreRequestsEnabled: true,
    });
    return { id: cohortId, code: await enableJoining(cohortId) };
  }

  async function optIn(studentId: string) {
    for (const scope of ["ai_free_text", "ai_personalization"] as const) {
      await db.insert(consentRecords).values({
        id: id("con"),
        studentId,
        scope,
        method: "self_online",
        evidenceRef: "ai-notice-v2+policy:open",
        recordedBy: studentId,
        grantedAt: new Date(),
      });
    }
  }

  it("matrix: ages 12 / 15 / 18 × class intel_mode off / shadow / on × own opt-in yes / no", async () => {
    await setFlag("llm_kill_switch", { enabled: false });
    await setFlag("intel_kill_switch", { enabled: false });
    await setFlag("individual_ai_enabled", { enabled: true });
    await setFlag("individual_intel_mode", { mode: "on" });

    const classes = {
      off: await cohortWithMode("off"),
      shadow: await cohortWithMode("shadow"),
      on: await cohortWithMode("on"),
    };
    const results: string[] = [];
    for (const age of [12, 15, 18]) {
      for (const mode of ["off", "shadow", "on"] as const) {
        for (const opted of [true, false]) {
          const learner = await selfLearner({ age });
          if (opted) await optIn(learner);
          await joinClass(learner, classes[mode].code, db, env);

          const plan = await checkPlannerAiPermission(learner, db, env);
          const intel = await resolveStudentIntelContext(db, learner);
          const expected =
            mode === "off"
              ? "intel_mode_off"
              : age < 13
                ? "under_13"
                : !opted
                  ? "no_consent"
                  : `allowed:${mode}`;
          const got = plan.allowed ? `allowed:${plan.intelMode}` : plan.reason;
          results.push(`${age}/${mode}/${opted ? "yes" : "no"} → ${got}`);
          expect(got, `age ${age}, class ${mode}, opt-in ${opted}`).toBe(expected);
          expect(intel.intelMode).toBe(mode);
          expect(intel.allowBetaComponents).toBe(false);

          const ai = await checkStudentAiPermission(learner, db, env);
          expect(ai.allowed ? "allowed" : ai.reason).toBe(opted ? "allowed" : "no_consent");
        }
      }
    }
    process.stdout.write(`class-join gate matrix:\n  ${results.join("\n  ")}\n`);
  });

  it("the stricter rule: individual mode off, class off for AI, or a teacher-recorded consent each refuse; provisioned learners keep the class rules", async () => {
    await setFlag("individual_intel_mode", { mode: "on" });
    await setFlag("individual_ai_enabled", { enabled: true });
    const on = await cohortWithMode("on");
    const learner = await selfLearner({ age: 15 });
    await optIn(learner);
    await joinClass(learner, on.code, db, env);
    expect((await checkPlannerAiPermission(learner, db, env)).allowed).toBe(true);

    // The learner's own rules: the individual mode is off → no plans, even in an `on` class.
    await setFlag("individual_intel_mode", { mode: "off" });
    expect(await checkPlannerAiPermission(learner, db, env)).toMatchObject({
      allowed: false,
      reason: "intel_mode_off",
    });
    // The class's settings: AI off for the class → no typed-topic or tutor AI.
    await setFlag("individual_intel_mode", { mode: "on" });
    await db.update(cohorts).set({ aiEnabled: false }).where(eq(cohorts.id, on.id));
    expect(await checkStudentAiPermission(learner, db, env)).toMatchObject({
      allowed: false,
      reason: "class_not_enabled",
    });
    await db.update(cohorts).set({ aiEnabled: true }).where(eq(cohorts.id, on.id));
    // Individual AI flag off → refused for the self-joined learner.
    await setFlag("individual_ai_enabled", { enabled: false });
    expect(await checkStudentAiPermission(learner, db, env)).toMatchObject({
      allowed: false,
      reason: "individual_not_enabled",
    });
    await setFlag("individual_ai_enabled", { enabled: true });

    // A consent recorded by the school does not stand in for the learner's own.
    const other = await selfLearner({ age: 15 });
    await joinClass(other, on.code, db, env);
    await db.insert(consentRecords).values({
      id: id("con"),
      studentId: other,
      scope: "ai_personalization",
      method: "school_paper",
      evidenceRef: "FORM-2",
      recordedBy: TEACHER_A,
      grantedAt: new Date(),
    });
    expect(await checkPlannerAiPermission(other, db, env)).toMatchObject({
      allowed: false,
      reason: "no_consent",
    });

    // Provisioned learners keep today's class rules: the class mode, school consent, no D-I3.
    await setFlag("individual_intel_mode", { mode: "off" });
    const prov = await provisionedStudent(on.id, `gate_${tag}`);
    await db.update(users).set(birthFor(12)).where(eq(users.id, prov));
    await db.insert(consentRecords).values({
      id: id("con"),
      studentId: prov,
      scope: "ai_personalization",
      method: "school_paper",
      evidenceRef: "FORM-3",
      recordedBy: STAFF,
      grantedAt: new Date(),
    });
    expect(await checkPlannerAiPermission(prov, db, env)).toMatchObject({
      allowed: true,
      intelMode: "on",
    });
  });

  it("a 12-year-old self-joined in an `on` class gets no planner call (under_13); a 15-year-old who opted in stops getting plans after joining an `off` class", async () => {
    await setFlag("individual_intel_mode", { mode: "on" });
    await setFlag("individual_ai_enabled", { enabled: true });
    const on = await cohortWithMode("on");
    const off = await cohortWithMode("off");

    const young = await selfLearner({ age: 12 });
    await optIn(young);
    await joinClass(young, on.code, db, env);
    const youngWorld = id("wld");
    await createOrUnarchiveWorld(db, {
      id: youngWorld,
      studentId: young,
      courseId: SCHOOL_COURSE,
      origin: "suggested",
    });
    const provider = new MockProvider({ tagMock: false });
    const spy = vi.spyOn(provider, "generate");
    const youngPlan = await planForStudentWorld(db, {
      studentId: young,
      worldId: youngWorld,
      conceptId: SCHOOL_CONCEPT,
      trigger: "plan_ahead",
      provider,
      env,
    });
    expect(youngPlan.gateReason).toBe("under_13");
    expect(spy).not.toHaveBeenCalled();

    const teen = await selfLearner({ age: 15 });
    await optIn(teen);
    const teenWorld = id("wld");
    await createOrUnarchiveWorld(db, {
      id: teenWorld,
      studentId: teen,
      courseId: SCHOOL_COURSE,
      origin: "suggested",
    });
    expect((await checkPlannerAiPermission(teen, db, env)).allowed).toBe(true);
    await joinClass(teen, off.code, db, env);
    const teenProvider = new MockProvider({ tagMock: false });
    const teenSpy = vi.spyOn(teenProvider, "generate");
    const teenPlan = await planForStudentWorld(db, {
      studentId: teen,
      worldId: teenWorld,
      conceptId: SCHOOL_CONCEPT,
      trigger: "plan_ahead",
      provider: teenProvider,
      env,
    });
    expect(teenPlan.gateReason).toBe("intel_mode_off");
    expect(teenSpy).not.toHaveBeenCalled();
    expect((await resolveStudentIntelContext(db, teen)).intelMode).toBe("off");
  });
});

describe("Part 3: console class list and overview membership fields", () => {
  it("GET /admin/cohorts lists only the staff member's organisation, for staff only", async () => {
    const { GET: adminCohortsHandler } = await import("@/app/api/v1/admin/cohorts/route");
    const call = async (userId: string | null) =>
      adminCohortsHandler(
        req("/api/v1/admin/cohorts", { cookie: userId ? await cookieFor(userId) : undefined }),
      );
    const learner = await selfLearner();
    const provisioned = await provisionedStudent(COHORT_A, `list_${tag}`);
    expect((await call(null)).status).toBe(401);
    for (const who of [learner, provisioned, TEACHER_A, TEACHER_B]) {
      expect((await call(who)).status, who).toBe(403);
    }
    const res = await call(STAFF);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      cohorts: Array<{ id: string; memberCount: number; selfJoinEnabled: boolean }>;
    };
    const ids = body.cohorts.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining([COHORT_A, COHORT_B]));
    expect(ids).not.toContain(COHORT_OTHER_ORG);
    const a = body.cohorts.find((c) => c.id === COHORT_A)!;
    const counted = (await db.execute(
      sql`SELECT count(*)::int AS n FROM class_memberships WHERE cohort_id = ${COHORT_A} AND ended_at IS NULL`,
    )) as unknown as Array<{ n: number }>;
    expect(a.memberCount).toBe(counted[0]!.n);
    const other = (await (await call(STAFF_OTHER_ORG)).json()) as {
      cohorts: Array<{ id: string }>;
    };
    expect(other.cohorts.map((c) => c.id)).toEqual([COHORT_OTHER_ORG]);
  });

  it("the overview marks new and self-joined learners and who the viewer may remove", async () => {
    const code = await enableJoining(COHORT_A);
    const joiner = await selfLearner();
    await joinClass(joiner, code, db);
    const prov = await provisionedStudent(COHORT_A, `ov_${tag}`);
    await db
      .update(classMemberships)
      .set({ joinedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
      .where(and(eq(classMemberships.studentId, prov), isNull(classMemberships.endedAt)));

    type Row = {
      id: string;
      isNew: boolean;
      selfJoined: boolean;
      canRemove: boolean;
      joinedAt: string | null;
    };
    const rows = async (userId: string) =>
      (
        (await (
          await teacherOverviewHandler(
            req(`/api/v1/teacher/cohorts/${COHORT_A}/overview`, {
              cookie: await cookieFor(userId),
            }),
            p1(COHORT_A),
          )
        ).json()) as { students: Row[] }
      ).students;

    const asTeacher = await rows(TEACHER_A);
    expect(asTeacher.find((s) => s.id === joiner)).toMatchObject({
      isNew: true,
      selfJoined: true,
      canRemove: true,
    });
    expect(asTeacher.find((s) => s.id === prov)).toMatchObject({
      isNew: false,
      selfJoined: false,
      canRemove: false,
    });
    const asStaff = await rows(STAFF);
    expect(asStaff.find((s) => s.id === prov)?.canRemove).toBe(true);
    await leaveClass(joiner, db);
  });
});

describe("F2: scrub and scope self-joined learners by their class (I5)", () => {
  /** A classmate in COHORT_A with a distinctive display name and username. */
  async function classmate() {
    const username = `f2zquill${tag}`;
    const studentId = await provisionedStudent(COHORT_A, username);
    const displayName = `Zarina Quillon${tag}`;
    await db.update(users).set({ displayName }).where(eq(users.id, studentId));
    return { studentId, username, displayName };
  }

  /** What the topic gate sends the model when this learner types a topic. */
  async function capturedGateInput(studentId: string, typed: string): Promise<string> {
    const mock = new MockProvider();
    const generate = vi.spyOn(mock, "generate");
    const moderate = vi.spyOn(mock, "moderate");
    const caller = createModelCaller({ db, studentId, provider: mock });
    const result = await runTopicSafetyGate(studentId, typed, "7", db, { caller });
    if (result.kind === "gate") {
      await db.delete(topicChecks).where(eq(topicChecks.id, result.checkId));
    }
    const gateInput = generate.mock.calls
      .map(([request]) => request)
      .find((request) => request.purpose === "topic_gate")?.input;
    expect(gateInput, "the gate called the model").toBeTruthy();
    // Moderation sees the same scrubbed text.
    for (const [text] of moderate.mock.calls) expect(String(gateInput)).toContain(text);
    return String(gateInput);
  }

  it("a classmate's display name and username typed in a topic box reach the model as [removed], for self-joined and provisioned learners", async () => {
    const mate = await classmate();
    const code = await enableJoining(COHORT_A);
    const selfJoined = await selfLearner();
    await joinClass(selfJoined, code, db);
    const provisioned = await provisionedStudent(COHORT_A, `f2prov_${tag}`);
    const typed = `${mate.displayName} and ${mate.username} explain volcanoes`;

    for (const learner of [selfJoined, provisioned]) {
      const input = await capturedGateInput(learner, typed);
      expect(input, learner).toContain("[removed]");
      expect(input, learner).not.toContain(mate.displayName);
      expect(input, learner).not.toContain(mate.username);
      expect(input, learner).toContain("volcanoes");
    }

    // Scoped by school: a learner with no class is not given other schools' names.
    const outsider = await selfLearner();
    expect(await capturedGateInput(outsider, typed)).toContain(mate.username);
    // ...and after leaving, the former classmates are no longer in the learner's school.
    await leaveClass(selfJoined, db);
    expect(await capturedGateInput(selfJoined, typed)).toContain(mate.username);
  });

  it("the learner's class and school come from the active membership: school staff reach a self-joined learner, other schools do not", async () => {
    const code = await enableJoining(COHORT_A);
    const selfJoined = await selfLearner();
    await joinClass(selfJoined, code, db);
    const provisioned = await provisionedStudent(COHORT_A, `f2scope_${tag}`);
    const [row] = await db
      .select({ orgId: users.orgId })
      .from(users)
      .where(eq(users.id, selfJoined));
    expect(row?.orgId, "joining does not set the learner's own organisation").toBeNull();

    expect(await resolveLearnerSchool(selfJoined, db)).toEqual({ cohortId: COHORT_A, orgId: ORG });
    expect(await resolveLearnerSchool(provisioned, db)).toEqual({ cohortId: COHORT_A, orgId: ORG });

    const staff = await staffPrincipal();
    await expect(assertCanAccessStudent(staff, selfJoined, db)).resolves.toMatchObject({
      id: selfJoined,
    });
    await expect(
      assertCanAccessStudent(
        { ...staff, userId: STAFF_OTHER_ORG, orgId: OTHER_ORG },
        selfJoined,
        db,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });

    const roster = (await (
      await rosterHandler(
        req(`/api/v1/cohorts/${COHORT_A}/roster`, { cookie: await cookieFor(TEACHER_A) }),
        { params: Promise.resolve({ cohortId: COHORT_A }) },
      )
    ).json()) as { roster: Array<{ id: string }> };
    expect(roster.roster.map((r) => r.id)).toEqual(
      expect.arrayContaining([selfJoined, provisioned]),
    );

    // Moderation and safety-flag routing: a safety concern lands in the learner's class queue.
    const flagged = new MockProvider({ fault: "moderation_flagged" });
    const gate = await runTopicSafetyGate(selfJoined, "a worrying topic", "7", db, {
      caller: createModelCaller({ db, studentId: selfJoined, provider: flagged }),
    });
    expect(gate).toMatchObject({ kind: "gate", outcome: "safety_concern" });
    const safety = await db
      .select({ cohortId: flags.cohortId })
      .from(flags)
      .where(and(eq(flags.studentId, selfJoined), eq(flags.kind, "safety")));
    expect(safety).toEqual([{ cohortId: COHORT_A }]);
    if (gate.kind === "gate") await db.delete(topicChecks).where(eq(topicChecks.id, gate.checkId));

    await leaveClass(selfJoined, db);
    expect(await resolveLearnerSchool(selfJoined, db)).toEqual({ cohortId: null, orgId: null });
    await expect(assertCanAccessStudent(staff, selfJoined, db)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("F3: escalation raises a teacher flag only where a teacher exists", () => {
  /** A valid-format answer that is not the right one. */
  function wrongAnswer(spec: AnswerSpec): string {
    switch (spec.kind) {
      case "rational":
      case "decimal":
        return `${spec.value.n + spec.value.d}/${spec.value.d}`;
      case "integer":
        return (spec.value + 1n).toString();
      case "comparison":
        return spec.value === "<" ? ">" : "<";
      case "choice":
        return spec.options.find((o) => o.id !== spec.value)?.id ?? spec.value;
      case "order":
        return [...spec.value]
          .reverse()
          .map((r) => format(r, "improper"))
          .join(", ");
    }
  }

  type AttemptJson = {
    tryAgain: boolean;
    teachingAction: string;
    nextStep?: StepDto | null;
    escalationMessage?: string;
    sessionCompleted?: boolean;
  };

  /**
   * Starts a lesson in the learner's school world and answers "not yet" through the real engine
   * until it escalates (R8). Returns every escalation response seen.
   */
  async function notYetUntilEscalation(cookie: string, worldId: string): Promise<AttemptJson[]> {
    const start = await startSessionHandler(
      req("/api/v1/sessions/start", {
        cookie,
        body: { mode: "learn", worldId, focusConceptId: SCHOOL_CONCEPT, budgetS: 900 },
      }),
    );
    expect(start.status).toBe(201);
    const body = (await start.json()) as { session: { id: string }; initialStep: StepDto };
    const sessionId = body.session.id;
    let step: StepDto | null = body.initialStep;
    let tryNo = 1;
    const escalations: AttemptJson[] = [];
    for (let n = 0; n < 40 && step && escalations.length === 0; n++) {
      const item = extractItemViewFromStep(step);
      if (!item) {
        const adv = await advanceHandler(
          req(`/api/v1/sessions/${sessionId}/advance`, { cookie, body: {} }),
          { params: Promise.resolve({ sessionId }) },
        );
        step = ((await adv.json()) as { step: StepDto | null }).step;
        tryNo = 1;
        continue;
      }
      const stored = await getItemInstance(db, item.id);
      const res = await attemptHandler(
        req(`/api/v1/sessions/${sessionId}/attempt`, {
          cookie,
          body: {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: item.id,
            rawAnswer: wrongAnswer(deserializeAnswerSpec(stored!.answer)),
            assistanceLevel: 0,
            tryNo,
            latencyMs: 4000,
          },
        }),
        { params: Promise.resolve({ sessionId }) },
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as AttemptJson;
      if (json.teachingAction === "REQUEST_REVIEW") escalations.push(json);
      if (json.tryAgain) {
        tryNo += 1;
      } else {
        step = json.nextStep ?? null;
        tryNo = 1;
      }
    }
    expect(escalations.length, "the lesson escalated (R8)").toBeGreaterThan(0);
    return escalations;
  }

  async function schoolWorldFor(learner: string): Promise<string> {
    const worldId = id("wld");
    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId: learner,
      courseId: SCHOOL_COURSE,
      origin: "suggested",
      lastOpenedAt: new Date(),
    });
    return worldId;
  }

  const openNeedsTeacher = (studentId: string) =>
    db
      .select({ cohortId: flags.cohortId, sourceType: flags.sourceType, sourceId: flags.sourceId })
      .from(flags)
      .where(
        and(
          eq(flags.studentId, studentId),
          eq(flags.kind, "needs_teacher"),
          eq(flags.status, "open"),
        ),
      );

  const WITH_TEACHER = messages.screen.escalateWithTeacher;
  const WITHOUT_TEACHER = messages.screen.escalateNoTeacher;

  it("class + school world: one open flag for the class, even after repeated escalations, and the teacher copy", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    await joinClass(learner, code, db);
    const cookie = await cookieFor(learner);
    const worldId = await schoolWorldFor(learner);

    const first = await notYetUntilEscalation(cookie, worldId);
    const second = await notYetUntilEscalation(cookie, worldId);
    for (const r of [...first, ...second]) expect(r.escalationMessage).toBe(WITH_TEACHER);
    expect(await openNeedsTeacher(learner)).toEqual([
      { cohortId: COHORT_A, sourceType: "concept", sourceId: SCHOOL_CONCEPT },
    ]);

    // The teacher sees it in the review queue (school-only scope).
    const queue = (await (
      await teacherFlagsHandler(
        req("/api/v1/teacher/flags?status=open&kind=needs_teacher", {
          cookie: await cookieFor(TEACHER_A),
        }),
      )
    ).json()) as { flags: Array<{ studentId: string | null; kind: string }> };
    expect(queue.flags.filter((f) => f.studentId === learner)).toHaveLength(1);

    // Leaving the class closes it with the note.
    await leaveClass(learner, db);
    expect(await openNeedsTeacher(learner)).toEqual([]);
    const [closed] = await db
      .select({ note: flags.resolutionNote })
      .from(flags)
      .where(and(eq(flags.studentId, learner), eq(flags.kind, "needs_teacher")));
    expect(closed?.note).toBe("learner left the class");
  });

  it("no class: no flag, and no teacher wording in the step", async () => {
    const learner = await selfLearner();
    const cookie = await cookieFor(learner);
    const escalations = await notYetUntilEscalation(cookie, await schoolWorldFor(learner));
    for (const r of escalations) {
      expect(r.escalationMessage).toBe(WITHOUT_TEACHER);
      expect(JSON.stringify(r.nextStep ?? {}).toLowerCase()).not.toContain("teacher");
      expect(r.escalationMessage!.toLowerCase()).not.toContain("teacher");
    }
    expect(await openNeedsTeacher(learner)).toEqual([]);
  });

  it("class + explore (typed-topic) world: no flag and no teacher wording; class + school concept with no world: flag", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    await joinClass(learner, code, db);
    const [exploreCategory] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.group, "explore"))
      .limit(1);
    const exploreCourse = `GEN-F3-${tag.toUpperCase()}`;
    const exploreChapter = `${exploreCourse}-U1`;
    const exploreConcept = `${exploreCourse}-C1`;
    created.courses.push(exploreCourse);
    created.chapters.push(exploreChapter);
    created.concepts.push(exploreConcept);
    await db.insert(courses).values({
      id: exploreCourse,
      kind: "generated",
      categoryId: exploreCategory!.id,
      title: `Volcano F3 ${tag}`,
      studentTitle: `Volcano F3 ${tag}`,
      description: "Typed topic",
      icon: "compass",
      status: "ready",
    });
    await db.insert(chapters).values({
      id: exploreChapter,
      courseId: exploreCourse,
      strand: "explore",
      title: "U",
      ord: 1,
    });
    await db.insert(concepts).values({
      id: exploreConcept,
      chapterId: exploreChapter,
      source: "generated",
      title: "Magma",
      studentTitle: "Magma",
      description: "Generated concept",
      gradeMin: 6,
      gradeMax: 12,
      topoOrder: 1,
    });
    const exploreWorld = id("wld");
    await createOrUnarchiveWorld(db, {
      id: exploreWorld,
      studentId: learner,
      courseId: exploreCourse,
      origin: "typed",
      lastOpenedAt: new Date(),
    });

    const sessionId = id("ses");
    const escalate = (worldId: string | null, conceptId: string) =>
      escalateLearner(db, { studentId: learner, sessionId, worldId, conceptId, now: new Date() });

    for (let i = 0; i < 2; i++) {
      expect(await escalate(exploreWorld, exploreConcept)).toEqual({
        message: WITHOUT_TEACHER,
        cohortId: null,
      });
    }
    expect(await openNeedsTeacher(learner)).toEqual([]);

    // Daily Quest (no world) on a school concept: the teacher is there.
    expect(await escalate(null, SCHOOL_CONCEPT)).toEqual({
      message: WITH_TEACHER,
      cohortId: COHORT_A,
    });
    expect(await escalate(null, SCHOOL_CONCEPT)).toMatchObject({ cohortId: COHORT_A });
    expect(await openNeedsTeacher(learner)).toHaveLength(1);
  });
});

describe("F4: AI-made label wording and dispute route by context", () => {
  async function generatedPackItem(courseId: string, conceptId: string): Promise<string> {
    const packId = id("pck");
    const packItemId = id("pki");
    const itemInstanceId = id("itm");
    created.items.push(itemInstanceId);
    created.packs.push(packId);
    await db.insert(contentPacks).values({
      id: packId,
      courseId,
      conceptId,
      version: 1,
      gradeBand: "7",
      locale: "en-IN",
      tier: "T3",
      reviewStatus: "pending",
      critic: { packLevel: { pass: true, codes: [], note: "ok" } },
    });
    await db.insert(packItems).values({
      id: packItemId,
      packId,
      conceptId,
      itemRefId: "item_1",
      kind: "choice",
      difficulty: 1,
      prompt: [{ t: "text", v: "Which one?" }],
      key: { kind: "choice", choiceId: "a" },
      hints: [[{ t: "text", v: "Look again." }]],
      workedExample: { steps: [[{ t: "text", v: "Step." }]], result: [{ t: "text", v: "a" }] },
      solver: { agreed: true, votes: ["a", "a"] },
      critic: { pass: true, codes: [] },
      tier: "T3",
      status: "active",
    });
    await db.insert(itemInstances).values({
      id: itemInstanceId,
      templateId: packId,
      templateVersion: 1,
      seed: 1,
      conceptId,
      source: "pack",
      packItemId,
      prompt: [{ t: "text", v: "Which one?" }],
      answer: { kind: "choice", choiceId: "a" },
      hints: [],
      workedExample: {},
    });
    return itemInstanceId;
  }

  async function exploreCourseFixture(suffix: string) {
    const [exploreCategory] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.group, "explore"))
      .limit(1);
    const courseId = `GEN-F4${suffix}-${tag.toUpperCase()}`;
    const chapterId = `${courseId}-U1`;
    const conceptId = `${courseId}-C1`;
    created.courses.push(courseId);
    created.chapters.push(chapterId);
    created.concepts.push(conceptId);
    await db.insert(courses).values({
      id: courseId,
      kind: "generated",
      categoryId: exploreCategory!.id,
      title: `Rivers ${suffix} ${tag}`,
      studentTitle: `Rivers ${suffix} ${tag}`,
      description: "Typed topic",
      icon: "compass",
      status: "ready",
    });
    await db
      .insert(chapters)
      .values({ id: chapterId, courseId, strand: "explore", title: "U", ord: 1 });
    await db.insert(concepts).values({
      id: conceptId,
      chapterId,
      source: "generated",
      title: "Deltas",
      studentTitle: "Deltas",
      description: "Generated concept",
      gradeMin: 6,
      gradeMax: 12,
      topoOrder: 1,
    });
    return { courseId, conceptId };
  }

  async function worldFor(learner: string, courseId: string, origin: "suggested" | "typed") {
    const worldId = id("wld");
    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId: learner,
      courseId,
      origin,
      lastOpenedAt: new Date(),
    });
    return worldId;
  }

  const disputeFlagCohort = async (studentId: string, itemInstanceId: string) => {
    await submitItemDispute(db, { studentId, itemInstanceId, reason: "question_unclear" });
    const rows = await db
      .select({ cohortId: flags.cohortId, sourceId: flags.sourceId })
      .from(flags)
      .where(and(eq(flags.studentId, studentId), eq(flags.kind, "content_dispute")));
    expect(rows).toHaveLength(1);
    return rows[0]!.cohortId;
  };

  const teacherQueueHas = async (studentId: string) => {
    const queue = (await (
      await teacherFlagsHandler(
        req("/api/v1/teacher/flags?status=open&kind=content_dispute", {
          cookie: await cookieFor(TEACHER_A),
        }),
      )
    ).json()) as { flags: Array<{ studentId: string | null }> };
    return queue.flags.some((f) => f.studentId === studentId);
  };

  const labelFor = async (studentId: string, worldId: string, conceptId: string) =>
    aiMadeLabel((await classTeacherCohortFor(studentId, { worldId, conceptId }, db)) !== null);

  it("class learner, school-subject world: teacher wording, and the dispute goes to the class queue", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    await joinClass(learner, code, db);
    const worldId = await worldFor(learner, SCHOOL_COURSE, "suggested");
    const itemId = await generatedPackItem(SCHOOL_COURSE, SCHOOL_CONCEPT);

    expect(await labelFor(learner, worldId, SCHOOL_CONCEPT)).toBe(messages.screen.aiMadeClass);
    expect(messages.screen.aiMadeClass).toContain("Tell your teacher if something looks wrong");
    expect(await disputeFlagCohort(learner, itemId)).toBe(COHORT_A);
    expect(await teacherQueueHas(learner)).toBe(true);
  });

  it("class learner, typed-topic world: Gaps wording on the real step, and the dispute goes to staff only", async () => {
    const code = await enableJoining(COHORT_A);
    const learner = await selfLearner();
    await joinClass(learner, code, db);
    const explore = await exploreCourseFixture("A");
    const worldId = await worldFor(learner, explore.courseId, "typed");
    const itemId = await generatedPackItem(explore.courseId, explore.conceptId);

    expect(await labelFor(learner, worldId, explore.conceptId)).toBe(messages.screen.aiMadeOther);
    // The engine's own step for a generated item carries the same wording.
    const { step } = await createStepFromItem(
      db,
      explore.conceptId,
      1,
      undefined,
      "learn",
      undefined,
      learner,
    );
    const label = (step.screen?.components ?? []).find((c) => c.c === "label.ai_made");
    expect((label?.content as { text?: string } | undefined)?.text).toBe(
      messages.screen.aiMadeOther,
    );
    expect(messages.screen.aiMadeOther).toBe(
      "Made by AI and checked by Gaps. Something look off? Tap to tell us.",
    );

    expect(await disputeFlagCohort(learner, itemId)).toBeNull();
    expect(await teacherQueueHas(learner)).toBe(false);
  });

  it("no class, school-subject world: Gaps wording, and the dispute goes to staff only", async () => {
    const learner = await selfLearner();
    const worldId = await worldFor(learner, SCHOOL_COURSE, "suggested");
    const itemId = await generatedPackItem(SCHOOL_COURSE, SCHOOL_CONCEPT);

    expect(await labelFor(learner, worldId, SCHOOL_CONCEPT)).toBe(messages.screen.aiMadeOther);
    expect(await disputeFlagCohort(learner, itemId)).toBeNull();
  });
});

describe("F7: membership sources", () => {
  it("the database accepts only provisioned and self_join memberships", async () => {
    const learner = await selfLearner();
    await expect(
      db.insert(classMemberships).values({
        id: id("cmb"),
        studentId: learner,
        cohortId: COHORT_A,
        source: "staff_added",
      }),
    ).rejects.toThrow();
    expect(
      await db.select().from(classMemberships).where(eq(classMemberships.studentId, learner)),
    ).toHaveLength(0);
  });
});
