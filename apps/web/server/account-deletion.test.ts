import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayInKolkata } from "@gaps/contracts";
import {
  auditLog,
  authSessions,
  classMemberships,
  closeSqlClients,
  consentRecords,
  deletionRequests,
  eq,
  getActiveMembership,
  getDb,
  inArray,
  seedDatabase,
  startMembership,
  studentState,
  userIdentities,
  users,
  worlds,
} from "@gaps/db";
import { POST as deleteHandler } from "@/app/api/v1/account/delete/route";
import { POST as restoreHandler } from "@/app/api/v1/account/restore/route";
import { GET as homeHandler } from "@/app/api/v1/home/route";
import { GET as meHandler } from "@/app/api/v1/me/route";
import {
  ACCOUNT_DELETION_COOL_DOWN_HOURS,
  eraseDueAccounts,
  getSelfDeletionEligibility,
  requestSelfDeletion,
  restoreAccount,
} from "./account/deletion";
import { completeGoogleAuth } from "./auth/google/service";
import { sealOAuthState } from "./auth/google/oauth-state";
import { createAuthSession } from "./auth/session";

/**
 * G3 (E4.3): self-serve deletion with a 72-hour cool-down. Restore within the window; the erasure
 * sweep hard-deletes after it (fake clock); school-provisioned accounts are staff-only; a Google
 * confirmation from another Google account deletes nothing.
 */

const db = getDb();
const COHORT_ID = "coh_01J00000000000000000000001";
const PROVISIONED_ID = "stu_01J00000000000000000000001"; // seeded class learner
const HOUR = 60 * 60 * 1000;
const stamp = `${Date.now()}`;
let seq = 0;
const created: string[] = [];

function birthFor(age: number) {
  const today = todayInKolkata();
  const month = today.month > 2 ? today.month - 2 : today.month + 10;
  return {
    birthYear: today.month > 2 ? today.year - age : today.year - age - 1,
    birthMonth: month,
  };
}

async function selfLearner(opts: { google?: boolean } = {}): Promise<string> {
  seq += 1;
  const id = `stu_del_${stamp}_${seq}`;
  created.push(id);
  await db.insert(users).values({
    id,
    role: "student",
    displayName: "Deleting Learner",
    email: `del-${stamp}-${seq}@example.test`,
    passwordHash: opts.google ? null : "scrypt$test",
    status: "active",
    ...birthFor(20),
  });
  await db.insert(studentState).values({ studentId: id, stateVersion: 0, sparksTotal: 0 });
  await db.insert(consentRecords).values({
    id: `con_del_${stamp}_${seq}`,
    studentId: id,
    scope: "core_learning",
    method: "self_online",
    evidenceRef: "signup-notice-v1+policy:open",
    recordedBy: id,
    grantedAt: new Date(),
  });
  if (opts.google) {
    await db.insert(userIdentities).values({
      id: `uid_del_${stamp}_${seq}`,
      userId: id,
      provider: "google",
      providerSubject: `sub-del-${stamp}-${seq}`,
    });
  }
  return id;
}

async function cookieFor(userId: string): Promise<string> {
  return `gaps_session=${(await createAuthSession(userId, "personal", db)).token}`;
}

function post(path: string, cookie: string, body?: unknown): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function get(path: string, cookie: string): Request {
  return new Request(`http://localhost:3000${path}`, { headers: { cookie } });
}

async function userRow(id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row;
}

describe("self-serve account deletion with a 72-hour cool-down (G3, E4.3)", () => {
  beforeAll(async () => {
    await seedDatabase(db);
  });

  afterAll(async () => {
    if (created.length > 0) {
      await db.delete(users).where(inArray(users.id, created));
      await db.delete(deletionRequests).where(inArray(deletionRequests.studentId, created));
      await db.delete(auditLog).where(inArray(auditLog.targetId, created));
    }
    await closeSqlClients();
  });

  it("school-provisioned accounts can't delete themselves; a wrong word deletes nothing", async () => {
    expect(await getSelfDeletionEligibility(PROVISIONED_ID, db)).toEqual({
      allowed: false,
      method: null,
    });
    const provisionedRes = await deleteHandler(
      post("/api/v1/account/delete", await cookieFor(PROVISIONED_ID), { confirmText: "DELETE" }),
    );
    expect(provisionedRes.status).toBe(403);
    expect((await userRow(PROVISIONED_ID))?.status).toBe("active");

    const learner = await selfLearner();
    const wrong = await deleteHandler(
      post("/api/v1/account/delete", await cookieFor(learner), { confirmText: "delete me" }),
    );
    expect(wrong.status).toBe(400);
    expect((await userRow(learner))?.status).toBe("active");
  });

  it("typing DELETE: pending at once, sessions revoked, class left; restore within 72 hours returns it to active without the class", async () => {
    const learner = await selfLearner();
    await startMembership(db, {
      id: `cmb_del_${stamp}_${seq}`,
      studentId: learner,
      cohortId: COHORT_ID,
      source: "self_join",
      joinedAt: new Date(),
    });
    await db.update(users).set({ cohortId: COHORT_ID }).where(eq(users.id, learner));
    const cookie = await cookieFor(learner);

    const res = await deleteHandler(
      post("/api/v1/account/delete", cookie, { confirmText: "DELETE" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("gaps_session=;");
    const row = await userRow(learner);
    expect(row?.status).toBe("deletion_pending");
    const scheduledMs = row!.deletionScheduledFor!.getTime() - Date.now();
    expect(scheduledMs).toBeGreaterThan((ACCOUNT_DELETION_COOL_DOWN_HOURS - 1) * HOUR);
    expect(scheduledMs).toBeLessThanOrEqual(ACCOUNT_DELETION_COOL_DOWN_HOURS * HOUR);
    const openSessions = await db
      .select({ revokedAt: authSessions.revokedAt })
      .from(authSessions)
      .where(eq(authSessions.userId, learner));
    expect(openSessions.every((s) => s.revokedAt !== null)).toBe(true);
    expect(await getActiveMembership(db, learner)).toBeNull();
    expect(row?.cohortId).toBeNull();
    // The old cookie no longer works.
    expect((await meHandler(get("/api/v1/me", cookie))).status).toBe(401);

    // Signing in again during the window: /me shows the date; everything else is closed.
    const again = await cookieFor(learner);
    const me = (await (await meHandler(get("/api/v1/me", again))).json()) as {
      user: { status: string; deletion?: { scheduledFor: string | null } };
    };
    expect(me.user.status).toBe("deletion_pending");
    expect(me.user.deletion?.scheduledFor).toBe(row!.deletionScheduledFor!.toISOString());
    const home = await homeHandler(get("/api/v1/home", again));
    expect(home.status).toBe(403);
    expect(((await home.json()) as { error: { code: string } }).error.code).toBe(
      "ACCOUNT_DELETION_PENDING",
    );

    // Restore: active again, class membership not restored, request cancelled.
    expect((await restoreHandler(post("/api/v1/account/restore", again))).status).toBe(204);
    const restored = await userRow(learner);
    expect(restored?.status).toBe("active");
    expect(restored?.deletionScheduledFor).toBeNull();
    expect(await getActiveMembership(db, learner)).toBeNull();
    const requests = await db
      .select({ status: deletionRequests.status })
      .from(deletionRequests)
      .where(eq(deletionRequests.studentId, learner));
    expect(requests.map((r) => r.status)).toEqual(["cancelled"]);
    expect((await homeHandler(get("/api/v1/home", again))).status).toBe(200);

    // The sweep after the original 72 hours finds nothing to erase for this learner.
    await eraseDueAccounts(db, new Date(Date.now() + 73 * HOUR));
    expect(await userRow(learner)).toBeDefined();
  });

  it("after 72 hours the erasure sweep hard-deletes everything, with an audit entry and no content (fake clock)", async () => {
    const learner = await selfLearner();
    await db.insert(worlds).values({
      id: `wld_del_${stamp}`,
      studentId: learner,
      courseId: (await db.select({ id: worlds.courseId }).from(worlds).limit(1))[0]!.id,
      origin: "chosen",
    });
    const now = new Date();
    const { deletionScheduledFor } = await requestSelfDeletion(
      learner,
      { kind: "typed", text: "DELETE" },
      db,
      now,
    );

    // 71 hours later: still there, still restorable in principle.
    expect(await eraseDueAccounts(db, new Date(now.getTime() + 71 * HOUR))).toBe(0);
    expect((await userRow(learner))?.status).toBe("deletion_pending");

    // 72 hours later: gone, cascade included.
    const later = new Date(deletionScheduledFor.getTime() + 1);
    await expect(restoreAccount(learner, db, later)).rejects.toMatchObject({
      code: "DELETION_DUE",
    });
    expect(await eraseDueAccounts(db, later)).toBeGreaterThanOrEqual(1);
    expect(await userRow(learner)).toBeUndefined();
    expect(await db.select().from(worlds).where(eq(worlds.studentId, learner))).toEqual([]);
    expect(
      await db.select().from(classMemberships).where(eq(classMemberships.studentId, learner)),
    ).toEqual([]);
    const audits = await db.select().from(auditLog).where(eq(auditLog.targetId, learner));
    const erased = audits.find((a) => a.action === "student_deleted");
    expect(erased?.actorId).toBe("system:account_erasure");
    expect(JSON.stringify(erased?.metadata)).not.toMatch(/@|Deleting Learner/);
    const [request] = await db
      .select({ status: deletionRequests.status })
      .from(deletionRequests)
      .where(eq(deletionRequests.studentId, learner));
    expect(request?.status).toBe("completed");

    // Running the sweep again is safe.
    expect(await eraseDueAccounts(db, later)).toBe(0);
  });

  it("a Google confirmation from a different Google account deletes nothing; the learner's own deletes", async () => {
    const learner = await selfLearner({ google: true });
    const other = await selfLearner({ google: true });
    expect(await getSelfDeletionEligibility(learner, db)).toEqual({
      allowed: true,
      method: "google_reauth",
    });
    // Typing DELETE is not how a Google-only account confirms.
    await expect(
      requestSelfDeletion(learner, { kind: "typed", text: "DELETE" }, db),
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });

    const config = {
      clientId: "client",
      clientSecret: "secret",
      sessionSecret: "a-session-secret-that-is-long-enough-for-tests-0123456789",
      redirectUri: "http://localhost:3000/api/v1/auth/google/callback",
    };
    async function confirmAs(signedInAs: string, googleSubOf: string) {
      const [identity] = await db
        .select({ sub: userIdentities.providerSubject })
        .from(userIdentities)
        .where(eq(userIdentities.userId, googleSubOf));
      const sealed = sealOAuthState(
        {
          v: 1,
          state: "st",
          codeVerifier: "cv",
          nonce: "nn",
          intent: "confirm_delete",
          userId: signedInAs,
          deviceKind: "personal",
          issuedAt: Date.now(),
        },
        config.sessionSecret,
      );
      return completeGoogleAuth(new URLSearchParams({ code: "c", state: "st" }), sealed, {
        db,
        config,
        oidcClient: {
          exchangeCode: async () => ({ idToken: "t" }),
          verifyIdToken: async () => ({
            sub: identity!.sub,
            email: "x@example.test",
            displayName: "X",
          }),
        },
      });
    }

    const mismatch = await confirmAs(learner, other);
    expect(mismatch?.redirectTo).toBe("/profile?delete=mismatch");
    expect((await userRow(learner))?.status).toBe("active");
    expect((await userRow(other))?.status).toBe("active");

    const own = await confirmAs(learner, learner);
    expect(own?.redirectTo).toBe("/login?account=deletion_scheduled");
    expect((await userRow(learner))?.status).toBe("deletion_pending");
  });
});
