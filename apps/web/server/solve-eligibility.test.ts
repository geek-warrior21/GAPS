import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MockProvider, setProviderTermsEnv } from "@gaps/ai";
import { SolveInitResponseSchema, todayInKolkata } from "@gaps/contracts";
import {
  closeSqlClients,
  cohorts,
  consentRecords,
  eq,
  featureFlags,
  getDb,
  inArray,
  seedDatabase,
  startMembership,
  studentState,
  users,
} from "@gaps/db";
import { POST as solveHandler } from "@/app/api/v1/solve/route";
import { createAuthSession } from "./auth/session";
import { provisionMembership } from "./classes/membership";
import { getSolveWithMeAccess } from "./solve/eligibility";
import { isExplanationStep } from "./step-shape";

/**
 * E4.1 / Session 3 (founder decision B7): who gets Solve With Me — class / no class × under 13 /
 * 13+ × ai_free_text consent — and under-13 guided mode makes zero model calls.
 */

const db = getDb();
const SEEDED_COHORT = "coh_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";
const tag = `${Date.now()}`;
const SOLVE_COHORT = `coh_slv_on_${tag}`;
const created: string[] = [];
let seq = 0;
const savedEnv = { ...process.env };

function birthFor(age: number) {
  const today = todayInKolkata();
  const month = today.month > 2 ? today.month - 2 : today.month + 10;
  return {
    birthYear: today.month > 2 ? today.year - age : today.year - age - 1,
    birthMonth: month,
  };
}

async function learner(opts: {
  readonly age: number;
  readonly consent: boolean;
  readonly cls: "none" | "provisioned" | "self_join";
}): Promise<string> {
  seq += 1;
  const id = `stu_slv_${tag}_${seq}`;
  created.push(id);
  const [org] = await db
    .select({ orgId: cohorts.orgId })
    .from(cohorts)
    .where(eq(cohorts.id, SEEDED_COHORT));
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as typeof db;
    await tx.insert(users).values({
      id,
      role: "student",
      orgId: opts.cls === "provisioned" ? org!.orgId : null,
      displayName: `Solver ${seq}`,
      username: opts.cls === "provisioned" ? `slv_${tag}_${seq}` : null,
      email: opts.cls === "provisioned" ? null : `slv-${tag}-${seq}@example.test`,
      passwordHash: opts.cls === "provisioned" ? null : "scrypt$test",
      pinHash: opts.cls === "provisioned" ? "hash" : null,
      status: "active",
      ...birthFor(opts.age),
    });
    if (opts.cls === "provisioned") {
      await provisionMembership(tx, { studentId: id, cohortId: SOLVE_COHORT, actorId: STAFF_ID });
    } else if (opts.cls === "self_join") {
      await startMembership(tx, {
        id: `cmb_slv_${tag}_${seq}`,
        studentId: id,
        cohortId: SOLVE_COHORT,
        source: "self_join",
        joinedAt: new Date(),
      });
    }
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0, sparksTotal: 0 });
  const scopes = opts.consent
    ? (["core_learning", "ai_free_text"] as const)
    : (["core_learning"] as const);
  for (const scope of scopes) {
    await db.insert(consentRecords).values({
      id: `con_slv_${tag}_${seq}_${scope}`,
      studentId: id,
      scope,
      method: opts.cls === "provisioned" ? "school_paper" : "self_online",
      evidenceRef: "SOLVE-E41",
      recordedBy: opts.cls === "provisioned" ? STAFF_ID : id,
      grantedAt: new Date(),
    });
  }
  return id;
}

describe("Solve With Me eligibility (E4.1, B7)", () => {
  beforeAll(async () => {
    await seedDatabase(db);
    const [seeded] = await db.select().from(cohorts).where(eq(cohorts.id, SEEDED_COHORT));
    await db.insert(cohorts).values({
      id: SOLVE_COHORT,
      orgId: seeded!.orgId,
      name: `Solve ${tag}`,
      grade: 7,
      joinCode: `SV${tag.slice(-6)}`,
      solveEnabled: true,
      aiEnabled: true,
    });
    await db
      .insert(featureFlags)
      .values({ key: "solve_enabled_global", value: { enabled: true }, updatedBy: STAFF_ID })
      .onConflictDoUpdate({ target: featureFlags.key, set: { value: { enabled: true } } });
    delete process.env.FEATURE_SOLVE_WITH_ME;
    // Most permissive AI setup: a model would be callable if any Solve path tried to.
    process.env.LLM_PROVIDER = "mock";
    setProviderTermsEnv(process.env, "mock", true);
  });

  afterAll(async () => {
    process.env = savedEnv;
    await db.delete(users).where(inArray(users.id, created));
    await db.delete(cohorts).where(eq(cohorts.id, SOLVE_COHORT));
    await closeSqlClients();
  });

  it("class / no class × under 13 / 13+ × ai_free_text consent", async () => {
    const rows: Array<[string, Awaited<ReturnType<typeof getSolveWithMeAccess>>]> = [];
    for (const cls of ["provisioned", "self_join", "none"] as const) {
      for (const age of [12, 15] as const) {
        for (const consent of [false, true]) {
          const id = await learner({ age, consent, cls });
          rows.push([`${cls}/${age}/${consent}`, await getSolveWithMeAccess(id, db)]);
        }
      }
    }
    const view = Object.fromEntries(
      rows.map(([k, a]) => [
        k,
        a.allowed ? `allowed:${a.mode === "guided" ? "guided" : "any"}` : a.code,
      ]),
    );
    // Class learners, provisioned or self-joined, any age (Session 3 answer 2): with the class's
    // Solve on, ai_free_text consent unlocks the chat; without it, guided mode only (S8).
    for (const cls of ["provisioned", "self_join"]) {
      for (const age of [12, 15]) {
        expect(view[`${cls}/${age}/false`]).toBe("allowed:guided");
        expect(view[`${cls}/${age}/true`]).toMatch(/^allowed:/);
      }
    }
    // No class: under 13 → guided only, with or without consent.
    expect(view["none/12/false"]).toBe("allowed:guided");
    expect(view["none/12/true"]).toBe("allowed:guided");
    // No class, 13+: needs ai_free_text consent.
    expect(view["none/15/false"]).toBe("AI_CONSENT_REQUIRED");
    expect(view["none/15/true"]).toMatch(/^allowed:/);

    // The class flag off closes it for every class learner.
    await db.update(cohorts).set({ solveEnabled: false }).where(eq(cohorts.id, SOLVE_COHORT));
    for (const cls of ["provisioned", "self_join"] as const) {
      const id = await learner({ age: 15, consent: true, cls });
      expect(await getSolveWithMeAccess(id, db)).toMatchObject({
        allowed: false,
        code: "CLASS_SOLVE_DISABLED",
      });
    }
    await db.update(cohorts).set({ solveEnabled: true }).where(eq(cohorts.id, SOLVE_COHORT));
  });

  it("an under-13 without a class gets guided mode with typed text and zero model calls", async () => {
    const generate = vi.spyOn(MockProvider.prototype, "generate");
    const moderate = vi.spyOn(MockProvider.prototype, "moderate");
    const id = await learner({ age: 11, consent: true, cls: "none" });
    const cookie = `gaps_session=${(await createAuthSession(id, "personal", db)).token}`;
    const res = await solveHandler(
      new Request("http://localhost:3000/api/v1/solve", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ text: "what is 7/13 + 2/13", problemType: "arithmetic" }),
      }),
    );
    expect(res.status).toBe(201);
    const body = SolveInitResponseSchema.parse(await res.json());
    expect(isExplanationStep(body.initialStep)).toBe(true);
    expect(JSON.stringify({ ...body, restated: "" })).not.toContain("9/13");
    expect(generate).not.toHaveBeenCalled();
    expect(moderate).not.toHaveBeenCalled();
    generate.mockRestore();
    moderate.mockRestore();
  });
});
