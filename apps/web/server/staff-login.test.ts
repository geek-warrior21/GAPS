import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  closeSqlClients,
  DEMO_ADMIN_TOTP_SECRET,
  encryptTotpSecret,
  eq,
  generateTotpSecret,
  getDb,
  hashPasswordSalted,
  inArray,
  resolveTotpKey,
  seedDatabase,
  totpCodeForStep,
  totpStepAt,
  users,
} from "@gaps/db";
import { POST as staffLoginHandler } from "@/app/api/v1/auth/staff-login/route";
import { loginStaff, STAFF_SIGN_IN_FAILED } from "./auth/service";
import { staffLoginLimiter } from "./auth/rate-limit";
import { resetStaffTotpKeyLogForTests, staffTotpHealth } from "./auth/totp-key";

/**
 * I7 follow-up A4: teacher and staff sign-in (SPEC §11). Teachers use email + password; staff
 * admins also give a TOTP code. Every failure gives the same answer, so accounts cannot be probed.
 */
const db = getDb();
const ADMIN_ID = "usr_01J00000000000000000000002";
const PASSWORD = "Correct-Horse-2026";
const created: string[] = [];
let seq = 0;

function post(body: unknown, ip = "203.0.113.7"): Request {
  return new Request("http://localhost/api/v1/auth/staff-login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify(body),
  });
}

async function makeUser(role: "teacher" | "staff_admin" | "student", secret?: string) {
  seq += 1;
  const id = `usr_0STAFFT${String(Date.now()).slice(-8)}${String(seq).padStart(10, "0")}`.slice(
    0,
    30,
  );
  const email = `a4.${role}.${Date.now()}.${seq}@example.test`;
  const key = resolveTotpKey({}, true);
  await db.insert(users).values({
    id,
    role,
    displayName: `A4 ${role}`,
    email,
    passwordHash: await hashPasswordSalted(PASSWORD),
    totpSecretEnc: secret && key.ok ? encryptTotpSecret(secret, key.key) : null,
    // An account given a secret is an enrolled one (migration 0028 marks existing secrets so).
    totpEnrolledAt: secret ? new Date() : null,
    status: "active",
  });
  created.push(id);
  return { id, email };
}

async function failure(res: Response) {
  return {
    status: res.status,
    body: (await res.json()) as { error: { code: string; message: string } },
  };
}

describe("A4: teacher and staff sign-in", () => {
  beforeAll(async () => {
    await seedDatabase(db);
  });

  afterEach(() => {
    staffLoginLimiter.reset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    if (created.length) await db.delete(users).where(inArray(users.id, created));
    await seedDatabase(db);
    await closeSqlClients();
  });

  it("signs a teacher in with email and password and sends them to their class overview", async () => {
    const res = await staffLoginHandler(
      post({ email: "teacher@demo.gaps", password: "TeacherDemo2026!" }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { role: string }; redirectTo: string };
    expect(body.user.role).toBe("teacher");
    expect(body.redirectTo).toMatch(/^\/teacher\/cohorts\/coh_/);
    expect(res.headers.get("Set-Cookie")).toContain("gaps_session=");
  });

  it("requires a valid TOTP code from a staff admin, sends them to /console, and refuses a reused code", async () => {
    await db.update(users).set({ totpLastStep: null }).where(eq(users.id, ADMIN_ID));
    const creds = { email: "admin@demo.gaps", password: "AdminDemo2026!" };
    const now = Date.now();
    const code = totpCodeForStep(DEMO_ADMIN_TOTP_SECRET, totpStepAt(now));
    const wrong = code === "000000" ? "111111" : "000000";

    const missing = await failure(await staffLoginHandler(post(creds)));
    const bad = await failure(await staffLoginHandler(post({ ...creds, totp: wrong })));
    for (const f of [missing, bad]) {
      expect(f.status).toBe(401);
      expect(f.body.error).toEqual({ code: "INVALID_CREDENTIALS", message: STAFF_SIGN_IN_FAILED });
    }

    const ok = await loginStaff({ ...creds, totp: code }, db, process.env, now);
    expect(ok.user.role).toBe("staff_admin");
    expect(ok.redirectTo).toBe("/console");

    // The same code again, even inside its 30-second window, is refused.
    await expect(
      loginStaff({ ...creds, totp: code }, db, process.env, now + 5_000),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
      message: STAFF_SIGN_IN_FAILED,
    });
    await db
      .update(users)
      .set({ totpLastStep: null, failedLogins: 0 })
      .where(eq(users.id, ADMIN_ID));
  });

  it("fails closed in production without TOTP_SECRET_KEY: refused, reported by health, logged once", async () => {
    const secret = generateTotpSecret();
    const admin = await makeUser("staff_admin", secret);
    const production = { NODE_ENV: "production", APP_BASE_URL: "https://gaps.example" };
    const errors: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      errors.push(String(chunk));
      return true;
    });
    resetStaffTotpKeyLogForTests();
    const now = Date.now();
    for (let i = 0; i < 2; i++) {
      await expect(
        loginStaff(
          {
            email: admin.email,
            password: PASSWORD,
            totp: totpCodeForStep(secret, totpStepAt(now)),
          },
          db,
          production,
          now,
        ),
      ).rejects.toMatchObject({ statusCode: 401, message: STAFF_SIGN_IN_FAILED });
    }
    expect(staffTotpHealth(production)).toBe("unavailable");
    expect(errors.filter((line) => line.includes("auth.staff_totp_key_unavailable"))).toHaveLength(
      1,
    );
    expect(errors.join("")).not.toContain(secret);
    // With the key available (development), the same account and code would work.
    expect(staffTotpHealth({ NODE_ENV: "development" })).toBe("dev_key");
  });

  it("locks an account after 5 failures in a row, without saying so", async () => {
    const teacher = await makeUser("teacher");
    for (let i = 0; i < 5; i++) {
      const f = await failure(
        await staffLoginHandler(post({ email: teacher.email, password: "Wrong-password-1" })),
      );
      expect(f.body.error.message).toBe(STAFF_SIGN_IN_FAILED);
    }
    // The right password now fails the same way while the lock lasts.
    const locked = await failure(
      await staffLoginHandler(post({ email: teacher.email, password: PASSWORD })),
    );
    expect(locked).toEqual({
      status: 401,
      body: { error: { code: "INVALID_CREDENTIALS", message: STAFF_SIGN_IN_FAILED } },
    });
    const [row] = await db.select().from(users).where(eq(users.id, teacher.id));
    expect(row?.status).toBe("locked");
    expect(row?.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
  });

  it("gives one identical answer for every failure, including a student account trying staff sign-in", async () => {
    const teacher = await makeUser("teacher");
    const student = await makeUser("student");
    const secret = generateTotpSecret();
    const admin = await makeUser("staff_admin", secret);
    const attempts = [
      { email: "nobody-here@example.test", password: PASSWORD },
      { email: teacher.email, password: "Wrong-password-1" },
      { email: student.email, password: PASSWORD },
      { email: admin.email, password: PASSWORD },
      { email: admin.email, password: PASSWORD, totp: "123456" },
      { email: admin.email, password: "Wrong-password-1", totp: "123456" },
    ];
    const answers = [];
    for (const body of attempts) answers.push(await failure(await staffLoginHandler(post(body))));
    for (const a of answers) {
      expect(a).toEqual({
        status: 401,
        body: { error: { code: "INVALID_CREDENTIALS", message: STAFF_SIGN_IN_FAILED } },
      });
    }
  });

  it("keeps the SPEC limits in production: 5 failures lock for 15 minutes, 20 tries per address per 15 minutes", async () => {
    // F5: E2E tests give each browser context its own address; production limits are unchanged.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PLAYWRIGHT_TEST", "");
    vi.stubEnv("SCHOOL_FEATURES_ENABLED", "true");
    const teacher = await makeUser("teacher");
    const address = "198.51.100.77";
    for (let i = 1; i <= 4; i++) {
      await staffLoginHandler(
        post({ email: teacher.email, password: "Wrong-password-1" }, address),
      );
    }
    const [afterFour] = await db.select().from(users).where(eq(users.id, teacher.id));
    expect(afterFour?.status).toBe("active");
    const before = Date.now();
    await staffLoginHandler(post({ email: teacher.email, password: "Wrong-password-1" }, address));
    const [afterFive] = await db.select().from(users).where(eq(users.id, teacher.id));
    expect(afterFive?.status).toBe("locked");
    const lockMs = afterFive!.lockedUntil!.getTime() - before;
    expect(lockMs).toBeGreaterThanOrEqual(15 * 60 * 1000 - 1000);
    expect(lockMs).toBeLessThanOrEqual(15 * 60 * 1000 + 5000);

    // 5 tries used from this address; 15 more across distinct accounts are allowed, the 21st is refused.
    const statuses: number[] = [];
    for (let i = 6; i <= 21; i++) {
      statuses.push(
        (
          await staffLoginHandler(
            post({ email: `nobody-here-${i}@example.test`, password: PASSWORD }, address),
          )
        ).status,
      );
    }
    expect(statuses.slice(0, 15).every((s) => s === 401)).toBe(true);
    expect(statuses[15]).toBe(429);
    const retry = staffLoginLimiter.hit(address);
    expect(retry.allowed).toBe(false);
    expect(retry.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(retry.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
    // Another address and distinct account is counted on its own.
    expect(
      (
        await staffLoginHandler(
          post({ email: "nobody-other@example.test", password: PASSWORD }, "198.51.100.78"),
        )
      ).status,
    ).toBe(401);
  });

  it("rate-limits sign-in attempts per address", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) {
      last = (
        await staffLoginHandler(
          post({ email: "nobody-here@example.test", password: PASSWORD }, "198.51.100.9"),
        )
      ).status;
    }
    expect(last).toBe(429);
  });

  it("Session 10: a new staff admin enrols an authenticator at first sign-in; the first code confirms it", async () => {
    const { id, email } = await makeUser("staff_admin");
    const start = Date.now();

    // Wrong password: the usual failure, and no secret is made or shown.
    const wrong = await failure(
      await staffLoginHandler(post({ email, password: "Not-The-One-2026" })),
    );
    expect(wrong.status).toBe(401);
    const [untouched] = await db.select().from(users).where(eq(users.id, id));
    expect(untouched?.totpSecretEnc).toBeNull();

    // Right password, no code: 409 with a new key to add to an authenticator.
    const first = await staffLoginHandler(post({ email, password: PASSWORD }));
    expect(first.status).toBe(409);
    expect(first.headers.get("Set-Cookie")).toBeNull();
    const body = (await first.json()) as {
      error: { code: string };
      enrolment: { secret: string; otpauthUri: string };
    };
    expect(body.error.code).toBe("TOTP_ENROLMENT_REQUIRED");
    expect(body.enrolment.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(body.enrolment.otpauthUri).toContain(`secret=${body.enrolment.secret}`);

    // Asking again shows the same key (until it is confirmed), not a new one each time.
    const again = (await (await staffLoginHandler(post({ email, password: PASSWORD }))).json()) as {
      enrolment: { secret: string };
    };
    expect(again.enrolment.secret).toBe(body.enrolment.secret);

    // A wrong code is a failure; the right one signs in and confirms enrolment.
    const badCode = await failure(
      await staffLoginHandler(post({ email, password: PASSWORD, totp: "000000" })),
    );
    expect(badCode.status).toBe(401);
    const ok = await staffLoginHandler(
      post({
        email,
        password: PASSWORD,
        totp: totpCodeForStep(body.enrolment.secret, totpStepAt(Date.now())),
      }),
    );
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { redirectTo: string }).redirectTo).toBe("/console");
    const [enrolled] = await db.select().from(users).where(eq(users.id, id));
    expect(enrolled?.totpEnrolledAt?.getTime()).toBeGreaterThanOrEqual(start - 1000);

    // Enrolled: no key is ever shown again; a missing code is a plain failure.
    const later = await staffLoginHandler(post({ email, password: PASSWORD }));
    expect(later.status).toBe(401);
    expect(JSON.stringify(await later.json())).not.toContain(body.enrolment.secret);
  });
});
