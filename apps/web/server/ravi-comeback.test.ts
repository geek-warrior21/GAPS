import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeSqlClients,
  createStudentRepo,
  getDb,
  getItemInstance,
  listStudentWorlds,
  seedDatabase,
  syncContent,
} from "@gaps/db";
import { getWorldsHome, processSessionAttempt, startLearningSession } from "./session/engine";
import { extractItemViewFromStep } from "./intel/runtime-helper";

function extractAnswerString(answer: unknown): string {
  if (!answer || typeof answer !== "object") {
    throw new Error("Missing answer payload on item instance");
  }
  const obj = answer as {
    kind?: string;
    value?: { n?: string | number; d?: string | number } | string;
  };
  if (obj.kind === "rational" && obj.value && typeof obj.value === "object") {
    return `${obj.value.n}/${obj.value.d}`;
  }
  if (typeof obj.value === "string") {
    return obj.value;
  }
  throw new Error(`Unsupported test answer shape: ${JSON.stringify(answer)}`);
}

describe("Demo student states: Asha, Ravi comeback transition, and Meera review due", () => {
  const db = getDb();
  const meeraId = "stu_01J00000000000000000000001";
  const ashaId = "stu_01J00000000000000000000007";
  const raviId = "stu_01J00000000000000000000008";

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);
  });

  afterAll(async () => {
    await seedDatabase(db);
    await closeSqlClients();
  });

  it("exposes Asha (first visit), Ravi (developing), and Meera (review due) via getWorldsHome", async () => {
    const ashaHome = await getWorldsHome(ashaId, db);
    expect(ashaHome.student.displayName).toBe("Asha");
    expect(ashaHome.student.sparksTotal).toBe(0);
    // Asha is Grade 7 with no Quick Check yet, so entry point is Grade 7 entry concept
    expect(ashaHome.continue?.next?.conceptId).toBe("MATH-FRAC-EQUIV");
    expect(ashaHome.worlds[0]?.progress.done).toBe(0);
    expect(ashaHome.worlds[0]?.reviewsDue).toBe(0);

    const raviHome = await getWorldsHome(raviId, db);
    expect(raviHome.student.displayName).toBe("Ravi");
    expect(raviHome.continue?.next?.conceptId).toBe("MATH-FRAC-ADDUNLIKE");
    expect(raviHome.comebackCards).toHaveLength(0);

    const meeraHome = await getWorldsHome(meeraId, db);
    expect(meeraHome.student.displayName).toBe("Meera");
    expect(meeraHome.worlds[0]?.reviewsDue).toBeGreaterThan(0);
  });

  it("promotes Ravi to demonstrated and unlocks an unseen Comeback Card after one more independent correct", async () => {
    const raviWorlds = await listStudentWorlds(db, raviId);
    const raviWorldId = raviWorlds[0]!.world.id;
    const { session, initialStep } = await startLearningSession(
      raviId,
      {
        mode: "learn",
        worldId: raviWorldId,
        focusConceptId: "MATH-FRAC-ADDUNLIKE",
        budgetS: 900,
      },
      db,
    );

    const itemView = extractItemViewFromStep(initialStep);
    if (!itemView) {
      throw new Error("Expected initial item screen step for Ravi");
    }

    const storedItem = await getItemInstance(db, itemView.id);
    const correctAnswer = extractAnswerString(storedItem?.answer);

    const result = await processSessionAttempt(
      raviId,
      session.id,
      {
        clientAttemptId: "33333333-3333-4333-8333-000000000001",
        itemInstanceId: itemView.id,
        rawAnswer: correctAnswer,
        assistanceLevel: 0,
        tryNo: 1,
        latencyMs: 1800,
      },
      db,
    );

    expect(result.outcome).toBe("correct");
    expect(result.comebackCard).toBeTruthy();
    expect(result.belief?.status).toBe("demonstrated");

    const raviHomeAfter = await getWorldsHome(raviId, db);
    expect(raviHomeAfter.comebackCards[0]).toBeTruthy();
    expect(raviHomeAfter.comebackCards[0]?.seenAt).toBeNull();

    const repo = createStudentRepo(raviId, db);
    const marked = await repo.markComebackCardSeen(raviHomeAfter.comebackCards[0]!.id);
    expect(marked).toBe(true);

    const raviHomeAfterSeen = await getWorldsHome(raviId, db);
    expect(raviHomeAfterSeen.comebackCards[0]?.seenAt).toBeTruthy();
  });
});
