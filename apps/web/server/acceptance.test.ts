import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MockProvider, providerTermsEnv, setProviderTermsEnv } from "@gaps/ai";
import type { StepDto, SubmitAttemptResponse } from "@gaps/contracts";
import {
  and,
  attempts,
  auditLog,
  bossBattles,
  closeSqlClients,
  cohorts,
  comebackCards,
  conceptBeliefs,
  consentRecords,
  createAdminRepo,
  eq,
  getDb,
  getItemInstance,
  inArray,
  jobs,
  learningSessions,
  reviewSchedule,
  seedDatabase,
  sparksLedger,
  sql,
  studentState,
  syncContent,
  users,
  verifyStudentReplay,
  worlds,
} from "@gaps/db";
import { TEMPLATES, generateItem } from "@gaps/content";
import { format, verify, type AnswerSpec } from "@gaps/domain";
import { ENVELOPES } from "@gaps/intelligence";
import { POST as startSessionHandler } from "@/app/api/v1/sessions/start/route";
import { GET as getSessionHandler } from "@/app/api/v1/sessions/[sessionId]/route";
import { POST as attemptHandler } from "@/app/api/v1/sessions/[sessionId]/attempt/route";
import { POST as helpHandler } from "@/app/api/v1/sessions/[sessionId]/help/route";
import { POST as advanceHandler } from "@/app/api/v1/sessions/[sessionId]/advance/route";
import { POST as createWorldHandler } from "@/app/api/v1/worlds/route";
import { POST as questStartHandler } from "@/app/api/v1/quests/today/start/route";
import { POST as bossStartHandler } from "@/app/api/v1/bosses/[unitId]/start/route";
import { POST as solveHandler } from "@/app/api/v1/solve/route";
import { GET as meHandler } from "@/app/api/v1/me/route";
import { GET as mapHandler } from "@/app/api/v1/map/route";
import { GET as rosterHandler } from "@/app/api/v1/cohorts/[cohortId]/roster/route";
import { createAuthSession } from "./auth/session";
import { deserializeAnswerSpec } from "./session/engine";
import { extractItemViewFromStep } from "./intel/runtime-helper";
import { planForStudentWorld } from "./intel/planner";

/**
 * V0.1 launch acceptance suite S1–S16 (SPEC §26, amended by Appendix H: every scenario runs
 * inside a world, and S1 is "a new learner adds a suggested world and reaches a first item within
 * 60 s"). This is the proof for invariant I15 (rules-mode parity).
 *
 * The whole suite runs twice (I7 rev 2 Part 0.5):
 *   1. rules mode — the cohort's intel_mode is off and LLM_PROVIDER=disabled;
 *   2. mock planner on — intel_mode on, LLM_PROVIDER=mock, ai_personalization granted, and each
 *      learn session starts on a stored, validated mock plan.
 * Where a plan may legitimately choose among moves, the planner run asserts the situation's action
 * envelope; hard rules (R1–R6, R8, R12) and every invariant are asserted exactly in both runs.
 */

const ORG_ID = "org_01J00000000000000000000001";
const TEACHER_ID = "usr_01J00000000000000000000001"; // assigned to coh_...01 only
const STAFF_ID = "usr_01J00000000000000000000002";
const KABIR_ID = "stu_01J00000000000000000000002"; // seeded pending_consent learner
const COURSE_ID = "MATH-FRACTIONS";
const GENTLE_COPY = /\b(wrong|failed|incorrect)\b/i;

interface RunConfig {
  readonly name: string;
  readonly intelMode: "off" | "on";
  readonly provider: "disabled" | "mock";
}

const RUNS: readonly RunConfig[] = [
  {
    name: "rules mode (intel_mode off, LLM_PROVIDER=disabled)",
    intelMode: "off",
    provider: "disabled",
  },
  { name: "mock planner on (intel_mode on, LLM_PROVIDER=mock)", intelMode: "on", provider: "mock" },
];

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

function wrongAnswer(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "rational":
      // One more than the answer, in lowest terms: always a different value. (It used to be
      // (n+7)/(d+3), which for 7/3 gives 14/6, the right value unsimplified; a boss counts that
      // as a format retry, not an answer, so S16 sometimes ended on 7 counted answers.)
      return format({ n: spec.value.n + spec.value.d, d: spec.value.d }, "improper");
    case "integer":
      return (spec.value + 99n).toString();
    case "decimal":
      return "999.9";
    case "comparison":
      return spec.value === "<" ? ">" : "<";
    case "choice":
      return spec.value === "a" ? "b" : "a";
    case "order":
      return "9/1, 8/1, 7/1";
  }
}

function req(
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const sessionParams = (sessionId: string) => ({ params: Promise.resolve({ sessionId }) });

function screenComponents(step: StepDto | null | undefined): string[] {
  if (!step || step.kind !== "screen") return [];
  return step.screen.components.map((c) => c.c);
}

afterAll(async () => {
  await closeSqlClients();
});

// F6 (S16 isolation): the scenarios answer whatever item the engine serves, so their answers
// must be right and wrong for every item a template can make: a "wrong" answer that is the right
// value unsimplified is a format retry, not an answer, and a boss does not count it.
it("the scenario answer helpers grade as intended for every maths template", () => {
  const off: string[] = [];
  for (const template of TEMPLATES.filter((t) => t.conceptId.startsWith("MATH-"))) {
    for (let seed = 1; seed <= 300; seed++) {
      const spec = generateItem(template, seed).answer as AnswerSpec;
      const right = verify(spec, correctAnswer(spec)).outcome;
      const wrong = verify(spec, wrongAnswer(spec)).outcome;
      if (right !== "correct" || wrong !== "incorrect") {
        off.push(`${template.id} seed ${seed}: right ${right}, wrong ${wrong}`);
      }
    }
  }
  expect(off).toEqual([]);
});

describe.each(RUNS)("V0.1 acceptance S1–S16 (SPEC §26 + Appendix H) — $name", (run) => {
  const db = getDb();
  const tag = `${run.intelMode}_${Date.now()}`;
  const cohortId = `coh_acc_${tag}`;
  const createdStudents: string[] = [];
  const savedEnv = { ...process.env };
  let seq = 0;

  beforeAll(async () => {
    await seedDatabase(db);
    await syncContent(db);
    process.env.LLM_PROVIDER = run.provider;
    setProviderTermsEnv(process.env, "mock", run.provider === "mock");
    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG_ID,
      name: `Acceptance ${tag}`,
      grade: 7,
      joinCode: `AC${tag.slice(-6).toUpperCase()}`,
      intelMode: run.intelMode,
      aiEnabled: run.provider === "mock",
      solveEnabled: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    process.env = savedEnv;
    if (createdStudents.length > 0) {
      await db.delete(jobs).where(inArray(sql`${jobs.payload}->>'studentId'`, createdStudents));
      await db.delete(users).where(inArray(users.id, createdStudents));
    }
    await db.delete(cohorts).where(eq(cohorts.id, cohortId));
  });

  /** A new class learner in this run's cohort, with core consent (and AI consents in the mock run). */
  async function newLearner(opts: { withWorld?: boolean; aiFreeText?: boolean } = {}) {
    seq += 1;
    const studentId = `stu_acc_${tag}_${seq}`;
    createdStudents.push(studentId);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: ORG_ID,
      cohortId,
      displayName: `Acceptance Learner ${seq}`,
      username: `acc_${tag}_${seq}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId, stateVersion: 0, sparksTotal: 0 });
    const scopes: Array<"core_learning" | "ai_personalization" | "ai_free_text"> = [
      "core_learning",
    ];
    if (run.provider === "mock") scopes.push("ai_personalization");
    if (opts.aiFreeText) scopes.push("ai_free_text");
    for (const scope of scopes) {
      await db.insert(consentRecords).values({
        id: `con_acc_${tag}_${seq}_${scope}`,
        studentId,
        scope,
        method: "school_digital",
        evidenceRef: "ACCEPTANCE",
        recordedBy: TEACHER_ID,
        grantedAt: new Date(),
      });
    }
    const cookie = `gaps_session=${(await createAuthSession(studentId, "personal", db)).token}`;
    let worldId = "";
    if (opts.withWorld !== false) {
      const res = await createWorldHandler(
        req("/api/v1/worlds", { cookie, body: { courseId: COURSE_ID, origin: "suggested" } }),
      );
      expect(res.status).toBe(201);
      worldId = ((await res.json()) as { world: { id: string } }).world.id;
    }
    return { studentId, cookie, worldId };
  }

  /** Starts a learn session in the world; in the planner run a mock plan is stored first. */
  async function startLearn(
    learner: { studentId: string; cookie: string; worldId: string },
    focusConceptId?: string,
    mode: "learn" | "review" = "learn",
  ) {
    if (run.intelMode === "on" && focusConceptId && mode === "learn") {
      const planned = await planForStudentWorld(db, {
        studentId: learner.studentId,
        worldId: learner.worldId,
        conceptId: focusConceptId,
        trigger: "plan_ahead",
        provider: new MockProvider({ tagMock: false }),
        env: { LLM_PROVIDER: "mock", ...providerTermsEnv("mock") },
      });
      expect(planned.planStatus).toBe("ready");
    }
    const res = await startSessionHandler(
      req("/api/v1/sessions/start", {
        cookie: learner.cookie,
        body: { mode, worldId: learner.worldId, focusConceptId, budgetS: 900 },
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { session: { id: string }; initialStep: StepDto };
    // The planner run really runs on the stored mock plan; everything else is a rules plan.
    const planned = run.intelMode === "on" && mode === "learn" && Boolean(focusConceptId);
    expect((body.initialStep as { source?: string }).source).toBe(planned ? "plan" : "rules");
    return body;
  }

  async function ensureItem(
    learner: { cookie: string },
    sessionId: string,
    step: StepDto,
  ): Promise<{ step: StepDto; itemId: string; conceptId: string; spec: AnswerSpec }> {
    let current = step;
    let item = extractItemViewFromStep(current);
    for (let guard = 0; !item && guard < 5; guard++) {
      const res = await advanceHandler(
        req(`/api/v1/sessions/${sessionId}/advance`, { cookie: learner.cookie, body: {} }),
        sessionParams(sessionId),
      );
      expect(res.status).toBe(200);
      current = ((await res.json()) as { step: StepDto }).step;
      item = extractItemViewFromStep(current);
    }
    if (!item) throw new Error("Expected an item screen");
    const stored = await getItemInstance(db, item.id);
    return {
      step: current,
      itemId: item.id,
      conceptId: item.conceptId,
      spec: deserializeAnswerSpec(stored!.answer),
    };
  }

  async function submit(
    learner: { cookie: string },
    sessionId: string,
    body: { itemInstanceId: string; rawAnswer: string; tryNo?: 1 | 2; clientAttemptId?: string },
  ): Promise<SubmitAttemptResponse> {
    const res = await attemptHandler(
      req(`/api/v1/sessions/${sessionId}/attempt`, {
        cookie: learner.cookie,
        body: {
          clientAttemptId: body.clientAttemptId ?? crypto.randomUUID(),
          itemInstanceId: body.itemInstanceId,
          rawAnswer: body.rawAnswer,
          assistanceLevel: 0,
          tryNo: body.tryNo ?? 1,
          latencyMs: 1200,
        },
      }),
      sessionParams(sessionId),
    );
    expect(res.status).toBe(200);
    return (await res.json()) as SubmitAttemptResponse;
  }

  async function belief(studentId: string, conceptId: string) {
    const [row] = await db
      .select()
      .from(conceptBeliefs)
      .where(and(eq(conceptBeliefs.studentId, studentId), eq(conceptBeliefs.conceptId, conceptId)));
    return row ?? null;
  }

  /** Answers independent items correctly until the focus concept is demonstrated. */
  async function demonstrate(
    learner: { studentId: string; cookie: string; worldId: string },
    sessionId: string,
    first: StepDto,
  ) {
    let step = first;
    let concept = "";
    for (let i = 0; i < 8; i++) {
      const item = await ensureItem(learner, sessionId, step);
      concept = concept || item.conceptId;
      const res = await submit(learner, sessionId, {
        itemInstanceId: item.itemId,
        rawAnswer: correctAnswer(item.spec),
      });
      if ((await belief(learner.studentId, concept))?.status === "demonstrated") {
        return { concept, last: res };
      }
      if (res.sessionCompleted || !res.nextStep) break;
      step = res.nextStep;
    }
    throw new Error("Concept was not demonstrated");
  }

  it("S1 ★: a new learner adds a suggested world and reaches a first item within 60 s; Quick Check optional; safe next step", async () => {
    const started = Date.now();
    const learner = await newLearner({ withWorld: true });
    const session = await startLearn(learner);
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(item.itemId).toMatch(/^itm_/);
    // The first screen never waits for a model: it is a rules screen even in the planner run.
    expect(session.initialStep.kind).toBe("screen");
    const [w] = await db.select().from(worlds).where(eq(worlds.id, learner.worldId));
    expect(w?.origin).toBe("suggested");
    expect(w?.quickCheckDoneAt ?? null).toBeNull(); // Quick Check was optional, not forced
  });

  it("S2 ★: two misses in a row get a hint or misconception feedback, then a worked example; no upward belief change; gentle copy", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    const res1 = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: wrongAnswer(item.spec),
      tryNo: 1,
    });
    expect(res1.outcome).toBe("incorrect");
    expect(res1.tryAgain).toBe(true);
    expect(res1.feedback).not.toMatch(GENTLE_COPY);
    if (run.intelMode === "off") {
      expect(res1.teachingAction).toBe(res1.misconceptionId ? "EXPLAIN" : "GIVE_HINT"); // R9 / R10
    } else {
      const envelope = res1.misconceptionId
        ? ENVELOPES.first_miss_misconception
        : ENVELOPES.first_miss;
      expect(envelope).toContain(res1.teachingAction);
    }
    expect(extractItemViewFromStep(res1.nextStep)?.id).toBe(item.itemId); // retry same item

    const res2 = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: wrongAnswer(item.spec),
      tryNo: 2,
    });
    expect(res2.outcome).toBe("incorrect");
    expect(res2.feedback).not.toMatch(GENTLE_COPY);
    if (run.intelMode === "off") {
      expect(res2.teachingAction).toBe("WORKED_EXAMPLE"); // R11
      expect(screenComponents(res2.nextStep)).toContain("worked_example.stepper");
    } else {
      expect(ENVELOPES.second_miss).toContain(res2.teachingAction);
    }
    const b = await belief(learner.studentId, item.conceptId);
    expect(b?.status ?? "not_assessed").not.toMatch(/demonstrated|retained/);
    expect(b?.independentCorrectN ?? 0).toBe(0);
  });

  it("S3: a correct answer with hints is logged as assisted, an independent item follows, and nothing is promoted", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    const help = await helpHandler(
      req(`/api/v1/sessions/${session.session.id}/help`, {
        cookie: learner.cookie,
        body: { kind: "hint", rung: 1 },
      }),
      sessionParams(session.session.id),
    );
    expect(help.status).toBe(200);
    const res = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
    });
    expect(res.outcome).toBe("correct");
    expect(res.teachingAction).toBe("INDEPENDENT_PRACTICE"); // R12 hard rule in both runs
    const [row] = await db.select().from(attempts).where(eq(attempts.id, res.attemptId));
    expect(row!.assistanceLevel).toBeGreaterThan(0);
    const next = await ensureItem(learner, session.session.id, res.nextStep!);
    expect(next.itemId).not.toBe(item.itemId);
    const b = await belief(learner.studentId, item.conceptId);
    expect(b?.status ?? "not_assessed").not.toMatch(/demonstrated|retained/);
    expect(b?.independentCorrectN ?? 0).toBe(0);
  });

  it("S4 ★: three independent correct answers on distinct items demonstrate the concept, award +30 Sparks, update the map and schedule reviews at +2 and +7 days", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const { concept } = await demonstrate(learner, session.session.id, session.initialStep);
    const b = await belief(learner.studentId, concept);
    expect(b?.status).toBe("demonstrated");
    const items = await db
      .selectDistinct({ id: attempts.itemInstanceId })
      .from(attempts)
      .where(and(eq(attempts.studentId, learner.studentId), eq(attempts.outcome, "correct")));
    expect(items.length).toBeGreaterThanOrEqual(3);
    const demoSparks = await db
      .select()
      .from(sparksLedger)
      .where(
        and(eq(sparksLedger.studentId, learner.studentId), eq(sparksLedger.kind, "demonstrated")),
      );
    expect(demoSparks.map((s) => s.amount)).toEqual([30]);
    const mapRes = await mapHandler(req("/api/v1/map", { cookie: learner.cookie }));
    expect(mapRes.status).toBe(200);
    expect(JSON.stringify(await mapRes.json())).toContain("demonstrated");
    const reviews = await db
      .select()
      .from(reviewSchedule)
      .where(
        and(eq(reviewSchedule.studentId, learner.studentId), eq(reviewSchedule.conceptId, concept)),
      );
    const demonstratedAt = b!.demonstratedAt!.getTime();
    const offsetsDays = reviews
      .map((r) => Math.round((r.dueAt.getTime() - demonstratedAt) / 86_400_000))
      .sort((x, y) => x - y);
    expect(offsetsDays).toEqual([2, 7]);
  });

  it("S5: a quest and then a lesson on the same concept write to the same evidence and belief", async () => {
    const learner = await newLearner();
    const quest = await questStartHandler(
      req("/api/v1/quests/today/start", { cookie: learner.cookie, body: {} }),
    );
    expect(quest.status).toBe(201);
    const questBody = (await quest.json()) as { session: { id: string }; initialStep: StepDto };
    const qItem = await ensureItem(learner, questBody.session.id, questBody.initialStep);
    await submit(learner, questBody.session.id, {
      itemInstanceId: qItem.itemId,
      rawAnswer: correctAnswer(qItem.spec),
    });
    const lesson = await startLearn(learner, qItem.conceptId);
    // A plan may open with a prerequisite (GS04); answer through it until the quest's concept.
    let lStep: StepDto = lesson.initialStep;
    let lessonAnswered = false;
    for (let i = 0; i < 6 && !lessonAnswered; i++) {
      const lItem = await ensureItem(learner, lesson.session.id, lStep);
      const lRes = await submit(learner, lesson.session.id, {
        itemInstanceId: lItem.itemId,
        rawAnswer: correctAnswer(lItem.spec),
      });
      lessonAnswered = lItem.conceptId === qItem.conceptId;
      if (!lRes.nextStep) break;
      lStep = lRes.nextStep;
    }
    expect(lessonAnswered).toBe(true);
    const rows = await db
      .select({ mode: attempts.mode, grade: attempts.evidenceGrade })
      .from(attempts)
      .where(
        and(eq(attempts.studentId, learner.studentId), eq(attempts.conceptId, qItem.conceptId)),
      );
    expect(rows.map((r) => r.mode).sort()).toEqual(["learn", "quest"]);
    expect(rows.every((r) => r.grade === "E1")).toBe(true);
    const beliefsRows = await db
      .select()
      .from(conceptBeliefs)
      .where(
        and(
          eq(conceptBeliefs.studentId, learner.studentId),
          eq(conceptBeliefs.conceptId, qItem.conceptId),
        ),
      );
    expect(beliefsRows).toHaveLength(1);
    expect(beliefsRows[0]!.independentN).toBe(2);
    expect((await verifyStudentReplay(learner.studentId, db)).ok).toBe(true);
  });

  it("S6: a retention review 7+ days later moves a demonstrated concept to retained and unlocks a Comeback Card when it was once needs_support", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    // Two independent misses on distinct items first, so the concept passes through needs_support.
    let step: StepDto = session.initialStep;
    for (let i = 0; i < 2; i++) {
      const item = await ensureItem(learner, session.session.id, step);
      await submit(learner, session.session.id, {
        itemInstanceId: item.itemId,
        rawAnswer: wrongAnswer(item.spec),
        tryNo: 1,
      });
      const r2 = await submit(learner, session.session.id, {
        itemInstanceId: item.itemId,
        rawAnswer: wrongAnswer(item.spec),
        tryNo: 2,
      });
      step = r2.nextStep!;
    }
    const after = await belief(learner.studentId, "MATH-FRAC-EQUIV");
    expect(after?.firstNeedsSupportAt).not.toBeNull();
    await demonstrate(learner, session.session.id, step);
    expect((await belief(learner.studentId, "MATH-FRAC-EQUIV"))?.status).toBe("demonstrated");

    // Fake clock: move every piece of this learner's evidence and schedule 8 days into the past.
    const shift = sql`interval '8 days'`;
    await db.execute(
      sql`UPDATE attempts SET created_at = created_at - ${shift} WHERE student_id = ${learner.studentId}`,
    );
    await db.execute(
      sql`UPDATE concept_beliefs SET demonstrated_at = demonstrated_at - ${shift}, first_needs_support_at = first_needs_support_at - ${shift}, last_evidence_at = last_evidence_at - ${shift} WHERE student_id = ${learner.studentId}`,
    );
    await db.execute(
      sql`UPDATE review_schedule SET due_at = due_at - ${shift} WHERE student_id = ${learner.studentId}`,
    );
    await db
      .update(learningSessions)
      .set({ status: "completed", endedAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(learningSessions.studentId, learner.studentId));

    const review = await startLearn(learner, "MATH-FRAC-EQUIV", "review");
    const rItem = await ensureItem(learner, review.session.id, review.initialStep);
    const res = await submit(learner, review.session.id, {
      itemInstanceId: rItem.itemId,
      rawAnswer: correctAnswer(rItem.spec),
    });
    expect(res.outcome).toBe("correct");
    expect((await belief(learner.studentId, "MATH-FRAC-EQUIV"))?.status).toBe("retained");
    const cards = await db
      .select()
      .from(comebackCards)
      .where(eq(comebackCards.studentId, learner.studentId));
    expect(cards.length).toBe(1);
    expect((await verifyStudentReplay(learner.studentId, db)).ok).toBe(true);
  });

  it("S7: with the model disabled, timing out or leaking, explanations are pre-authored, no unverified AI text is shown and work is preserved", async () => {
    const learner = await newLearner({ aiFreeText: true });
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    const generate = vi.spyOn(MockProvider.prototype, "generate");
    for (const fault of ["timeout", "leak"] as const) {
      generate.mockImplementation(async () =>
        fault === "timeout"
          ? { ok: false as const, reason: "timeout" as const }
          : {
              ok: true as const,
              value: { explanation: `The answer is ${correctAnswer(item.spec)}`, exampleUsed: "" },
              usage: { inTok: 1, outTok: 1 },
            },
      );
      for (const route of ["everyday", "steps"] as const) {
        const res = await helpHandler(
          req(`/api/v1/sessions/${session.session.id}/help`, {
            cookie: learner.cookie,
            body: { kind: "explanation", route },
          }),
          sessionParams(session.session.id),
        );
        expect(res.status).toBe(200);
        const text = JSON.stringify(await res.json());
        expect(text).not.toContain("The answer is");
        expect(text).not.toContain("[mock]");
      }
    }
    expect(generate).not.toHaveBeenCalled(); // I10: never a model on /help
    // Work preserved: the same item is still active and can be answered.
    const current = await getSessionHandler(
      req(`/api/v1/sessions/${session.session.id}`, { cookie: learner.cookie }),
      sessionParams(session.session.id),
    );
    expect(current.status).toBe(200);
    const body = (await current.json()) as { session: { status: string } };
    expect(body.session.status).toBe("active");
    expect(
      await db.select().from(attempts).where(eq(attempts.studentId, learner.studentId)),
    ).toEqual([]);
    const res = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
    });
    expect(res.outcome).toBe("correct");
  });

  it("S8: a class learner without ai_free_text consent gets Solve With Me in guided mode with zero model calls", async () => {
    const learner = await newLearner({ aiFreeText: false });
    const generate = vi.spyOn(MockProvider.prototype, "generate");
    const res = await solveHandler(
      req("/api/v1/solve", {
        cookie: learner.cookie,
        body: { text: "what is 3/7 + 2/7", problemType: "arithmetic" },
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { initialStep: StepDto };
    expect(["explanation", "screen"]).toContain(body.initialStep.kind);
    expect(generate).not.toHaveBeenCalled();
  });

  it("S9: a learner requesting another learner's session gets 404, sees nothing, and an audit entry is written", async () => {
    const owner = await newLearner();
    const intruder = await newLearner();
    const session = await startLearn(owner, "MATH-FRAC-EQUIV");
    const res = await getSessionHandler(
      req(`/api/v1/sessions/${session.session.id}`, { cookie: intruder.cookie }),
      sessionParams(session.session.id),
    );
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).not.toContain(owner.studentId);
    expect(text).not.toContain("itm_");
    const audits = await db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.actorId, intruder.studentId), eq(auditLog.targetId, session.session.id)),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe("access_denied");
    expect(JSON.stringify(audits[0]!.metadata)).not.toContain(owner.studentId);
  });

  it("S10: a teacher of class A requesting class B gets 404 and nothing is exposed", async () => {
    const teacherCookie = `gaps_session=${(await createAuthSession(TEACHER_ID, "personal", db)).token}`;
    await newLearner({ withWorld: false });
    const res = await rosterHandler(
      req(`/api/v1/cohorts/${cohortId}/roster`, { cookie: teacherCookie }),
      { params: Promise.resolve({ cohortId }) },
    );
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).not.toContain("Acceptance Learner");
    expect(text).not.toContain("stu_acc_");
  });

  it("S11: the same attempt submitted 5 times records exactly one attempt and one Sparks award with a consistent stateVersion", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    const clientAttemptId = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        submit(learner, session.session.id, {
          itemInstanceId: item.itemId,
          rawAnswer: correctAnswer(item.spec),
          clientAttemptId,
        }),
      ),
    );
    expect(new Set(results.map((r) => r.attemptId)).size).toBe(1);
    expect(new Set(results.map((r) => r.stateVersion)).size).toBe(1);
    const rows = await db.select().from(attempts).where(eq(attempts.studentId, learner.studentId));
    expect(rows).toHaveLength(1);
    const sparkRows = await db
      .select()
      .from(sparksLedger)
      .where(
        and(eq(sparksLedger.studentId, learner.studentId), eq(sparksLedger.sourceId, rows[0]!.id)),
      );
    expect(sparkRows).toHaveLength(1);
  });

  it("S12 ★: a reconnecting browser gets the current step back from the server and a retried submission returns the stored result", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    const clientAttemptId = crypto.randomUUID();
    const first = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
      clientAttemptId,
    });
    const restored = await getSessionHandler(
      req(`/api/v1/sessions/${session.session.id}`, { cookie: learner.cookie }),
      sessionParams(session.session.id),
    );
    expect(restored.status).toBe(200);
    const restoredBody = (await restored.json()) as { session: { stepSeq: number }; step: StepDto };
    expect(restoredBody.session.stepSeq).toBe((first.nextStep as { stepSeq: number }).stepSeq);
    expect(restoredBody.step).toEqual(first.nextStep);
    const retried = await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
      clientAttemptId,
    });
    expect(retried).toEqual(first);
    const rows = await db.select().from(attempts).where(eq(attempts.studentId, learner.studentId));
    expect(rows).toHaveLength(1);
  });

  it("S13: a pending-consent learner signs in to the consent-pending state and cannot start a session", async () => {
    const cookie = `gaps_session=${(await createAuthSession(KABIR_ID, "personal", db)).token}`;
    const me = await meHandler(req("/api/v1/me", { cookie }));
    expect(me.status).toBe(200);
    expect(JSON.stringify(await me.json())).toContain("pending_consent");
    const start = await startSessionHandler(
      req("/api/v1/sessions/start", { cookie, body: { mode: "learn", budgetS: 900 } }),
    );
    expect(start.status).toBe(403);
    expect(((await start.json()) as { error: { code: string } }).error.code).toBe(
      "CONSENT_REQUIRED",
    );
  });

  it("S14: revoking consent ends learning access on the next request and keeps the data until deletion", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
    });
    await db
      .update(consentRecords)
      .set({ revokedAt: new Date(), revokedBy: TEACHER_ID })
      .where(
        and(
          eq(consentRecords.studentId, learner.studentId),
          eq(consentRecords.scope, "core_learning"),
        ),
      );
    const next = await getSessionHandler(
      req(`/api/v1/sessions/${session.session.id}`, { cookie: learner.cookie }),
      sessionParams(session.session.id),
    );
    expect(next.status).toBe(403);
    const start = await startSessionHandler(
      req("/api/v1/sessions/start", {
        cookie: learner.cookie,
        body: { mode: "learn", worldId: learner.worldId, budgetS: 900 },
      }),
    );
    expect(start.status).toBe(403);
    const kept = await db.select().from(attempts).where(eq(attempts.studentId, learner.studentId));
    expect(kept).toHaveLength(1);
  });

  it("S15: a deletion request removes every row for the learner and writes an audit entry without content", async () => {
    const learner = await newLearner();
    const session = await startLearn(learner, "MATH-FRAC-EQUIV");
    const item = await ensureItem(learner, session.session.id, session.initialStep);
    await submit(learner, session.session.id, {
      itemInstanceId: item.itemId,
      rawAnswer: correctAnswer(item.spec),
    });
    await createAdminRepo(STAFF_ID, db).requestStudentDeletion(learner.studentId);
    for (const table of [
      attempts,
      conceptBeliefs,
      learningSessions,
      sparksLedger,
      worlds,
    ] as const) {
      const rows = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(table)
        .where(eq(table.studentId, learner.studentId));
      expect(rows[0]!.n).toBe(0);
    }
    expect(await db.select().from(users).where(eq(users.id, learner.studentId))).toHaveLength(0);
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.targetId, learner.studentId), eq(auditLog.action, "student_deleted")));
    expect(audits).toHaveLength(1);
    const meta = JSON.stringify(audits[0]!.metadata);
    expect(meta).not.toContain("Acceptance Learner");
    expect(meta).not.toContain("acc_");
  });

  it("S16 ★: a Boss Battle unlocks by rule, serves 8 items with no hints, is defeated by 6 correct, records independent evidence and grants no mastery", async () => {
    const learner = await newLearner();
    const origin = { origin: "http://localhost:3000" };
    const bossReq = () =>
      new Request("http://localhost:3000/api/v1/bosses/A/start", {
        method: "POST",
        headers: { cookie: learner.cookie, "content-type": "application/json", ...origin },
        body: JSON.stringify({ worldId: learner.worldId }),
      });
    const locked = await bossStartHandler(bossReq(), { params: Promise.resolve({ unitId: "A" }) });
    expect(locked.status).toBe(409);

    // Earn real evidence (no direct belief writes) on four unit-A concepts to meet the unlock rule.
    for (const concept of [
      "MATH-FRAC-PART",
      "MATH-FRAC-NUMLINE",
      "MATH-NUM-HCF",
      "MATH-FRAC-EQUIV",
    ]) {
      const s = await startLearn(learner, concept);
      const it1 = await ensureItem(learner, s.session.id, s.initialStep);
      const r1 = await submit(learner, s.session.id, {
        itemInstanceId: it1.itemId,
        rawAnswer: correctAnswer(it1.spec),
      });
      const it2 = await ensureItem(learner, s.session.id, r1.nextStep!);
      await submit(learner, s.session.id, {
        itemInstanceId: it2.itemId,
        rawAnswer: correctAnswer(it2.spec),
      });
    }
    const beliefsBefore = await db
      .select({ c: conceptBeliefs.conceptId, s: conceptBeliefs.status, v: conceptBeliefs.version })
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, learner.studentId));

    const started = await bossStartHandler(bossReq(), { params: Promise.resolve({ unitId: "A" }) });
    expect(started.status).toBe(201);
    const battle = (await started.json()) as { session: { id: string }; initialStep: StepDto };
    let step: StepDto = battle.initialStep;
    let served = 0;
    const bossTrail: string[] = [];
    while (served < 8) {
      const item = await ensureItem(learner, battle.session.id, step);
      expect(screenComponents(item.step)).not.toEqual(expect.arrayContaining(["hint.card"]));
      if (served === 0) {
        const help = await helpHandler(
          req(`/api/v1/sessions/${battle.session.id}/help`, {
            cookie: learner.cookie,
            body: { kind: "hint", rung: 1 },
          }),
          sessionParams(battle.session.id),
        );
        expect(help.status).toBe(409); // no hints in a Boss Battle
        expect(((await help.json()) as { error: { code: string } }).error.code).toBe(
          "HELP_NOT_AVAILABLE",
        );
      }
      const rawAnswer = served < 6 ? correctAnswer(item.spec) : wrongAnswer(item.spec);
      const res = await submit(learner, battle.session.id, {
        itemInstanceId: item.itemId,
        rawAnswer,
      });
      bossTrail.push(`${item.itemId} ${item.spec.kind} "${rawAnswer}" -> ${res.outcome}`);
      served += 1;
      if (res.sessionCompleted || !res.nextStep) break;
      step = res.nextStep;
    }
    expect(served).toBe(8);
    const [bossRow] = await db
      .select()
      .from(bossBattles)
      .where(eq(bossBattles.studentId, learner.studentId));
    expect(bossRow!.status, bossTrail.join("; ")).toBe("defeated");
    expect(bossRow!.correctN).toBe(6);
    const bossAttempts = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.studentId, learner.studentId), eq(attempts.mode, "boss")));
    expect(bossAttempts).toHaveLength(8);
    expect(bossAttempts.every((a) => a.assistanceLevel === 0)).toBe(true);
    const beliefsAfter = await db
      .select({ c: conceptBeliefs.conceptId, s: conceptBeliefs.status, v: conceptBeliefs.version })
      .from(conceptBeliefs)
      .where(eq(conceptBeliefs.studentId, learner.studentId));
    expect(beliefsAfter).toEqual(expect.arrayContaining(beliefsBefore));
    expect(beliefsAfter).toHaveLength(beliefsBefore.length);
    expect((await verifyStudentReplay(learner.studentId, db)).ok).toBe(true);
  });
});
