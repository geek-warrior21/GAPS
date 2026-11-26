import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeSqlClients,
  createStudentRepo,
  getDb,
  getItemInstance,
  seedDatabase,
  syncContent,
} from "@gaps/db";
import { getHomeDashboard, processSessionAttempt, startLearningSession } from "./session/engine";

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

  it("exposes Asha (first visit), Ravi (developing), and Meera (review due) via getHomeDashboard", async () => {
    const ashaHome = await getHomeDashboard(ashaId, db);
    expect(ashaHome.student.displayName).toBe("Asha");
    expect(ashaHome.student.sparksTotal).toBe(0);
    expect(ashaHome.focusConcept.status).toBe("not_assessed");
    expect(ashaHome.dueReviews).toHaveLength(0);

    const raviHome = await getHomeDashboard(raviId, db);
    expect(raviHome.student.displayName).toBe("Ravi");
    expect(raviHome.focusConcept.id).toBe("MATH-FRAC-ADDUNLIKE");
    expect(raviHome.focusConcept.status).toBe("developing");
    expect(raviHome.recentComebackCard).toBeNull();

    const meeraHome = await getHomeDashboard(meeraId, db);
    expect(meeraHome.student.displayName).toBe("Meera");
    expect(meeraHome.dueReviews.length).toBeGreaterThan(0);
    expect(meeraHome.dueReviews[0]?.conceptTitle).toBe("Equivalent fractions");
  });

  it("promotes Ravi to demonstrated and unlocks an unseen Comeback Card after one more independent correct", async () => {
    const { session, initialStep } = await startLearningSession(
      raviId,
      {
        mode: "learn",
        focusConceptId: "MATH-FRAC-ADDUNLIKE",
        budgetS: 900,
      },
      db,
    );

    if (!("item" in initialStep)) {
      throw new Error("Expected initial item step for Ravi");
    }

    const storedItem = await getItemInstance(db, initialStep.item.id);
    const correctAnswer = extractAnswerString(storedItem?.answer);

    const result = await processSessionAttempt(
      raviId,
      session.id,
      {
        clientAttemptId: "33333333-3333-4333-8333-000000000001",
        itemInstanceId: initialStep.item.id,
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

    const raviHomeAfter = await getHomeDashboard(raviId, db);
    expect(raviHomeAfter.recentComebackCard).toBeTruthy();
    expect(raviHomeAfter.recentComebackCard?.seenAt).toBeNull();

    const repo = createStudentRepo(raviId, db);
    const marked = await repo.markComebackCardSeen(raviHomeAfter.recentComebackCard!.id);
    expect(marked).toBe(true);

    const raviHomeAfterSeen = await getHomeDashboard(raviId, db);
    expect(raviHomeAfterSeen.recentComebackCard?.seenAt).toBeTruthy();
  });
});
