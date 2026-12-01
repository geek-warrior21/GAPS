import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeSqlClients,
  consentRecords,
  createOrUnarchiveWorld,
  eq,
  getDb,
  getItemInstance,
  jobs,
  learningSessions,
  seedDatabase,
  sparksLedger,
  sql,
  studentState,
  syncContent,
  users,
  verifyStudentReplay,
} from "@gaps/db";
import { format, type AnswerSpec } from "@gaps/domain";
import type { StepDto } from "@gaps/contracts";
import {
  advanceLearningSessionStep,
  deserializeAnswerSpec,
  processSessionAttempt,
  startLearningSession,
} from "./session/engine";
import { extractItemViewFromStep } from "./intel/runtime-helper";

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

/**
 * I7 rev 2 Part 0.3: beliefs, Sparks and state_version are per learner, but a learner can hold
 * sessions in several worlds. Concurrent attempts from two sessions in two different worlds must
 * serialise on the learner (SPEC §19.8).
 */
describe("Per-learner write serialisation across worlds (SPEC §19.8, I7 Part 0.3)", () => {
  const db = getDb();
  const stamp = `${Date.now()}`;
  const studentId = `stu_ser_${stamp}`;
  const worldFractions = `wld_ser_frac_${stamp}`;
  const worldElectricity = `wld_ser_elec_${stamp}`;

  beforeAll(async () => {
    await seedDatabase(db);
    await syncContent(db);
    await db.insert(users).values({
      id: studentId,
      role: "student",
      orgId: "org_01J00000000000000000000001",
      cohortId: "coh_01J00000000000000000000001",
      displayName: "Serial Learner",
      username: `ser_${stamp}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId, stateVersion: 0, sparksTotal: 0 });
    await db.insert(consentRecords).values({
      id: `con_ser_${stamp}`,
      studentId,
      scope: "core_learning",
      method: "school_paper",
      evidenceRef: "SER-TEST",
      recordedBy: "usr_01J00000000000000000000001",
      grantedAt: new Date(),
    });
    for (const [id, courseId] of [
      [worldFractions, "MATH-FRACTIONS"],
      [worldElectricity, "SCI-ELECTRICITY"],
    ] as const) {
      await createOrUnarchiveWorld(db, {
        id,
        studentId,
        courseId,
        origin: "seeded",
        lastOpenedAt: new Date(),
      });
    }
  });

  afterAll(async () => {
    // Session completion enqueues plan_ahead jobs; remove them so later suites see a clean queue.
    await db.delete(jobs).where(sql`${jobs.payload}->>'studentId' = ${studentId}`);
    await db.delete(users).where(eq(users.id, studentId));
    await closeSqlClients();
  });

  async function answerFor(
    step: StepDto,
    sessionId: string,
  ): Promise<{
    step: StepDto;
    itemId: string;
    raw: string;
  }> {
    let current = step;
    let item = extractItemViewFromStep(current);
    for (let guard = 0; !item && guard < 4; guard++) {
      current = (await advanceLearningSessionStep(studentId, sessionId, db)).step;
      item = extractItemViewFromStep(current);
    }
    if (!item) throw new Error("Expected an item screen");
    const stored = await getItemInstance(db, item.id);
    return {
      step: current,
      itemId: item.id,
      raw: correctAnswer(deserializeAnswerSpec(stored!.answer)),
    };
  }

  it("concurrent attempts from two sessions in two worlds keep state_version gap-free, Sparks exact and beliefs equal to replay", async () => {
    const [startRow] = await db
      .select({ v: studentState.stateVersion })
      .from(studentState)
      .where(eq(studentState.studentId, studentId));
    const v0 = startRow!.v;

    const sessA = await startLearningSession(
      studentId,
      { mode: "learn", worldId: worldFractions, budgetS: 900 },
      db,
    );
    const sessB = await startLearningSession(
      studentId,
      { mode: "learn", worldId: worldElectricity, budgetS: 900 },
      db,
    );
    // Starting B abandoned A. Re-activate A to model two devices racing their session starts,
    // so both sessions of the same learner are live at once.
    await db
      .update(learningSessions)
      .set({ status: "active", endedAt: null })
      .where(eq(learningSessions.id, sessA.session.id));

    let stepA: StepDto = sessA.initialStep;
    let stepB: StepDto = sessB.initialStep;
    const versions: number[] = [];
    let sparksAwardedTotal = 0;
    const MAX_ROUNDS = 4;
    let rounds = 0;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const a = await answerFor(stepA, sessA.session.id);
      const b = await answerFor(stepB, sessB.session.id);
      const [resA, resB] = await Promise.all([
        processSessionAttempt(
          studentId,
          sessA.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: a.itemId,
            rawAnswer: a.raw,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 900,
          },
          getDb(),
        ),
        processSessionAttempt(
          studentId,
          sessB.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: b.itemId,
            rawAnswer: b.raw,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 900,
          },
          getDb(),
        ),
      ]);
      for (const res of [resA, resB]) {
        expect(typeof res.stateVersion).toBe("number");
        versions.push(res.stateVersion!);
        sparksAwardedTotal += res.sparksAwarded;
      }
      rounds += 1;
      // A correct streak legitimately completes the session (R13 ADVANCE); stop there.
      if (resA.sessionCompleted || resB.sessionCompleted) break;
      stepA = resA.nextStep!;
      stepB = resB.nextStep!;
    }

    // state_version strictly increases with no gaps or duplicates.
    expect(rounds).toBeGreaterThanOrEqual(3);
    expect(versions).toHaveLength(rounds * 2);
    const sorted = [...versions].sort((x, y) => x - y);
    expect(new Set(versions).size).toBe(versions.length);
    expect(sorted).toEqual(Array.from({ length: rounds * 2 }, (_, i) => v0 + i + 1));
    const [endRow] = await db
      .select({ v: studentState.stateVersion, sparks: studentState.sparksTotal })
      .from(studentState)
      .where(eq(studentState.studentId, studentId));
    expect(endRow!.v).toBe(v0 + rounds * 2);

    // No lost or duplicated Sparks: ledger rows are unique per (source_id, kind) and sum to the
    // total awarded across both sessions, which equals student_state.sparks_total.
    const ledger = await db
      .select()
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, studentId));
    const keys = ledger.map((r) => `${r.sourceId}:${r.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
    const ledgerSum = ledger.reduce((sum, r) => sum + r.amount, 0);
    expect(ledgerSum).toBe(sparksAwardedTotal);
    expect(endRow!.sparks).toBe(ledgerSum);

    // Beliefs equal a fresh replay of the stored evidence.
    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });

  it("a session start in one world racing an attempt in another keeps state_version gap-free and beliefs equal to replay (A5)", async () => {
    const [startRow] = await db
      .select({ v: studentState.stateVersion })
      .from(studentState)
      .where(eq(studentState.studentId, studentId));
    let expectedVersion = startRow!.v;
    let accepted = 0;
    let refused = 0;

    for (let round = 0; round < 5; round++) {
      const sessA = await startLearningSession(
        studentId,
        { mode: "learn", worldId: worldFractions, budgetS: 900 },
        db,
      );
      const a = await answerFor(sessA.initialStep, sessA.session.id);
      const [attempt, startB] = await Promise.allSettled([
        processSessionAttempt(
          studentId,
          sessA.session.id,
          {
            clientAttemptId: crypto.randomUUID(),
            itemInstanceId: a.itemId,
            rawAnswer: a.raw,
            assistanceLevel: 0,
            tryNo: 1,
            latencyMs: 900,
          },
          getDb(),
        ),
        startLearningSession(
          studentId,
          { mode: "learn", worldId: worldElectricity, budgetS: 900 },
          getDb(),
        ),
      ]);
      expect(startB.status).toBe("fulfilled");

      if (attempt.status === "fulfilled") {
        // The answer committed before the start abandoned its session: one version step.
        expectedVersion += 1;
        accepted += 1;
        expect(attempt.value.stateVersion).toBe(expectedVersion);
      } else {
        // The start won the lock first and abandoned session A: the answer is refused cleanly.
        refused += 1;
        expect(attempt.reason).toMatchObject({ code: "SESSION_INACTIVE" });
        const rows = await db.execute(
          sql`SELECT count(*)::int AS n FROM attempts WHERE session_id = ${sessA.session.id}`,
        );
        expect(Number((rows as unknown as Array<{ n: number }>)[0]!.n)).toBe(0);
      }

      const [now] = await db
        .select({ v: studentState.stateVersion })
        .from(studentState)
        .where(eq(studentState.studentId, studentId));
      expect(now!.v).toBe(expectedVersion);

      const active = await db
        .select({ id: learningSessions.id })
        .from(learningSessions)
        .where(
          sql`${learningSessions.studentId} = ${studentId} AND ${learningSessions.status} = 'active'`,
        );
      expect(active).toHaveLength(1);
    }
    expect(accepted + refused).toBe(5);

    const ledger = await db
      .select()
      .from(sparksLedger)
      .where(eq(sparksLedger.studentId, studentId));
    const keys = ledger.map((r) => `${r.sourceId}:${r.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
    const [endRow] = await db
      .select({ sparks: studentState.sparksTotal })
      .from(studentState)
      .where(eq(studentState.studentId, studentId));
    expect(endRow!.sparks).toBe(ledger.reduce((sum, r) => sum + r.amount, 0));

    const replay = await verifyStudentReplay(studentId, db);
    expect(replay.mismatches).toEqual([]);
    expect(replay.ok).toBe(true);
  });
});
