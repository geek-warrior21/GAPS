import { SERVER_ERRORS } from "../server-errors";
import {
  checkSignupPass,
  consumeSignupPass,
  readPilotMinAge,
  readSignupMode,
  recordSignupPass,
} from "./signup-pass";
import { randomInt } from "node:crypto";
import {
  and,
  consentRecords,
  createStudentRepo,
  eq,
  getDb,
  hashPasswordSalted,
  inArray,
  isNotNull,
  isNull,
  isSaltedPasswordHash,
  sql,
  users,
  verifyPasswordHash,
  type DbClient,
} from "@gaps/db";
import {
  decideSignupAge,
  formatParentAckConsentRef,
  formatPrivacyConsentRef,
  formatSignupConsentRef,
  formatTermsConsentRef,
  isAdultOn,
  isMinorFromBirthMonthYear,
  isPilotParentAckEnabled,
  parseLegalVersionRef,
  readLegalVersions,
  todayInKolkata,
  type AcceptLegalRequest,
  type ConsentScope,
  type LearnerLoginRequest,
  type LegalStatusDto,
  type SignupAgePolicy,
  type SignupMode,
  type SignupRequest,
  type UserProfileDto,
  type UserRole,
  type UserStatus,
} from "@gaps/contracts";
import { makeId, makeUlid, type Rng } from "@gaps/domain";
import { getLearnerAgePolicy } from "./age-policy";
import { AuthError, buildSessionCookie, type AuthResult } from "./service";
import { createAuthSession } from "./session";

const MAX_FAILED_PASSWORD_LOGINS = 5;
const PASSWORD_LOCK_MS = 15 * 60 * 1000;

/** Cryptographic randomness behind the shared ULID helpers. */
export const cryptoRng: Rng = {
  next: () => randomInt(0, 2 ** 48) / 2 ** 48,
  int: (min, max) => randomInt(min, max + 1),
  pick: <T>(items: readonly T[]): T => {
    const item = items[randomInt(0, items.length)];
    if (item === undefined) throw new RangeError("Cannot pick from an empty list");
    return item;
  },
  shuffle: <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = randomInt(0, i + 1);
      [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    }
    return copy;
  },
};

let dummyHashPromise: Promise<string> | null = null;
/** A real hash to check against when no account matches, so timing does not reveal accounts. */
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPasswordSalted("gaps-no-such-account-placeholder");
  return dummyHashPromise;
}

export function isUniqueViolation(err: unknown): boolean {
  const codeOf = (value: unknown) =>
    value && typeof value === "object" ? (value as { code?: unknown }).code : undefined;
  return (
    codeOf(err) === "23505" ||
    codeOf(err && typeof err === "object" ? (err as { cause?: unknown }).cause : undefined) ===
      "23505"
  );
}

export function sessionMaxAgeSeconds(expiresAt: Date, now: Date): number {
  return Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
}

/** Maps a user row to a self-only DTO returned strictly to that authenticated principal. */
export function toProfile(
  user: typeof users.$inferSelect,
  consents: readonly ConsentScope[],
): UserProfileDto {
  return {
    id: user.id,
    role: user.role as UserRole,
    displayName: user.displayName,
    username: user.username,
    email: user.email,
    orgId: user.orgId,
    cohortId: user.cohortId,
    cohortName: null,
    status: user.status as UserStatus,
    consents: [...consents],
    avatar: (user.avatar as Record<string, unknown>) ?? {},
  };
}

const emailTaken = () => new AuthError(SERVER_ERRORS.emailTaken, 409, "EMAIL_TAKEN");

/** Validates an explicit date of birth against the active age policy before touching the DB. */
export function assertSignupBirthAllowed(
  birth: { readonly year: number; readonly month: number; readonly day: number },
  policy: SignupAgePolicy = getLearnerAgePolicy(),
  now: Date = new Date(),
): void {
  const today = todayInKolkata(now);
  if (birth.year > today.year || birth.year < today.year - 120) {
    throw new AuthError(SERVER_ERRORS.enterRealDob, 400, "VALIDATION_ERROR");
  }
  const decision = decideSignupAge({
    birthYear: birth.year,
    birthMonth: birth.month,
    birthDay: birth.day,
    today,
    policy,
  });
  if (!decision.allowed) {
    throw new AuthError(SERVER_ERRORS.under18NeedsParent, 403, "PARENT_CONSENT_REQUIRED");
  }
}

/** Count-only counter of under-minimum-age invite sign-up attempts (zero PII stored). */
let pilotUnderMinAgeAttemptCount = 0;
export function getPilotUnderMinAgeAttemptCount(): number {
  return pilotUnderMinAgeAttemptCount;
}

/**
 * Optional age gate (PILOT_MIN_AGE; unset = no minimum): checks exact age before an invite is
 * ever consumed. Under the minimum, throws 403 PILOT_MIN_AGE_REQUIRED and stores only a count.
 */
export function assertPilotInviteAgeAllowed(
  birth: { readonly year: number; readonly month: number; readonly day: number },
  now: Date = new Date(),
  minAge: number | null = readPilotMinAge(),
): void {
  if (minAge === null) return;
  const today = todayInKolkata(now);
  let age = today.year - birth.year;
  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) {
    age -= 1;
  }
  if (age < minAge) {
    pilotUnderMinAgeAttemptCount += 1;
    throw new AuthError(SERVER_ERRORS.pilotMinAgeNotYet, 403, "PILOT_MIN_AGE_REQUIRED");
  }
}

export function assertLegalAcceptanceAllowed(
  input: {
    readonly privacyVersion?: string | undefined;
    readonly termsVersion?: string | undefined;
    readonly parentAck?: boolean | undefined;
  },
  isMinor: boolean,
  env: Record<string, string | undefined> = process.env,
): {
  readonly privacyVersion: string;
  readonly termsVersion: string;
  readonly recordParentAck: boolean;
} {
  const current = readLegalVersions(env);
  if (
    input.privacyVersion !== current.privacyVersion ||
    input.termsVersion !== current.termsVersion
  ) {
    throw new AuthError(SERVER_ERRORS.acceptLatestNotice, 400, "LEGAL_VERSION_REQUIRED");
  }
  const ackRequired = isMinor && isPilotParentAckEnabled(env);
  if (ackRequired && input.parentAck !== true) {
    throw new AuthError(SERVER_ERRORS.parentAckRequired, 400, "PARENT_ACK_REQUIRED");
  }
  return {
    privacyVersion: current.privacyVersion,
    termsVersion: current.termsVersion,
    recordParentAck: ackRequired && input.parentAck === true,
  };
}

export interface CreateSelfSignupLearnerInput {
  readonly displayName: string;
  readonly email: string;
  readonly passwordHash: string | null;
  readonly birthYear: number;
  readonly birthMonth: number;
  readonly emailVerifiedAt: Date | null;
  readonly agePolicy: SignupAgePolicy;
  readonly privacyVersion: string;
  readonly termsVersion: string;
  readonly recordParentAck: boolean;
  readonly now: Date;
}

/** Inserts a self-signed-up student user and their self_online core + legal consents in `tx`. */
export async function insertSelfSignupLearnerWithConsent(
  tx: DbClient,
  input: CreateSelfSignupLearnerInput,
): Promise<typeof users.$inferSelect> {
  const userId = makeId("student", input.now.getTime(), cryptoRng);
  const [row] = await tx
    .insert(users)
    .values({
      id: userId,
      role: "student",
      orgId: null,
      cohortId: null,
      displayName: input.displayName,
      email: input.email,
      passwordHash: input.passwordHash,
      status: "active",
      birthYear: input.birthYear,
      birthMonth: input.birthMonth,
      emailVerifiedAt: input.emailVerifiedAt,
    })
    .returning();
  if (!row) throw new Error("Failed to create learner account");
  const rows: Array<typeof consentRecords.$inferInsert> = [
    {
      id: `con_${makeUlid(input.now.getTime(), cryptoRng)}`,
      studentId: userId,
      scope: "core_learning",
      method: "self_online",
      evidenceRef: formatSignupConsentRef(input.agePolicy),
      recordedBy: userId,
      grantedAt: input.now,
    },
    {
      id: `con_${makeUlid(input.now.getTime(), cryptoRng)}`,
      studentId: userId,
      scope: "privacy_notice",
      method: "self_online",
      evidenceRef: formatPrivacyConsentRef(input.privacyVersion),
      recordedBy: userId,
      grantedAt: input.now,
    },
    {
      id: `con_${makeUlid(input.now.getTime(), cryptoRng)}`,
      studentId: userId,
      scope: "terms_of_use",
      method: "self_online",
      evidenceRef: formatTermsConsentRef(input.termsVersion),
      recordedBy: userId,
      grantedAt: input.now,
    },
  ];
  if (input.recordParentAck) {
    rows.push({
      id: `con_${makeUlid(input.now.getTime(), cryptoRng)}`,
      studentId: userId,
      scope: "parent_ack",
      method: "self_online",
      evidenceRef: formatParentAckConsentRef(input.privacyVersion),
      recordedBy: userId,
      grantedAt: input.now,
    });
  }
  await tx.insert(consentRecords).values(rows);
  return row;
}

export async function getStudentLegalStatus(
  studentId: string,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<LegalStatusDto> {
  const current = readLegalVersions(env);
  const [user] = await db
    .select({
      email: users.email,
      username: users.username,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);

  if (!user || user.username || !user.email) {
    return {
      needsAcceptance: false,
      privacyVersion: current.privacyVersion,
      termsVersion: current.termsVersion,
      acceptedPrivacyVersion: current.privacyVersion,
      acceptedTermsVersion: current.termsVersion,
      requiresParentAck: false,
    };
  }

  const rows = await db
    .select({
      scope: consentRecords.scope,
      evidenceRef: consentRecords.evidenceRef,
    })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.studentId, studentId),
        inArray(consentRecords.scope, ["privacy_notice", "terms_of_use"]),
        isNull(consentRecords.revokedAt),
      ),
    );
  const privacyRow = rows.find((r) => r.scope === "privacy_notice");
  const termsRow = rows.find((r) => r.scope === "terms_of_use");
  const acceptedPrivacyVersion = privacyRow
    ? parseLegalVersionRef("privacy", privacyRow.evidenceRef)
    : null;
  const acceptedTermsVersion = termsRow
    ? parseLegalVersionRef("terms", termsRow.evidenceRef)
    : null;
  const needsAcceptance =
    acceptedPrivacyVersion !== current.privacyVersion ||
    acceptedTermsVersion !== current.termsVersion;
  const isMinor = isMinorFromBirthMonthYear({
    birthYear: user.birthYear,
    birthMonth: user.birthMonth,
  });

  return {
    needsAcceptance,
    privacyVersion: current.privacyVersion,
    termsVersion: current.termsVersion,
    acceptedPrivacyVersion,
    acceptedTermsVersion,
    requiresParentAck: needsAcceptance && isMinor && isPilotParentAckEnabled(env),
  };
}

export async function acceptStudentLegalVersions(
  studentId: string,
  input: AcceptLegalRequest,
  db: DbClient = getDb(),
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<LegalStatusDto> {
  const [user] = await db
    .select({
      id: users.id,
      role: users.role,
      birthYear: users.birthYear,
      birthMonth: users.birthMonth,
    })
    .from(users)
    .where(eq(users.id, studentId))
    .limit(1);
  if (!user || user.role !== "student") {
    throw new AuthError(SERVER_ERRORS.studentAccountNotFound, 404, "STUDENT_NOT_FOUND");
  }
  const isMinor = isMinorFromBirthMonthYear(
    { birthYear: user.birthYear, birthMonth: user.birthMonth },
    todayInKolkata(now),
  );
  const checked = assertLegalAcceptanceAllowed(input, isMinor, env);
  const scopesToReplace: ConsentScope[] = ["privacy_notice", "terms_of_use"];
  if (checked.recordParentAck) scopesToReplace.push("parent_ack");

  await db.transaction(async (tx) => {
    const txDb = tx as unknown as DbClient;
    await txDb
      .update(consentRecords)
      .set({ revokedAt: now, revokedBy: studentId })
      .where(
        and(
          eq(consentRecords.studentId, studentId),
          inArray(consentRecords.scope, scopesToReplace),
          isNull(consentRecords.revokedAt),
        ),
      );
    const rows: Array<typeof consentRecords.$inferInsert> = [
      {
        id: `con_${makeUlid(now.getTime(), cryptoRng)}`,
        studentId,
        scope: "privacy_notice",
        method: "self_online",
        evidenceRef: formatPrivacyConsentRef(checked.privacyVersion),
        recordedBy: studentId,
        grantedAt: now,
      },
      {
        id: `con_${makeUlid(now.getTime(), cryptoRng)}`,
        studentId,
        scope: "terms_of_use",
        method: "self_online",
        evidenceRef: formatTermsConsentRef(checked.termsVersion),
        recordedBy: studentId,
        grantedAt: now,
      },
    ];
    if (checked.recordParentAck) {
      rows.push({
        id: `con_${makeUlid(now.getTime(), cryptoRng)}`,
        studentId,
        scope: "parent_ack",
        method: "self_online",
        evidenceRef: formatParentAckConsentRef(checked.privacyVersion),
        recordedBy: studentId,
        grantedAt: now,
      });
    }
    await txDb.insert(consentRecords).values(rows);
  });

  return {
    needsAcceptance: false,
    privacyVersion: checked.privacyVersion,
    termsVersion: checked.termsVersion,
    acceptedPrivacyVersion: checked.privacyVersion,
    acceptedTermsVersion: checked.termsVersion,
    requiresParentAck: false,
  };
}

/** Initializes student_state for a newly self-signed-up learner (starts with 0 worlds). */
export async function ensureDefaultLearnerState(
  userId: string,
  db: DbClient = getDb(),
): Promise<void> {
  await createStudentRepo(userId, db).ensureStudentState({});
}

/** Creates an auth session and returns its cookie header alongside token metadata. */
export async function issueSessionCookieForUser(
  userId: string,
  deviceKind: "personal" | "shared",
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date; cookieHeader: string }> {
  const { token, expiresAt } = await createAuthSession(userId, deviceKind, db);
  return {
    token,
    expiresAt,
    cookieHeader: buildSessionCookie(token, sessionMaxAgeSeconds(expiresAt, now)),
  };
}

/**
 * Creates a self-signed-up learner account permitted under the active age policy.
 * When `LEARNER_AGE_POLICY=adult_only`, under-18 requests fail with 403 PARENT_CONSENT_REQUIRED.
 */
export async function signupLearner(
  req: SignupRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
  policy: SignupAgePolicy = getLearnerAgePolicy(),
  mode: SignupMode = readSignupMode(),
): Promise<AuthResult> {
  const birth = { year: req.birthYear, month: req.birthMonth, day: req.birthDay };
  assertSignupBirthAllowed(birth, policy, now);
  if (mode === "invite" || Boolean(req.inviteCode?.trim())) {
    assertPilotInviteAgeAllowed(birth, now);
  }
  const isMinor = !isAdultOn(birth, todayInKolkata(now));
  const legal = assertLegalAcceptanceAllowed(req, isMinor);
  // Session 10: invite-only sign-up checks the code first (so no code, no hint whether an email
  // has an account), and takes a use in the same transaction as the account below.
  await checkSignupPass(db, req.inviteCode, now, mode);

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`LOWER(${users.email}) = ${req.email}`)
    .limit(1);
  if (existing) throw emailTaken();

  const passwordHash = await hashPasswordSalted(req.password);

  let created: typeof users.$inferSelect | undefined;
  try {
    created = await db.transaction(async (tx) => {
      const txDb = tx as unknown as DbClient;
      const pass = await consumeSignupPass(txDb, req.inviteCode, now, mode);
      const row = await insertSelfSignupLearnerWithConsent(txDb, {
        displayName: req.displayName,
        email: req.email,
        passwordHash,
        birthYear: req.birthYear,
        birthMonth: req.birthMonth,
        emailVerifiedAt: null,
        agePolicy: policy,
        privacyVersion: legal.privacyVersion,
        termsVersion: legal.termsVersion,
        recordParentAck: legal.recordParentAck,
        now,
      });
      await recordSignupPass(txDb, row.id, pass, now);
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw emailTaken();
    throw err;
  }

  await ensureDefaultLearnerState(created.id, db);

  const { token, cookieHeader } = await issueSessionCookieForUser(
    created.id,
    req.deviceKind,
    db,
    now,
  );
  const scopes: ConsentScope[] = ["core_learning", "privacy_notice", "terms_of_use"];
  if (legal.recordParentAck) scopes.push("parent_ack");
  return {
    user: toProfile(created, scopes),
    sessionToken: token,
    cookieHeader,
  };
}

const invalidCredentials = () =>
  new AuthError(SERVER_ERRORS.emailPasswordMismatch, 401, "INVALID_CREDENTIALS");

/** Email + password sign-in for learners who created their own account. */
export async function loginLearner(
  req: LearnerLoginRequest,
  db: DbClient = getDb(),
  now: Date = new Date(),
): Promise<AuthResult> {
  const [user] = await db
    .select()
    .from(users)
    .where(
      and(
        sql`LOWER(${users.email}) = ${req.email}`,
        eq(users.role, "student"),
        isNotNull(users.passwordHash),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!user?.passwordHash) {
    await verifyPasswordHash(req.password, await dummyHash());
    throw invalidCredentials();
  }

  const lockActive = user.lockedUntil !== null && user.lockedUntil > now;
  if (lockActive) {
    throw new AuthError(SERVER_ERRORS.tooManyTriesWait15, 423, "ACCOUNT_LOCKED");
  }
  // A lock that has run out starts the count again.
  const lockExpired = user.status === "locked" || user.lockedUntil !== null;
  const priorFailures = lockExpired ? 0 : user.failedLogins;
  // G3: a lock that ends during the deletion cool-down returns to deletion_pending, not active.
  const unlockedStatus = user.deletionScheduledFor ? "deletion_pending" : "active";
  const recoveredStatus = user.status === "locked" ? unlockedStatus : user.status;

  if (!(await verifyPasswordHash(req.password, user.passwordHash))) {
    const failedLogins = priorFailures + 1;
    if (failedLogins >= MAX_FAILED_PASSWORD_LOGINS) {
      await db
        .update(users)
        .set({
          status: "locked",
          failedLogins,
          lockedUntil: new Date(now.getTime() + PASSWORD_LOCK_MS),
        })
        .where(eq(users.id, user.id));
      throw new AuthError(SERVER_ERRORS.tooManyTriesWait15, 423, "ACCOUNT_LOCKED");
    }
    await db
      .update(users)
      .set({ failedLogins, lockedUntil: null, status: recoveredStatus })
      .where(eq(users.id, user.id));
    throw invalidCredentials();
  }

  const updates: Partial<typeof users.$inferInsert> = {};
  if (user.failedLogins > 0 || lockExpired) {
    updates.failedLogins = 0;
    updates.lockedUntil = null;
    updates.status = recoveredStatus;
  }
  if (!isSaltedPasswordHash(user.passwordHash)) {
    updates.passwordHash = await hashPasswordSalted(req.password);
  }
  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, user.id));
  }

  const consents = await db
    .select({ scope: consentRecords.scope })
    .from(consentRecords)
    .where(and(eq(consentRecords.studentId, user.id), isNull(consentRecords.revokedAt)));

  const { token, expiresAt } = await createAuthSession(user.id, req.deviceKind, db);
  return {
    user: toProfile(
      { ...user, status: recoveredStatus },
      consents.map((c) => c.scope as ConsentScope),
    ),
    sessionToken: token,
    cookieHeader: buildSessionCookie(token, sessionMaxAgeSeconds(expiresAt, now)),
  };
}
