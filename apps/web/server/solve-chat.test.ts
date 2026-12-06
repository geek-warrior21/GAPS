import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider, providerTermsEnv } from "@gaps/ai";
import { todayInKolkata, type SolveTurnResponse } from "@gaps/contracts";
import {
  attempts,
  closeSqlClients,
  cohorts,
  conceptBeliefs,
  consentRecords,
  eq,
  flags,
  getDb,
  seedDatabase,
  solveThreads,
  startMembership,
  studentState,
  teacherCohorts,
  users,
} from "@gaps/db";
import { evaluateArithmeticExpression, format } from "@gaps/domain";
import { POST as turnHandler } from "@/app/api/v1/solve/[threadId]/turn/route";
import { POST as revealHandler } from "@/app/api/v1/solve/[threadId]/reveal/route";
import messages from "../messages/en.json" with { type: "json" };
import { MODEL_OFF_NOTICE } from "./solve/chat";
import { createAuthSession } from "./auth/session";
import { setSelfLearnerAiConsent } from "./auth/welcome";
import { provisionMembership } from "./classes/membership";
import { initSolveWithMe } from "./session/engine";
import { revealSolve, solveTurn } from "./solve/chat";

/**
 * E4.2 (founder decision B7): Solve With Me recall-first AI chat with the reveal rules.
 * Replaces the two I7 Part 0.4 checks that pinned "no AI chat" (see the commit body).
 * Mock provider only.
 */

const db = getDb();
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const SEEDED_COHORT = "coh_01J00000000000000000000001";
const tag = `${Date.now()}`;
const COHORT = `coh_chat_${tag}`;
const created: string[] = [];
let seq = 0;
const ENV: Record<string, string | undefined> = {
  ...process.env,
  LLM_PROVIDER: "mock",
  ...providerTermsEnv("mock"),
};
delete ENV.FEATURE_SOLVE_WITH_ME;

async function classLearner(): Promise<string> {
  seq += 1;
  const id = `stu_chat_${tag}_${seq}`;
  created.push(id);
  const today = todayInKolkata();
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    const [seeded] = await tx.select().from(cohorts).where(eq(cohorts.id, SEEDED_COHORT));
    await tx.insert(users).values({
      id,
      role: "student",
      orgId: seeded!.orgId,
      displayName: `Chat Learner ${seq}`,
      username: `chat_${tag}_${seq}`,
      pinHash: "hash",
      status: "active",
      birthYear: today.year - 15,
      birthMonth: 1,
    });
    await provisionMembership(tx, { studentId: id, cohortId: COHORT, actorId: STAFF_ID });
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0, sparksTotal: 0 });
  for (const scope of ["core_learning", "ai_free_text"] as const) {
    await db.insert(consentRecords).values({
      id: `con_chat_${tag}_${seq}_${scope}`,
      studentId: id,
      scope,
      method: "school_paper",
      evidenceRef: "SOLVE-CHAT",
      recordedBy: TEACHER_ID,
      grantedAt: new Date(),
    });
  }
  return id;
}

/** A 15-year-old who joined the class with its code; the organiser recorded AI-help consent. */
async function selfJoinedWithOrganiserConsent(): Promise<string> {
  seq += 1;
  const id = `stu_chat_${tag}_${seq}`;
  created.push(id);
  const today = todayInKolkata();
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    await tx.insert(users).values({
      id,
      role: "student",
      displayName: `Joined Learner ${seq}`,
      email: `chat-${tag}-${seq}@example.test`,
      passwordHash: "scrypt$test",
      status: "active",
      birthYear: today.year - 15,
      birthMonth: 1,
    });
    await startMembership(tx, {
      id: `cmb_chat_${tag}_${seq}`,
      studentId: id,
      cohortId: COHORT,
      source: "self_join",
      joinedAt: new Date(),
    });
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0, sparksTotal: 0 });
  await db.insert(consentRecords).values([
    {
      id: `con_chat_${tag}_${seq}_core`,
      studentId: id,
      scope: "core_learning",
      method: "self_online",
      evidenceRef: "SOLVE-CHAT",
      recordedBy: id,
      grantedAt: new Date(),
    },
    {
      id: `con_chat_${tag}_${seq}_ai`,
      studentId: id,
      scope: "ai_free_text",
      method: "school_digital",
      evidenceRef: "ORGANISER-REF-001",
      recordedBy: TEACHER_ID,
      grantedAt: new Date(),
    },
  ]);
  return id;
}

async function start(studentId: string, text: string, env = ENV) {
  const res = await initSolveWithMe(studentId, { text, problemType: "arithmetic" }, db, env, {
    provider: new MockProvider(),
  });
  expect(res.mode).toBe("chat");
  return res;
}

const say = (studentId: string, threadId: string, text: string, env = ENV) =>
  solveTurn({
    studentId,
    threadId,
    request: { action: "message", text },
    db,
    deps: { env, provider: new MockProvider() },
  });

describe("Solve With Me recall-first chat (E4.2, B7)", () => {
  beforeAll(async () => {
    await seedDatabase(db);
    const [seeded] = await db.select().from(cohorts).where(eq(cohorts.id, SEEDED_COHORT));
    await db.insert(cohorts).values({
      id: COHORT,
      orgId: seeded!.orgId,
      name: `Chat ${tag}`,
      grade: 8,
      joinCode: `CH${tag.slice(-6)}`,
      solveEnabled: true,
      aiEnabled: true,
    });
    await db.insert(teacherCohorts).values({ teacherId: TEACHER_ID, cohortId: COHORT });
  });

  afterAll(async () => {
    // The seed teacher's link to this class would change other suites' rosters; learners stay.
    await db.delete(teacherCohorts).where(eq(teacherCohorts.cohortId, COHORT));
    await closeSqlClients();
  });

  it("recall comes before the first calculation step; no reveal before canReveal; the answer never reaches the client early", async () => {
    const id = await classLearner();
    const init = await start(id, "what is 7/13 + 2/13");
    const answer = format(evaluateArithmeticExpression("7/13 + 2/13")!);
    expect(answer).toBe("9/13");
    expect(JSON.stringify(init)).not.toContain(answer);
    await expect(revealSolve({ studentId: id, threadId: init.threadId, db })).rejects.toMatchObject(
      { statusCode: 409, code: "REVEAL_NOT_YET" },
    );

    const transcript: SolveTurnResponse[] = [];
    transcript.push(
      await solveTurn({
        studentId: id,
        threadId: init.threadId,
        request: { action: "confirm" },
        db,
        deps: { env: ENV, provider: new MockProvider() },
      }),
    );
    transcript.push(await say(id, init.threadId, "the bottom number stays the same"));
    transcript.push(await say(id, init.threadId, "7 + 2 makes the new top"));
    expect(transcript.at(-1)!.canReveal).toBe(false); // 1 attempt, 3 tutor turns
    await expect(revealSolve({ studentId: id, threadId: init.threadId, db })).rejects.toMatchObject(
      { code: "REVEAL_NOT_YET" },
    );

    const types = transcript.map((t) => t.stepType);
    expect(types[0]).toBe("recall");
    const firstCalc = types.findIndex((t) => t === "question" || t === "check");
    expect(firstCalc).toBeGreaterThan(types.indexOf("recall"));
    for (const t of transcript) {
      expect(t.mode).toBe("chat");
      expect(JSON.stringify(t)).not.toContain(answer);
    }

    const fourth = await say(id, init.threadId, "so it is 9 over 13");
    expect(fourth.canReveal).toBe(true); // 2 attempts
  });

  it("a revealed value equals the verified answer, computed on the server", async () => {
    const id = await classLearner();
    const init = await start(id, "what is 5/6 - 1/3");
    await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env: ENV, provider: new MockProvider() },
    });
    await say(id, init.threadId, "I make 1/3 into 2/6");
    await say(id, init.threadId, "5 - 2 = 3");
    const cookie = `gaps_session=${(await createAuthSession(id, "personal", db)).token}`;
    const res = await revealHandler(
      new Request(`http://localhost:3000/api/v1/solve/${init.threadId}/reveal`, {
        method: "POST",
        headers: { cookie },
      }),
      { params: Promise.resolve({ threadId: init.threadId }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { revealedValue: string; message: string; closed: boolean };
    expect(body.revealedValue).toBe(format(evaluateArithmeticExpression("5/6 - 1/3")!));
    expect(body.message).toContain(body.revealedValue);
    expect(body.closed).toBe(true);
  });

  it("a word problem without a verified answer never gets a final number from Gaps", async () => {
    const id = await classLearner();
    const init = await start(
      id,
      "A tank holds 37/41 litres and 11/41 litres leaks out. How much is left?",
    );
    const [row] = await db.select().from(solveThreads).where(eq(solveThreads.id, init.threadId));
    expect(row!.problemType).toBe("word_problem");
    expect(row!.verifiedAnswer).toBeNull();
    await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env: ENV, provider: new MockProvider() },
    });
    for (const text of ["take away the leak", "the bottoms match", "I am not sure"]) {
      await say(id, init.threadId, text);
    }
    const reveal = await revealSolve({ studentId: id, threadId: init.threadId, db });
    expect(reveal.revealedValue).toBeNull();
    expect(reveal.message).not.toMatch(/\d/);
  });

  it("the leak guard regenerates a leaking turn once with the stricter prompt, then serves a pre-written hint", async () => {
    const id = await classLearner();
    const init = await start(id, "what is 1/4 + 2/4"); // verified answer 3/4; the mock leaks "3/4"
    const leaky = new MockProvider({ fault: "leaks_answer" });
    const turn = await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env: ENV, provider: leaky },
    });
    const tutorCalls = leaky.recordedCalls.filter((c) => c.purpose === "solve_step");
    expect(tutorCalls).toHaveLength(2);
    expect(tutorCalls[0]!.system).not.toContain("STRICT");
    expect(tutorCalls[1]!.system).toContain("STRICT");
    expect(turn.message).toBe(messages.solve.chat.fallbackRecallHint);
    expect(turn.message).not.toContain("3/4");
  });

  it("budget exhausted mid-thread → guided mode, never an error", async () => {
    const id = await classLearner();
    // Two model calls today: the restate and the first tutor turn; the third is refused.
    const env = { ...ENV, LLM_DAILY_CALLS_PER_STUDENT: "2" };
    const init = await start(id, "what is 2/9 + 4/9", env);
    const first = await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env, provider: new MockProvider() },
    });
    expect(first.mode).toBe("chat");
    const provider = new MockProvider();
    const next = await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "message", text: "the bottom stays 9" },
      db,
      deps: { env, provider },
    });
    expect(next).toMatchObject({ mode: "guided", message: null });
    expect(provider.recordedCalls).toHaveLength(0);
    const [row] = await db.select().from(solveThreads).where(eq(solveThreads.id, init.threadId));
    expect(row!.mode).toBe("guided");
  });

  it("a safety concern in typed text gets the support message and a staff flag, with no tutor call", async () => {
    const id = await classLearner();
    const init = await start(id, "what is 3/8 + 1/8");
    await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env: ENV, provider: new MockProvider() },
    });
    const provider = new MockProvider({ fault: "moderation_flagged" });
    const res = await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "message", text: "something upsetting" },
      db,
      deps: { env: ENV, provider },
    });
    expect(res.message).toBeNull();
    expect(res.notice).toMatch(/trusted adult/);
    expect(provider.recordedCalls).toHaveLength(0);
    const raised = await db.select().from(flags).where(eq(flags.studentId, id));
    expect(raised.map((f) => [f.kind, f.sourceType])).toEqual([["safety", "solve_thread"]]);
  });

  it("another learner's thread is 404 on turn and reveal; teachers and staff are refused", async () => {
    const owner = await classLearner();
    const intruder = await classLearner();
    const init = await start(owner, "what is 1/5 + 1/5");
    const params = { params: Promise.resolve({ threadId: init.threadId }) };
    const cookieOf = async (u: string) =>
      `gaps_session=${(await createAuthSession(u, "personal", db)).token}`;
    const post = (path: string, cookie: string, body?: unknown) =>
      new Request(`http://localhost:3000/api/v1/solve/${init.threadId}/${path}`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const intruderCookie = await cookieOf(intruder);
    expect(
      (await turnHandler(post("turn", intruderCookie, { action: "confirm" }), params)).status,
    ).toBe(404);
    expect((await revealHandler(post("reveal", intruderCookie), params)).status).toBe(404);
    for (const staff of [TEACHER_ID, STAFF_ID]) {
      const cookie = await cookieOf(staff);
      expect((await turnHandler(post("turn", cookie, { action: "confirm" }), params)).status).toBe(
        403,
      );
      expect((await revealHandler(post("reveal", cookie), params)).status).toBe(403);
    }
    const [row] = await db.select().from(solveThreads).where(eq(solveThreads.id, init.threadId));
    expect(row!.status).toBe("awaiting_confirm");
  });

  it("a self-joined learner with organiser-recorded consent reaches the chat; after turning AI help off in Profile, guided mode with zero model calls (Session 4)", async () => {
    const id = await selfJoinedWithOrganiserConsent();
    await start(id, "what is 2/7 + 3/7");

    await setSelfLearnerAiConsent(id, false, db, ENV);
    const provider = new MockProvider();
    const after = await initSolveWithMe(
      id,
      { text: "what is 2/7 + 3/7", problemType: "arithmetic" },
      db,
      ENV,
      { provider },
    );
    expect(after.mode).toBe("guided");
    expect(provider.recordedCalls).toHaveLength(0);
    expect(provider.recordedModerations).toHaveLength(0);
  });
  // Session 10 (D-I2): ported from the retired session tutor (tutor.test.ts › INVARIANT §3), now
  // that Solve With Me is the only tutor.
  it("a whole Solve With Me thread, reveal included, never changes beliefs, attempts or Sparks", async () => {
    const id = await classLearner();
    const snapshot = async () => ({
      beliefs: await db.select().from(conceptBeliefs).where(eq(conceptBeliefs.studentId, id)),
      attempts: (await db.select().from(attempts).where(eq(attempts.studentId, id))).length,
      state: (await db.select().from(studentState).where(eq(studentState.studentId, id)))[0],
    });
    const before = await snapshot();
    const init = await start(id, "what is 3/11 + 5/11");
    await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env: ENV, provider: new MockProvider() },
    });
    await say(id, init.threadId, "the bottom number stays 11");
    await say(id, init.threadId, "3 + 5 is 8");
    await say(id, init.threadId, "so it is 8 over 11");
    await revealSolve({ studentId: id, threadId: init.threadId, db });
    const after = await snapshot();
    expect(after.beliefs).toEqual(before.beliefs);
    expect(after.attempts).toBe(before.attempts);
    expect(after.state!.sparksTotal).toBe(before.state!.sparksTotal);
    expect(after.state!.stateVersion).toBe(before.state!.stateVersion);
  });

  it("model off (LLM_PROVIDER=disabled): guided mode with the one en.json line, zero model calls", async () => {
    const id = await classLearner();
    const provider = new MockProvider();
    const env = { ...ENV, LLM_PROVIDER: "disabled" };
    const res = await initSolveWithMe(
      id,
      { text: "what is 1/5 + 2/5", problemType: "arithmetic" },
      db,
      env,
      { provider },
    );
    expect(res.mode).toBe("guided");
    expect(res.noticeRef).toEqual(MODEL_OFF_NOTICE);
    expect(res.noticeRef!.key).toBe("solve.chat.modelOff");
    expect(res.notice).toBe(messages.solve.chat.modelOff);
    expect(provider.recordedCalls).toHaveLength(0);
    expect(provider.recordedModerations).toHaveLength(0);
    // A preset (no typed text) gets the same line.
    const preset = await initSolveWithMe(
      id,
      { conceptId: res.conceptId, problemType: "arithmetic" },
      db,
      env,
      { provider },
    );
    expect(preset.noticeRef).toEqual(MODEL_OFF_NOTICE);
  });

  it("budget cap mid-thread: the turn drops to guided mode carrying the model-off line", async () => {
    const id = await classLearner();
    const env = { ...ENV, LLM_DAILY_CALLS_PER_STUDENT: "2" };
    const init = await start(id, "what is 2/7 + 3/7", env);
    await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "confirm" },
      db,
      deps: { env, provider: new MockProvider() },
    });
    const provider = new MockProvider();
    const next = await solveTurn({
      studentId: id,
      threadId: init.threadId,
      request: { action: "message", text: "the bottom stays 7" },
      db,
      deps: { env, provider },
    });
    expect(next).toMatchObject({ mode: "guided", message: null, noticeRef: MODEL_OFF_NOTICE });
    expect(next.notice).toBe(messages.solve.chat.modelOff);
    expect(provider.recordedCalls).toHaveLength(0);
  });

  it("guided mode that is not the model being off carries no model-off line (S8: no AI-help consent)", async () => {
    const id = await classLearner();
    await db
      .update(consentRecords)
      .set({ revokedAt: new Date() })
      .where(eq(consentRecords.id, `con_chat_${tag}_${seq}_ai_free_text`));
    const provider = new MockProvider();
    const res = await initSolveWithMe(
      id,
      { text: "what is 1/9 + 4/9", problemType: "arithmetic" },
      db,
      ENV,
      { provider },
    );
    expect(res.mode).toBe("guided");
    expect(res.noticeRef).toBeNull();
    expect(provider.recordedCalls).toHaveLength(0);
  });
});
