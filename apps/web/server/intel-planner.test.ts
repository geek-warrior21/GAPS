import { describe, expect, it, afterAll, beforeAll, vi } from "vitest";
import { z } from "zod";
import {
  IsoquantProvider,
  MockProvider,
  type MockFaultMode,
  providerTermsEnv,
  setProviderTermsEnv,
} from "@gaps/ai";
import { TEMPLATES } from "@gaps/content";
import {
  and,
  closeSqlClients,
  cohorts,
  consentRecords,
  createOrUnarchiveWorld,
  createStudentRepo,
  decisionTraces,
  eq,
  featureFlags,
  getDb,
  getItemInstance,
  gte,
  inArray,
  jobs,
  lessonPlans,
  listCourses,
  llmCalls,
  seedDatabase,
  studentState,
  syncContent,
  users,
} from "@gaps/db";
import { format, type AnswerSpec, type ConceptId } from "@gaps/domain";
import { checkPlannerAiPermission } from "./ai/gateway";
import { processNextJob } from "./intel/jobs";
import { enqueueDailyPlanAheadForRecentWorlds, planForStudentWorld } from "./intel/planner";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  generateDomainId,
  processSessionAttempt,
  requestSessionHelp,
  startLearningSession,
} from "./session/engine";
import { loadCourseGraph } from "./worlds/course-graph";

function formatCorrectAnswer(answerSpec: AnswerSpec): string {
  switch (answerSpec.kind) {
    case "rational":
      return format(answerSpec.value, answerSpec.form === "mixed" ? "mixed" : "improper");
    case "integer":
      return answerSpec.value.toString();
    case "decimal": {
      const whole = answerSpec.value.n / answerSpec.value.d;
      const rem = answerSpec.value.n % answerSpec.value.d;
      if (rem === 0n) return whole.toString();
      return String(Number(answerSpec.value.n) / Number(answerSpec.value.d));
    }
    case "comparison":
    case "choice":
      return answerSpec.value;
    case "order":
      return answerSpec.value.map((r) => format(r, "improper")).join(", ");
  }
}

const ORG_ID = "org_01J00000000000000000000001";

async function setFlag(key: string, value: Record<string, unknown>, db = getDb()): Promise<void> {
  await db
    .insert(featureFlags)
    .values({
      key,
      value,
      updatedBy: "test",
    })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: { value, updatedBy: "test", updatedAt: new Date() },
    });
}

describe("Phase I5: Intelligence planner pipeline, §A15 gates, shadow mode & beat-boundary switching", () => {
  const db = getDb();
  const prevEnv: Record<string, string | undefined> = {};
  const createdUserIds: string[] = [];
  const createdCohortIds: string[] = [];
  let exactCourseId = "";
  let primaryConceptId: ConceptId = "";

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase();
    prevEnv.LLM_PROVIDER = process.env.LLM_PROVIDER;
    for (const k of Object.keys(providerTermsEnv("mock"))) prevEnv[k] = process.env[k];
    prevEnv.INTEL_PLANS_PER_STUDENT_PER_DAY = process.env.INTEL_PLANS_PER_STUDENT_PER_DAY;
    await setFlag("llm_kill_switch", { enabled: false }, db);
    await setFlag("intel_kill_switch", { enabled: false }, db);

    const readyCurated = (await listCourses(db, { status: "ready" })).filter(
      (c) => c.kind === "curated",
    );
    expect(readyCurated.length).toBeGreaterThan(0);
    for (const c of readyCurated) {
      const g = await loadCourseGraph(c.id, db);
      const firstMatch = g.ownConcepts.find((node) =>
        TEMPLATES.some((t) => t.conceptId === node.id),
      );
      if (firstMatch) {
        exactCourseId = c.id;
        primaryConceptId = firstMatch.id;
        break;
      }
    }
    expect(exactCourseId).toBeTruthy();
    expect(primaryConceptId).toBeTruthy();
  });

  afterAll(async () => {
    process.env.LLM_PROVIDER = prevEnv.LLM_PROVIDER;
    for (const k of Object.keys(providerTermsEnv("mock"))) process.env[k] = prevEnv[k];
    process.env.INTEL_PLANS_PER_STUDENT_PER_DAY = prevEnv.INTEL_PLANS_PER_STUDENT_PER_DAY;
    await setFlag("llm_kill_switch", { enabled: false }, db);
    await setFlag("intel_kill_switch", { enabled: false }, db);
    await setFlag("individual_intel_mode", { mode: "off" }, db);
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (createdCohortIds.length > 0) {
      await db.delete(cohorts).where(inArray(cohorts.id, createdCohortIds));
    }
    await closeSqlClients();
  });

  async function setupClassStudent(opts: {
    readonly tag: string;
    readonly intelMode: "off" | "shadow" | "on";
    readonly grantPersonalization?: boolean;
  }) {
    const suffix = `${opts.tag}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const cohortId = `coh_i5_${suffix}`;
    const studentId = `stu_i5_${suffix}`;
    const worldId = generateDomainId("world");
    createdCohortIds.push(cohortId);
    createdUserIds.push(studentId);

    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG_ID,
      name: `Test Cohort ${suffix}`,
      grade: 7,
      joinCode: `JC${suffix.slice(-6).toUpperCase()}`,
      intelMode: opts.intelMode,
      aiEnabled: false,
      solveEnabled: true,
    });

    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: ORG_ID,
      cohortId,
      username: `user_${suffix}`,
      displayName: `Secret Learner Name ${suffix}`,
      pinHash: "hash",
      status: "active",
    });

    await db.insert(studentState).values({
      studentId,
      stateVersion: 1,
      sparksTotal: 0,
    });

    await db.insert(consentRecords).values({
      id: `cns_i5_core_${suffix}`,
      studentId,
      scope: "core_learning",
      method: "school_digital",
      evidenceRef: "test-core",
      recordedBy: studentId,
      grantedAt: new Date(),
    });

    if (opts.grantPersonalization) {
      await db.insert(consentRecords).values({
        id: `cns_i5_${suffix}`,
        studentId,
        scope: "ai_personalization",
        method: "school_digital",
        evidenceRef: "test-consent",
        recordedBy: studentId,
        grantedAt: new Date(),
      });
    }

    await createOrUnarchiveWorld(db, {
      id: worldId,
      studentId,
      courseId: exactCourseId,
      origin: "browsed",
      lastOpenedAt: new Date(),
    });

    return { cohortId, studentId, worldId, suffix };
  }

  it("enforces the complete §A15 + §A20.4 planner gate matrix & records blocked outcomes in llm_calls", async () => {
    const { cohortId, studentId, worldId } = await setupClassStudent({
      tag: "gates",
      intelMode: "on",
      grantPersonalization: false,
    });

    const mockEnv = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock", false) };

    const gZdr = await checkPlannerAiPermission(studentId, db, mockEnv);
    expect(gZdr).toEqual({ allowed: false, reason: "runtime_disabled", intelMode: "on" });

    const dpaEnv = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };
    const gConsent = await checkPlannerAiPermission(studentId, db, dpaEnv);
    expect(gConsent).toEqual({ allowed: false, reason: "no_consent", intelMode: "on" });

    const gatedRun = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      env: dpaEnv,
    });
    expect(gatedRun.status).toBe("gated");
    expect(gatedRun.gateReason).toBe("no_consent");

    const disabledCalls = await db
      .select()
      .from(llmCalls)
      .where(and(eq(llmCalls.purpose, "plan"), eq(llmCalls.outcome, "disabled")));
    expect(disabledCalls.length).toBeGreaterThanOrEqual(1);

    await db.insert(consentRecords).values({
      id: `cns_i5_grant_${Date.now()}`,
      studentId,
      scope: "ai_personalization",
      method: "school_digital",
      evidenceRef: "test",
      recordedBy: studentId,
      grantedAt: new Date(),
    });
    expect(await checkPlannerAiPermission(studentId, db, dpaEnv)).toEqual({
      allowed: true,
      intelMode: "on",
      allowBetaComponents: false,
      cohortId,
    });

    await setFlag("intel_kill_switch", { enabled: true }, db);
    expect(await checkPlannerAiPermission(studentId, db, dpaEnv)).toEqual({
      allowed: false,
      reason: "kill_switch",
      intelMode: "off",
    });
    await setFlag("intel_kill_switch", { enabled: false }, db);

    await setFlag("llm_kill_switch", { enabled: true }, db);
    expect(await checkPlannerAiPermission(studentId, db, dpaEnv)).toEqual({
      allowed: false,
      reason: "kill_switch",
      intelMode: "off",
    });
    await setFlag("llm_kill_switch", { enabled: false }, db);

    const provider = new MockProvider();
    await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      provider,
      env: { ...dpaEnv, INTEL_PLANS_PER_STUDENT_PER_DAY: "1" },
    });
    const budgetRun = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      provider,
      env: { ...dpaEnv, INTEL_PLANS_PER_STUDENT_PER_DAY: "1" },
    });
    expect(budgetRun.status).toBe("gated");
    expect(budgetRun.gateReason).toBe("daily_limit");

    const blockedCalls = await db
      .select()
      .from(llmCalls)
      .where(and(eq(llmCalls.purpose, "plan"), eq(llmCalls.outcome, "budget_blocked")));
    expect(blockedCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("supports cohortless individual_intel_mode (§A20.4) and immediate consent revocation", async () => {
    const suffix = `indiv_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const studentId = `stu_i5_${suffix}`;
    createdUserIds.push(studentId);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      username: `indiv_${suffix}`,
      displayName: "Independent Learner",
      status: "active",
      birthYear: 1998,
      birthMonth: 5,
    });

    await setFlag("individual_intel_mode", { mode: "shadow" }, db);
    const env = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };

    expect(await checkPlannerAiPermission(studentId, db, env)).toEqual({
      allowed: false,
      reason: "no_consent",
      intelMode: "shadow",
    });

    const consentId = `cns_i5_ind_${suffix}`;
    await db.insert(consentRecords).values({
      id: consentId,
      studentId,
      scope: "ai_personalization",
      method: "self_online",
      evidenceRef: "self",
      recordedBy: studentId,
      grantedAt: new Date(),
    });
    expect(await checkPlannerAiPermission(studentId, db, env)).toEqual({
      allowed: true,
      intelMode: "shadow",
      allowBetaComponents: false,
      cohortId: null,
    });

    await db
      .update(consentRecords)
      .set({ revokedAt: new Date(), revokedBy: studentId })
      .where(eq(consentRecords.id, consentId));
    expect(await checkPlannerAiPermission(studentId, db, env)).toEqual({
      allowed: false,
      reason: "no_consent",
      intelMode: "shadow",
    });
    await setFlag("individual_intel_mode", { mode: "off" }, db);
  });

  it("strips all PII/internal IDs from plan requests (I5, I16), handles 1 repair -> fallback, and keeps 0 calls on /attempt & /help (I10)", async () => {
    const { studentId, worldId, suffix } = await setupClassStudent({
      tag: "capture",
      intelMode: "on",
      grantPersonalization: true,
    });

    const env = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };

    // 1. Capture a real planner request (with repair -> success)
    const repairProvider = new MockProvider({
      faultSequence: ["unknown_component", "valid_plan"] as MockFaultMode[],
    });
    const repairedRes = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_ahead",
      provider: repairProvider,
      env,
    });

    expect(repairedRes.status).toBe("stored");
    expect(repairedRes.planStatus).toBe("ready");
    expect(repairedRes.source).toBe("repaired");
    expect(repairedRes.repairCount).toBe(1);
    expect(repairProvider.recordedCalls.map((c) => c.purpose)).toEqual(["plan", "plan_repair"]);

    // Verify zero PII or internal IDs in system + input
    for (const call of repairProvider.recordedCalls) {
      const payloadText = `${call.system}\n${call.input}`;
      expect(payloadText).not.toContain(`Secret Learner Name ${suffix}`);
      expect(payloadText).not.toContain(`user_${suffix}`);
      expect(payloadText).not.toContain(studentId);
      expect(payloadText).not.toContain(worldId);
      expect(payloadText).not.toMatch(/\b(usr|stu|coh|ses|att|evt|dec|wld)_[A-Za-z0-9]+/);
    }

    // The snapshot is exactly the allowlist (E3.5 adds `audience`, the voice band only).
    const snapshotOf = (input: string) =>
      JSON.parse(
        input.split("<learner_snapshot>\n")[1]!.split("\n</learner_snapshot>")[0]!,
      ) as Record<string, unknown>;
    const snap = snapshotOf(repairProvider.recordedCalls[0]!.input);
    expect(Object.keys(snap).sort()).toEqual(
      [
        "schema",
        "ref",
        "gradeBand",
        "locale",
        "readingLevel",
        "audience",
        "interests",
        "accessibility",
        "session",
        "focus",
        "prerequisites",
        "dueReviews",
        "pedagogyEvidence",
        "selfReport",
        "cohortPrior",
        "pace",
        "content",
      ].sort(),
    );
    // No birth date stored: the youngest band.
    expect(snap.audience).toBe("child");

    // An adult learner: the band is "adult", and the birth year and month never leave the server.
    await db.update(users).set({ birthYear: 1987, birthMonth: 11 }).where(eq(users.id, studentId));
    const adultProvider = new MockProvider({ faultSequence: ["valid_plan"] as MockFaultMode[] });
    await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      provider: adultProvider,
      env,
    });
    const adultCall = adultProvider.recordedCalls[0]!;
    expect(snapshotOf(adultCall.input).audience).toBe("adult");
    expect(`${adultCall.system}\n${adultCall.input}`).not.toContain("1987");
    expect(JSON.stringify(snapshotOf(adultCall.input))).not.toMatch(/birth/i);
    await db
      .update(users)
      .set({ birthYear: null, birthMonth: null })
      .where(eq(users.id, studentId));

    // 2. Second invalid repair falls back to rules cleanly
    const failingProvider = new MockProvider({
      faultSequence: ["labels_the_child", "labels_the_child"] as MockFaultMode[],
    });
    const fallbackRes = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      provider: failingProvider,
      env,
    });
    expect(fallbackRes.status).toBe("stored");
    expect(fallbackRes.planStatus).toBe("rejected");
    expect(fallbackRes.fallbackUsed).toBe(true);
    expect(fallbackRes.repairCount).toBe(1);

    // 3. Runtime spy (I10): zero outbound provider calls during /sessions start, attempt, help, advance
    process.env.LLM_PROVIDER = "openai";
    setProviderTermsEnv(process.env, "openai", false);
    const originalFetch = globalThis.fetch;
    let outboundFetchCalls = 0;
    globalThis.fetch = (async () => {
      outboundFetchCalls += 1;
      throw new Error("Runtime MUST NOT make outbound LLM fetch calls");
    }) as typeof fetch;

    try {
      const started = await startLearningSession(
        studentId,
        { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
        db,
      );
      expect(outboundFetchCalls).toBe(0);
      const itemView = extractItemViewFromStep(started.initialStep);
      expect(itemView?.id).toBeTruthy();

      await processSessionAttempt(
        studentId,
        started.session.id,
        {
          clientAttemptId: `att_i5_spy_1_${Date.now()}`,
          itemInstanceId: itemView!.id,
          rawAnswer: "99/100",
          assistanceLevel: 0,
          tryNo: 1,
          latencyMs: 1200,
        },
        db,
      );
      expect(outboundFetchCalls).toBe(0);

      await requestSessionHelp(studentId, started.session.id, { kind: "hint" }, db);
      expect(outboundFetchCalls).toBe(0);

      await advanceLearningSessionStep(studentId, started.session.id, db);
      expect(outboundFetchCalls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("strips all PII/internal IDs from plan requests sent through the ISOQUANT provider (I5, I16)", async () => {
    const { studentId, worldId, suffix } = await setupClassStudent({
      tag: "isoquant",
      intelMode: "on",
      grantPersonalization: true,
    });
    // A fake ISOQUANT endpoint (never a real call) that answers like the mock planner.
    const mock = new MockProvider();
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        messages: Array<{ content: string }>;
        max_tokens: number;
      };
      bodies.push(body as unknown as Record<string, unknown>);
      const res = await mock.generate({
        purpose: "plan",
        system: body.messages[0]!.content,
        input: body.messages[1]!.content,
        schema: z.unknown(),
        maxOutputTokens: body.max_tokens,
        timeoutMs: 5000,
      });
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(res.ok ? res.value : {}) } }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { status: 200 },
      );
    });
    try {
      const provider = new IsoquantProvider({
        apiKey: "iso-test-key-1234567890",
        baseUrl: "https://isoquant.invalid/v1",
        model: "deepseek-v4.1-flash",
        family: "deepseek",
        jsonMode: false,
      });
      const res = await planForStudentWorld(db, {
        studentId,
        worldId,
        trigger: "plan_ahead",
        provider,
        env: { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") },
      });
      expect(res.status).toBe("stored");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      expect(body.model).toBe("deepseek-v4.1-flash");
      const payloadText = JSON.stringify(body);
      expect(payloadText).not.toContain(`Secret Learner Name ${suffix}`);
      expect(payloadText).not.toContain(`user_${suffix}`);
      expect(payloadText).not.toContain(studentId);
      expect(payloadText).not.toContain(worldId);
      expect(payloadText).not.toMatch(/\b(usr|stu|coh|ses|att|evt|dec|wld)_[A-Za-z0-9]+/);
    }
  });

  it("E2.4: when the monthly budget runs out mid-session, the next plan falls back to rules and the session goes on", async () => {
    const { studentId, worldId } = await setupClassStudent({
      tag: "budget",
      intelMode: "on",
      grantPersonalization: true,
    });
    const env = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };
    const first = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_ahead",
      provider: new MockProvider(),
      env,
    });
    expect(first.status).toBe("stored");
    expect(first.fallbackUsed).toBe(false);

    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );
    expect(started.initialStep).toBeTruthy();

    // The month's budget is now spent (cap ₹0): the next plan's model call refuses.
    const startedAt = new Date();
    const provider = new MockProvider();
    const next = await planForStudentWorld(db, {
      studentId,
      worldId,
      trigger: "plan_refresh",
      provider,
      env: { ...env, AI_MONTHLY_BUDGET_INR: "0" },
    });
    expect(next.status).toBe("stored");
    expect(next.fallbackUsed).toBe(true);
    expect(provider.recordedCalls).toHaveLength(0);
    const refused = await db
      .select()
      .from(llmCalls)
      .where(and(gte(llmCalls.createdAt, startedAt), eq(llmCalls.outcome, "budget_monthly")));
    expect(refused.some((r) => r.purpose === "plan")).toBe(true);

    // The session's next step is served (rules), with no model call.
    const adv = await advanceLearningSessionStep(studentId, started.session.id, db);
    expect(adv.step).toBeTruthy();
    expect(provider.recordedCalls).toHaveLength(0);
  });

  it("shadow mode stores status='shadow', writes decision_traces source='shadow', and never alters student steps", async () => {
    const { studentId, worldId } = await setupClassStudent({
      tag: "shadow",
      intelMode: "shadow",
      grantPersonalization: true,
    });

    const provider = new MockProvider({ tagMock: true });
    const env = { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") };
    const shadowPlan = await planForStudentWorld(db, {
      studentId,
      worldId,
      conceptId: primaryConceptId,
      trigger: "plan_ahead",
      provider,
      env,
    });

    expect(shadowPlan.status).toBe("stored");
    expect(shadowPlan.planStatus).toBe("shadow");

    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );

    expect(started.initialStep.kind).toBe("screen");
    if (started.initialStep.kind === "screen") {
      expect(started.initialStep.source).toBe("rules");
      const goalComp = started.initialStep.screen.components.find((c) => c.c === "goal.banner");
      expect(JSON.stringify(goalComp ?? {})).not.toContain("[mock]");
    }
    const itemView = extractItemViewFromStep(started.initialStep);
    expect(itemView?.id).toBeTruthy();

    await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: `att_shadow_1_${Date.now()}`,
        itemInstanceId: itemView!.id,
        rawAnswer: "99/100",
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 1500,
      },
      db,
    );

    const traces = await db
      .select()
      .from(decisionTraces)
      .where(eq(decisionTraces.sessionId, started.session.id));
    const shadowTraces = traces.filter((t) => t.source === "shadow");
    const liveTraces = traces.filter((t) => t.source !== "shadow");

    expect(shadowTraces.length).toBeGreaterThanOrEqual(2);
    expect(liveTraces.length).toBeGreaterThanOrEqual(2);
    expect(shadowTraces.every((t) => t.planId === shadowPlan.planId)).toBe(true);
    expect(liveTraces.every((t) => t.planId !== shadowPlan.planId)).toBe(true);
  });

  it("on mode enqueues plan_refresh when missing, keeps rules mid-beat, and switches strictly at beat boundaries", async () => {
    const { studentId, worldId } = await setupClassStudent({
      tag: "switch",
      intelMode: "on",
      grantPersonalization: true,
    });

    // 1. Start session with NO ready model plan yet -> starts on rules & enqueues plan_refresh
    const started = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );
    expect(started.initialStep.kind).toBe("screen");
    if (started.initialStep.kind === "screen") {
      expect(started.initialStep.source).toBe("rules");
    }

    const refreshJobs = await db
      .select()
      .from(jobs)
      .where(and(eq(jobs.kind, "plan_refresh"), eq(jobs.status, "pending")));
    expect(refreshJobs.some((j) => (j.payload as { worldId?: string }).worldId === worldId)).toBe(
      true,
    );

    // 2. Run planner now to generate a ready model plan (tagged [mock])
    const modelRes = await planForStudentWorld(db, {
      studentId,
      worldId,
      conceptId: primaryConceptId,
      trigger: "plan_refresh",
      provider: new MockProvider({ tagMock: true }),
      env: { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") },
    });
    expect(modelRes.planStatus).toBe("ready");

    // 3. Submit an incorrect attempt -> triggers tryAgain / open move (NOT a beat boundary!) -> MUST stay on rules!
    const startItemView = extractItemViewFromStep(started.initialStep);
    expect(startItemView?.id).toBeTruthy();
    const attMiss = await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: `att_miss_midbeat_${Date.now()}`,
        itemInstanceId: startItemView!.id,
        rawAnswer: "99/100",
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 900,
      },
      db,
    );
    expect(attMiss.nextStep?.kind).toBe("screen");
    if (attMiss.nextStep?.kind === "screen") {
      expect(attMiss.nextStep.source).toBe("rules");
    }

    // 4. Help request -> MUST NOT switch
    const helpRes = await requestSessionHelp(studentId, started.session.id, { kind: "hint" }, db);
    expect(helpRes.step?.kind).toBe("screen");
    if (helpRes.step?.kind === "screen") {
      expect(helpRes.step.source).toBe("rules");
    }

    // Resume back to item cleanly (still in Beat 0 retry / same item) -> still rules!
    const resumed = await advanceLearningSessionStep(studentId, started.session.id, db);
    const activeItemView = extractItemViewFromStep(resumed.step);
    expect(activeItemView?.id).toBeTruthy();

    // 5. Solve Beat 0's DIAGNOSE item correctly -> finishes Beat 0 and crosses into Beat 1 -> switches at beat boundary!
    const itemRow = await getItemInstance(db, activeItemView!.id);
    const rightStr = formatCorrectAnswer(deserializeAnswerSpec(itemRow!.answer));

    const attPassBeat0 = await processSessionAttempt(
      studentId,
      started.session.id,
      {
        clientAttemptId: `att_pass_boundary_${Date.now()}`,
        itemInstanceId: activeItemView!.id,
        rawAnswer: rightStr,
        assistanceLevel: 1,
        tryNo: 2,
        latencyMs: 1100,
      },
      db,
    );
    expect(attPassBeat0.nextStep?.kind).toBe("screen");
    if (attPassBeat0.nextStep?.kind === "screen") {
      expect(attPassBeat0.nextStep.source).toBe("plan");
    }

    const [promotedRow] = await db
      .select()
      .from(lessonPlans)
      .where(eq(lessonPlans.id, modelRes.planId!))
      .limit(1);
    expect(promotedRow?.status).toBe("active");
    expect(promotedRow?.activatedAt).toBeTruthy();
  });

  it("caps mid-session replans at 2, handles escalations, and runs daily plan_ahead sweep per recent active world", async () => {
    const { studentId, worldId } = await setupClassStudent({
      tag: "replan",
      intelMode: "on",
      grantPersonalization: true,
    });

    await db.update(jobs).set({ status: "done" }).where(eq(jobs.status, "pending"));

    // Daily sweep enqueues one plan_ahead job for this student's most recently opened active world
    const sweepCount = await enqueueDailyPlanAheadForRecentWorlds(db, new Date(), {
      studentIds: [studentId],
    });
    expect(sweepCount).toBe(1);
    const repeatSweep = await enqueueDailyPlanAheadForRecentWorlds(db, new Date(), {
      studentIds: [studentId],
    });
    expect(repeatSweep).toBe(0);

    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
    const jobRes = await processNextJob(db);
    expect(jobRes.processed).toBe(true);
    expect(jobRes.kind).toBe("plan_ahead");

    const storedPlans = await db
      .select()
      .from(lessonPlans)
      .where(and(eq(lessonPlans.studentId, studentId), eq(lessonPlans.worldId, worldId)));
    expect(storedPlans.length).toBeGreaterThanOrEqual(1);

    // Mid-session escalation triggers plan_refresh and caps replans at 2 per session
    await db.update(jobs).set({ status: "done" }).where(eq(jobs.status, "pending"));
    const sess = await startLearningSession(
      studentId,
      { mode: "learn", worldId, focusConceptId: primaryConceptId, budgetS: 900 },
      db,
    );
    const repo = createStudentRepo(studentId, db);

    let currentStep = sess.initialStep;
    let prevItemId: string | null = null;
    for (let i = 1; i <= 10; i++) {
      const cur = await repo.getSession(sess.session.id);
      if (cur?.status === "completed") break;
      let view = extractItemViewFromStep(currentStep);
      if (!view) {
        const adv = await advanceLearningSessionStep(studentId, sess.session.id, db);
        currentStep = adv.step;
        view = extractItemViewFromStep(currentStep);
      }
      if (!view) break;
      const tryNo = prevItemId === view.id ? 2 : 1;
      prevItemId = view.id;
      const res = await processSessionAttempt(
        studentId,
        sess.session.id,
        {
          clientAttemptId: `att_esc_${i}_${Date.now()}`,
          itemInstanceId: view.id,
          rawAnswer: "99/100",
          assistanceLevel: tryNo > 1 ? 1 : 0,
          tryNo,
          latencyMs: 600,
        },
        db,
      );
      if (res.sessionCompleted || !res.nextStep) break;
      currentStep = res.nextStep;
    }

    const updatedSess = await repo.getSession(sess.session.id);
    const counters = updatedSess?.counters as { replansUsed?: number } | undefined;
    expect(counters?.replansUsed ?? 0).toBeGreaterThanOrEqual(1);
    expect(counters?.replansUsed ?? 0).toBeLessThanOrEqual(2);

    const pendingRefresh = await db
      .select()
      .from(jobs)
      .where(and(eq(jobs.kind, "plan_refresh"), eq(jobs.status, "pending")));
    expect(
      pendingRefresh.some(
        (j) =>
          (j.payload as { sessionId?: string; trigger?: string }).sessionId === sess.session.id,
      ),
    ).toBe(true);
  });
});
