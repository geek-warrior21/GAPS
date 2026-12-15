import { SERVER_ERRORS } from "../server-errors";
import {
  and,
  asc,
  cohorts,
  consentRecords,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  eq,
  getDb,
  hashPasswordSalted,
  isNull,
  sql,
  teacherCohorts,
  users,
  verifyPasswordHash,
  verifyPin,
  verifyTotpCode,
  type DbClient,
} from "@gaps/db";
import type {
  ConsentScope,
  StaffLoginRequest,
  StudentLoginRequest,
  UserProfileDto,
  UserRole,
  UserStatus,
} from "@gaps/contracts";
import { createAuthSession, revokeSessionToken } from "./session";
import {
  isDemoAdminAuthAllowed,
  isLocalBrowserTestHarness,
  isSchoolFeaturesEnabled,
  type RuntimeEnv,
  runtimeEnv,
} from "../runtime-policy";
import { staffTotpKey } from "./totp-key";

export interface AuthResult {
  readonly user: UserProfileDto;
  readonly sessionToken: string;
  readonly cookieHeader: string;
}

export class AuthError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 401, code = "UNAUTHORIZED") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Session 10: a staff admin's first sign-in. The password was right; the response carries the
 * new TOTP secret (and an otpauth:// link) so they can add it to an authenticator app.
 */
export class StaffTotpEnrolmentRequired extends AuthError {
  readonly secret: string;
  readonly otpauthUri: string;

  constructor(secret: string, account: string) {
    super(
      "Add Gaps to your authenticator app, then enter its code.",
      409,
      "TOTP_ENROLMENT_REQUIRED",
    );
    this.secret = secret;
    this.otpauthUri = `otpauth://totp/${encodeURIComponent(`Gaps:${account}`)}?secret=${secret}&issuer=Gaps&algorithm=SHA1&digits=6&period=30`;
  }
}

export function isSecureCookieEnv(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    process.env.COOKIE_INSECURE !== "true" &&
    !isLocalBrowserTestHarness(process.env)
  );
}

export function formatHttpOnlyCookie(
  name: string,
  value: string,
  options: {
    readonly path?: string;
    readonly maxAge?: number;
    readonly sameSite?: "Lax" | "Strict";
  } = {},
): string {
  const parts = [
    `${name}=${value}`,
    `Path=${options.path ?? "/"}`,
    "HttpOnly",
    `SameSite=${options.sameSite ?? "Lax"}`,
  ];
  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${options.maxAge}`);
  }
  if (isSecureCookieEnv()) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  return formatHttpOnlyCookie("gaps_session", token, {
    path: "/",
    maxAge: maxAgeSeconds,
    sameSite: "Lax",
  });
}

export function buildClearCookie(): string {
  return formatHttpOnlyCookie("gaps_session", "", {
    path: "/",
    maxAge: 0,
    sameSite: "Lax",
  });
}

export async function loginStudent(
  req: StudentLoginRequest,
  db: DbClient = getDb(),
): Promise<AuthResult> {
  const joinCode = req.joinCode.trim().toUpperCase();
  const username = req.username.trim().toLowerCase();

  // 1. Find cohort by joinCode
  const [cohort] = await db.select().from(cohorts).where(eq(cohorts.joinCode, joinCode)).limit(1);

  if (!cohort) {
    throw new AuthError(SERVER_ERRORS.invalidJoinCredentials, 401, "INVALID_CREDENTIALS");
  }

  // 2. Find user in cohort
  const [user] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.cohortId, cohort.id),
        sql`LOWER(${users.username}) = ${username}`,
        eq(users.role, "student"),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!user) {
    throw new AuthError(SERVER_ERRORS.invalidJoinCredentials, 401, "INVALID_CREDENTIALS");
  }

  // 3. Check lockout
  const now = new Date();
  if (user.status === "locked") {
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new AuthError(SERVER_ERRORS.lockedTryLater, 423, "ACCOUNT_LOCKED");
    }
    // Lock period expired, reset to active/pending_consent
  }

  // 4. Verify PIN
  if (!user.pinHash) {
    throw new AuthError(SERVER_ERRORS.noPinConfigured, 401, "NO_PIN_CONFIGURED");
  }

  const isPinValid = verifyPin(req.pin, user.pinHash);

  if (!isPinValid) {
    const newFailed = user.failedLogins + 1;
    if (newFailed >= 10) {
      // Lock account for 15 minutes
      const lockUntil = new Date(now.getTime() + 15 * 60 * 1000);
      await db
        .update(users)
        .set({
          status: "locked",
          failedLogins: newFailed,
          lockedUntil: lockUntil,
        })
        .where(eq(users.id, user.id));
      throw new AuthError(SERVER_ERRORS.lockedAskTeacher, 423, "ACCOUNT_LOCKED");
    }

    await db.update(users).set({ failedLogins: newFailed }).where(eq(users.id, user.id));

    throw new AuthError(SERVER_ERRORS.invalidJoinCredentials, 401, "INVALID_CREDENTIALS");
  }

  // 5. Successful PIN verification: reset failed logins
  if (user.failedLogins > 0 || user.status === "locked") {
    const recoveredStatus = user.status === "locked" ? "active" : user.status;
    await db
      .update(users)
      .set({
        failedLogins: 0,
        lockedUntil: null,
        status: recoveredStatus,
      })
      .where(eq(users.id, user.id));
  }

  // 6. Create session
  const { token, expiresAt } = await createAuthSession(user.id, req.deviceKind, db);
  const maxAgeSeconds = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  const cookieHeader = buildSessionCookie(token, maxAgeSeconds);

  // 7. Get active consents
  const consents = await db
    .select({ scope: consentRecords.scope })
    .from(consentRecords)
    .where(and(eq(consentRecords.studentId, user.id), isNull(consentRecords.revokedAt)));

  const consentScopes = consents.map((c) => c.scope as ConsentScope);

  const userProfile: UserProfileDto = {
    id: user.id,
    role: user.role as UserRole,
    displayName: user.displayName,
    username: user.username,
    email: user.email,
    orgId: user.orgId,
    cohortId: user.cohortId,
    cohortName: cohort.name,
    status: user.status as UserStatus,
    consents: consentScopes,
    avatar: (user.avatar as Record<string, unknown>) ?? {},
  };

  return {
    user: userProfile,
    sessionToken: token,
    cookieHeader,
  };
}

/** The one message for every failed staff sign-in, so accounts cannot be probed (A4). */
export const STAFF_SIGN_IN_FAILED = "Email, password or code not recognised.";
const STAFF_LOCK_AFTER_FAILURES = 5;
const STAFF_LOCK_MS = 15 * 60 * 1000;

function staffSignInFailed(): AuthError {
  return new AuthError(STAFF_SIGN_IN_FAILED, 401, "INVALID_CREDENTIALS");
}

let staffDummyHashPromise: Promise<string> | null = null;
/** A real hash to check when no account matches, so timing does not reveal accounts. */
function staffDummyHash(): Promise<string> {
  staffDummyHashPromise ??= hashPasswordSalted("gaps-no-such-staff-account-placeholder");
  return staffDummyHashPromise;
}

export interface StaffAuthResult extends AuthResult {
  /** Where the signed-in person lands: a teacher's class overview, or the Pilot Console. */
  readonly redirectTo: string;
}

/**
 * Teacher and staff sign-in (SPEC §11): email + password for teachers; email + password + TOTP
 * for staff_admin. Every failure gives the same answer. Five failures in a row lock the account
 * for 15 minutes (the lock is not revealed either). An accepted TOTP code cannot be used again.
 */
export async function loginStaff(
  req: StaffLoginRequest,
  db: DbClient = getDb(),
  env: RuntimeEnv = runtimeEnv(),
  nowMs: number = Date.now(),
): Promise<StaffAuthResult> {
  const email = req.email.trim().toLowerCase();

  // Guard: Seeded demo administrator must never authenticate in production
  if (!isDemoAdminAuthAllowed(env)) {
    if (email === "admin@demo.gaps" || (email.endsWith("@demo.gaps") && email.includes("admin"))) {
      throw new AuthError(
        "Seeded demo administrator cannot authenticate in production",
        403,
        "DEMO_ADMIN_FORBIDDEN",
      );
    }
  }

  const [user] = await db
    .select()
    .from(users)
    .where(
      and(
        sql`LOWER(${users.email}) = ${email}`,
        sql`${users.role} IN ('teacher', 'staff_admin')`,
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!user || !user.passwordHash) {
    await verifyPasswordHash(req.password, await staffDummyHash());
    throw staffSignInFailed();
  }

  if (user.role === "teacher" && !isSchoolFeaturesEnabled(env)) {
    await verifyPasswordHash(req.password, await staffDummyHash());
    throw staffSignInFailed();
  }

  if (!isDemoAdminAuthAllowed(env) && user.id === "usr_01J00000000000000000000002") {
    throw new AuthError(
      "Seeded demo administrator cannot authenticate in production",
      403,
      "DEMO_ADMIN_FORBIDDEN",
    );
  }

  const now = new Date(nowMs);
  const recordFailure = async () => {
    const failed = user.failedLogins + 1;
    const lock = failed >= STAFF_LOCK_AFTER_FAILURES;
    await db
      .update(users)
      .set({
        failedLogins: failed,
        ...(lock ? { status: "locked", lockedUntil: new Date(nowMs + STAFF_LOCK_MS) } : {}),
      })
      .where(eq(users.id, user.id));
    return staffSignInFailed();
  };

  // A disabled account (Session 13) answers like any other failure; its password is not checked
  // and a correct one never re-activates it.
  if (user.status === "disabled") {
    await verifyPasswordHash(req.password, await staffDummyHash());
    throw staffSignInFailed();
  }

  // A locked account answers like any other failure, and its password is not checked.
  if (user.status === "locked" && user.lockedUntil && user.lockedUntil > now) {
    await verifyPasswordHash(req.password, await staffDummyHash());
    throw staffSignInFailed();
  }

  if (!(await verifyPasswordHash(req.password, user.passwordHash))) {
    throw await recordFailure();
  }

  let acceptedStep: number | null = null;
  let enrolledNow = false;
  if (user.role === "staff_admin") {
    const key = staffTotpKey(env);
    if (!key.ok) throw staffSignInFailed(); // production without TOTP_SECRET_KEY fails closed
    if (user.totpEnrolledAt === null) {
      // Session 10: first sign-in (pnpm ops:first-staff makes the account without a secret). The
      // right password gets a new secret to add to an authenticator; the first valid code from
      // it confirms enrolment and signs in. Until then the secret is not trusted for anything.
      let secret = user.totpSecretEnc ? decryptTotpSecret(user.totpSecretEnc, key.key) : null;
      if (!secret) {
        secret = generateTotpSecret();
        await db
          .update(users)
          .set({ totpSecretEnc: encryptTotpSecret(secret, key.key), totpLastStep: null })
          .where(eq(users.id, user.id));
      }
      if (!req.totp) throw new StaffTotpEnrolmentRequired(secret, user.email ?? user.id);
      acceptedStep = verifyTotpCode(secret, req.totp, nowMs, user.totpLastStep);
      if (acceptedStep === null) throw await recordFailure();
      enrolledNow = true;
    } else {
      if (!user.totpSecretEnc || !req.totp) throw await recordFailure();
      const secret = decryptTotpSecret(user.totpSecretEnc, key.key);
      acceptedStep = secret ? verifyTotpCode(secret, req.totp, nowMs, user.totpLastStep) : null;
      if (acceptedStep === null) throw await recordFailure();
    }
  }

  await db
    .update(users)
    .set({
      failedLogins: 0,
      lockedUntil: null,
      status: "active",
      ...(acceptedStep !== null ? { totpLastStep: acceptedStep } : {}),
      ...(enrolledNow ? { totpEnrolledAt: now } : {}),
    })
    .where(eq(users.id, user.id));

  // Staff session default personal = 30 days
  const { token, expiresAt } = await createAuthSession(user.id, "personal", db);
  const maxAgeSeconds = Math.max(0, Math.floor((expiresAt.getTime() - nowMs) / 1000));
  const cookieHeader = buildSessionCookie(token, maxAgeSeconds);

  let redirectTo = "/console";
  if (user.role === "teacher") {
    const [first] = await db
      .select({ cohortId: teacherCohorts.cohortId })
      .from(teacherCohorts)
      .where(eq(teacherCohorts.teacherId, user.id))
      .orderBy(asc(teacherCohorts.cohortId))
      .limit(1);
    redirectTo = first ? `/teacher/cohorts/${first.cohortId}` : "/teacher";
  }

  const userProfile: UserProfileDto = {
    id: user.id,
    role: user.role as UserRole,
    displayName: user.displayName,
    username: user.username,
    email: user.email,
    orgId: user.orgId,
    cohortId: user.cohortId,
    status: "active",
    consents: [],
    avatar: (user.avatar as Record<string, unknown>) ?? {},
  };

  return { user: userProfile, sessionToken: token, cookieHeader, redirectTo };
}

export async function logoutUser(
  token: string,
  db: DbClient = getDb(),
): Promise<{ success: boolean; clearCookieHeader: string }> {
  await revokeSessionToken(token, db);
  return {
    success: true,
    clearCookieHeader: buildClearCookie(),
  };
}
