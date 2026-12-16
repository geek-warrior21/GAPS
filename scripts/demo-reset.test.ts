import { afterAll, describe, expect, it } from "vitest";
import {
  assertDemoResetAllowed,
  DEMO_TOPIC_REVIEW_NOTE,
  DEMO_TOPIC_REVIEW_STATUS,
} from "./demo-reset";
import {
  assertPilotPrepareAllowed,
  DEMO_COHORT_ID,
  DEMO_STAFF_ID,
  DEMO_TEACHER_ID,
  extractDbHost,
  runPilotPrepare,
} from "./pilot-prepare";
import {
  closeSqlClients,
  cohorts,
  courses,
  eq,
  getDb,
  hashPasswordSalted,
  seedDatabase,
  users,
} from "../packages/db/src/index";

describe("demo:reset safety guard", () => {
  it("refuses to run unless SEED_DEMO=true", () => {
    expect(() => assertDemoResetAllowed({})).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "false" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "1" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertDemoResetAllowed({ SEED_DEMO: "true" })).not.toThrow();
  });

  it("keeps the 5 demo catalog topics unapproved until founders review and upgrade to v2", () => {
    expect(DEMO_TOPIC_REVIEW_STATUS).toBe("needs_changes");
    expect(DEMO_TOPIC_REVIEW_NOTE).toBe(
      "agent-check only, 15 Dec demo; needs founder read and v2 upgrade",
    );
  });
});

describe("pilot:prepare safety and idempotency", () => {
  const db = getDb();

  afterAll(async () => {
    await closeSqlClients();
  });

  it("refuses when SEED_DEMO=true and refuses without --confirm + matching host", async () => {
    expect(() => assertPilotPrepareAllowed({ SEED_DEMO: "true" })).toThrow(/SEED_DEMO=true/);
    expect(() => assertPilotPrepareAllowed({ SEED_DEMO: "false" })).not.toThrow();

    const env = {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/gaps_test",
      SEED_DEMO: "false",
    };
    const host = extractDbHost(env.DATABASE_URL);
    await expect(runPilotPrepare({ db, env, confirm: false, typedHost: host })).rejects.toThrow(
      /--confirm/,
    );
    await expect(
      runPilotPrepare({ db, env, confirm: true, typedHost: "wrong-host.example" }),
    ).rejects.toThrow(/--host/);
  });

  it("removes only demo data, keeps real staff, pilot learners, and content intact, and is idempotent", async () => {
    await seedDatabase(db);
    const stamp = `${Date.now()}`;
    const realStaffId = `usr_REAL${stamp.padStart(22, "0")}`.slice(0, 30);
    const pilotLearnerId = `stu_PLOT${stamp.padStart(22, "0")}`.slice(0, 30);

    await db.insert(users).values([
      {
        id: realStaffId,
        role: "staff_admin",
        displayName: "Founder Real",
        email: `founder.${stamp}@gaps.test`,
        passwordHash: await hashPasswordSalted("Founder-Test-2026!"),
        status: "active",
      },
      {
        id: pilotLearnerId,
        role: "student",
        displayName: "Pilot Learner",
        email: `pilot.${stamp}@gaps.test`,
        passwordHash: await hashPasswordSalted("Pilot-Test-2026!"),
        status: "active",
      },
    ]);

    try {
      const env = {
        DATABASE_URL:
          process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/gaps_test",
        SEED_DEMO: "false",
      };
      const host = extractDbHost(env.DATABASE_URL);

      const first = await runPilotPrepare({ db, env, confirm: true, typedHost: host });
      expect(first.removed.cohort).toBe(1);
      expect(first.removed.staffAndTeacher).toBe(2);
      expect(first.removed.students).toBeGreaterThanOrEqual(1);

      expect(await db.select().from(cohorts).where(eq(cohorts.id, DEMO_COHORT_ID))).toEqual([]);
      expect(await db.select().from(users).where(eq(users.id, DEMO_TEACHER_ID))).toEqual([]);
      expect(await db.select().from(users).where(eq(users.id, DEMO_STAFF_ID))).toEqual([]);

      // Real staff, pilot learners, and curated courses remain untouched
      expect(await db.select().from(users).where(eq(users.id, realStaffId))).toHaveLength(1);
      expect(await db.select().from(users).where(eq(users.id, pilotLearnerId))).toHaveLength(1);
      expect((await db.select().from(courses)).length).toBeGreaterThanOrEqual(1);

      // Idempotent second run
      const second = await runPilotPrepare({ db, env, confirm: true, typedHost: host });
      expect(second.removed).toEqual({
        cohort: 0,
        staffAndTeacher: 0,
        students: 0,
        sessions: 0,
        attempts: 0,
        invites: 0,
      });
    } finally {
      await db.delete(users).where(eq(users.id, realStaffId));
      await db.delete(users).where(eq(users.id, pilotLearnerId));
      await seedDatabase(db);
    }
  });
});
