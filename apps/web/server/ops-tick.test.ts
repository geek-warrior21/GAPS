import { afterAll, describe, expect, it, vi } from "vitest";
import { todayInKolkata } from "@gaps/contracts";
import {
  authSessions,
  closeSqlClients,
  consentRecords,
  deletionRequests,
  eq,
  errorEvents,
  errorGroups,
  getDb,
  jobs,
  llmCalls,
  opsHeartbeat,
  pilotMetricsSnapshots,
  seedDatabase,
  studentState,
  users,
} from "@gaps/db";
import { POST as tickHandler } from "@/app/api/ops/tick/route";
import { GET as pilotMetricsHandler } from "@/app/api/v1/admin/pilot-metrics/route";
import { createAuthSession } from "./auth/session";
import { requestSelfDeletion } from "./account/deletion";
import { enqueueJob, requeueStaleJobs, STALE_JOB_MS, type IntelJobHandlers } from "./intel/jobs";
import { pruneByRetention } from "./ops/retention";
import { runTick } from "./ops/tick";
import { isTickAuthorized, pingHealthcheck, tickLimiter } from "./ops/tick-auth";

/**
 * Session 10: background jobs without a long-running worker. POST /api/ops/tick runs due jobs
 * and writes a heartbeat; hPanel cron calls it every 5 minutes.
 */

const db = getDb();
const stamp = `${Date.now()}`;
const HOUR = 60 * 60 * 1000;
const TOKEN = "t".repeat(24) + stamp.padStart(16, "0");

function tickRequest(headers: Record<string, string> = {}, query = ""): Request {
  return new Request(`http://localhost:3000/api/ops/tick${query}`, {
    method: "POST",
    headers: { "x-forwarded-for": `10.9.${stamp.slice(-3)}.1`, ...headers },
  });
}

describe("ops tick (Session 10)", () => {
  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeSqlClients();
  });

  it("refuses without the bearer token: no header, a wrong token, the token in the URL, or no token configured → 401", async () => {
    vi.stubEnv("OPS_TICK_TOKEN", TOKEN);
    tickLimiter.reset();
    expect((await tickHandler(tickRequest())).status).toBe(401);
    expect(
      (await tickHandler(tickRequest({ authorization: `Bearer ${TOKEN.slice(0, -1)}x` }))).status,
    ).toBe(401);
    expect((await tickHandler(tickRequest({ authorization: TOKEN }))).status).toBe(401);
    expect((await tickHandler(tickRequest({}, `?token=${TOKEN}`))).status).toBe(401);
    expect((await tickHandler(tickRequest({}, `?authorization=Bearer%20${TOKEN}`))).status).toBe(
      401,
    );
    const body = (await (await tickHandler(tickRequest())).json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHORIZED");

    // A short or missing OPS_TICK_TOKEN refuses everything, even a matching header.
    expect(
      isTickAuthorized(tickRequest({ authorization: "Bearer short" }), { OPS_TICK_TOKEN: "short" }),
    ).toBe(false);
    expect(isTickAuthorized(tickRequest({ authorization: "Bearer " }), {})).toBe(false);
    expect(
      isTickAuthorized(tickRequest({ authorization: `Bearer ${TOKEN}` }), {
        OPS_TICK_TOKEN: TOKEN,
      }),
    ).toBe(true);
  });

  it("is rate-limited per address", async () => {
    tickLimiter.reset();
    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) statuses.push((await tickHandler(tickRequest())).status);
    expect(statuses.slice(0, 12).every((s) => s === 401)).toBe(true);
    expect(statuses[12]).toBe(429);
    tickLimiter.reset();
  });

  it("a due job runs exactly once across two overlapping ticks", async () => {
    const { id } = await enqueueJob(db, {
      kind: "priors_rollup",
      payload: {},
      dedupeKey: `tick-overlap:${stamp}`,
    });
    let runs = 0;
    const handlers: IntelJobHandlers = {
      async priors_rollup({ job }) {
        if (job.id === id) runs += 1;
        await new Promise((r) => setTimeout(r, 300));
      },
    };
    const [a, b] = await Promise.all([
      runTick({ kinds: ["priors_rollup"], handlers }),
      runTick({ kinds: ["priors_rollup"], handlers }),
    ]);
    expect(runs).toBe(1);
    expect(
      (a.jobsByKind.priors_rollup ?? 0) + (b.jobsByKind.priors_rollup ?? 0),
    ).toBeGreaterThanOrEqual(1);
    const [row] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(row).toMatchObject({ status: "done", attempts: 1 });
  });

  it("a job left running by a stopped process goes back to pending, then runs", async () => {
    const { id } = await enqueueJob(db, {
      kind: "priors_rollup",
      payload: {},
      dedupeKey: `tick-stale:${stamp}`,
    });
    const lockedAt = new Date(Date.now() - STALE_JOB_MS - 60_000);
    await db.update(jobs).set({ status: "running", lockedAt, attempts: 1 }).where(eq(jobs.id, id));
    expect(await requeueStaleJobs(db)).toBeGreaterThanOrEqual(1);
    const [requeued] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(requeued?.status).toBe("pending");
    let ran = false;
    await runTick({
      kinds: ["priors_rollup"],
      handlers: {
        async priors_rollup({ job }) {
          if (job.id === id) ran = true;
        },
      },
    });
    expect(ran).toBe(true);
    const [done] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(done).toMatchObject({ status: "done", attempts: 2 });
  });

  it("the 72-hour deletion runs from a tick", async () => {
    const learner = `stu_tick_${stamp}`;
    const today = todayInKolkata();
    await db.insert(users).values({
      id: learner,
      role: "student",
      displayName: "Tick Learner",
      email: `tick-${stamp}@example.test`,
      passwordHash: "scrypt$test",
      status: "active",
      birthYear: today.year - 20,
      birthMonth: 1,
    });
    await db.insert(studentState).values({ studentId: learner, stateVersion: 0, sparksTotal: 0 });
    await db.insert(consentRecords).values({
      id: `con_tick_${stamp}`,
      studentId: learner,
      scope: "core_learning",
      method: "self_online",
      evidenceRef: "signup-notice-v1+policy:open",
      recordedBy: learner,
      grantedAt: new Date(),
    });
    const now = new Date();
    const { deletionScheduledFor } = await requestSelfDeletion(
      learner,
      { kind: "typed", text: "DELETE" },
      db,
      now,
    );

    // 71 hours on: a tick leaves the account alone.
    const early = await runTick({
      kinds: ["account_erasure"],
      now: () => new Date(now.getTime() + 71 * HOUR),
    });
    expect(early.accountsErased).toBe(0);
    const [still] = await db.select().from(users).where(eq(users.id, learner));
    expect(still?.status).toBe("deletion_pending");

    // Past 72 hours: the tick erases it and runs its account_erasure job.
    const later = new Date(deletionScheduledFor.getTime() + 1);
    const due = await runTick({ kinds: ["account_erasure"], now: () => later });
    expect(due.accountsErased).toBeGreaterThanOrEqual(1);
    expect(due.jobsByKind.account_erasure ?? 0).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(users).where(eq(users.id, learner))).toEqual([]);
    const [request] = await db
      .select({ status: deletionRequests.status })
      .from(deletionRequests)
      .where(eq(deletionRequests.studentId, learner));
    expect(request?.status).toBe("completed");
  });

  it("every tick writes the heartbeat, even when no job is due", async () => {
    const [before] = await db.select().from(opsHeartbeat).where(eq(opsHeartbeat.id, "tick"));
    await new Promise((r) => setTimeout(r, 5));
    const result = await runTick({ kinds: ["priors_rollup"] });
    expect(result.jobsRun).toBe(0);
    const [after] = await db.select().from(opsHeartbeat).where(eq(opsHeartbeat.id, "tick"));
    expect(after).toBeDefined();
    expect(after!.tickCount).toBe((before?.tickCount ?? 0) + 1);
    if (before) expect(after!.lastTickAt.getTime()).toBeGreaterThan(before.lastTickAt.getTime());
    expect(after!.lastResult).toMatchObject({ jobsRun: 0 });
  });

  it("the healthcheck ping carries no body and only goes to an https URL", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response("OK");
    }) as typeof fetch;
    expect(await pingHealthcheck("https://hc-ping.example/abc", "tick", fake)).toBe(true);
    expect(await pingHealthcheck("http://hc-ping.example/abc", "tick", fake)).toBe(false);
    expect(await pingHealthcheck(undefined, "tick", fake)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init?.method).toBe("GET");
    expect(calls[0]!.init?.body).toBeUndefined();
  });

  it("retention prunes old sign-in sessions, finished jobs and model-call logs, never recent ones", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 400 * 24 * HOUR);
    const learner = `stu_ret_${stamp}`;
    await db.insert(users).values({
      id: learner,
      role: "student",
      displayName: "Retention Learner",
      email: `ret-${stamp}@example.test`,
      passwordHash: "scrypt$test",
      status: "active",
      birthYear: todayInKolkata().year - 20,
      birthMonth: 1,
    });
    await db.insert(authSessions).values([
      { id: `ses_old_${stamp}`, userId: learner, expiresAt: old, createdAt: old },
      { id: `ses_new_${stamp}`, userId: learner, expiresAt: new Date(now.getTime() + HOUR) },
    ]);
    const oldJob = await enqueueJob(db, {
      kind: "priors_rollup",
      payload: {},
      dedupeKey: `ret-old:${stamp}`,
    });
    const newJob = await enqueueJob(db, {
      kind: "priors_rollup",
      payload: {},
      dedupeKey: `ret-new:${stamp}`,
    });
    await db.update(jobs).set({ status: "done", completedAt: old }).where(eq(jobs.id, oldJob.id));
    await db.update(jobs).set({ status: "done", completedAt: now }).where(eq(jobs.id, newJob.id));
    await db.insert(llmCalls).values([
      {
        id: `llm_old_${stamp}`,
        purpose: "tutor",
        provider: "mock",
        model: "mock",
        outcome: "ok",
        createdAt: old,
      },
      { id: `llm_new_${stamp}`, purpose: "tutor", provider: "mock", model: "mock", outcome: "ok" },
    ]);

    const result = await pruneByRetention(db, now, {});
    expect(result.authSessions).toBeGreaterThanOrEqual(1);
    expect(result.jobs).toBeGreaterThanOrEqual(1);
    expect(result.llmCalls).toBeGreaterThanOrEqual(1);
    const sessionIds = (
      await db
        .select({ id: authSessions.id })
        .from(authSessions)
        .where(eq(authSessions.userId, learner))
    ).map((r) => r.id);
    expect(sessionIds).toEqual([`ses_new_${stamp}`]);
    expect(await db.select().from(jobs).where(eq(jobs.id, oldJob.id))).toEqual([]);
    expect(await db.select().from(jobs).where(eq(jobs.id, newJob.id))).toHaveLength(1);
    expect(
      await db
        .select()
        .from(llmCalls)
        .where(eq(llmCalls.id, `llm_old_${stamp}`)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(llmCalls)
        .where(eq(llmCalls.id, `llm_new_${stamp}`)),
    ).toHaveLength(1);

    // LLM_CALLS_RETENTION_DAYS=0 keeps every model-call log.
    await db.insert(llmCalls).values({
      id: `llm_keep_${stamp}`,
      purpose: "tutor",
      provider: "mock",
      model: "mock",
      outcome: "ok",
      createdAt: old,
    });
    expect((await pruneByRetention(db, now, { LLM_CALLS_RETENTION_DAYS: "0" })).llmCalls).toBe(0);
    expect(
      await db
        .select()
        .from(llmCalls)
        .where(eq(llmCalls.id, `llm_keep_${stamp}`)),
    ).toHaveLength(1);

    // Error tracking retention: prunes events > 30d and resolved groups > 30d; keeps open groups.
    const oldResolvedGroup = `erg_old_res_${stamp}`;
    const oldOpenGroup = `erg_old_open_${stamp}`;
    await db.insert(errorGroups).values([
      {
        id: oldResolvedGroup,
        fingerprint: `fp_old_res_${stamp}`,
        source: "server",
        name: "OldResolvedError",
        message: "old resolved",
        firstSeen: old,
        lastSeen: old,
        count: 1,
        firstAppVersion: "0.1.0",
        lastAppVersion: "0.1.0",
        appVersions: ["0.1.0"],
        topRoute: "/api/test",
        status: "resolved",
        resolvedAt: old,
      },
      {
        id: oldOpenGroup,
        fingerprint: `fp_old_open_${stamp}`,
        source: "server",
        name: "OldOpenError",
        message: "old open",
        firstSeen: old,
        lastSeen: old,
        count: 1,
        firstAppVersion: "0.1.0",
        lastAppVersion: "0.1.0",
        appVersions: ["0.1.0"],
        topRoute: "/api/test",
        status: "open",
      },
    ]);
    await db.insert(errorEvents).values([
      {
        id: `ere_old_${stamp}`,
        groupId: oldOpenGroup,
        occurredAt: old,
        route: "/api/test",
        appVersion: "0.1.0",
        role: "signed_out",
        browserFamily: "Server",
        osFamily: "Server",
        stack: "Error: old",
      },
      {
        id: `ere_new_${stamp}`,
        groupId: oldOpenGroup,
        occurredAt: now,
        route: "/api/test",
        appVersion: "0.1.0",
        role: "signed_out",
        browserFamily: "Server",
        osFamily: "Server",
        stack: "Error: new",
      },
    ]);
    const errPrune = await pruneByRetention(db, now, {});
    expect(errPrune.errorEvents).toBeGreaterThanOrEqual(1);
    expect(errPrune.errorGroups).toBeGreaterThanOrEqual(1);
    expect(
      await db.select().from(errorGroups).where(eq(errorGroups.id, oldResolvedGroup)),
    ).toHaveLength(0);
    expect(
      await db.select().from(errorGroups).where(eq(errorGroups.id, oldOpenGroup)),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(errorEvents)
        .where(eq(errorEvents.id, `ere_old_${stamp}`)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(errorEvents)
        .where(eq(errorEvents.id, `ere_new_${stamp}`)),
    ).toHaveLength(1);
  });

  it("refreshes pilot metrics snapshot on tick and serves staff-only counts without learner names", async () => {
    await seedDatabase(db);
    const studentToken = (await createAuthSession("stu_01J00000000000000000000001", "personal", db))
      .token;
    const forbidden = await pilotMetricsHandler(
      new Request("http://localhost:3000/api/v1/admin/pilot-metrics", {
        headers: { cookie: `gaps_session=${studentToken}` },
      }),
    );
    expect(forbidden.status).toBe(403);

    await runTick({ db, kinds: [], budgetMs: 5_000 });
    const [cached] = await db
      .select()
      .from(pilotMetricsSnapshots)
      .where(eq(pilotMetricsSnapshots.id, "current"));
    expect(cached).toBeDefined();

    const staffToken = (await createAuthSession("usr_01J00000000000000000000002", "personal", db))
      .token;
    const res = await pilotMetricsHandler(
      new Request("http://localhost:3000/api/v1/admin/pilot-metrics?refresh=1", {
        headers: { cookie: `gaps_session=${staffToken}` },
      }),
    );
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    for (const seededName of ["Asha", "Ravi", "Meera", "Kabir", "Aarav", "Ananya", "Rohan"]) {
      expect(bodyText).not.toContain(seededName);
    }
    const json = JSON.parse(bodyText) as {
      gateMinLessons: number;
      basics: {
        signupsByDay: Array<{ date: string; total: number; fromInvites: number }>;
        under13Learners: number;
        age13PlusLearners: number;
        ageUnknownLearners: number;
      };
      methodByKnowledgeType: Array<{
        knowledgeType: string;
        conceptLessons: number;
        gateEvaluated: boolean;
        gateFlags: string[];
      }>;
    };
    expect(json.gateMinLessons).toBe(300);
    expect(Array.isArray(json.basics.signupsByDay)).toBe(true);
    expect(typeof json.basics.under13Learners).toBe("number");
    expect(typeof json.basics.age13PlusLearners).toBe("number");
    expect(typeof json.basics.ageUnknownLearners).toBe("number");
    expect(json.methodByKnowledgeType.map((r) => r.knowledgeType)).toEqual([
      "procedure",
      "concept",
      "interpretation",
      "skill",
    ]);
    for (const row of json.methodByKnowledgeType) {
      expect(row.gateEvaluated).toBe(false);
      expect(row.gateFlags).toEqual([]);
    }
  });
});
