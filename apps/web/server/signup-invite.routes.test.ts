import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { todayInKolkata } from "@gaps/contracts";
import {
  auditLog,
  closeSqlClients,
  cohorts,
  eq,
  getDb,
  seedDatabase,
  signupInvites,
  sql,
  syncContent,
  users,
} from "@gaps/db";
import { POST as signupHandler } from "@/app/api/v1/auth/signup/route";
import { GET as signupPolicyHandler } from "@/app/api/v1/auth/signup/policy/route";
import { POST as googleStartHandler } from "@/app/api/v1/auth/google/start/route";
import { GET as invitesGet, POST as invitesPost } from "@/app/api/v1/admin/invites/route";
import { POST as inviteRevoke } from "@/app/api/v1/admin/invites/[id]/revoke/route";
import { createInvite } from "./admin/invites";
import { googleStartLimiter, signupLimiter } from "./auth/rate-limit";
import { createAuthSession, type Principal } from "./auth/session";
import { readSignupMode } from "./auth/signup-pass";

/**
 * Session 10: invite-only sign-up for the pilot. SIGNUP_MODE=invite needs a staff invite code
 * (use limit, expiry, revocable) or an open class's code; open mode is unchanged.
 */

const db = getDb();
const today = todayInKolkata();
const SEED_COHORT_ID = "coh_01J00000000000000000000001";
const SEED_TEACHER_ID = "usr_01J00000000000000000000001";
const SEED_STAFF_ID = "usr_01J00000000000000000000002";
const SEED_STUDENT_ID = "stu_01J00000000000000000000001";
const STAFF = { userId: SEED_STAFF_ID, role: "staff_admin" } as unknown as Principal;

let n = 0;
const email = (label: string) => `inv-${label}-${Date.now()}-${(n += 1)}@learner.test`;

function req(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init.cookie ? { cookie: init.cookie } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

function signup(address: string, inviteCode?: string) {
  return signupHandler(
    req("/api/v1/auth/signup", {
      method: "POST",
      body: {
        displayName: "Pilot Learner",
        email: address,
        password: "learning is fun",
        birthYear: today.year - 25,
        birthMonth: 6,
        birthDay: 15,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        ...(inviteCode !== undefined ? { inviteCode } : {}),
      },
    }),
  );
}

async function accountExists(address: string): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`LOWER(${users.email}) = ${address}`);
  return rows.length > 0;
}

async function usedCount(id: string): Promise<number> {
  const [row] = await db.select().from(signupInvites).where(eq(signupInvites.id, id));
  return row!.usedCount;
}

describe("invite-only sign-up (Session 10)", () => {
  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    signupLimiter.reset();
    googleStartLimiter.reset();
  });
  afterAll(async () => {
    await db
      .update(cohorts)
      .set({ inviteCode: null, selfJoinEnabled: false })
      .where(eq(cohorts.id, SEED_COHORT_ID));
    await closeSqlClients();
  });

  it("the mode defaults to invite in production and open elsewhere; unknown values fail closed", () => {
    expect(readSignupMode({ NODE_ENV: "production" })).toBe("invite");
    expect(readSignupMode({ NODE_ENV: "development" })).toBe("open");
    expect(readSignupMode({ NODE_ENV: "production", SIGNUP_MODE: "open" })).toBe("open");
    expect(readSignupMode({ NODE_ENV: "development", SIGNUP_MODE: "invite" })).toBe("invite");
    expect(readSignupMode({ SIGNUP_MODE: "everyone" })).toBe("invite");
  });

  it("invite mode blocks sign-up without a code, or with a wrong one, and creates nothing", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    expect(await (await signupPolicyHandler()).json()).toMatchObject({ signupMode: "invite" });
    for (const code of [undefined, "", "NOPE-NOPE2"]) {
      const address = email("blocked");
      const res = await signup(address, code);
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string; messageKey?: string } };
      expect(body.error.code).toBe("INVITE_REQUIRED");
      expect(body.error.messageKey).toBe("serverErrors.inviteCodeNeeded");
      expect(res.headers.get("Set-Cookie")).toBeNull();
      expect(await accountExists(address)).toBe(false);
    }
    // No code also means no hint whether an email already has an account.
    const res = await signup("teacher@demo.gaps");
    expect(res.status).toBe(403);
  });

  it("a valid invite lets learners in up to its use limit, typed in any case or spacing", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    const { invite, code } = await createInvite(STAFF, {
      label: "Pilot two",
      maxUses: 2,
      expiresInDays: 7,
    });
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    const first = email("first");
    expect((await signup(first, code)).status).toBe(201);
    const second = email("second");
    expect((await signup(second, ` ${code.toLowerCase().replace("-", " ")} `)).status).toBe(201);
    expect(await usedCount(invite.id)).toBe(2);

    const third = email("third");
    const res = await signup(third, code);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("INVITE_REQUIRED");
    expect(await accountExists(third)).toBe(false);
    expect(await usedCount(invite.id)).toBe(2);

    // Each account is linked to its invite in the audit log (ids only, never the code).
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`LOWER(${users.email}) = ${first}`);
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.actorId, user!.id));
    expect(audit).toMatchObject({
      action: "signup_invite_used",
      targetType: "signup_invite",
      targetId: invite.id,
    });
    expect(JSON.stringify(audit)).not.toContain(code.replace("-", ""));
  });

  it("an invite's last use goes to one of two racing sign-ups, and a failed sign-up gives it back", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    const { invite, code } = await createInvite(STAFF, {
      label: "Race",
      maxUses: 1,
      expiresInDays: 7,
    });
    const statuses = await Promise.all([
      signup(email("race-a"), code),
      signup(email("race-b"), code),
    ]);
    expect(statuses.map((r) => r.status).sort()).toEqual([201, 403]);
    expect(await usedCount(invite.id)).toBe(1);

    const again = await createInvite(STAFF, { label: "Taken email", maxUses: 1, expiresInDays: 7 });
    expect((await signup("teacher@demo.gaps", again.code)).status).toBe(409);
    expect(await usedCount(again.invite.id)).toBe(0);
  });

  it("an expired or revoked invite is refused", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    const expired = await createInvite(
      STAFF,
      { label: "Expired", maxUses: 5, expiresInDays: 1 },
      db,
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    );
    expect((await signup(email("expired"), expired.code)).status).toBe(403);
    expect(await usedCount(expired.invite.id)).toBe(0);

    const revoked = await createInvite(STAFF, { label: "Revoked", maxUses: 5, expiresInDays: 7 });
    const staffCookie = `gaps_session=${(await createAuthSession(SEED_STAFF_ID, "personal", db)).token}`;
    const res = await inviteRevoke(
      req(`/api/v1/admin/invites/${revoked.invite.id}/revoke`, {
        method: "POST",
        cookie: staffCookie,
      }),
      { params: Promise.resolve({ id: revoked.invite.id }) },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("revoked");
    expect((await signup(email("revoked"), revoked.code)).status).toBe(403);
  });

  it("an open class's code works as an invite; a class with joining off does not", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    await db
      .update(cohorts)
      .set({ inviteCode: "PLT7K2", selfJoinEnabled: false })
      .where(eq(cohorts.id, SEED_COHORT_ID));
    expect((await signup(email("class-off"), "PLT7K2")).status).toBe(403);
    await db.update(cohorts).set({ selfJoinEnabled: true }).where(eq(cohorts.id, SEED_COHORT_ID));
    const address = email("class-on");
    expect((await signup(address, "plt7k2")).status).toBe(201);
    expect(await accountExists(address)).toBe(true);
  });

  it("Google sign-up in invite mode is refused before leaving for Google without a code", async () => {
    vi.stubEnv("SIGNUP_MODE", "invite");
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret-value");
    vi.stubEnv("SESSION_SECRET", "a-test-session-secret-of-at-least-32-bytes");
    const start = (inviteCode?: string) =>
      googleStartHandler(
        req("/api/v1/auth/google/start", {
          method: "POST",
          body: {
            intent: "signup",
            birthYear: today.year - 25,
            birthMonth: 6,
            birthDay: 15,
            agreeToTerms: true,
            privacyVersion: "launch-2026-12",
            termsVersion: "launch-2026-12",
            ...(inviteCode ? { inviteCode } : {}),
          },
        }),
      );
    const refused = await start();
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "INVITE_REQUIRED",
    );
    const { code } = await createInvite(STAFF, { label: "Google", maxUses: 1, expiresInDays: 7 });
    expect((await start(code)).status).toBe(200);
    // Signing in with Google needs no code.
    const signin = await googleStartHandler(
      req("/api/v1/auth/google/start", { method: "POST", body: { intent: "signin" } }),
    );
    expect(signin.status).toBe(200);
  });

  it("open mode is unchanged: no code needed", async () => {
    vi.stubEnv("SIGNUP_MODE", "open");
    expect(await (await signupPolicyHandler()).json()).toMatchObject({ signupMode: "open" });
    const address = email("open");
    expect((await signup(address)).status).toBe(201);
    expect(await accountExists(address)).toBe(true);
  });

  it("invite admin APIs are staff-only: 401 anonymous, 403 learner and teacher, staff_admin allowed", async () => {
    const studentCookie = `gaps_session=${(await createAuthSession(SEED_STUDENT_ID, "personal", db)).token}`;
    const teacherCookie = `gaps_session=${(await createAuthSession(SEED_TEACHER_ID, "personal", db)).token}`;
    const staffCookie = `gaps_session=${(await createAuthSession(SEED_STAFF_ID, "personal", db)).token}`;
    const target = await createInvite(STAFF, { label: "Authz", maxUses: 1, expiresInDays: 7 });
    const calls: Array<[string, (cookie?: string) => Promise<Response>, number]> = [
      ["GET /admin/invites", (c) => invitesGet(req("/api/v1/admin/invites", { cookie: c })), 200],
      [
        "POST /admin/invites",
        (c) =>
          invitesPost(
            req("/api/v1/admin/invites", {
              method: "POST",
              cookie: c,
              body: { label: "Made in test", maxUses: 3, expiresInDays: 5 },
            }),
          ),
        201,
      ],
      [
        "POST /admin/invites/:id/revoke",
        (c) =>
          inviteRevoke(
            req(`/api/v1/admin/invites/${target.invite.id}/revoke`, { method: "POST", cookie: c }),
            { params: Promise.resolve({ id: target.invite.id }) },
          ),
        200,
      ],
    ];
    for (const [label, call, ok] of calls) {
      expect((await call()).status, `${label} anonymous`).toBe(401);
      expect((await call(studentCookie)).status, `${label} learner`).toBe(403);
      expect((await call(teacherCookie)).status, `${label} teacher`).toBe(403);
      expect((await call(staffCookie)).status, `${label} staff_admin`).toBe(ok);
    }

    const list = (await (
      await invitesGet(req("/api/v1/admin/invites", { cookie: staffCookie }))
    ).json()) as { invites: Array<Record<string, unknown>> };
    expect(list.invites.length).toBeGreaterThan(0);
    // The list never carries a code or its hash.
    for (const inv of list.invites) {
      expect(Object.keys(inv)).not.toContain("code");
      expect(Object.keys(inv)).not.toContain("codeHash");
    }
    // A missing invite is a 404 for staff.
    const missing = await inviteRevoke(
      req("/api/v1/admin/invites/inv_missing/revoke", { method: "POST", cookie: staffCookie }),
      { params: Promise.resolve({ id: "inv_missing" }) },
    );
    expect(missing.status).toBe(404);
  });
});
