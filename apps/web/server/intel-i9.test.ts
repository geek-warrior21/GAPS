import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IsoquantProvider, MockProvider, providerTermsEnv, setProviderTermsEnv } from "@gaps/ai";
import { TEMPLATES } from "@gaps/content";
import {
  and,
  attempts,
  closeSqlClients,
  cohorts,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  featureFlags,
  getDb,
  getItemInstance,
  getSqlClient,
  inArray,
  jobs,
  lessonPlans,
  listCourses,
  seedDatabase,
  studentState,
  syncContent,
  users,
} from "@gaps/db";
import { format, type AnswerSpec, type ConceptId } from "@gaps/domain";
import type { StepDto } from "@gaps/contracts";
import { eraseDueAccounts, restoreAccount } from "./account/deletion";
import { enqueueJob, processNextJob, type IntelJobHandlers } from "./intel/jobs";
import { handlePlannerJob, planForStudentWorld } from "./intel/planner";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  generateDomainId,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import { loadCourseGraph } from "./worlds/course-graph";

/**
 * Phase I9: hardening. Kill switches (each forces rules mode on the next step for every active
 * session) and fault injection (each fault ends in rules mode or a clean retry, never an error and
 * never lost evidence). Mock and fake providers only; no real model call.
 */

const ORG_ID = "org_01J00000000000000000000001";
const MOCK_ENV = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };

function correctAnswer(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "rational":
      return format(spec.value, spec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return spec.value.toString();
    case "decimal": {
      const whole = spec.value.n / spec.value.d;
      if (spec.value.n % spec.value.d === 0n) return whole.toString();
      return String(Number(spec.value.n) / Number(spec.value.d));
    }
    case "comparison":
    case "choice":
      return spec.value;
    case "order":
      return spec.value.map((r) => format(r, "improper")).join(", ");
  }
}

async function setFlag(key: string, value: Record<string, unknown>): Promise<void> {
  await getDb()
    .insert(featureFlags)
    .values({ key, value, updatedBy: "test" })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: { value, updatedBy: "test", updatedAt: new Date() },
    });
}

const stepSource = (step: StepDto | null | undefined): string | null =>
  step && step.kind === "screen" ? (step.source ?? null) : null;

describe("Phase I9: kill switches and fault injection", () => {
  const db = getDb();
  const createdUserIds: string[] = [];
  const createdCohortIds: string[] = [];
  let courseId = "";
  let conceptId: ConceptId = "";
  const prevEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase();
    prevEnv.LLM_PROVIDER = process.env.LLM_PROVIDER;
    prevEnv.AI_MONTHLY_BUDGET_INR = process.env.AI_MONTHLY_BUDGET_INR;
    for (const k of Object.keys(providerTermsEnv("mock"))) prevEnv[k] = process.env[k];
    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
    await setFlag("llm_kill_switch", { enabled: false });
    await setFlag("intel_kill_switch", { enabled: false });
    for (const c of (await listCourses(db, { status: "ready" })).filter(
      (x) => x.kind === "curated",
    )) {
      const g = await loadCourseGraph(c.id, db);
      const node = g.ownConcepts.find((n) => TEMPLATES.some((t) => t.conceptId === n.id));
      if (node) {
        courseId = c.id;
        conceptId = node.id;
        break;
      }
    }
    expect(courseId).toBeTruthy();
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await setFlag("llm_kill_switch", { enabled: false });
    await setFlag("intel_kill_switch", { enabled: false });
    if (createdUserIds.length > 0) await db.delete(users).where(inArray(users.id, createdUserIds));
    if (createdCohortIds.length > 0) {
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }
    await closeSqlClients();
  });

  /** A class learner in an intel_mode = on class, with ai_personalization consent and a world. */
  async function onLearner(tag: string) {
    const suffix = `${tag}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const cohortId = `coh_i9_${suffix}`;
    const studentId = `stu_i9_${suffix}`;
    const worldId = generateDomainId("world");
    createdCohortIds.push(cohortId);
    createdUserIds.push(studentId);
    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG_ID,
      name: `I9 ${suffix}`,
      grade: 7,
      joinCode: `I9${suffix.slice(-6).toUpperCase()}`,
      intelMode: "on",
      aiEnabled: false,
      solveEnabled: true,
    });
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: ORG_ID,
      cohortId,
      username: `i9_${suffix}`,
      displayName: `I9 Learner ${suffix}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId, stateVersion: 1, sparksTotal: 0 });
    for (const scope of ["core_learning", "ai_personalization"] as const) {
      await db.insert(consentRecords).values({
        id: `cns_i9_${scope}_${suffix}`.slice(0, 60),
        studentId,
        scope,
        method: "school_digital",
        evidenceRef: "test",
        recordedBy: studentId,
        grantedAt: new Date(),
      });
    }
    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId,
      courseId,
      origin: "browsed",
      lastOpenedAt: new Date(),
    });
    return { studentId, worldId };
  }

  /** A ready model plan (mock planner), then a session that starts on it. */
  async function sessionOnModelPlan(tag: string) {
    const l = await onLearner(tag);
    const planned = await planForStudentWorld(db, {
      studentId: l.studentId,
      worldId: l.worldId,
      conceptId,
      trigger: "plan_refresh",
      provider: new MockProvider({ tagMock: true }),
      env: MOCK_ENV,
    });
    expect(planned.planStatus).toBe("ready");
    const started = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(started.initialStep)).toBe("plan");
    return { ...l, sessionId: started.session.id, step: started.initialStep };
  }

  /** Answers the current item (advancing to one first if needed); returns the response. */
  async function answerCurrentItem(
    l: { studentId: string; sessionId: string; step: StepDto },
    correct = true,
  ) {
    let step: StepDto | null = l.step;
    let view = extractItemViewFromStep(step);
    for (let i = 0; !view && i < 6; i++) {
      step = (await advanceLearningSessionStep(l.studentId, l.sessionId, db)).step;
      view = extractItemViewFromStep(step);
    }
    expect(view).toBeTruthy();
    const item = await getItemInstance(db, view!.id);
    const raw = correct ? correctAnswer(deserializeAnswerSpec(item!.answer)) : "999/1000";
    return processSessionAttempt(
      l.studentId,
      l.sessionId,
      {
        clientAttemptId: crypto.randomUUID(),
        itemInstanceId: view!.id,
        rawAnswer: raw,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 3000,
      },
      db,
    );
  }

  const attemptCount = async (studentId: string) =>
    (await db.select({ id: attempts.id }).from(attempts).where(eq(attempts.studentId, studentId)))
      .length;

  // ---------------------------------------------------------------------------------------------
  // Kill switches: each forces rules mode on the next step for every active session.

  async function killSwitchForcesRules(flip: () => Promise<void>, unflip: () => Promise<void>) {
    const a = await sessionOnModelPlan("kill_a");
    const b = await sessionOnModelPlan("kill_b");
    await flip();
    try {
      for (const l of [a, b]) {
        const res = await answerCurrentItem(l);
        expect(res.nextStep).toBeTruthy();
        expect(stepSource(res.nextStep)).toBe("rules");
        expect(await attemptCount(l.studentId)).toBe(1);
      }
    } finally {
      await unflip();
    }
  }

  it("intel_kill_switch forces rules mode on the next step for every active session", async () => {
    await killSwitchForcesRules(
      () => setFlag("intel_kill_switch", { enabled: true }),
      () => setFlag("intel_kill_switch", { enabled: false }),
    );
  });

  it("llm_kill_switch forces rules mode on the next step for every active session", async () => {
    await killSwitchForcesRules(
      () => setFlag("llm_kill_switch", { enabled: true }),
      () => setFlag("llm_kill_switch", { enabled: false }),
    );
  });

  it("the monthly budget cap reached forces rules mode on the next step for every active session", async () => {
    const saved = process.env.AI_MONTHLY_BUDGET_INR;
    await killSwitchForcesRules(
      async () => {
        process.env.AI_MONTHLY_BUDGET_INR = "0";
      },
      async () => {
        if (saved === undefined) delete process.env.AI_MONTHLY_BUDGET_INR;
        else process.env.AI_MONTHLY_BUDGET_INR = saved;
      },
    );
  });

  // ---------------------------------------------------------------------------------------------
  // Faults: each ends in rules mode or a clean retry, never an error and never lost evidence.

  /** A learner mid-session (one answered item) whose next plan call hits `provider`. */
  async function planFaultMidSession(
    tag: string,
    provider: ConstructorParameters<typeof IsoquantProvider>[0] | null,
    fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
    env: Record<string, string> = MOCK_ENV,
  ) {
    const l = await sessionOnModelPlan(tag);
    const first = await answerCurrentItem(l);
    expect(first.nextStep).toBeTruthy();
    vi.stubGlobal("fetch", fetchImpl);
    let res;
    const t0 = Date.now();
    try {
      res = await planForStudentWorld(db, {
        studentId: l.studentId,
        worldId: l.worldId,
        conceptId,
        trigger: "plan_refresh",
        provider: provider ? new IsoquantProvider(provider) : new MockProvider(),
        env,
      });
    } finally {
      vi.unstubAllGlobals();
    }
    const elapsed = Date.now() - t0;
    // Rules fallback stored; the session goes on with the evidence kept.
    expect(res.status).toBe("stored");
    expect(res.fallbackUsed).toBe(true);
    const next = await answerCurrentItem({ ...l, step: first.nextStep! });
    expect(next.nextStep).toBeTruthy();
    expect(await attemptCount(l.studentId)).toBe(2);
    return { elapsed, next };
  }

  const ISO = {
    apiKey: "iso-test-key-1234567890",
    baseUrl: "https://isoquant.invalid/v1",
    model: "deepseek-v4.1-flash",
    family: "deepseek" as const,
    jsonMode: false,
  };

  it("fault: ISOQUANT unreachable mid-session -> rules plan, session goes on, evidence kept", async () => {
    await planFaultMidSession("iso_down", ISO, async () => {
      throw new TypeError("fetch failed");
    });
  });

  it("fault: ISOQUANT slow (10-30 s) -> the plan timeout cuts it, rules plan, session goes on", async () => {
    const { elapsed } = await planFaultMidSession(
      "iso_slow",
      ISO,
      (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          const t = setTimeout(() => resolve(new Response("{}", { status: 200 })), 10_000);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(t);
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
      { ...MOCK_ENV, PLAN_TIMEOUT_MS: "300", PLAN_REPAIR_TIMEOUT_MS: "300" },
    );
    expect(elapsed).toBeLessThan(5_000);
  });

  it("fault: ISOQUANT returns malformed JSON -> rules plan, session goes on", async () => {
    await planFaultMidSession(
      "iso_bad_json",
      ISO,
      async () => new Response('{"choices":[{"message":{"content":"{not json', { status: 200 }),
    );
  });

  it("fault: the AI budget runs out mid-day -> the plan job falls back to rules and the session goes on", async () => {
    const l = await sessionOnModelPlan("budget_midday");
    const first = await answerCurrentItem(l);
    const provider = new MockProvider();
    const res = await planForStudentWorld(db, {
      studentId: l.studentId,
      worldId: l.worldId,
      conceptId,
      trigger: "plan_refresh",
      provider,
      env: { ...MOCK_ENV, AI_MONTHLY_BUDGET_INR: "0" },
    });
    expect(res.fallbackUsed).toBe(true);
    expect(provider.recordedCalls).toHaveLength(0);
    const next = await answerCurrentItem({ ...l, step: first.nextStep! });
    expect(next.nextStep).toBeTruthy();
    expect(await attemptCount(l.studentId)).toBe(2);
  });

  it("fault: a plan job crashing is retried cleanly, and the session goes on on rules", async () => {
    const l = await onLearner("job_crash");
    const started = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(started.initialStep)).toBe("rules");
    // Due far in the future, so only this test's claims (at a later "now") can pick it up.
    const far = new Date("2099-01-01T00:00:00Z");
    const job = await enqueueJob(db, {
      kind: "plan_refresh",
      payload: { studentId: l.studentId, worldId: l.worldId, conceptId, mode: "learn" },
      dedupeKey: `i9_crash_${l.studentId}`,
      runAfter: far,
    });
    const crashing: IntelJobHandlers = {
      plan_refresh: async ({ db: d, job: j }) => {
        if (j.id === job.id) throw new Error("planner crashed");
        await handlePlannerJob(d, j);
      },
    };
    let mine = null;
    for (let i = 0; i < 50 && !mine; i++) {
      const r = await processNextJob(db, crashing, new Date("2099-06-01T00:00:00Z"));
      if (!r.processed) break;
      if (r.jobId === job.id) mine = r;
    }
    expect(mine).toBeTruthy();
    const [row] = await db.select().from(jobs).where(eq(jobs.id, job.id));
    // A clean retry: back to pending with the error noted, not lost and not failed yet.
    expect(row?.status).toBe("pending");
    expect(row?.attempts).toBe(1);
    expect(row?.lastError).toBe("planner crashed");
    const res = await answerCurrentItem({
      studentId: l.studentId,
      sessionId: started.session.id,
      step: started.initialStep,
    });
    // The session goes on (on rules, or on a plan its own refresh job made meanwhile).
    expect(["rules", "plan"]).toContain(stepSource(res.nextStep));
    expect(await attemptCount(l.studentId)).toBe(1);
    await db.delete(jobs).where(eq(jobs.id, job.id));
  });

  it("fault: a DB rollback during plan activation -> both writes roll back, the step is served on rules", async () => {
    const l = await onLearner("activation_rollback");
    const planned = await planForStudentWorld(db, {
      studentId: l.studentId,
      worldId: l.worldId,
      conceptId,
      trigger: "plan_refresh",
      provider: new MockProvider({ tagMock: true }),
      env: MOCK_ENV,
    });
    const planId = planned.planId!;
    const fn = `i9_fail_activation_${Date.now()}`;
    const sqlc = getSqlClient();
    await sqlc.unsafe(`
      CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.id = '${planId}' AND NEW.status = 'active' THEN
          RAISE EXCEPTION 'injected activation failure';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER ${fn} BEFORE UPDATE ON lesson_plans FOR EACH ROW EXECUTE FUNCTION ${fn}();
    `);
    let started;
    try {
      started = await startLearningSession(
        l.studentId,
        { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
        db,
      );
    } finally {
      await sqlc.unsafe(`DROP TRIGGER ${fn} ON lesson_plans; DROP FUNCTION ${fn}();`);
    }
    expect(stepSource(started.initialStep)).toBe("rules");
    const [plan] = await db.select().from(lessonPlans).where(eq(lessonPlans.id, planId));
    expect(plan?.status).toBe("ready");
    // A clean retry: the next session start activates it.
    const again = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(again.initialStep)).toBe("plan");
  });

  it("fault: two plan jobs for one session -> exactly one plan becomes active", async () => {
    const l = await onLearner("two_jobs");
    const run = () =>
      planForStudentWorld(db, {
        studentId: l.studentId,
        worldId: l.worldId,
        conceptId,
        trigger: "plan_refresh",
        provider: new MockProvider({ tagMock: true }),
        env: MOCK_ENV,
      });
    const [p1, p2] = await Promise.all([run(), run()]);
    expect(p1.planStatus).toBe("ready");
    expect(p2.planStatus).toBe("ready");
    const started = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(started.initialStep)).toBe("plan");
    const rows = await db
      .select({ status: lessonPlans.status })
      .from(lessonPlans)
      .where(
        and(
          eq(lessonPlans.studentId, l.studentId),
          inArray(lessonPlans.id, [p1.planId!, p2.planId!]),
        ),
      );
    expect(rows.filter((r) => r.status === "active")).toHaveLength(1);
    expect(rows.filter((r) => r.status === "ready")).toHaveLength(0);
  });

  it("fault: clock skew in basis checks -> a plan stamped far in the future is not used (rules), a small skew is tolerated", async () => {
    const l = await onLearner("skew");
    const planned = await planForStudentWorld(db, {
      studentId: l.studentId,
      worldId: l.worldId,
      conceptId,
      trigger: "plan_refresh",
      provider: new MockProvider({ tagMock: true }),
      env: MOCK_ENV,
    });
    const planId = planned.planId!;
    // A worker clock an hour ahead.
    await db
      .update(lessonPlans)
      .set({ createdAt: new Date(Date.now() + 60 * 60 * 1000) })
      .where(eq(lessonPlans.id, planId));
    const s1 = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(s1.initialStep)).toBe("rules");
    // A minute ahead is within tolerance.
    await db
      .update(lessonPlans)
      .set({ createdAt: new Date(Date.now() + 60 * 1000) })
      .where(eq(lessonPlans.id, planId));
    const s2 = await startLearningSession(
      l.studentId,
      { mode: "learn", worldId: l.worldId, focusConceptId: conceptId, budgetS: 900 },
      db,
    );
    expect(stepSource(s2.initialStep)).toBe("plan");
  });

  it("fault: the deletion cool-down sweep racing a restore -> the restore wins, nothing is erased", async () => {
    const id = `stu_i9_restore_${Date.now()}`;
    createdUserIds.push(id);
    const scheduledFor = new Date(Date.now() - 1000);
    await db.insert(users).values({
      id,
      role: "student",
      displayName: "I9 Restore",
      email: `${id}@example.test`,
      passwordHash: "unused",
      status: "deletion_pending",
      deletionScheduledFor: scheduledFor,
    });
    // Hold the learner lock so the two queue on it: the restore first, then the sweep, which has
    // already listed this learner as due.
    const sqlc = getSqlClient();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = sqlc.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext('student'), hashtext(${id}))`;
      locked();
      await held;
    });
    await isLocked;
    // The learner's clock: still inside the cool-down.
    const restore = restoreAccount(id, db, new Date(scheduledFor.getTime() - 500));
    await new Promise((r) => setTimeout(r, 300));
    const sweep = eraseDueAccounts(db, new Date());
    await new Promise((r) => setTimeout(r, 300));
    release();
    await holder;
    await restore;
    await sweep;
    const [row] = await db.select().from(users).where(eq(users.id, id));
    expect(row?.status).toBe("active");
    expect(row?.deletionScheduledFor).toBeNull();
  });
});
