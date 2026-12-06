import { afterAll, describe, expect, it } from "vitest";
import {
  and,
  auditLog,
  authSessions,
  encryptTotpSecret,
  eq,
  generateTotpSecret,
  getDb,
  hashPasswordSalted,
  inArray,
  OPS_SCRIPT_ACTOR,
  resetStaffTotp,
  resolveTotpKey,
  staffAdminsWithTotp,
  totpCodeForStep,
  totpStepAt,
  users,
} from "@gaps/db";
import type { StaffListResponse } from "@gaps/contracts/staff-admin";
import { GET as staffGet } from "@/app/api/v1/admin/staff/route";
import { POST as resetPost } from "@/app/api/v1/admin/staff/[id]/reset-totp/route";
import { loginStaff, StaffTotpEnrolmentRequired } from "./auth/service";
import { createAuthSession } from "./auth/session";

/**
 * Session 12: staff authenticator recovery. A staff admin resets another staff admin's
 * authenticator (never their own) from /console/staff; pnpm ops:staff-reset-totp does the same
 * from the Mac (shared @gaps/db resetStaffTotp). The next sign-in re-enrols.
 */

const db = getDb();
const ORG_ID = "org_01J00000000000000000000001";
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const PASSWORD = "Reset-Test-Password-2026";
const created: string[] = [];
let seq = 0;

async function makeStaffAdmin(orgId: string | null = ORG_ID) {
  seq += 1;
  const id = `usr_0RSTT${String(Date.now()).slice(-8)}${String(seq).padStart(13, "0")}`.slice(
    0,
    30,
  );
  const email = `reset.${Date.now()}.${seq}@example.test`;
  const secret = generateTotpSecret();
  const key = resolveTotpKey({}, true);
  if (!key.ok) throw new Error("no dev TOTP key");
  await db.insert(users).values({
    id,
    role: "staff_admin",
    orgId,
    displayName: `Reset ${seq}`,
    email,
    passwordHash: await hashPasswordSalted(PASSWORD),
    totpSecretEnc: encryptTotpSecret(secret, key.key),
    totpEnrolledAt: new Date(),
    status: "active",
  });
  created.push(id);
  return { id, email, secret };
}

const cookieFor = async (userId: string) =>
  `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;

function call(id: string, cookie?: string) {
  return resetPost(
    new Request(`http://localhost/api/v1/admin/staff/${id}/reset-totp`, {
      method: "POST",
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

afterAll(async () => {
  if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
});

describe("Staff authenticator reset (Session 12)", () => {
  it("a reset forces re-enrolment: secret cleared, signed out, next sign-in shows a new key", async () => {
    const target = await makeStaffAdmin();
    const targetSession = await createAuthSession(target.id, "personal", db);
    // Enrolled before: the code from their authenticator signs in.
    const now = Date.now();
    await expect(
      loginStaff(
        {
          email: target.email,
          password: PASSWORD,
          totp: totpCodeForStep(target.secret, totpStepAt(now)),
        },
        db,
        process.env,
        now,
      ),
    ).resolves.toBeDefined();

    const res = await call(target.id, await cookieFor(SEED_STAFF_ID));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      member: { authenticator: string };
      sessionsRevoked: number;
    };
    expect(body.member.authenticator).toBe("pending");
    expect(body.sessionsRevoked).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(body)).not.toContain(target.secret);

    const [row] = await db.select().from(users).where(eq(users.id, target.id));
    expect(row).toMatchObject({ totpSecretEnc: null, totpEnrolledAt: null, totpLastStep: null });
    const [session] = await db
      .select({ revokedAt: authSessions.revokedAt })
      .from(authSessions)
      .where(eq(authSessions.userId, target.id))
      .limit(1);
    expect(session?.revokedAt).toBeInstanceOf(Date);
    void targetSession;

    // The old authenticator no longer works; the password alone gets a new key to add.
    const later = Date.now() + 60_000;
    let enrolment: unknown = null;
    try {
      await loginStaff({ email: target.email, password: PASSWORD }, db, process.env, later);
    } catch (err) {
      enrolment = err;
    }
    expect(enrolment).toBeInstanceOf(StaffTotpEnrolmentRequired);
    expect(JSON.stringify(enrolment)).not.toContain(target.secret);

    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "staff.totp_reset"), eq(auditLog.targetId, target.id)));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: SEED_STAFF_ID, metadata: { via: "console" } });
  });

  it("a staff admin cannot reset their own authenticator", async () => {
    const self = await makeStaffAdmin();
    const res = await call(self.id, await cookieFor(self.id));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "CANNOT_RESET_SELF",
    );
    const [row] = await db.select().from(users).where(eq(users.id, self.id));
    expect(row?.totpEnrolledAt).toBeInstanceOf(Date);
    expect(row?.totpSecretEnc).not.toBeNull();
  });

  it("non-admins get 403 (anonymous 401); teachers and other organisations' staff are not targets", async () => {
    const target = await makeStaffAdmin();
    expect((await call(target.id)).status).toBe(401);
    expect((await call(target.id, await cookieFor(SEED_STUDENT_ID))).status).toBe(403);
    expect((await call(target.id, await cookieFor(SEED_TEACHER_ID))).status).toBe(403);
    for (const c of [
      undefined,
      await cookieFor(SEED_STUDENT_ID),
      await cookieFor(SEED_TEACHER_ID),
    ]) {
      const list = await staffGet(
        new Request("http://localhost/api/v1/admin/staff", { headers: c ? { cookie: c } : {} }),
      );
      expect(list.status).toBe(c ? 403 : 401);
    }
    const [row] = await db.select().from(users).where(eq(users.id, target.id));
    expect(row?.totpEnrolledAt).toBeInstanceOf(Date);

    const staff = await cookieFor(SEED_STAFF_ID);
    expect((await call(SEED_TEACHER_ID, staff)).status).toBe(409);
    const elsewhere = await makeStaffAdmin(null);
    expect((await call(elsewhere.id, staff)).status).toBe(404);

    const list = (await (
      await staffGet(
        new Request("http://localhost/api/v1/admin/staff", { headers: { cookie: staff } }),
      )
    ).json()) as StaffListResponse;
    expect(list.staff.find((m) => m.id === SEED_STAFF_ID)?.isSelf).toBe(true);
    expect(list.staff.some((m) => m.id === elsewhere.id)).toBe(false);
  });

  it("the ops script's reset (--email / --all) clears staff admins only and is audited", async () => {
    const a = await makeStaffAdmin();
    const b = await makeStaffAdmin();
    const withTotp = (await staffAdminsWithTotp(db)).map((u) => u.id);
    expect(withTotp).toEqual(expect.arrayContaining([a.id, b.id]));
    const reset = await resetStaffTotp(db, {
      userIds: [a.id, b.id, SEED_TEACHER_ID],
      actorId: OPS_SCRIPT_ACTOR,
      via: "ops_script",
    });
    expect(reset.map((r) => r.userId).sort()).toEqual([a.id, b.id].sort());
    expect(JSON.stringify(reset)).not.toContain(a.secret);
    const rows = await db
      .select()
      .from(users)
      .where(inArray(users.id, [a.id, b.id]));
    expect(rows.every((r) => r.totpSecretEnc === null && r.totpEnrolledAt === null)).toBe(true);
    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "staff.totp_reset"), eq(auditLog.actorId, OPS_SCRIPT_ACTOR)));
    expect(audits.filter((x) => x.targetId === a.id || x.targetId === b.id)).toHaveLength(2);
  });
});
