import { timingSafeEqual } from "node:crypto";
import {
  consumeSignupPass,
  readSignupMode,
  recordSignupPass,
  type SignupPass,
} from "../signup-pass";
import {
  and,
  auditLog,
  authSessions,
  eq,
  getDb,
  isNull,
  sql,
  studentState,
  userIdentities,
  users,
  type DbClient,
} from "@gaps/db";
import {
  decideSignupAge,
  GoogleStartRequestSchema,
  isAdultOn,
  readLegalVersions,
  todayInKolkata,
  type SignupAgePolicy,
  type SignupMode,
} from "@gaps/contracts";
import { makeUlid } from "@gaps/domain";
import { log } from "../../log";
import { getLearnerAgePolicy } from "../age-policy";
import {
  assertLegalAcceptanceAllowed,
  assertPilotInviteAgeAllowed,
  assertSignupBirthAllowed,
  cryptoRng,
  ensureDefaultLearnerState,
  insertSelfSignupLearnerWithConsent,
  isUniqueViolation,
  issueSessionCookieForUser,
} from "../learner";
import { requestSelfDeletion } from "../../account/deletion";
import { AuthError, buildClearCookie } from "../service";
import {
  getGoogleConfig,
  GOOGLE_AUTHORIZATION_ENDPOINT,
  GOOGLE_SCOPES,
  type GoogleConfig,
} from "./config";
import {
  buildClearOAuthStateCookie,
  buildOAuthStateCookie,
  generateOAuthSecrets,
  sealOAuthState,
  unsealOAuthState,
  type OAuthStatePayload,
} from "./oauth-state";
import { createMockGoogleOidcClient, isMockGoogleOidcAllowed } from "./mock-oidc";
import {
  createGoogleOidcClient,
  GoogleOidcError,
  type GoogleOidcClient,
  type GoogleVerifiedClaims,
} from "./oidc-client";

const GOOGLE_PROVIDER = "google" as const;

export interface GoogleStartServiceResult {
  readonly url: string;
  readonly setCookies: readonly string[];
}

export interface GoogleCallbackServiceResult {
  readonly redirectTo: string;
  readonly setCookies: readonly string[];
}

export interface GoogleServiceDeps {
  readonly db?: DbClient;
  readonly now?: () => Date;
  readonly oidcClient?: GoogleOidcClient;
  readonly config?: GoogleConfig | null;
  readonly policy?: SignupAgePolicy;
  readonly signupMode?: SignupMode;
}

function safeStateEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Validates the start request, enforces the active age policy on sign-up before creating any
 * cookie or calling Google, seals PKCE + state + nonce in `gaps_oauth`, and builds the Google auth URL.
 */
export function startGoogleAuth(
  rawInput: unknown,
  deps: Pick<GoogleServiceDeps, "now" | "config" | "policy"> = {},
): GoogleStartServiceResult {
  const config = deps.config !== undefined ? deps.config : getGoogleConfig();
  if (!config) {
    throw new AuthError("Not found", 404, "NOT_FOUND");
  }

  const input = GoogleStartRequestSchema.parse(rawInput);
  const now = (deps.now ?? (() => new Date()))();
  const policy = deps.policy ?? getLearnerAgePolicy();

  let birth: { year: number; month: number; day: number } | undefined;
  let legal: { privacyVersion: string; termsVersion: string; recordParentAck: boolean } | undefined;
  if (input.intent === "signup") {
    birth = { year: input.birthYear, month: input.birthMonth, day: input.birthDay };
    assertSignupBirthAllowed(birth, policy, now);
    if (readSignupMode() === "invite" || Boolean(input.inviteCode?.trim())) {
      assertPilotInviteAgeAllowed(birth, now);
    }
    const isMinor = !isAdultOn(birth, todayInKolkata(now));
    legal = assertLegalAcceptanceAllowed(input, isMinor);
  }

  const { state, codeVerifier, nonce, codeChallenge } = generateOAuthSecrets();
  const payload: OAuthStatePayload = {
    v: 1,
    state,
    codeVerifier,
    nonce,
    intent: input.intent,
    ...(birth ? { birth } : {}),
    ...(input.intent === "signup" && input.inviteCode ? { inviteCode: input.inviteCode } : {}),
    ...(legal
      ? {
          privacyVersion: legal.privacyVersion,
          termsVersion: legal.termsVersion,
          recordParentAck: legal.recordParentAck,
        }
      : {}),
    deviceKind: input.deviceKind,
    issuedAt: now.getTime(),
  };

  return buildGoogleAuthRedirect(payload, codeChallenge, config, "select_account");
}

function buildGoogleAuthRedirect(
  payload: OAuthStatePayload,
  codeChallenge: string,
  config: GoogleConfig,
  prompt: "select_account" | "login",
): GoogleStartServiceResult {
  const sealed = sealOAuthState(payload, config.sessionSecret);
  const authUrl = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  authUrl.searchParams.set("client_id", config.clientId);
  authUrl.searchParams.set("redirect_uri", config.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", GOOGLE_SCOPES);
  authUrl.searchParams.set("state", payload.state);
  authUrl.searchParams.set("nonce", payload.nonce);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("prompt", prompt);
  if (prompt === "login") authUrl.searchParams.set("max_age", "0");

  return {
    url: authUrl.toString(),
    setCookies: [buildOAuthStateCookie(sealed)],
  };
}

/**
 * G3 (E4.3): a Google-only learner confirms account deletion by signing in with Google again.
 * The state carries the signed-in learner; Google is asked for a fresh sign-in (prompt=login,
 * max_age=0), and the callback deletes only when the Google identity is that same learner's.
 */
export function startGoogleDeleteConfirmation(
  userId: string,
  deps: Pick<GoogleServiceDeps, "now" | "config"> = {},
): GoogleStartServiceResult {
  const config = deps.config !== undefined ? deps.config : getGoogleConfig();
  if (!config) {
    throw new AuthError("Not found", 404, "NOT_FOUND");
  }
  const now = (deps.now ?? (() => new Date()))();
  const { state, codeVerifier, nonce, codeChallenge } = generateOAuthSecrets();
  return buildGoogleAuthRedirect(
    {
      v: 1,
      state,
      codeVerifier,
      nonce,
      intent: "confirm_delete",
      userId,
      deviceKind: "personal",
      issuedAt: now.getTime(),
    },
    codeChallenge,
    config,
    "login",
  );
}

async function runWithUniqueRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isUniqueViolation(err)) {
      return await fn();
    }
    throw err;
  }
}

async function isStudentOnboarded(tx: DbClient, userId: string): Promise<boolean> {
  const [state] = await tx
    .select({ onboardedAt: studentState.onboardedAt })
    .from(studentState)
    .where(eq(studentState.studentId, userId))
    .limit(1);
  return state?.onboardedAt != null;
}

async function settleGoogleIdentityTx(
  tx: DbClient,
  claims: GoogleVerifiedClaims,
  payload: OAuthStatePayload,
  policy: SignupAgePolicy,
  now: Date,
  mode: SignupMode,
): Promise<
  | { readonly kind: "signed_in"; readonly sessionCookie: string; readonly onboarded: boolean }
  | { readonly kind: "redirect"; readonly path: string; readonly reason?: string }
> {
  // 1. Existing identity for (google, sub)
  const [identity] = await tx
    .select()
    .from(userIdentities)
    .where(
      and(
        eq(userIdentities.provider, GOOGLE_PROVIDER),
        eq(userIdentities.providerSubject, claims.sub),
      ),
    )
    .limit(1);

  if (identity) {
    const [existingUser] = await tx
      .select()
      .from(users)
      .where(eq(users.id, identity.userId))
      .limit(1);
    if (!existingUser || existingUser.role !== "student" || existingUser.deletedAt !== null) {
      return { kind: "redirect", path: "/login?google=failed", reason: "IDENTITY_INELIGIBLE" };
    }

    await tx
      .update(userIdentities)
      .set({ lastUsedAt: now })
      .where(eq(userIdentities.id, identity.id));
    await tx
      .update(users)
      .set({ failedLogins: 0, lockedUntil: null })
      .where(eq(users.id, existingUser.id));

    const [{ cookieHeader }, onboarded] = await Promise.all([
      issueSessionCookieForUser(existingUser.id, payload.deviceKind, tx, now),
      isStudentOnboarded(tx, existingUser.id),
    ]);
    return { kind: "signed_in", sessionCookie: cookieHeader, onboarded };
  }

  // 2. Match existing account by verified email (case-insensitive)
  const [userByEmail] = await tx
    .select()
    .from(users)
    .where(sql`LOWER(${users.email}) = ${claims.email}`)
    .limit(1);

  if (userByEmail) {
    if (userByEmail.deletedAt !== null) {
      return { kind: "redirect", path: "/login?google=failed", reason: "ACCOUNT_DELETED" };
    }
    if (userByEmail.role !== "student") {
      return {
        kind: "redirect",
        path: "/login?google=staff_account",
        reason: "NON_STUDENT_EMAIL",
      };
    }

    await tx.insert(userIdentities).values({
      id: `idn_${makeUlid(now.getTime(), cryptoRng)}`,
      userId: userByEmail.id,
      provider: GOOGLE_PROVIDER,
      providerSubject: claims.sub,
      createdAt: now,
      lastUsedAt: now,
    });

    // R6: unverified account linking clears password, revokes prior sessions and audits.
    if (userByEmail.emailVerifiedAt === null) {
      const passwordCleared = userByEmail.passwordHash !== null;
      await tx
        .update(users)
        .set({
          emailVerifiedAt: now,
          passwordHash: null,
          failedLogins: 0,
          lockedUntil: null,
        })
        .where(eq(users.id, userByEmail.id));
      await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(and(eq(authSessions.userId, userByEmail.id), isNull(authSessions.revokedAt)));
      await tx.insert(auditLog).values({
        id: `aud_${makeUlid(now.getTime(), cryptoRng)}`,
        actorId: userByEmail.id,
        action: "google_linked",
        targetType: "user",
        targetId: userByEmail.id,
        metadata: { passwordCleared },
      });
    }

    const [{ cookieHeader }, onboarded] = await Promise.all([
      issueSessionCookieForUser(userByEmail.id, payload.deviceKind, tx, now),
      isStudentOnboarded(tx, userByEmail.id),
    ]);
    return { kind: "signed_in", sessionCookie: cookieHeader, onboarded };
  }

  // 3. No identity and no account matching this email
  if (payload.intent === "signin") {
    return { kind: "redirect", path: "/signup?google=no_account" };
  }

  // Defense-in-depth age verification on callback before creating account
  if (!payload.birth) {
    return { kind: "redirect", path: "/login?google=failed", reason: "BIRTH_VERIFICATION_FAILED" };
  }
  const ageDecision = decideSignupAge({
    birthYear: payload.birth.year,
    birthMonth: payload.birth.month,
    birthDay: payload.birth.day,
    today: todayInKolkata(now),
    policy,
  });
  if (!ageDecision.allowed) {
    return { kind: "redirect", path: "/login?google=failed", reason: "BIRTH_VERIFICATION_FAILED" };
  }

  // Session 10: invite-only sign-up takes a use of the code with the account (same transaction).
  let pass: SignupPass;
  try {
    pass = await consumeSignupPass(tx, payload.inviteCode, now, mode);
  } catch (err) {
    if (err instanceof AuthError && err.code === "INVITE_REQUIRED") {
      return { kind: "redirect", path: "/signup?google=invite_needed", reason: "INVITE_REQUIRED" };
    }
    throw err;
  }

  const fallbackVersions = readLegalVersions();
  const created = await insertSelfSignupLearnerWithConsent(tx, {
    displayName: claims.displayName,
    email: claims.email,
    passwordHash: null,
    birthYear: payload.birth.year,
    birthMonth: payload.birth.month,
    emailVerifiedAt: now,
    agePolicy: policy,
    privacyVersion: payload.privacyVersion ?? fallbackVersions.privacyVersion,
    termsVersion: payload.termsVersion ?? fallbackVersions.termsVersion,
    recordParentAck: payload.recordParentAck ?? false,
    now,
  });

  await recordSignupPass(tx, created.id, pass, now);

  await tx.insert(userIdentities).values({
    id: `idn_${makeUlid(now.getTime(), cryptoRng)}`,
    userId: created.id,
    provider: GOOGLE_PROVIDER,
    providerSubject: claims.sub,
    createdAt: now,
    lastUsedAt: now,
  });

  await ensureDefaultLearnerState(created.id, tx);

  const { cookieHeader } = await issueSessionCookieForUser(created.id, payload.deviceKind, tx, now);
  return { kind: "signed_in", sessionCookie: cookieHeader, onboarded: false };
}

/**
 * Handles the OAuth callback from Google, always clears `gaps_oauth`, and always returns an
 * internal redirect target. Returns `null` when Google sign-in is disabled so the route answers 404.
 */
export async function completeGoogleAuth(
  query: URLSearchParams,
  cookieValue: string | null,
  deps: GoogleServiceDeps = {},
): Promise<GoogleCallbackServiceResult | null> {
  const config = deps.config !== undefined ? deps.config : getGoogleConfig();
  if (!config) {
    return null;
  }

  const clearOAuth = buildClearOAuthStateCookie();
  const now = (deps.now ?? (() => new Date()))();

  if (query.get("error")) {
    return { redirectTo: "/login?google=cancelled", setCookies: [clearOAuth] };
  }

  const stateParam = query.get("state") ?? "";
  const payload = cookieValue
    ? unsealOAuthState(cookieValue, config.sessionSecret, now.getTime())
    : null;
  if (!payload || !stateParam || !safeStateEqual(stateParam, payload.state)) {
    return { redirectTo: "/login?google=expired", setCookies: [clearOAuth] };
  }

  const code = query.get("code")?.trim() ?? "";
  if (!code) {
    log.warn("auth.google.callback_failed", { reason: "MISSING_CODE" });
    return { redirectTo: "/login?google=failed", setCookies: [clearOAuth] };
  }

  const oidcClient =
    deps.oidcClient ??
    (isMockGoogleOidcAllowed() ? createMockGoogleOidcClient() : createGoogleOidcClient(config));
  let claims: GoogleVerifiedClaims;
  try {
    const { idToken } = await oidcClient.exchangeCode(code, payload.codeVerifier);
    claims = await oidcClient.verifyIdToken(idToken, payload.nonce);
  } catch (err) {
    const reason = err instanceof GoogleOidcError ? err.reasonCode : "OIDC_ERROR";
    log.warn("auth.google.callback_failed", { reason });
    return { redirectTo: "/login?google=failed", setCookies: [clearOAuth] };
  }

  const db = deps.db ?? getDb();
  if (payload.intent === "confirm_delete") {
    return confirmDeletionWithGoogle(db, claims, payload, now, clearOAuth);
  }
  const policy = deps.policy ?? getLearnerAgePolicy();
  const mode = deps.signupMode ?? readSignupMode();
  try {
    const settled = await runWithUniqueRetry(() =>
      db.transaction((tx) =>
        settleGoogleIdentityTx(tx as unknown as DbClient, claims, payload, policy, now, mode),
      ),
    );

    if (settled.kind === "signed_in") {
      return {
        redirectTo: settled.onboarded ? "/home" : "/welcome",
        setCookies: [settled.sessionCookie, clearOAuth],
      };
    }
    if (settled.reason) {
      log.warn("auth.google.callback_rejected", { reason: settled.reason });
    }
    return { redirectTo: settled.path, setCookies: [clearOAuth] };
  } catch {
    log.error("auth.google.callback_failed", { reason: "DB_ERROR" });
    return { redirectTo: "/login?google=failed", setCookies: [clearOAuth] };
  }
}

/** The confirm_delete callback: the Google identity must belong to the learner who asked. */
async function confirmDeletionWithGoogle(
  db: DbClient,
  claims: GoogleVerifiedClaims,
  payload: OAuthStatePayload,
  now: Date,
  clearOAuth: string,
): Promise<GoogleCallbackServiceResult> {
  const [identity] = await db
    .select({ userId: userIdentities.userId })
    .from(userIdentities)
    .where(
      and(
        eq(userIdentities.provider, GOOGLE_PROVIDER),
        eq(userIdentities.providerSubject, claims.sub),
      ),
    )
    .limit(1);
  if (!identity || identity.userId !== payload.userId) {
    log.warn("auth.google.delete_confirm_rejected", { reason: "IDENTITY_MISMATCH" });
    return { redirectTo: "/profile?delete=mismatch", setCookies: [clearOAuth] };
  }
  try {
    await requestSelfDeletion(identity.userId, { kind: "google_reauth" }, db, now);
  } catch (err) {
    log.warn("auth.google.delete_confirm_rejected", {
      reason: err instanceof AuthError ? err.code : "ERROR",
    });
    return { redirectTo: "/profile?delete=failed", setCookies: [clearOAuth] };
  }
  return {
    redirectTo: "/login?account=deletion_scheduled",
    setCookies: [clearOAuth, buildClearCookie()],
  };
}
