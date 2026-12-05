import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { providerTermsEnv } from "@gaps/ai";
import { AI_PERSONALIZATION_MIN_AGE, todayInKolkata } from "@gaps/contracts";
import {
  and,
  closeSqlClients,
  cohorts,
  consentRecords,
  eq,
  featureFlags,
  getDb,
  inArray,
  isNull,
  studentState,
  users,
} from "@gaps/db";
import { checkPlannerAiPermission } from "./ai/gateway";
import {
  dismissSelfLearnerAiNoticeV2,
  getStudentOnboardingAndAiStatus,
  setSelfLearnerAiConsent,
} from "./auth/welcome";

/**
 * Founder decision D-I3 (I7 rev 2 Part 0.9): under LEARNER_AGE_POLICY=open, learners without a
 * class who are, or may be, under AI_PERSONALIZATION_MIN_AGE (13) never get ai_personalization:
 * the planner gate refuses with `under_13` (they run on rules plans), ai-notice-v2 omits the
 * planning sentence, "Yes" records only ai_free_text, the Profile toggle never grants it, and the
 * one-time v2 Home card is never shown to them. ai_free_text is unchanged.
 */

const ORG_ID = "org_01J00000000000000000000001";
const STAFF_ID = "usr_01J00000000000000000000002";

type AgeCase = 12 | 13 | 17 | 18 | "ambiguous_12_or_13";
const AGES: readonly AgeCase[] = [12, 13, 17, 18, "ambiguous_12_or_13"];

function lastDayOfMonth(year: number, month: number): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month, 0);
  return d.getUTCDate();
}

/** A stored (birthYear, birthMonth) whose derived age is `age` on every day of this month. */
function birthFor(age: AgeCase): { birthYear: number; birthMonth: number } {
  const today = todayInKolkata();
  if (age === "ambiguous_12_or_13") {
    // Born in this calendar month 13 years ago: 13 if the birthday has passed, else 12.
    return { birthYear: today.year - 13, birthMonth: today.month };
  }
  // Two months earlier: the birthday has certainly passed.
  const month = today.month > 2 ? today.month - 2 : today.month + 10;
  const year = today.month > 2 ? today.year - age : today.year - age - 1;
  return { birthYear: year, birthMonth: month };
}

/** The ambiguous month is only ambiguous on days before its last day. */
function ambiguousIsReallyAmbiguous(): boolean {
  const today = todayInKolkata();
  return today.day < lastDayOfMonth(today.year - 13, today.month);
}

describe("D-I3: under-13s get no AI lesson planning (I7 rev 2 Part 0.9)", () => {
  const db = getDb();
  const stamp = `${Date.now()}`;
  const cohortId = `coh_u13_${stamp}`;
  const created: string[] = [];
  const env = {
    LLM_PROVIDER: "mock",
    ...providerTermsEnv("mock"),
  } as Record<string, string | undefined>;
  let seq = 0;

  async function setFlag(key: string, value: Record<string, unknown>) {
    await db
      .insert(featureFlags)
      .values({ key, value, updatedBy: STAFF_ID })
      .onConflictDoUpdate({ target: featureFlags.key, set: { value, updatedBy: STAFF_ID } });
  }

  async function learner(age: AgeCase, withClass: boolean, grantPlanning = true) {
    seq += 1;
    const id = `stu_u13_${stamp}_${seq}`;
    created.push(id);
    await db.insert(users).values({
      id,
      role: "student",
      orgId: withClass ? ORG_ID : null,
      cohortId: withClass ? cohortId : null,
      displayName: `Age Learner ${seq}`,
      username: `u13_${stamp}_${seq}`,
      pinHash: "hash",
      status: "active",
      ...birthFor(age),
    });
    await db.insert(studentState).values({ studentId: id, stateVersion: 0 });
    const scopes = grantPlanning
      ? (["core_learning", "ai_free_text", "ai_personalization"] as const)
      : (["core_learning"] as const);
    for (const scope of scopes) {
      await db.insert(consentRecords).values({
        id: `con_u13_${stamp}_${seq}_${scope}`,
        studentId: id,
        scope,
        method: withClass ? "school_digital" : "self_online",
        evidenceRef: "U13-TEST",
        recordedBy: id,
        grantedAt: new Date(),
      });
    }
    return id;
  }

  async function activeScopes(studentId: string) {
    const rows = await db
      .select({ scope: consentRecords.scope, ref: consentRecords.evidenceRef })
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          inArray(consentRecords.scope, ["ai_free_text", "ai_personalization"]),
          isNull(consentRecords.revokedAt),
        ),
      );
    return rows;
  }

  beforeAll(async () => {
    await db.insert(cohorts).values({
      id: cohortId,
      orgId: ORG_ID,
      name: `Under 13 ${stamp}`,
      grade: 7,
      joinCode: `U${stamp.slice(-6)}`,
      intelMode: "on",
      aiEnabled: true,
      solveEnabled: true,
    });
    await setFlag("individual_ai_enabled", { enabled: true });
    await setFlag("llm_kill_switch", { enabled: false });
    await setFlag("intel_kill_switch", { enabled: false });
  });

  afterAll(async () => {
    await setFlag("individual_intel_mode", { mode: "off" });
    await setFlag("individual_ai_enabled", { enabled: false });
    if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
    await db.delete(cohorts).where(eq(cohorts.id, cohortId));
    await closeSqlClients();
  });

  it(`uses AI_PERSONALIZATION_MIN_AGE = 13 as a configurable constant`, () => {
    expect(AI_PERSONALIZATION_MIN_AGE).toBe(13);
  });

  it("planner gate matrix: ages 12/13/17/18/ambiguous × LEARNER_AGE_POLICY open/adult_only × class/no class × individual_intel_mode off/shadow/on", async () => {
    const ambiguousUnder = ambiguousIsReallyAmbiguous();
    let checked = 0;
    for (const mode of ["off", "shadow", "on"] as const) {
      await setFlag("individual_intel_mode", { mode });
      for (const policy of ["open", "adult_only"] as const) {
        for (const withClass of [true, false]) {
          for (const age of AGES) {
            const id = await learner(age, withClass);
            const res = await checkPlannerAiPermission(id, db, {
              ...env,
              LEARNER_AGE_POLICY: policy,
            });
            const label = `age=${age} policy=${policy} class=${withClass} mode=${mode}`;
            if (withClass) {
              // Class learners follow the cohort's intel_mode ("on"); D-I3 is for learners
              // without a class.
              expect(res.allowed, label).toBe(true);
            } else if (mode === "off") {
              expect(res, label).toMatchObject({ allowed: false, reason: "intel_mode_off" });
            } else if (policy === "adult_only") {
              if (age === 18) expect(res.allowed, label).toBe(true);
              else expect(res, label).toMatchObject({ allowed: false, reason: "minor_policy" });
            } else {
              const under = age === 12 || (age === "ambiguous_12_or_13" && ambiguousUnder);
              if (under) {
                expect(res, label).toMatchObject({ allowed: false, reason: "under_13" });
              } else {
                expect(res.allowed, label).toBe(true);
              }
            }
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(3 * 2 * 2 * AGES.length);
  });

  it("a 12-year-old without a class: notice omits planning, Yes records only ai_free_text, Profile never grants planning, no v2 card; ai_free_text unchanged", async () => {
    await setFlag("individual_intel_mode", { mode: "on" });
    const openEnv = { ...env, LEARNER_AGE_POLICY: "open" };
    const id = await learner(12, false, false);

    const before = await getStudentOnboardingAndAiStatus(id, db, openEnv);
    // E3 follow-up (founder, A3): the opt-in is hidden for under-13s without a class.
    expect(before.ai.canOptIn).toBe(false);
    expect(before.ai.aiOptInHidden).toBe(true);
    expect(before.ai.personalizationEligible).toBe(false);

    // "Yes" on the notice (and the Profile toggle, which calls the same writer).
    const after = await setSelfLearnerAiConsent(id, true, db, openEnv);
    const scopes = await activeScopes(id);
    expect(scopes.map((s) => s.scope)).toEqual(["ai_free_text"]);
    expect(scopes[0]!.ref).toBe("ai-notice-v2-no-planning+policy:open");
    expect(after.ai.personalizationAllowed).toBe(false);
    expect(after.ai.aiNoticeUpgradePending).toBe(false);

    // Toggle off and on again: still never planning.
    await setSelfLearnerAiConsent(id, false, db, openEnv);
    await setSelfLearnerAiConsent(id, true, db, openEnv);
    expect((await activeScopes(id)).map((s) => s.scope)).toEqual(["ai_free_text"]);

    // Planner calls are refused; lessons run on rules plans.
    expect(await checkPlannerAiPermission(id, db, openEnv)).toMatchObject({
      allowed: false,
      reason: "under_13",
    });

    // A stale planning grant (e.g. from before D-I3) is revoked when they turn AI help on.
    await db.insert(consentRecords).values({
      id: `con_u13_stale_${stamp}`,
      studentId: id,
      scope: "ai_personalization",
      method: "self_online",
      evidenceRef: "ai-notice-v2+policy:open",
      recordedBy: id,
      grantedAt: new Date(),
    });
    await setSelfLearnerAiConsent(id, true, db, openEnv);
    expect((await activeScopes(id)).map((s) => s.scope)).toEqual(["ai_free_text"]);
  });

  it("a 12-year-old who accepted v1 never gets the one-time v2 Home card; a 15-year-old does and can opt in", async () => {
    await setFlag("individual_intel_mode", { mode: "on" });
    const openEnv = { ...env, LEARNER_AGE_POLICY: "open" };
    for (const [age, expectCard] of [
      [12, false],
      [17, true],
    ] as const) {
      const id = await learner(age, false, false);
      await db.insert(consentRecords).values({
        id: `con_u13_v1_${stamp}_${age}`,
        studentId: id,
        scope: "ai_free_text",
        method: "self_online",
        evidenceRef: "ai-notice-v1+policy:open",
        recordedBy: id,
        grantedAt: new Date(),
      });
      const status = await getStudentOnboardingAndAiStatus(id, db, openEnv);
      expect(status.ai.aiNoticeUpgradePending, `age ${age}`).toBe(expectCard);
      if (expectCard) {
        const accepted = await setSelfLearnerAiConsent(id, true, db, openEnv);
        expect((await activeScopes(id)).map((s) => s.scope).sort()).toEqual([
          "ai_free_text",
          "ai_personalization",
        ]);
        expect(accepted.ai.aiNoticeUpgradePending).toBe(false);
        expect(accepted.ai.personalizationAllowed).toBe(true);
      } else {
        await dismissSelfLearnerAiNoticeV2(id, db, openEnv);
        expect((await activeScopes(id)).map((s) => s.scope)).toEqual(["ai_free_text"]);
      }
    }
  });
});
