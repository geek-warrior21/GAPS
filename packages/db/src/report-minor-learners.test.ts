import { afterAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { closeSqlClients, getDb } from "./client";
import { loadRootEnv } from "./env";
import { findMinorLearnerIds, formatMinorLearnersReport } from "./report-minor-learners";
import { seedDatabase } from "./seed";
import { users } from "./schema";

loadRootEnv();

describe("report:minor-learners", () => {
  const db = getDb();
  const createdIds = [
    "stu_rpt_minor_15_test",
    "stu_rpt_ambiguous_18_test",
    "stu_rpt_adult_clear_test",
    "stu_rpt_deleted_minor_test",
  ];

  afterAll(async () => {
    await db.delete(users).where(inArray(users.id, createdIds));
    await closeSqlClients();
  });

  it("includes minors and ambiguous 18th-birthday months, excludes clear adults and classroom students, and omits PII", async () => {
    await seedDatabase(db);
    await db.delete(users).where(inArray(users.id, createdIds));

    await db.insert(users).values([
      {
        id: "stu_rpt_minor_15_test",
        role: "student",
        displayName: "Private Name One",
        email: "private-minor@example.com",
        status: "active",
        birthYear: 2011,
        birthMonth: 5,
      },
      {
        id: "stu_rpt_ambiguous_18_test",
        role: "student",
        displayName: "Private Name Two",
        email: "private-ambiguous@example.com",
        status: "active",
        birthYear: 2008,
        birthMonth: 11,
      },
      {
        id: "stu_rpt_adult_clear_test",
        role: "student",
        displayName: "Private Name Three",
        email: "private-adult@example.com",
        status: "active",
        birthYear: 2008,
        birthMonth: 10,
      },
      {
        id: "stu_rpt_deleted_minor_test",
        role: "student",
        displayName: "Private Deleted",
        email: "private-deleted@example.com",
        status: "deleted",
        birthYear: 2012,
        birthMonth: 1,
        deletedAt: new Date("2026-11-20T00:00:00Z"),
      },
    ]);

    const ids = await findMinorLearnerIds(db, new Date("2026-11-29T06:00:00Z"));
    expect(ids).toContain("stu_rpt_minor_15_test");
    expect(ids).toContain("stu_rpt_ambiguous_18_test");
    expect(ids).not.toContain("stu_rpt_adult_clear_test");
    expect(ids).not.toContain("stu_rpt_deleted_minor_test");
    // Seeded classroom students (cohortId != null) must never be reported as minor self-sign-ups.
    expect(ids).not.toContain("stu_01J00000000000000000000001");
    expect(ids).not.toContain("stu_01J00000000000000000000002");
    expect(ids).not.toContain("stu_01J00000000000000000000003");

    const report = formatMinorLearnersReport([
      "stu_rpt_minor_15_test",
      "stu_rpt_ambiguous_18_test",
    ]);
    expect(report).toContain("Minor self-sign-up learners: 2");
    expect(report).toContain("stu_rpt_minor_15_test");
    expect(report).toContain("stu_rpt_ambiguous_18_test");
    expect(report).not.toContain("Private Name");
    expect(report).not.toContain("@example.com");
  });
});
