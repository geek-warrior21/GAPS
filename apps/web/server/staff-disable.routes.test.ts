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
  organizations,
  resolveTotpKey,
  totpCodeForStep,
  totpStepAt,
  users,
} from "@gaps/db";
import { POST as statusPost } from "@/app/api/v1/admin/staff/[id]/status/route";
import { setStaffMemberStatus, STAFF_STATUS_ACTION } from "./admin/staff";
import { AuthError, loginStaff } from "./auth/service";
import { createAuthSession, verifySessionToken, type Principal } from "./auth/session";

/**
 * Session 13: a staff admin disables and re-enables another staff account from /console/staff,
 * never their own and never the last active staff admin. Disabling ends sessions at once and
 * blocks sign-in; the account and its history stay.
 */

const db = getDb();
const ORG_ID = "org_01J00000000000000000000001";
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const PASSWORD = "Disable-Test-Password-2026";
const created: string[] = [];
let seq = 0;

async function makeStaffAdmin(orgId: string | null = ORG_ID) {
  seq += 1;
  const id = `usr_0DSBL${String(Date.now()).slice(-8)}${String(seq).padStart(13, "0")}`.slice(
    0,
    30,
  );
  const email = `disable.${Date.now()}.${seq}@example.test`;
  const secret = generateTotpSecret();
  const key = resolveTotpKey({}, true);
  if (!key.ok) throw new Error("no dev TOTP key");
  await db.insert(users).values({
    id,
    role: "staff_admin",
    orgId,
    displayName: `Disable ${seq}`,
    email,
    passwordHash: await hashPasswordSalted(PASSWORD),
    totpSecretEnc: encryptTotpSecret(secret, key.key),
    totpEnrolledAt: new Date(),
    status: "active",
  });
  created.push(id);
  return { id, email, secret, orgId };
}

const cookieFor = async (userId: string) =>
  `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;

function call(id: string, status: "active" | "disabled", cookie?: string) {
  return statusPost(
    new Request(`http://localhost/api/v1/admin/staff/${id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ status }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

const signIn = (who: { email: string; secret: string }, nowMs: number) =>
  loginStaff(
    { email: who.email, password: PASSWORD, totp: totpCodeForStep(who.secret, totpStepAt(nowMs)) },
    db,
    process.env,
    nowMs,
  );

afterAll(async () => {
  if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
});

describe("Disable staff accounts (Session 13)", () => {
  it("a disabled staff member loses open sessions at once and cannot sign in; re-enabling restores sign-in", async () => {
    const target = await makeStaffAdmin();
    const open = await createAuthSession(target.id, "personal", db);
    expect(await verifySessionToken(open.token, db)).not.toBeNull();

    const res = await call(target.id, "disabled", await cookieFor(SEED_STAFF_ID));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { member: { active: boolean }; sessionsRevoked: number };
    expect(body.member.active).toBe(false);
    expect(body.sessionsRevoked).toBeGreaterThanOrEqual(1);
    expect(await verifySessionToken(open.token, db)).toBeNull();

    // The right password and code still do not sign in, and do not re-activate the account.
    await expect(signIn(target, Date.now())).rejects.toBeInstanceOf(AuthError);
    const [row] = await db.select().from(users).where(eq(users.id, target.id));
    expect(row?.status).toBe("disabled");
    expect(row?.deletedAt).toBeNull(); // the account and its history stay

    // Even a session created after the disable (no revocation for it) is refused.
    const late = await createAuthSession(target.id, "personal", db);
    expect(await verifySessionToken(late.token, db)).toBeNull();

    const audits = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, STAFF_STATUS_ACTION), eq(auditLog.targetId, target.id)));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: SEED_STAFF_ID, metadata: { status: "disabled" } });

    const again = await call(target.id, "active", await cookieFor(SEED_STAFF_ID));
    expect(again.status).toBe(200);
    await expect(signIn(target, Date.now() + 60_000)).resolves.toBeDefined();
    await db.delete(authSessions).where(eq(authSessions.userId, target.id));
  });

  it("disabling yourself is refused", async () => {
    const self = await makeStaffAdmin();
    const res = await call(self.id, "disabled", await cookieFor(self.id));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "CANNOT_CHANGE_SELF",
    );
    const [row] = await db.select().from(users).where(eq(users.id, self.id));
    expect(row?.status).toBe("active");
  });

  it("disabling the last active staff admin is refused", async () => {
    // An organisation with two staff admins, A and B. A disables B while B's request to disable A
    // was already authorised: the second must not leave the organisation without an admin.
    const org = `org_0DSBL${String(Date.now()).slice(-8)}0000000000000`.slice(0, 30);
    await db.insert(organizations).values({ id: org, name: "Disable test", region: "IN" });
    try {
      const a = await makeStaffAdmin(org);
      const b = await makeStaffAdmin(org);
      const principal = (id: string): Principal => ({
        userId: id,
        role: "staff_admin",
        displayName: id,
        username: null,
        email: null,
        orgId: org,
        cohortId: null,
        cohortName: null,
        status: "active",
        consents: [],
      });
      await setStaffMemberStatus(principal(a.id), b.id, { status: "disabled" }, db);
      await expect(
        setStaffMemberStatus(principal(b.id), a.id, { status: "disabled" }, db),
      ).rejects.toMatchObject({ statusCode: 409, code: "LAST_ACTIVE_ADMIN" });
      const rows = await db
        .select()
        .from(users)
        .where(inArray(users.id, [a.id, b.id]));
      expect(rows.find((r) => r.id === a.id)?.status).toBe("active");
    } finally {
      await db.delete(users).where(eq(users.orgId, org));
      await db.delete(organizations).where(eq(organizations.id, org));
    }
  });

  it("non-admins get 403 (anonymous 401); other organisations' staff are not found", async () => {
    const target = await makeStaffAdmin();
    expect((await call(target.id, "disabled")).status).toBe(401);
    expect((await call(target.id, "disabled", await cookieFor(SEED_STUDENT_ID))).status).toBe(403);
    expect((await call(target.id, "disabled", await cookieFor(SEED_TEACHER_ID))).status).toBe(403);
    const [row] = await db.select().from(users).where(eq(users.id, target.id));
    expect(row?.status).toBe("active");
    const elsewhere = await makeStaffAdmin(null);
    expect((await call(elsewhere.id, "disabled", await cookieFor(SEED_STAFF_ID))).status).toBe(404);
  });
});
