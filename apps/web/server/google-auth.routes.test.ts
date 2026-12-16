import { createHash } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  and,
  auditLog,
  authSessions,
  closeSqlClients,
  consentRecords,
  eq,
  getDb,
  seedDatabase,
  sql,
  studentState,
  syncContent,
  userIdentities,
  users,
  worlds,
} from "@gaps/db";
import { formatSignupConsentRef, todayInKolkata } from "@gaps/contracts";
import { GET as googleStatusHandler } from "@/app/api/v1/auth/google/status/route";
import { POST as googleStartHandler } from "@/app/api/v1/auth/google/start/route";
import { GET as googleCallbackHandler } from "@/app/api/v1/auth/google/callback/route";
import { POST as signupHandler } from "@/app/api/v1/auth/signup/route";
import { POST as learnerLoginHandler } from "@/app/api/v1/auth/login/route";
import { GET as meHandler } from "@/app/api/v1/me/route";
import { resetLearnerAgePolicyWarnings } from "./auth/age-policy";
import * as oidcClientModule from "./auth/google/oidc-client";
import { resetGoogleConfigWarningForTests } from "./auth/google/config";
import { sealOAuthState } from "./auth/google/oauth-state";
import { googleStartLimiter, learnerLoginLimiter, signupLimiter } from "./auth/rate-limit";

const TEST_CLIENT_ID = "test-google-client.apps.googleusercontent.com";
const TEST_CLIENT_SECRET = "test-google-client-secret";
const TEST_SESSION_SECRET = "route-test-session-secret-32-bytes-minimum";
const realCreateGoogleOidcClient = oidcClientModule.createGoogleOidcClient;

const today = todayInKolkata();
const uniqueTag = () => `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const uniqueEmail = (label: string) => `${label}.${uniqueTag()}@google-learner.test`;

let rsaPrivateKey: CryptoKey;
let localJwks: ReturnType<typeof createLocalJWKSet>;

const createdUserIds: string[] = [];

function enableGoogleEnv() {
  process.env.GOOGLE_CLIENT_ID = TEST_CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = TEST_CLIENT_SECRET;
  process.env.SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.APP_BASE_URL = "http://localhost:3000";
}

function disableGoogleEnv() {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
}

function postJson(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function getSetCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}

function extractCookiePair(res: Response, name: string): string | null {
  for (const header of getSetCookies(res)) {
    const match = new RegExp(`(?:^|\\s)${name}=([^;]+)`).exec(header);
    if (match?.[1]) return `${name}=${match[1]}`;
  }
  return null;
}

async function signGoogleIdToken(claims: {
  sub: string;
  email: string;
  email_verified?: boolean;
  nonce: string;
  given_name?: string;
  name?: string;
}): Promise<string> {
  return new SignJWT({
    sub: claims.sub,
    email: claims.email,
    email_verified: claims.email_verified ?? true,
    nonce: claims.nonce,
    ...(claims.given_name !== undefined ? { given_name: claims.given_name } : {}),
    ...(claims.name !== undefined ? { name: claims.name } : {}),
    picture: "https://example.com/do-not-store.jpg",
    locale: "en-IN",
  })
    .setProtectedHeader({ alg: "RS256", kid: "route-test-kid" })
    .setIssuer("https://accounts.google.com")
    .setAudience(TEST_CLIENT_ID)
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(rsaPrivateKey);
}

describe("Google Sign-In API routes (real PostgreSQL + jose)", () => {
  const db = getDb();
  const savedEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    SESSION_SECRET: process.env.SESSION_SECRET,
    APP_BASE_URL: process.env.APP_BASE_URL,
    LEARNER_AGE_POLICY: process.env.LEARNER_AGE_POLICY,
  };

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);

    const pair = await generateKeyPair("RS256");
    rsaPrivateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = "route-test-kid";
    jwk.alg = "RS256";
    jwk.use = "sig";
    localJwks = createLocalJWKSet({ keys: [jwk] });
  });

  beforeEach(() => {
    enableGoogleEnv();
    delete process.env.LEARNER_AGE_POLICY;
    resetLearnerAgePolicyWarnings();
    resetGoogleConfigWarningForTests();
    googleStartLimiter.reset();
    signupLimiter.reset();
    learnerLoginLimiter.reset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      for (const uid of createdUserIds) {
        await db.delete(auditLog).where(eq(auditLog.actorId, uid));
      }
    }
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    await closeSqlClients();
  });

  function installFakeGoogleTokenServer(claims: {
    sub: string;
    email: string;
    nonceFromAuthUrl?: string;
    expectedChallenge?: string;
    given_name?: string;
    name?: string;
    failExchange?: boolean;
  }) {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      if (claims.failExchange) {
        return new Response("error", { status: 400 });
      }
      const params = new URLSearchParams(String(init?.body ?? ""));
      const verifier = params.get("code_verifier") ?? "";
      if (claims.expectedChallenge) {
        const computed = createHash("sha256").update(verifier, "ascii").digest("base64url");
        expect(computed).toBe(claims.expectedChallenge);
      }
      const idToken = await signGoogleIdToken({
        sub: claims.sub,
        email: claims.email,
        nonce: claims.nonceFromAuthUrl ?? "",
        given_name: claims.given_name,
        name: claims.name,
      });
      return new Response(JSON.stringify({ id_token: idToken }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    vi.restoreAllMocks();
    const spy = vi
      .spyOn(oidcClientModule, "createGoogleOidcClient")
      .mockImplementation((cfg) =>
        realCreateGoogleOidcClient(cfg, { jwks: localJwks, fetchFn: fetchMock }),
      );
    return { fetchMock, spy };
  }

  it("R7: stays disabled by default when env vars are missing (status=false, start/callback 404)", async () => {
    disableGoogleEnv();

    const statusRes = await googleStatusHandler();
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ enabled: false });

    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    expect(startRes.status).toBe(404);

    const cbRes = await googleCallbackHandler(
      new Request("http://localhost/api/v1/auth/google/callback?code=abc&state=xyz"),
    );
    expect(cbRes.status).toBe(404);
  });

  it("enforces R1 age gate, agreement, origin, and rate limit on /start", async () => {
    const statusRes = await googleStatusHandler();
    expect(await statusRes.json()).toEqual({ enabled: true });

    // Valid signin start sets HttpOnly SameSite=Lax path-scoped cookie & S256 params
    const okRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin", deviceKind: "personal" }),
    );
    expect(okRes.status).toBe(200);
    const { url } = (await okRes.json()) as { url: string };
    const authUrl = new URL(url);
    expect(authUrl.origin + authUrl.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authUrl.searchParams.get("client_id")).toBe(TEST_CLIENT_ID);
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/v1/auth/google/callback",
    );
    expect(authUrl.searchParams.get("response_type")).toBe("code");
    expect(authUrl.searchParams.get("scope")).toBe("openid email profile");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("prompt")).toBe("select_account");
    expect(authUrl.searchParams.get("state")).toBeTruthy();
    expect(authUrl.searchParams.get("nonce")).toBeTruthy();
    expect(authUrl.searchParams.get("code_challenge")).toBeTruthy();
    expect(authUrl.searchParams.has("access_type")).toBe(false);
    expect(authUrl.searchParams.has("login_hint")).toBe(false);
    expect(authUrl.searchParams.has("hd")).toBe(false);

    const cookies = getSetCookies(okRes);
    const oauthCookie = cookies.find((c) => c.startsWith("gaps_oauth="));
    expect(oauthCookie).toBeTruthy();
    expect(oauthCookie).toContain("HttpOnly");
    expect(oauthCookie).toContain("SameSite=Lax");
    expect(oauthCookie).toContain("Path=/api/v1/auth/google");

    // Under default open policy, under-18 start succeeds and issues OAuth cookie.
    const minorOpenRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 14,
        birthMonth: 5,
        birthDay: 10,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
      }),
    );
    expect(minorOpenRes.status).toBe(200);
    expect(getSetCookies(minorOpenRes).some((c) => c.startsWith("gaps_oauth="))).toBe(true);

    // Under adult_only policy, under 18 -> 403 PARENT_CONSENT_REQUIRED, zero cookie.
    process.env.LEARNER_AGE_POLICY = "adult_only";
    const minorRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 14,
        birthMonth: 5,
        birthDay: 10,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
      }),
    );
    expect(minorRes.status).toBe(403);
    expect((await minorRes.json()).error.code).toBe("PARENT_CONSENT_REQUIRED");
    expect(getSetCookies(minorRes)).toHaveLength(0);
    delete process.env.LEARNER_AGE_POLICY;

    // No agreement -> 400
    const noAgreeRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 25,
        birthMonth: 5,
        birthDay: 10,
        agreeToTerms: false,
      }),
    );
    expect(noAgreeRes.status).toBe(400);

    // Foreign Origin -> 403 ORIGIN_NOT_ALLOWED
    const foreignRes = await googleStartHandler(
      postJson(
        "/api/v1/auth/google/start",
        { intent: "signin" },
        { Origin: "https://evil.example.com" },
      ),
    );
    expect(foreignRes.status).toBe(403);
    expect((await foreignRes.json()).error.code).toBe("ORIGIN_NOT_ALLOWED");

    // Per-address rate limit: stub 60 allowed, 61st -> 429
    const savedSigninIpMax = process.env.RATE_LIMIT_SIGNIN_IP_MAX;
    process.env.RATE_LIMIT_SIGNIN_IP_MAX = "60";
    try {
      googleStartLimiter.reset();
      for (let i = 0; i < 60; i++) {
        const r = await googleStartHandler(
          postJson(
            "/api/v1/auth/google/start",
            { intent: "signin" },
            { "x-forwarded-for": "203.0.113.9" },
          ),
        );
        expect(r.status).toBe(200);
      }
      const limited = await googleStartHandler(
        postJson(
          "/api/v1/auth/google/start",
          { intent: "signin" },
          { "x-forwarded-for": "203.0.113.9" },
        ),
      );
      expect(limited.status).toBe(429);
      expect((await limited.json()).error.code).toBe("RATE_LIMITED");
    } finally {
      if (savedSigninIpMax === undefined) delete process.env.RATE_LIMIT_SIGNIN_IP_MAX;
      else process.env.RATE_LIMIT_SIGNIN_IP_MAX = savedSigninIpMax;
    }
  });

  it("handles missing/mismatched/expired state cookies, cancelled, and exchange failure without calling Google on bad state", async () => {
    const spy = vi.spyOn(oidcClientModule, "createGoogleOidcClient");

    // 1. Missing cookie -> expired, clear cookie sent, Google not called
    const noCookieRes = await googleCallbackHandler(
      new Request("http://localhost/api/v1/auth/google/callback?code=c1&state=s1"),
    );
    expect(noCookieRes.status).toBe(303);
    expect(noCookieRes.headers.get("location")).toBe("/login?google=expired");
    expect(
      getSetCookies(noCookieRes).some(
        (c) => c.startsWith("gaps_oauth=;") && c.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect(spy).not.toHaveBeenCalled();

    // 2. State mismatch -> expired, Google not called
    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const cookiePair = extractCookiePair(startRes, "gaps_oauth")!;
    const badStateRes = await googleCallbackHandler(
      new Request("http://localhost/api/v1/auth/google/callback?code=c1&state=wrong-state", {
        headers: { cookie: cookiePair },
      }),
    );
    expect(badStateRes.status).toBe(303);
    expect(badStateRes.headers.get("location")).toBe("/login?google=expired");
    expect(spy).not.toHaveBeenCalled();

    // 3. Expired sealed cookie -> expired, Google not called
    const expiredSealed = sealOAuthState(
      {
        v: 1,
        state: "exp-state",
        codeVerifier: "v",
        nonce: "n",
        intent: "signin",
        deviceKind: "personal",
        issuedAt: Date.now() - 11 * 60 * 1000,
      },
      TEST_SESSION_SECRET,
    );
    const expiredRes = await googleCallbackHandler(
      new Request("http://localhost/api/v1/auth/google/callback?code=c1&state=exp-state", {
        headers: { cookie: `gaps_oauth=${expiredSealed}` },
      }),
    );
    expect(expiredRes.status).toBe(303);
    expect(expiredRes.headers.get("location")).toBe("/login?google=expired");
    expect(spy).not.toHaveBeenCalled();

    // 4. User cancelled at Google -> cancelled, clear cookie sent, Google not called
    const cancelRes = await googleCallbackHandler(
      new Request(
        "http://localhost/api/v1/auth/google/callback?error=access_denied&state=exp-state",
        {
          headers: { cookie: cookiePair },
        },
      ),
    );
    expect(cancelRes.status).toBe(303);
    expect(cancelRes.headers.get("location")).toBe("/login?google=cancelled");
    expect(
      getSetCookies(cancelRes).some((c) => c.startsWith("gaps_oauth=;") && c.includes("Max-Age=0")),
    ).toBe(true);
    expect(spy).not.toHaveBeenCalled();

    // 5. Token exchange failure -> failed
    const { url } = (await startRes.json()) as { url: string };
    const authParams = new URL(url).searchParams;
    installFakeGoogleTokenServer({
      sub: "sub_fail",
      email: "fail@example.com",
      nonceFromAuthUrl: authParams.get("nonce")!,
      expectedChallenge: authParams.get("code_challenge")!,
      failExchange: true,
    });
    const failedRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=bad&state=${authParams.get("state")}`,
        { headers: { cookie: cookiePair } },
      ),
    );
    expect(failedRes.status).toBe(303);
    expect(failedRes.headers.get("location")).toBe("/login?google=failed");
    expect(extractCookiePair(failedRes, "gaps_session")).toBeNull();
  });

  it("R4: signin with unknown Google account redirects to /signup?google=no_account without creating rows or sessions", async () => {
    const email = uniqueEmail("unknown_signin");
    const sub = `sub_${uniqueTag()}`;

    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const { url } = (await startRes.json()) as { url: string };
    const params = new URL(url).searchParams;
    const cookiePair = extractCookiePair(startRes, "gaps_oauth")!;

    installFakeGoogleTokenServer({
      sub,
      email,
      nonceFromAuthUrl: params.get("nonce")!,
      expectedChallenge: params.get("code_challenge")!,
      given_name: "Unknown",
    });

    const cbRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=ok&state=${params.get("state")}`,
        { headers: { cookie: cookiePair } },
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("location")).toBe("/signup?google=no_account");
    expect(extractCookiePair(cbRes, "gaps_session")).toBeNull();

    const userRows = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = ${email}`);
    expect(userRows).toHaveLength(0);
    const idRows = await db
      .select()
      .from(userIdentities)
      .where(eq(userIdentities.providerSubject, sub));
    expect(idRows).toHaveLength(0);
  });

  it("creates an adult Google-only learner on signup and signs in again cleanly via identity (sub)", async () => {
    const email = uniqueEmail("google_signup");
    const sub = `sub_${uniqueTag()}`;

    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 24,
        birthMonth: 8,
        birthDay: 20,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        deviceKind: "shared",
      }),
    );
    const { url } = (await startRes.json()) as { url: string };
    const params = new URL(url).searchParams;
    const cookiePair = extractCookiePair(startRes, "gaps_oauth")!;

    installFakeGoogleTokenServer({
      sub,
      email: email.toUpperCase(),
      nonceFromAuthUrl: params.get("nonce")!,
      expectedChallenge: params.get("code_challenge")!,
      given_name: "  Kavya  ",
      name: "Kavya Iyer",
    });

    const cbRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=code_signup&state=${params.get("state")}`,
        { headers: { cookie: cookiePair } },
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("location")).toBe("/welcome");
    const sessionCookie = extractCookiePair(cbRes, "gaps_session");
    expect(sessionCookie).toBeTruthy();

    // Shared device -> 8 hours (28800s) session cookie
    const sessionSetCookie = getSetCookies(cbRes).find((c) => c.startsWith("gaps_session="))!;
    expect(sessionSetCookie).toContain("Max-Age=28800");
    expect(
      getSetCookies(cbRes).some((c) => c.startsWith("gaps_oauth=;") && c.includes("Max-Age=0")),
    ).toBe(true);

    // Check DB state
    const [created] = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = ${email}`);
    expect(created).toBeTruthy();
    createdUserIds.push(created!.id);
    expect(created!.role).toBe("student");
    expect(created!.status).toBe("active");
    expect(created!.orgId).toBeNull();
    expect(created!.cohortId).toBeNull();
    expect(created!.displayName).toBe("Kavya");
    expect(created!.email).toBe(email);
    expect(created!.passwordHash).toBeNull();
    expect(created!.emailVerifiedAt).toBeInstanceOf(Date);
    expect(created!.birthYear).toBe(today.year - 24);
    expect(created!.birthMonth).toBe(8);

    const [identity] = await db
      .select()
      .from(userIdentities)
      .where(eq(userIdentities.userId, created!.id));
    expect(identity).toMatchObject({ provider: "google", providerSubject: sub });

    const [consent] = await db
      .select()
      .from(consentRecords)
      .where(eq(consentRecords.studentId, created!.id));
    expect(consent).toMatchObject({
      scope: "core_learning",
      method: "self_online",
      evidenceRef: formatSignupConsentRef("open"),
      recordedBy: created!.id,
    });

    const [stateRow] = await db
      .select()
      .from(studentState)
      .where(eq(studentState.studentId, created!.id));
    expect(stateRow).toBeTruthy();
    expect(stateRow?.onboardedAt).toBeNull();
    const learnerWorlds = await db.select().from(worlds).where(eq(worlds.studentId, created!.id));
    expect(learnerWorlds).toHaveLength(0);

    // Session authenticates GET /api/v1/me
    const meRes = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie: sessionCookie! } }),
    );
    expect(meRes.status).toBe(200);

    // Email/password login gets 401; duplicate email signup gets 409 EMAIL_TAKEN
    const pwRes = await learnerLoginHandler(
      postJson("/api/v1/auth/login", { email, password: "anything-at-all" }),
    );
    expect(pwRes.status).toBe(401);

    const dupRes = await signupHandler(
      postJson("/api/v1/auth/signup", {
        displayName: "Kavya",
        email,
        password: "valid-password",
        birthYear: today.year - 24,
        birthMonth: 8,
        birthDay: 20,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
      }),
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).error.code).toBe("EMAIL_TAKEN");

    // Once onboarded, subsequent sign-in via Google goes straight to /home and clears password lock
    await db
      .update(studentState)
      .set({ onboardedAt: new Date() })
      .where(eq(studentState.studentId, created!.id));
    await db
      .update(users)
      .set({ failedLogins: 4, lockedUntil: new Date(Date.now() + 60_000) })
      .where(eq(users.id, created!.id));

    vi.restoreAllMocks();
    const start2 = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const params2 = new URL(((await start2.json()) as { url: string }).url).searchParams;
    const cookie2 = extractCookiePair(start2, "gaps_oauth")!;
    installFakeGoogleTokenServer({
      sub,
      email: "changed-email@gmail.com", // R3: matched by sub, not email!
      nonceFromAuthUrl: params2.get("nonce")!,
      expectedChallenge: params2.get("code_challenge")!,
      given_name: "Kavya",
    });

    const cb2 = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=code_2&state=${params2.get("state")}`,
        { headers: { cookie: cookie2 } },
      ),
    );
    expect(cb2.status).toBe(303);
    expect(cb2.headers.get("location")).toBe("/home");
    expect(extractCookiePair(cb2, "gaps_session")).toBeTruthy();

    const [afterSignIn] = await db.select().from(users).where(eq(users.id, created!.id));
    expect(afterSignIn!.failedLogins).toBe(0);
    expect(afterSignIn!.lockedUntil).toBeNull();
  });

  it("R6: linking Google to unverified email+password learner clears password, revokes prior sessions, and writes audit_log", async () => {
    const email = uniqueEmail("pre_takeover");
    const sub = `sub_${uniqueTag()}`;
    const signupRes = await signupHandler(
      postJson("/api/v1/auth/signup", {
        displayName: "Vikram",
        email,
        password: "initial-password-123",
        birthYear: today.year - 28,
        birthMonth: 3,
        birthDay: 12,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
      }),
    );
    expect(signupRes.status).toBe(201);
    const oldCookie = extractCookiePair(signupRes, "gaps_session")!;
    const signupJson = (await signupRes.json()) as { user: { id: string } };
    createdUserIds.push(signupJson.user.id);

    // Confirm old session works before linking
    const meBefore = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie: oldCookie } }),
    );
    expect(meBefore.status).toBe(200);

    // Now attacker-or-real-owner links via Google on unverified email
    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const params = new URL(((await startRes.json()) as { url: string }).url).searchParams;
    const oauthCookie = extractCookiePair(startRes, "gaps_oauth")!;
    installFakeGoogleTokenServer({
      sub,
      email: email.toUpperCase(),
      nonceFromAuthUrl: params.get("nonce")!,
      expectedChallenge: params.get("code_challenge")!,
      given_name: "Vikram",
    });

    const cbRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=code_link&state=${params.get("state")}`,
        { headers: { cookie: oauthCookie } },
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("location")).toBe("/welcome");
    const newCookie = extractCookiePair(cbRes, "gaps_session")!;
    expect(newCookie).toBeTruthy();
    expect(newCookie).not.toBe(oldCookie);

    const [updated] = await db.select().from(users).where(eq(users.id, signupJson.user.id));
    expect(updated!.emailVerifiedAt).toBeInstanceOf(Date);
    expect(updated!.passwordHash).toBeNull();

    // Old session revoked -> /me 401
    const meOldAfter = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie: oldCookie } }),
    );
    expect(meOldAfter.status).toBe(401);

    // Old password -> 401
    const pwAfter = await learnerLoginHandler(
      postJson("/api/v1/auth/login", { email, password: "initial-password-123" }),
    );
    expect(pwAfter.status).toBe(401);

    // audit_log row exists
    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, signupJson.user.id), eq(auditLog.action, "google_linked")));
    expect(logs).toHaveLength(1);
    expect(logs[0]!.metadata).toEqual({ passwordCleared: true });

    // New session works
    const meNewAfter = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie: newCookie } }),
    );
    expect(meNewAfter.status).toBe(200);
  });

  it("R6 already-verified branch: links without clearing password, revoking sessions, or auditing", async () => {
    const email = uniqueEmail("already_verified");
    const sub = `sub_${uniqueTag()}`;
    const signupRes = await signupHandler(
      postJson("/api/v1/auth/signup", {
        displayName: "Tara",
        email,
        password: "verified-password-123",
        birthYear: today.year - 23,
        birthMonth: 1,
        birthDay: 9,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
      }),
    );
    expect(signupRes.status).toBe(201);
    const oldCookie = extractCookiePair(signupRes, "gaps_session")!;
    const { user } = (await signupRes.json()) as { user: { id: string } };
    createdUserIds.push(user.id);

    // Pre-mark emailVerifiedAt so R6 takes the verified just-link path
    await db
      .update(users)
      .set({ emailVerifiedAt: new Date("2026-10-01T00:00:00Z") })
      .where(eq(users.id, user.id));

    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const params = new URL(((await startRes.json()) as { url: string }).url).searchParams;
    const oauthCookie = extractCookiePair(startRes, "gaps_oauth")!;
    installFakeGoogleTokenServer({
      sub,
      email,
      nonceFromAuthUrl: params.get("nonce")!,
      expectedChallenge: params.get("code_challenge")!,
      given_name: "Tara",
    });

    const cbRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=code_verified&state=${params.get("state")}`,
        { headers: { cookie: oauthCookie } },
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("location")).toBe("/welcome");

    const [updated] = await db.select().from(users).where(eq(users.id, user.id));
    expect(updated!.passwordHash).toBeTruthy();

    // Old session remains active & password still signs in cleanly
    const meOld = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie: oldCookie } }),
    );
    expect(meOld.status).toBe(200);
    const pwLogin = await learnerLoginHandler(
      postJson("/api/v1/auth/login", { email, password: "verified-password-123" }),
    );
    expect(pwLogin.status).toBe(200);

    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, user.id), eq(auditLog.action, "google_linked")));
    expect(logs).toHaveLength(0);
  });

  it("R2 & role checks: refuses staff/teacher emails, deleted users, and identities on non-student users", async () => {
    // 1. Existing teacher matched by email -> /login?google=staff_account, nothing written
    const teacherStart = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const tParams = new URL(((await teacherStart.json()) as { url: string }).url).searchParams;
    const tCookie = extractCookiePair(teacherStart, "gaps_oauth")!;
    const teacherSub = `sub_teacher_${uniqueTag()}`;
    installFakeGoogleTokenServer({
      sub: teacherSub,
      email: "teacher@demo.gaps",
      nonceFromAuthUrl: tParams.get("nonce")!,
      expectedChallenge: tParams.get("code_challenge")!,
      given_name: "Teacher",
    });

    const tCb = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=c_t&state=${tParams.get("state")}`,
        { headers: { cookie: tCookie } },
      ),
    );
    expect(tCb.status).toBe(303);
    expect(tCb.headers.get("location")).toBe("/login?google=staff_account");
    expect(extractCookiePair(tCb, "gaps_session")).toBeNull();
    expect(
      await db.select().from(userIdentities).where(eq(userIdentities.providerSubject, teacherSub)),
    ).toHaveLength(0);

    // 2. Identity manually attached to non-student -> /login?google=failed, no session
    vi.restoreAllMocks();
    const [teacher] = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = 'teacher@demo.gaps'`);
    const forcedSub = `sub_forced_teacher_${uniqueTag()}`;
    const forcedId = `idn_${Date.now()}`;
    await db.insert(userIdentities).values({
      id: forcedId,
      userId: teacher!.id,
      provider: "google",
      providerSubject: forcedSub,
    });
    try {
      const fStart = await googleStartHandler(
        postJson("/api/v1/auth/google/start", { intent: "signin" }),
      );
      const fParams = new URL(((await fStart.json()) as { url: string }).url).searchParams;
      const fCookie = extractCookiePair(fStart, "gaps_oauth")!;
      installFakeGoogleTokenServer({
        sub: forcedSub,
        email: "teacher@demo.gaps",
        nonceFromAuthUrl: fParams.get("nonce")!,
        expectedChallenge: fParams.get("code_challenge")!,
      });
      const fCb = await googleCallbackHandler(
        new Request(
          `http://localhost/api/v1/auth/google/callback?code=c_f&state=${fParams.get("state")}`,
          { headers: { cookie: fCookie } },
        ),
      );
      expect(fCb.status).toBe(303);
      expect(fCb.headers.get("location")).toBe("/login?google=failed");
      expect(extractCookiePair(fCb, "gaps_session")).toBeNull();
    } finally {
      await db.delete(userIdentities).where(eq(userIdentities.id, forcedId));
    }

    // 3. Deleted user matched by email -> /login?google=failed, nothing written
    vi.restoreAllMocks();
    const delEmail = uniqueEmail("deleted_user");
    const delId = `stu_del_${Date.now()}`;
    createdUserIds.push(delId);
    await db.insert(users).values({
      id: delId,
      role: "student",
      displayName: "Deleted Learner",
      email: delEmail,
      status: "deleted",
      deletedAt: new Date(),
    });
    const delStart = await googleStartHandler(
      postJson("/api/v1/auth/google/start", { intent: "signin" }),
    );
    const dParams = new URL(((await delStart.json()) as { url: string }).url).searchParams;
    const dCookie = extractCookiePair(delStart, "gaps_oauth")!;
    const delSub = `sub_del_${uniqueTag()}`;
    installFakeGoogleTokenServer({
      sub: delSub,
      email: delEmail,
      nonceFromAuthUrl: dParams.get("nonce")!,
      expectedChallenge: dParams.get("code_challenge")!,
    });
    const dCb = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=c_d&state=${dParams.get("state")}`,
        { headers: { cookie: dCookie } },
      ),
    );
    expect(dCb.status).toBe(303);
    expect(dCb.headers.get("location")).toBe("/login?google=failed");
    expect(extractCookiePair(dCb, "gaps_session")).toBeNull();
    expect(
      await db.select().from(userIdentities).where(eq(userIdentities.providerSubject, delSub)),
    ).toHaveLength(0);
    expect(await db.select().from(authSessions).where(eq(authSessions.userId, delId))).toHaveLength(
      0,
    );
  });

  it("allows under-18 Google sign-up end to end under open policy and enforces policy on callback", async () => {
    const minorEmail = uniqueEmail("minor_google_open");
    const minorSub = `sub_minor_open_${uniqueTag()}`;
    const startRes = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 15,
        birthMonth: 5,
        birthDay: 14,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
        deviceKind: "personal",
      }),
    );
    expect(startRes.status).toBe(200);
    const params = new URL(((await startRes.json()) as { url: string }).url).searchParams;
    const oauthCookie = extractCookiePair(startRes, "gaps_oauth")!;

    installFakeGoogleTokenServer({
      sub: minorSub,
      email: minorEmail,
      nonceFromAuthUrl: params.get("nonce")!,
      expectedChallenge: params.get("code_challenge")!,
      given_name: "Aarohi",
    });

    const cbRes = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=c_minor_ok&state=${params.get("state")}`,
        { headers: { cookie: oauthCookie } },
      ),
    );
    expect(cbRes.status).toBe(303);
    expect(cbRes.headers.get("location")).toBe("/welcome");
    expect(extractCookiePair(cbRes, "gaps_session")).toBeTruthy();

    const [createdMinor] = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = ${minorEmail}`);
    expect(createdMinor).toBeTruthy();
    createdUserIds.push(createdMinor!.id);
    expect(createdMinor!.birthYear).toBe(today.year - 15);
    expect(createdMinor!.cohortId).toBeNull();

    const [minorConsent] = await db
      .select()
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, createdMinor!.id),
          eq(consentRecords.scope, "core_learning"),
        ),
      );
    expect(minorConsent?.evidenceRef).toBe(formatSignupConsentRef("open"));

    // Defense-in-depth: if policy flips to adult_only before callback returns, callback refuses.
    vi.restoreAllMocks();
    const start2 = await googleStartHandler(
      postJson("/api/v1/auth/google/start", {
        intent: "signup",
        birthYear: today.year - 15,
        birthMonth: 5,
        birthDay: 14,
        agreeToTerms: true,
        privacyVersion: "launch-2026-12",
        termsVersion: "launch-2026-12",
        parentAck: true,
      }),
    );
    const params2 = new URL(((await start2.json()) as { url: string }).url).searchParams;
    const oauthCookie2 = extractCookiePair(start2, "gaps_oauth")!;
    const blockedEmail = uniqueEmail("minor_flipped");
    installFakeGoogleTokenServer({
      sub: `sub_flipped_${uniqueTag()}`,
      email: blockedEmail,
      nonceFromAuthUrl: params2.get("nonce")!,
      expectedChallenge: params2.get("code_challenge")!,
    });

    process.env.LEARNER_AGE_POLICY = "adult_only";
    const blockedCb = await googleCallbackHandler(
      new Request(
        `http://localhost/api/v1/auth/google/callback?code=c_minor_flip&state=${params2.get("state")}`,
        { headers: { cookie: oauthCookie2 } },
      ),
    );
    expect(blockedCb.status).toBe(303);
    expect(blockedCb.headers.get("location")).toBe("/login?google=failed");
    expect(extractCookiePair(blockedCb, "gaps_session")).toBeNull();
    expect(
      await db
        .select()
        .from(users)
        .where(sql`LOWER(${users.email}) = ${blockedEmail}`),
    ).toHaveLength(0);
  });
});
