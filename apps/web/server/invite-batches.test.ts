import { describe, expect, it } from "vitest";
import { eq, getDb, signupInvites, users } from "@gaps/db";
import { POST as postBatchCreate } from "@/app/api/v1/admin/invites/batch/route";
import { POST as postBatchRevoke } from "@/app/api/v1/admin/invites/batch/revoke/route";
import { createInviteBatch, listInvites, revokeInviteBatch } from "./admin/invites";
import { getPilotUnderMinAgeAttemptCount, signupLearner } from "./auth/learner";
import type { Principal } from "./auth/session";
import { PILOT_INVITE_CODE_LENGTH } from "./auth/signup-pass";

const STAFF_PRINCIPAL: Principal = {
  userId: "usr_01J00000000000000000000002",
  role: "staff_admin",
  displayName: "Staff Admin",
  username: null,
  email: "admin@demo.gaps",
  orgId: "org_01J00000000000000000000001",
  cohortId: null,
  cohortName: null,
  status: "active",
  consents: [],
};

describe("Pilot invite batches, 128-bit tokens, and PILOT_MIN_AGE gate", () => {
  it("enforces staff-only access on batch create and batch revoke endpoints", async () => {
    const createReq = new Request("http://localhost:3000/api/v1/admin/invites/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
      body: JSON.stringify({ label: "unauth-batch", count: 2 }),
    });
    expect((await postBatchCreate(createReq)).status).toBe(401);

    const revokeReq = new Request("http://localhost:3000/api/v1/admin/invites/batch/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
      body: JSON.stringify({ label: "unauth-batch" }),
    });
    expect((await postBatchRevoke(revokeReq)).status).toBe(401);
  });

  it("supports batch creation (>=128-bit single-use), under-age non-consumption, single-use, expiry, and batch revoke", async () => {
    const db = getDb();
    const label = `pilot-wave-test-${Date.now()}`;
    const now = new Date("2026-12-16T00:00:00.000Z");

    const batch = await createInviteBatch(
      STAFF_PRINCIPAL,
      { label, count: 3, expiresInDays: 30 },
      "https://pilot.example.com",
      db,
      now,
    );
    expect(batch.count).toBe(3);
    expect(batch.links).toHaveLength(3);
    for (const link of batch.links) {
      expect(link.code).toHaveLength(PILOT_INVITE_CODE_LENGTH);
      expect(link.url).toBe(`https://pilot.example.com/signup?invite=${link.code}`);
    }

    const first = batch.links[0]!;
    const second = batch.links[1]!;

    // When PILOT_MIN_AGE=13 is set: under-age (11 years old) is rejected, invite NOT consumed, count incremented.
    const savedMinAge = process.env.PILOT_MIN_AGE;
    process.env.PILOT_MIN_AGE = "13";
    const countBefore = getPilotUnderMinAgeAttemptCount();
    try {
      await expect(
        signupLearner(
          {
            displayName: "Young Learner",
            email: `young-${Date.now()}@example.test`,
            password: "TestPassword123!",
            birthYear: 2015,
            birthMonth: 6,
            birthDay: 15,
            agreeToTerms: true,
            privacyVersion: "launch-2026-12",
            termsVersion: "launch-2026-12",
            parentAck: true,
            deviceKind: "personal",
            inviteCode: first.code,
          },
          db,
          now,
          "open",
          "invite",
        ),
      ).rejects.toMatchObject({ code: "PILOT_MIN_AGE_REQUIRED", statusCode: 403 });
      expect(getPilotUnderMinAgeAttemptCount()).toBe(countBefore + 1);
    } finally {
      if (savedMinAge === undefined) delete process.env.PILOT_MIN_AGE;
      else process.env.PILOT_MIN_AGE = savedMinAge;
    }

    const [afterUnderAge] = await db
      .select()
      .from(signupInvites)
      .where(eq(signupInvites.id, first.id));
    expect(afterUnderAge?.usedCount).toBe(0);

    // When PILOT_MIN_AGE is unset, a 12-year-old can sign up with parentAck: true.
    delete process.env.PILOT_MIN_AGE;
    const youngOk = await signupLearner(
      {
        displayName: "Pilot Twelve",
        email: `pilot12-${Date.now()}@example.test`,
        password: "TestPassword123!",
        birthYear: 2014,
        birthMonth: 5,
        birthDay: 10,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
        deviceKind: "personal",
      },
      db,
      now,
      "open",
      "open",
    );
    expect(youngOk.user.id).toBeTruthy();

    // 14-year-old redeems first invite (single-use)
    const okEmail = `pilot14-${Date.now()}@example.test`;
    const created = await signupLearner(
      {
        displayName: "Pilot Fourteen",
        email: okEmail,
        password: "TestPassword123!",
        birthYear: 2012,
        birthMonth: 5,
        birthDay: 10,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
        deviceKind: "personal",
        inviteCode: first.code,
      },
      db,
      now,
      "open",
      "invite",
    );
    expect(created.user.role).toBe("student");

    // Second attempt with the same single-use invite is rejected
    await expect(
      signupLearner(
        {
          displayName: "Second User",
          email: `pilot14-dup-${Date.now()}@example.test`,
          password: "TestPassword123!",
          birthYear: 2012,
          birthMonth: 5,
          birthDay: 10,
          agreeToTerms: true,
          privacyVersion: "launch-2026-12",
          termsVersion: "launch-2026-12",
          parentAck: true,
          deviceKind: "personal",
          inviteCode: first.code,
        },
        db,
        now,
        "open",
        "invite",
      ),
    ).rejects.toMatchObject({ code: "INVITE_REQUIRED", statusCode: 403 });

    // Expired check: 31 days later, second invite is rejected
    const afterExpiry = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    await expect(
      signupLearner(
        {
          displayName: "Late User",
          email: `pilot14-late-${Date.now()}@example.test`,
          password: "TestPassword123!",
          birthYear: 2012,
          birthMonth: 5,
          birthDay: 10,
          agreeToTerms: true,
          privacyVersion: "launch-2026-12",
          termsVersion: "launch-2026-12",
          parentAck: true,
          deviceKind: "personal",
          inviteCode: second.code,
        },
        db,
        afterExpiry,
        "open",
        "invite",
      ),
    ).rejects.toMatchObject({ code: "INVITE_REQUIRED", statusCode: 403 });

    // Batch summary shows created=3, redeemed=1, active=2
    const listed = await listInvites(db, now);
    const summary = listed.batches?.find((b) => b.label === label);
    expect(summary).toMatchObject({
      label,
      created: 3,
      redeemed: 1,
      active: 2,
      revoked: 0,
      expired: 0,
    });

    // Revoke whole batch -> remaining 2 active invites are revoked (plus the used one is marked revoked)
    const rev = await revokeInviteBatch(STAFF_PRINCIPAL, label, db, now);
    expect(rev.revokedCount).toBe(3);

    await expect(
      signupLearner(
        {
          displayName: "Revoked User",
          email: `pilot14-rev-${Date.now()}@example.test`,
          password: "TestPassword123!",
          birthYear: 2012,
          birthMonth: 5,
          birthDay: 10,
          agreeToTerms: true,
          privacyVersion: "launch-2026-12",
          termsVersion: "launch-2026-12",
          parentAck: true,
          deviceKind: "personal",
          inviteCode: second.code,
        },
        db,
        now,
        "open",
        "invite",
      ),
    ).rejects.toMatchObject({ code: "INVITE_REQUIRED", statusCode: 403 });

    // Clean up test rows
    await db.delete(users).where(eq(users.id, youngOk.user.id));
    await db.delete(users).where(eq(users.id, created.user.id));
    await db.delete(signupInvites).where(eq(signupInvites.label, label));
  });
});
