import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MockProvider, setProviderTermsEnv } from "@gaps/ai";
import { SolveInitResponseSchema } from "@gaps/contracts";
import {
  closeSqlClients,
  cohorts,
  consentRecords,
  eq,
  featureFlags,
  getDb,
  seedDatabase,
  studentState,
  users,
} from "@gaps/db";
import { POST as solveHandler } from "@/app/api/v1/solve/route";
import { createAuthSession } from "./auth/session";
import { explanationSource, isExplanationStep } from "./step-shape";

/**
 * I7 rev 2 Part 0.4 — Solve With Me and the V0.1 reveal policy (SPEC §21, invariant I6).
 *
 * Finding: Solve With Me is reachable only in guided mode (class learners, behind
 * FEATURE_SOLVE_WITH_ME + solve_enabled_global + cohorts.solve_enabled). Guided mode serves an
 * authored concept explanation; it never calls a model and never computes the learner's answer.
 * The AI chat (restate `solve_parse` + tutoring turn `solve_step`), which the reveal policy
 * governs, has no route. These tests prove that for every role and flag combination; the reveal
 * policy itself is a follow-up for when the chat backend is built.
 */

const COHORT_ID = "coh_01J00000000000000000000001";
const CLASS_STUDENT_ID = "stu_01J00000000000000000000001"; // seeded class learner (Meera)
const TEACHER_ID = "usr_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const API_ROOT = resolve(import.meta.dirname, "../app/api");
const SERVER_ROOT = resolve(import.meta.dirname);

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listTsFiles(full));
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

function solveReq(cookie: string, body: unknown): Request {
  return new Request("http://localhost:3000/api/v1/solve", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Solve With Me reveal policy reachability (SPEC §21, I6, I7 Part 0.4)", () => {
  const db = getDb();
  const stamp = `${Date.now()}`;
  const noClassStudentId = `stu_solve_nc_${stamp}`;
  const savedEnv = { ...process.env };
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    await seedDatabase(db);
    await db.insert(users).values({
      id: noClassStudentId,
      role: "student",
      displayName: "No Class Solver",
      username: `solve_nc_${stamp}`,
      pinHash: "hash",
      status: "active",
    });
    await db.insert(studentState).values({ studentId: noClassStudentId, stateVersion: 0 });
    await db.insert(consentRecords).values({
      id: `con_solve_nc_${stamp}`,
      studentId: noClassStudentId,
      scope: "core_learning",
      method: "self_online",
      evidenceRef: "SOLVE-TEST",
      recordedBy: noClassStudentId,
      grantedAt: new Date(),
    });
    cookies.classStudent = `gaps_session=${(await createAuthSession(CLASS_STUDENT_ID, "personal", db)).token}`;
    cookies.noClassStudent = `gaps_session=${(await createAuthSession(noClassStudentId, "personal", db)).token}`;
    cookies.teacher = `gaps_session=${(await createAuthSession(TEACHER_ID, "personal", db)).token}`;
    cookies.staff = `gaps_session=${(await createAuthSession(STAFF_ID, "personal", db)).token}`;
    // Most permissive AI setup: a model would be callable if any Solve path tried to.
    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
    await db.update(cohorts).set({ aiEnabled: true }).where(eq(cohorts.id, COHORT_ID));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    process.env = savedEnv;
    await db
      .update(cohorts)
      .set({ aiEnabled: false, solveEnabled: true })
      .where(eq(cohorts.id, COHORT_ID));
    await db
      .insert(featureFlags)
      .values({ key: "solve_enabled_global", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: true } } });
    await db.delete(users).where(eq(users.id, noClassStudentId));
    await closeSqlClients();
  });

  it("no route or server module reaches the AI Solve purposes (solve_parse / solve_step)", () => {
    const offenders = [...listTsFiles(API_ROOT), ...listTsFiles(SERVER_ROOT)].filter((file) =>
      /["'`]solve_(parse|step)["'`]/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("for every role and flag combination, Solve With Me never calls a model and only eligible learners reach guided mode (E4.1)", async () => {
    const generateSpy = vi.spyOn(MockProvider.prototype, "generate");
    const envValues = [undefined, "true", "false"] as const;
    const globalValues = [true, false] as const;
    const cohortValues = [true, false] as const;
    const roles = ["classStudent", "noClassStudent", "teacher", "staff"] as const;
    let guidedCount = 0;

    for (const envFlag of envValues) {
      if (envFlag === undefined) delete process.env.FEATURE_SOLVE_WITH_ME;
      else process.env.FEATURE_SOLVE_WITH_ME = envFlag;
      for (const globalOn of globalValues) {
        await db
          .insert(featureFlags)
          .values({
            key: "solve_enabled_global",
            value: { enabled: globalOn },
            updatedBy: STAFF_ID,
          })
          .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: globalOn } } });
        for (const cohortOn of cohortValues) {
          await db.update(cohorts).set({ solveEnabled: cohortOn }).where(eq(cohorts.id, COHORT_ID));
          for (const role of roles) {
            const res = await solveHandler(
              solveReq(cookies[role]!, { text: "what is 7/13 + 2/13", problemType: "arithmetic" }),
            );
            const allOn = envFlag !== "false" && globalOn && cohortOn;
            const label = `${role} env=${String(envFlag)} global=${globalOn} cohort=${cohortOn}`;
            // E4.1 (founder decision B7): a learner without a class who is, or may be, under 13
            // (this one has no birth date) gets guided mode whenever Solve is on globally.
            const eligible =
              role === "classStudent"
                ? allOn
                : role === "noClassStudent" && envFlag !== "false" && globalOn;
            if (eligible) {
              expect(res.status, label).toBe(201);
              const body = SolveInitResponseSchema.parse(await res.json());
              expect(isExplanationStep(body.initialStep), label).toBe(true);
              guidedCount += 1;
            } else {
              expect(res.status, label).toBe(403);
            }
          }
        }
      }
    }

    // Class learner: env unset or "true", with global and cohort flags on (2). Learner without a
    // class: env unset or "true" with the global flag on, whatever the cohort flag (4).
    expect(guidedCount).toBe(6);
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("guided mode never states a final value for the learner's problem, arithmetic or word problem", async () => {
    delete process.env.FEATURE_SOLVE_WITH_ME;
    await db
      .insert(featureFlags)
      .values({ key: "solve_enabled_global", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: true } } });
    await db.update(cohorts).set({ solveEnabled: true }).where(eq(cohorts.id, COHORT_ID));
    const generateSpy = vi.spyOn(MockProvider.prototype, "generate");

    const cases = [
      { text: "what is 7/13 + 2/13", problemType: "arithmetic", answers: ["9/13"] },
      {
        text: "A tank holds 37/41 litres and 11/41 litres leaks out. How much is left?",
        problemType: "word_problem",
        answers: ["26/41"],
      },
    ] as const;
    for (const c of cases) {
      const res = await solveHandler(
        solveReq(cookies.classStudent!, { text: c.text, problemType: c.problemType }),
      );
      expect(res.status).toBe(201);
      const body = SolveInitResponseSchema.parse(await res.json());
      const step = body.initialStep;
      expect(isExplanationStep(step)).toBe(true);
      expect(explanationSource(step)).toBe("authored");
      // The served content is the concept's authored explanation; nothing outside the echoed
      // question contains the solution to the learner's own problem.
      const served = JSON.stringify({ ...body, restated: "" });
      for (const answer of c.answers) expect(served).not.toContain(answer);
    }
    expect(generateSpy).not.toHaveBeenCalled();
  });
});
