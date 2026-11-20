import { describe, expect, it, vi } from "vitest";
import { AuthError } from "@/server/auth/service";
import { POST as decomposeHandler } from "@/app/api/v1/curriculum/dynamic/decompose/route";
import { POST as generateItemHandler } from "@/app/api/v1/curriculum/dynamic/generate-item/route";
import { POST as evaluateHandler } from "@/app/api/v1/curriculum/dynamic/evaluate/route";

let mockPrincipal: {
  userId: string;
  role: "student" | "teacher" | "staff_admin";
  orgId: string;
  cohortId?: string;
  activeConsents?: string[];
} | null = null;

vi.mock("@/server/auth/guard", () => ({
  requirePrincipal: async () => {
    if (!mockPrincipal) {
      throw new AuthError("Authentication required", 401, "UNAUTHORIZED");
    }
    return mockPrincipal;
  },
  requireCoreConsent: () => {},
}));

describe("Dynamic Curriculum API Routes", () => {
  it("rejects unauthenticated requests with 401 UNAUTHORIZED", async () => {
    mockPrincipal = null;

    const req = new Request("http://localhost:3000/api/v1/curriculum/dynamic/decompose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "Photosynthesis", level: 7 }),
    });

    const res = await decomposeHandler(req);
    expect(res.status).toBe(401);
  });

  it("validates request schema on decompose route", async () => {
    mockPrincipal = {
      userId: "stu_test_1",
      role: "student",
      orgId: "org_1",
      cohortId: "coh_1",
      activeConsents: ["core_learning", "ai_free_text"],
    };

    const req = new Request("http://localhost:3000/api/v1/curriculum/dynamic/decompose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "X", level: 12 }), // Invalid: too short topic and level out of 6-8
    });

    const res = await decomposeHandler(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });

  it("decomposes topic successfully for authenticated student", async () => {
    mockPrincipal = {
      userId: "stu_test_1",
      role: "student",
      orgId: "org_1",
      cohortId: "coh_1",
      activeConsents: ["core_learning", "ai_free_text"],
    };

    const req = new Request("http://localhost:3000/api/v1/curriculum/dynamic/decompose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "States of matter", level: 6 }),
    });

    const res = await decomposeHandler(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.title).toContain("States of Matter");
    expect(json.learningGoals.length).toBeGreaterThanOrEqual(1);
  });

  it("generates dynamic item and redacts answers for students (Invariant #8)", async () => {
    mockPrincipal = {
      userId: "stu_test_1",
      role: "student",
      orgId: "org_1",
      cohortId: "coh_1",
      activeConsents: ["core_learning", "ai_free_text"],
    };

    const req = new Request("http://localhost:3000/api/v1/curriculum/dynamic/generate-item", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: "States of matter",
        level: 6,
        subject: "science",
        learningGoalId: "lg_1",
        learningGoal: "Classify states",
        difficulty: 2,
        preferredActivityType: "sorting",
      }),
    });

    const res = await generateItemHandler(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    // Redaction verification: student view must NOT contain answerSpec or correctMapping
    expect(json.serverGraded).toBe(true);
    expect(json.answerSpec).toBeUndefined();
    expect(json.id).toBeDefined();
    expect(json.prompt).toBeDefined();
  });

  it("evaluates student reasoning and returns constructive feedback", async () => {
    mockPrincipal = {
      userId: "stu_test_1",
      role: "student",
      orgId: "org_1",
      cohortId: "coh_1",
      activeConsents: ["core_learning", "ai_free_text"],
    };

    const req = new Request("http://localhost:3000/api/v1/curriculum/dynamic/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: "Cold glass condensation",
        learningGoal: "Understand condensation",
        questionPrompt: "Why did droplets appear?",
        studentResponse:
          "The invisible water vapour in the warmer air cooled down on the glass surface and condensed.",
        rubric: {
          requiredConcepts: ["water vapour", "cooling", "condensation"],
        },
      }),
    });

    const res = await evaluateHandler(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.isUnderstood).toBe(true);
    expect(json.confidence).toBe("high");
    expect(json.feedback).toBeTruthy();
  });
});
