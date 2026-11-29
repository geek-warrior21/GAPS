import { randomInt } from "node:crypto";
import {
  and,
  consentRecords,
  createStudentRepo,
  eq,
  getDb,
  hashPasswordSalted,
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
  formatSignupConsentRef,
  todayInKolkata,
  type ConsentScope,
  type LearnerLoginRequest,
  type SignupAgePolicy,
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
// Where a new learner starts, matching students added by staff.
export const DEFAULT_START_CONCEPT_ID = "MATH-FRAC-PART";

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

const emailTaken = () =>
  new AuthError("An account with this email already exists. Try signing in.", 409, "EMAIL_TAKEN");

/** Validates an explicit date of birth against the active age policy before touching the DB. */
export function assertSignupBirthAllowed(
  birth: { readonly year: number; readonly month: number; readonly day: number },
  policy: SignupAgePolicy = getLearnerAgePolicy(),
  now: Date = new Date(),
): void {
  const today = todayInKolkata(now);
  if (birth.year > today.year || birth.year < today.year - 120) {
    throw new AuthError("Enter a real date of birth", 400, "VALIDATION_ERROR");
  }
  const decision = decideSignupAge({
    birthYear: birth.year,
    birthMonth: birth.month,
    birthDay: birth.day,
    today,
    policy,
  });
  if (!decision.allowed) {
    throw new AuthError(
      "Learners under 18 need a parent or guardian to set up their account.",
      403,
      "PARENT_CONSENT_REQUIRED",
    );
  }
}

export interface CreateSelfSignupLearnerInput {
  readonly displayName: string;
  readonly email: string;
  readonly passwordHash: string | null;
  readonly birthYear: number;
  readonly birthMonth: number;
  readonly emailVerifiedAt: Date | null;
  readonly agePolicy: SignupAgePolicy;
  readonly now: Date;
}

/** Inserts a self-signed-up student user and their self_online core consent in `tx`. */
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
  await tx.insert(consentRecords).values({
    id: `con_${makeUlid(input.now.getTime(), cryptoRng)}`,
    studentId: userId,
    scope: "core_learning",
    method: "self_online",
    evidenceRef: formatSignupConsentRef(input.agePolicy),
    recordedBy: userId,
    grantedAt: input.now,
  });
  return row;
}

/** Sets default starting concept state for a newly created adult learner. */
export async function ensureDefaultLearnerState(
  userId: string,
  db: DbClient = getDb(),
): Promise<void> {
  await createStudentRepo(userId, db).ensureStudentState({
    focusConceptId: DEFAULT_START_CONCEPT_ID,
    startConceptId: DEFAULT_START_CONCEPT_ID,
  });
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
): Promise<AuthResult> {
  const birth = { year: req.birthYear, month: req.birthMonth, day: req.birthDay };
  assertSignupBirthAllowed(birth, policy, now);

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`LOWER(${users.email}) = ${req.email}`)
    .limit(1);
  if (existing) throw emailTaken();

  const passwordHash = await hashPasswordSalted(req.password);

  let created: typeof users.$inferSelect | undefined;
  try {
    created = await db.transaction(async (tx) =>
      insertSelfSignupLearnerWithConsent(tx as unknown as DbClient, {
        displayName: req.displayName,
        email: req.email,
        passwordHash,
        birthYear: req.birthYear,
        birthMonth: req.birthMonth,
        emailVerifiedAt: null,
        agePolicy: policy,
        now,
      }),
    );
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
  return {
    user: toProfile(created, ["core_learning"]),
    sessionToken: token,
    cookieHeader,
  };
}

const invalidCredentials = () =>
  new AuthError("That email and password didn't match.", 401, "INVALID_CREDENTIALS");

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
    throw new AuthError(
      "Too many tries. Please wait 15 minutes and try again.",
      423,
      "ACCOUNT_LOCKED",
    );
  }
  // A lock that has run out starts the count again.
  const lockExpired = user.status === "locked" || user.lockedUntil !== null;
  const priorFailures = lockExpired ? 0 : user.failedLogins;
  const recoveredStatus = user.status === "locked" ? "active" : user.status;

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
      throw new AuthError(
        "Too many tries. Please wait 15 minutes and try again.",
        423,
        "ACCOUNT_LOCKED",
      );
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
