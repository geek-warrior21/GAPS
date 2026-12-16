import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  and,
  closeSqlClients,
  consentRecords,
  eq,
  getDb,
  seedDatabase,
  sql,
  syncContent,
  users,
} from "@gaps/db";
import {
  DEFAULT_PRIVACY_VERSION,
  DEFAULT_TERMS_VERSION,
  formatParentAckConsentRef,
  formatPrivacyConsentRef,
  formatSignupConsentRef,
  formatTermsConsentRef,
  todayInKolkata,
} from "@gaps/contracts";
import { POST as signupHandler } from "@/app/api/v1/auth/signup/route";
import { GET as signupPolicyHandler } from "@/app/api/v1/auth/signup/policy/route";
import { POST as learnerLoginHandler } from "@/app/api/v1/auth/login/route";
import { GET as meHandler } from "@/app/api/v1/me/route";
import { POST as legalAcceptHandler } from "@/app/api/v1/me/legal-accept/route";
import { GET as homeHandler } from "@/app/api/v1/home/route";
import { GET as welcomeHandler } from "@/app/api/v1/welcome/route";
import { POST as welcomeLevelHandler } from "@/app/api/v1/welcome/level/route";
import { POST as welcomeCompleteHandler } from "@/app/api/v1/welcome/complete/route";
import { POST as worldsPostHandler } from "@/app/api/v1/worlds/route";
import { POST as startSessionHandler } from "@/app/api/v1/sessions/start/route";
import { POST as feedbackHandler } from "@/app/api/v1/feedback/route";
import { GET as adminFeedbackHandler } from "@/app/api/v1/admin/feedback/route";
import { resetLearnerAgePolicyWarnings } from "./auth/age-policy";
import { learnerLoginLimiter, signupLimiter } from "./auth/rate-limit";
import { createAuthSession } from "./auth/session";

const today = todayInKolkata();
const uniqueEmail = (label: string) =>
  `${label}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@learner.test`;

function adultBody(email: string, overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Riya",
    email,
    password: "learning is fun",
    birthYear: today.year - 25,
    birthMonth: 6,
    birthDay: 15,
    agreeToTerms: true,
    privacyVersion: DEFAULT_PRIVACY_VERSION,
    termsVersion: DEFAULT_TERMS_VERSION,
    parentAck: true,
    ...overrides,
  };
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function sessionCookie(res: Response): string {
  const header = res.headers.get("Set-Cookie") ?? "";
  const match = /gaps_session=([^;]+)/.exec(header);
  if (!match?.[1]) throw new Error("No session cookie set");
  return `gaps_session=${match[1]}`;
}

describe("Learner sign-up and email login", () => {
  const db = getDb();
  const savedPolicy = process.env.LEARNER_AGE_POLICY;

  beforeAll(async () => {
    await syncContent(db);
    await seedDatabase(db);
  });

  beforeEach(() => {
    delete process.env.LEARNER_AGE_POLICY;
    resetLearnerAgePolicyWarnings();
    signupLimiter.reset();
    learnerLoginLimiter.reset();
  });

  afterEach(() => {
    resetLearnerAgePolicyWarnings();
    if (savedPolicy === undefined) delete process.env.LEARNER_AGE_POLICY;
    else process.env.LEARNER_AGE_POLICY = savedPolicy;
  });

  afterAll(async () => {
    await closeSqlClients();
  });

  it("reports the active signup policy and fails closed on unknown values", async () => {
    const openRes = await signupPolicyHandler();
    expect(openRes.status).toBe(200);
    expect(openRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await openRes.json()).toEqual({
      policy: "open",
      signupMode: "open",
      privacyVersion: DEFAULT_PRIVACY_VERSION,
      termsVersion: DEFAULT_TERMS_VERSION,
      pilotParentAck: true,
      privacyContactEmail: null,
    });

    process.env.LEARNER_AGE_POLICY = "adult_only";
    expect(await (await signupPolicyHandler()).json()).toEqual({
      policy: "adult_only",
      signupMode: "open",
      privacyVersion: DEFAULT_PRIVACY_VERSION,
      termsVersion: DEFAULT_TERMS_VERSION,
      pilotParentAck: true,
      privacyContactEmail: null,
    });

    process.env.LEARNER_AGE_POLICY = "invalid_policy";
    expect(await (await signupPolicyHandler()).json()).toEqual({
      policy: "adult_only",
      signupMode: "open",
      privacyVersion: DEFAULT_PRIVACY_VERSION,
      termsVersion: DEFAULT_TERMS_VERSION,
      pilotParentAck: true,
      privacyContactEmail: null,
    });
  });

  it("under adult_only or unknown policy, refuses learners under 18 without storing anything", async () => {
    for (const policyValue of ["adult_only", "unexpected_mode"]) {
      process.env.LEARNER_AGE_POLICY = policyValue;
      const email = uniqueEmail(`minor_${policyValue}`);
      const res = await signupHandler(
        post("/api/v1/auth/signup", adultBody(email, { birthYear: today.year - 15 })),
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("PARENT_CONSENT_REQUIRED");
      expect(res.headers.get("Set-Cookie")).toBeNull();

      const rows = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`LOWER(${users.email}) = ${email}`);
      expect(rows).toHaveLength(0);
    }
  });

  it("allows minors to sign up under the default open policy and records open consent ref", async () => {
    const email = uniqueEmail("minor_open");
    const res = await signupHandler(
      post("/api/v1/auth/signup", adultBody(email, { birthYear: today.year - 15 })),
    );
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.user).toMatchObject({
      role: "student",
      status: "active",
      email,
      cohortId: null,
      consents: ["core_learning", "privacy_notice", "terms_of_use", "parent_ack"],
    });
    const [consent] = await db
      .select()
      .from(consentRecords)
      .where(
        and(eq(consentRecords.studentId, body.user.id), eq(consentRecords.scope, "core_learning")),
      );
    expect(consent?.evidenceRef).toBe(formatSignupConsentRef("open"));

    const cookie = sessionCookie(res);
    const homeRes = await homeHandler(
      new Request("http://localhost/api/v1/home", { headers: { cookie } }),
    );
    expect(homeRes.status).toBe(200);
  });

  it("creates an active learner with no class, self consent and a salted password", async () => {
    const email = uniqueEmail("adult");
    const res = await signupHandler(post("/api/v1/auth/signup", adultBody(email)));
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.sessionToken).toBeUndefined();
    expect(body.user).toMatchObject({
      role: "student",
      status: "active",
      email,
      cohortId: null,
      consents: ["core_learning", "privacy_notice", "terms_of_use"],
    });
    expect(res.headers.get("Set-Cookie")).toContain("HttpOnly");

    const [row] = await db.select().from(users).where(eq(users.id, body.user.id));
    expect(row?.passwordHash?.startsWith("scrypt$")).toBe(true);
    expect(row?.birthYear).toBe(today.year - 25);
    expect(row?.birthMonth).toBe(6);
    expect(row?.orgId).toBeNull();

    const [consent] = await db
      .select()
      .from(consentRecords)
      .where(
        and(eq(consentRecords.studentId, body.user.id), eq(consentRecords.scope, "core_learning")),
      );
    expect(consent?.method).toBe("self_online");
    expect(consent?.recordedBy).toBe(body.user.id);
    expect(consent?.evidenceRef).toBe(formatSignupConsentRef("open"));

    // The new session works and passes the learning consent gate.
    const cookie = sessionCookie(res);
    const meRes = await meHandler(
      new Request("http://localhost/api/v1/me", { headers: { cookie } }),
    );
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).user.email).toBe(email);
    const homeRes = await homeHandler(
      new Request("http://localhost/api/v1/home", { headers: { cookie } }),
    );
    expect(homeRes.status).toBe(200);
  });

  it("enforces the 18th birthday boundary under adult_only and permits both under open", async () => {
    const tomorrow = new Date(Date.UTC(today.year - 18, today.month - 1, today.day + 1));

    process.env.LEARNER_AGE_POLICY = "adult_only";
    const todayAdultEmail = uniqueEmail("eighteen_adult_only");
    const todayAdultRes = await signupHandler(
      post(
        "/api/v1/auth/signup",
        adultBody(todayAdultEmail, {
          birthYear: today.year - 18,
          birthMonth: today.month,
          birthDay: today.day,
        }),
      ),
    );
    expect(todayAdultRes.status).toBe(201);
    const todayAdultBody = await todayAdultRes.json();
    const [adultOnlyConsent] = await db
      .select()
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.studentId, todayAdultBody.user.id),
          eq(consentRecords.scope, "core_learning"),
        ),
      );
    expect(adultOnlyConsent?.evidenceRef).toBe(formatSignupConsentRef("adult_only"));

    const tomorrowAdultOnly = adultBody(uniqueEmail("almost_adult_only"), {
      birthYear: tomorrow.getUTCFullYear(),
      birthMonth: tomorrow.getUTCMonth() + 1,
      birthDay: tomorrow.getUTCDate(),
    });
    expect((await signupHandler(post("/api/v1/auth/signup", tomorrowAdultOnly))).status).toBe(403);

    process.env.LEARNER_AGE_POLICY = "open";
    const tomorrowOpen = adultBody(uniqueEmail("almost_open"), {
      birthYear: tomorrow.getUTCFullYear(),
      birthMonth: tomorrow.getUTCMonth() + 1,
      birthDay: tomorrow.getUTCDate(),
    });
    expect((await signupHandler(post("/api/v1/auth/signup", tomorrowOpen))).status).toBe(201);
  });

  it("refuses a second account for the same email, whatever its case", async () => {
    const email = uniqueEmail("twice");
    expect((await signupHandler(post("/api/v1/auth/signup", adultBody(email)))).status).toBe(201);
    const again = await signupHandler(post("/api/v1/auth/signup", adultBody(email.toUpperCase())));
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe("EMAIL_TAKEN");
  });

  it("rejects invalid sign-up input with 400", async () => {
    const email = uniqueEmail("invalid");
    const noAgreement = await signupHandler(
      post("/api/v1/auth/signup", adultBody(email, { agreeToTerms: false })),
    );
    expect(noAgreement.status).toBe(400);
    const impossibleDate = await signupHandler(
      post("/api/v1/auth/signup", adultBody(email, { birthMonth: 2, birthDay: 30 })),
    );
    expect(impossibleDate.status).toBe(400);
    const notJson = await signupHandler(
      new Request("http://localhost/api/v1/auth/signup", { method: "POST", body: "{" }),
    );
    expect(notJson.status).toBe(400);
  });

  it("signs in with email and password, with one generic answer for any mismatch", async () => {
    const email = uniqueEmail("login");
    await signupHandler(post("/api/v1/auth/signup", adultBody(email)));

    const ok = await learnerLoginHandler(
      post("/api/v1/auth/login", { email: email.toUpperCase(), password: "learning is fun" }),
    );
    expect(ok.status).toBe(200);
    const okBody = await ok.json();
    expect(okBody.sessionToken).toBeUndefined();
    expect(okBody.user.consents).toContain("core_learning");
    expect(ok.headers.get("Set-Cookie")).toContain("gaps_session=");

    const badPassword = await learnerLoginHandler(
      post("/api/v1/auth/login", { email, password: "not my password" }),
    );
    const unknownEmail = await learnerLoginHandler(
      post("/api/v1/auth/login", { email: uniqueEmail("nobody"), password: "whatever1" }),
    );
    expect(badPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect((await badPassword.json()).error).toEqual((await unknownEmail.json()).error);
  });

  it("locks after 5 misses, and an expired lock starts the count again", async () => {
    const email = uniqueEmail("lockout");
    const signup = await signupHandler(post("/api/v1/auth/signup", adultBody(email)));
    const userId = (await signup.json()).user.id as string;
    const miss = () =>
      learnerLoginHandler(post("/api/v1/auth/login", { email, password: "not my password" }));

    for (let i = 0; i < 4; i++) expect((await miss()).status).toBe(401);
    expect((await miss()).status).toBe(423);
    const locked = await learnerLoginHandler(
      post("/api/v1/auth/login", { email, password: "learning is fun" }),
    );
    expect(locked.status).toBe(423);

    // Let the lock run out.
    await db
      .update(users)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(users.id, userId));
    expect((await miss()).status).toBe(401);
    const recovered = await learnerLoginHandler(
      post("/api/v1/auth/login", { email, password: "learning is fun" }),
    );
    expect(recovered.status).toBe(200);
    const [row] = await db.select().from(users).where(eq(users.id, userId));
    expect(row?.status).toBe("active");
    expect(row?.failedLogins).toBe(0);
  });

  it("email login is for learners only: teacher and staff accounts get the generic answer", async () => {
    const teacher = await learnerLoginHandler(
      post("/api/v1/auth/login", { email: "teacher@demo.gaps", password: "TeacherDemo2026!" }),
    );
    expect(teacher.status).toBe(401);
    const staff = await learnerLoginHandler(
      post("/api/v1/auth/login", { email: "admin@demo.gaps", password: "AdminDemo2026!" }),
    );
    expect(staff.status).toBe(401);
  });

  it("refuses requests sent from another site", async () => {
    const fromElsewhere = { origin: "https://evil.example" };
    const signup = await signupHandler(
      post("/api/v1/auth/signup", adultBody(uniqueEmail("csrf")), fromElsewhere),
    );
    expect(signup.status).toBe(403);
    expect((await signup.json()).error.code).toBe("ORIGIN_NOT_ALLOWED");
    const login = await learnerLoginHandler(
      post("/api/v1/auth/login", { email: "x@y.co", password: "whatever1" }, fromElsewhere),
    );
    expect(login.status).toBe(403);

    const sameSite = await signupHandler(
      post("/api/v1/auth/signup", adultBody(uniqueEmail("same")), { origin: "http://localhost" }),
    );
    expect(sameSite.status).toBe(201);
  });

  it("limits sign-up attempts per network address and per account with the same generic copy", async () => {
    const savedIpMax = process.env.RATE_LIMIT_SIGNUP_IP_MAX;
    process.env.RATE_LIMIT_SIGNUP_IP_MAX = "30";
    try {
      process.env.LEARNER_AGE_POLICY = "adult_only";
      const headers = { "x-forwarded-for": "198.51.100.23" };
      for (let i = 0; i < 30; i++) {
        const minor = adultBody(uniqueEmail(`limit-${i}`), { birthYear: today.year - 12 });
        expect((await signupHandler(post("/api/v1/auth/signup", minor, headers))).status).toBe(403);
      }
      const limitedIp = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("limit-ip"), { birthYear: today.year - 12 }),
          headers,
        ),
      );
      expect(limitedIp.status).toBe(429);
      const limitedIpJson = (await limitedIp.json()) as {
        error: { code: string; message: string };
      };
      expect(limitedIpJson.error.code).toBe("RATE_LIMITED");

      const otherAddress = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("limit-other"), { birthYear: today.year - 12 }),
          { "x-forwarded-for": "198.51.100.99" },
        ),
      );
      expect(otherAddress.status).toBe(403);

      // Same email from varying IPs hits the per-account limit with identical message.
      const repeatEmail = uniqueEmail("acct-limit");
      for (let i = 0; i < 5; i++) {
        const minor = adultBody(repeatEmail, { birthYear: today.year - 12 });
        const res = await signupHandler(
          post("/api/v1/auth/signup", minor, { "x-forwarded-for": `198.51.101.${10 + i}` }),
        );
        expect(res.status).toBe(403);
      }
      const limitedAcct = await signupHandler(
        post("/api/v1/auth/signup", adultBody(repeatEmail, { birthYear: today.year - 12 }), {
          "x-forwarded-for": "198.51.101.99",
        }),
      );
      expect(limitedAcct.status).toBe(429);
      const limitedAcctJson = (await limitedAcct.json()) as {
        error: { code: string; message: string };
      };
      expect(limitedAcctJson.error.code).toBe("RATE_LIMITED");
      expect(limitedAcctJson.error.message).toBe(limitedIpJson.error.message);
      expect(limitedAcctJson.error.message).toBe("Please wait a few minutes and try again.");
    } finally {
      if (savedIpMax === undefined) delete process.env.RATE_LIMIT_SIGNUP_IP_MAX;
      else process.env.RATE_LIMIT_SIGNUP_IP_MAX = savedIpMax;
    }
  });

  it("requires current privacy/terms versions and under-18 parent acknowledgment, and supports version-bump re-accept", async () => {
    const savedParentAck = process.env.PILOT_PARENT_ACK;
    const savedPrivacyVer = process.env.PRIVACY_VERSION;
    const savedTermsVer = process.env.TERMS_VERSION;
    try {
      process.env.LEARNER_AGE_POLICY = "open";
      process.env.PILOT_PARENT_ACK = "true";

      // 1. Stale/missing legal version fails
      const staleRes = await signupHandler(
        post("/api/v1/auth/signup", adultBody(uniqueEmail("stale"), { privacyVersion: "old-v0" })),
      );
      expect(staleRes.status).toBe(400);
      expect((await staleRes.json()).error.code).toBe("LEGAL_VERSION_REQUIRED");

      // 2. Under 18 without parentAck fails when PILOT_PARENT_ACK=true
      const minorNoAckRes = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("minor_no_ack"), {
            birthYear: today.year - 14,
            parentAck: false,
          }),
        ),
      );
      expect(minorNoAckRes.status).toBe(400);
      expect((await minorNoAckRes.json()).error.code).toBe("PARENT_ACK_REQUIRED");

      // 3. Under 18 with parentAck + current versions succeeds and stores all consent_records
      const minorOkRes = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("minor_ok"), {
            birthYear: today.year - 14,
            parentAck: true,
          }),
        ),
      );
      expect(minorOkRes.status).toBe(201);
      const minorOkBody = (await minorOkRes.json()) as { user: { id: string } };
      const cookie = sessionCookie(minorOkRes);

      const storedConsents = await db
        .select()
        .from(consentRecords)
        .where(eq(consentRecords.studentId, minorOkBody.user.id));
      expect(storedConsents.find((c) => c.scope === "privacy_notice")?.evidenceRef).toBe(
        formatPrivacyConsentRef(DEFAULT_PRIVACY_VERSION),
      );
      expect(storedConsents.find((c) => c.scope === "terms_of_use")?.evidenceRef).toBe(
        formatTermsConsentRef(DEFAULT_TERMS_VERSION),
      );
      expect(storedConsents.find((c) => c.scope === "parent_ack")?.evidenceRef).toBe(
        formatParentAckConsentRef(DEFAULT_PRIVACY_VERSION),
      );

      // 4. Bump versions -> /api/v1/me flags needsAcceptance -> /api/v1/me/legal-accept clears it
      process.env.PRIVACY_VERSION = "pilot-2027-01";
      process.env.TERMS_VERSION = "pilot-2027-01";
      const meStale = await meHandler(
        new Request("http://localhost/api/v1/me", { headers: { cookie } }),
      );
      const meStaleJson = (await meStale.json()) as {
        user: { legal?: { needsAcceptance: boolean; requiresParentAck: boolean } };
      };
      expect(meStaleJson.user.legal?.needsAcceptance).toBe(true);
      expect(meStaleJson.user.legal?.requiresParentAck).toBe(true);

      const acceptRes = await legalAcceptHandler(
        post(
          "/api/v1/me/legal-accept",
          { privacyVersion: "pilot-2027-01", termsVersion: "pilot-2027-01", parentAck: true },
          { cookie },
        ),
      );
      expect(acceptRes.status).toBe(200);
      const acceptJson = (await acceptRes.json()) as { legal: { needsAcceptance: boolean } };
      expect(acceptJson.legal.needsAcceptance).toBe(false);
    } finally {
      if (savedParentAck === undefined) delete process.env.PILOT_PARENT_ACK;
      else process.env.PILOT_PARENT_ACK = savedParentAck;
      if (savedPrivacyVer === undefined) delete process.env.PRIVACY_VERSION;
      else process.env.PRIVACY_VERSION = savedPrivacyVer;
      if (savedTermsVer === undefined) delete process.env.TERMS_VERSION;
      else process.env.TERMS_VERSION = savedTermsVer;
    }
  });

  it("lets a learner submit feedback, blocks learners from reading admin feedback, and serves staff + CSV safely", async () => {
    const email = uniqueEmail("feedback");
    const signupRes = await signupHandler(post("/api/v1/auth/signup", adultBody(email)));
    expect(signupRes.status).toBe(201);
    const learnerCookie = sessionCookie(signupRes);

    const submitRes = await feedbackHandler(
      post(
        "/api/v1/feedback",
        { rating: 4, note: '=SUM(1,2) "ok"', route: "/profile" },
        { cookie: learnerCookie },
      ),
    );
    expect(submitRes.status).toBe(201);
    const submitJson = (await submitRes.json()) as { ok: boolean; id: string };
    expect(submitJson.ok).toBe(true);
    expect(submitJson.id.startsWith("fbk_")).toBe(true);

    // Learner cannot read staff feedback
    const forbiddenRes = await adminFeedbackHandler(
      new Request("http://localhost/api/v1/admin/feedback", {
        headers: { cookie: learnerCookie },
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    // Staff can list and export CSV (with formula prefix escaped)
    const staffToken = (await createAuthSession("usr_01J00000000000000000000002", "personal", db))
      .token;
    const staffCookie = `gaps_session=${staffToken}`;

    const staffListRes = await adminFeedbackHandler(
      new Request("http://localhost/api/v1/admin/feedback?rating=4", {
        headers: { cookie: staffCookie },
      }),
    );
    expect(staffListRes.status).toBe(200);
    const staffListJson = (await staffListRes.json()) as {
      items: Array<{ id: string; rating: number; note: string | null; route: string }>;
    };
    expect(staffListJson.items.some((i) => i.id === submitJson.id && i.rating === 4)).toBe(true);

    const csvRes = await adminFeedbackHandler(
      new Request("http://localhost/api/v1/admin/feedback?rating=4&format=csv", {
        headers: { cookie: staffCookie },
      }),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain('\'=SUM(1,2) ""ok""');
  });

  it("scopes the /api/v1/home dashboard strictly to the signed-in learner and refuses signed-out callers", async () => {
    const anonRes = await homeHandler(new Request("http://localhost/api/v1/home"));
    expect(anonRes.status).toBe(401);

    const signupA = await signupHandler(
      post("/api/v1/auth/signup", adultBody(uniqueEmail("dash-a"), { birthYear: today.year - 14 })),
    );
    const signupB = await signupHandler(
      post("/api/v1/auth/signup", adultBody(uniqueEmail("dash-b"), { birthYear: today.year - 14 })),
    );
    expect(signupA.status).toBe(201);
    expect(signupB.status).toBe(201);
    const cookieA = sessionCookie(signupA);
    const cookieB = sessionCookie(signupB);
    const idA = ((await signupA.json()) as { user: { id: string } }).user.id;
    const idB = ((await signupB.json()) as { user: { id: string } }).user.id;

    const welcomeA = (await (
      await welcomeHandler(
        new Request("http://localhost/api/v1/welcome", { headers: { cookie: cookieA } }),
      )
    ).json()) as { suggestions: Array<{ courseId: string }> };
    const courseA = welcomeA.suggestions[0]!.courseId;
    const courseB = welcomeA.suggestions[1]?.courseId ?? courseA;

    const worldARes = await worldsPostHandler(
      post("/api/v1/worlds", { courseId: courseA, origin: "browsed" }, { cookie: cookieA }),
    );
    const worldBRes = await worldsPostHandler(
      post("/api/v1/worlds", { courseId: courseB, origin: "browsed" }, { cookie: cookieB }),
    );
    expect(worldARes.status).toBe(201);
    expect(worldBRes.status).toBe(201);
    const worldAId = ((await worldARes.json()) as { world: { id: string } }).world.id;
    const worldBId = ((await worldBRes.json()) as { world: { id: string } }).world.id;

    const homeARes = await homeHandler(
      new Request("http://localhost/api/v1/home", { headers: { cookie: cookieA } }),
    );
    const homeBRes = await homeHandler(
      new Request("http://localhost/api/v1/home", { headers: { cookie: cookieB } }),
    );
    expect(homeARes.status).toBe(200);
    expect(homeBRes.status).toBe(200);

    const homeA = (await homeARes.json()) as {
      student: { id: string };
      worlds: Array<{ id: string }>;
      dashboard?: { reviewsDueToday: number; streakAndTime: { daysLearnedThisWeek: number } };
    };
    const homeB = (await homeBRes.json()) as {
      student: { id: string };
      worlds: Array<{ id: string }>;
    };
    expect(homeA.student.id).toBe(idA);
    expect(homeA.worlds.map((w) => w.id)).toContain(worldAId);
    expect(homeA.worlds.map((w) => w.id)).not.toContain(worldBId);
    expect(homeA.dashboard?.reviewsDueToday).toBe(0);
    expect(homeA.dashboard?.streakAndTime.daysLearnedThisWeek).toBe(0);

    expect(homeB.student.id).toBe(idB);
    expect(homeB.worlds.map((w) => w.id)).toContain(worldBId);
    expect(homeB.worlds.map((w) => w.id)).not.toContain(worldAId);
  });

  it("walks a 14yo learner from open sign-up through /welcome to a first lesson item and dashboard", async () => {
    const savedMinAge = process.env.PILOT_MIN_AGE;
    const savedParentAck = process.env.PILOT_PARENT_ACK;
    const savedSignupMode = process.env.SIGNUP_MODE;
    delete process.env.PILOT_MIN_AGE;
    process.env.PILOT_PARENT_ACK = "true";
    process.env.SIGNUP_MODE = "open";

    try {
      const signupRes = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("teen14"), { birthYear: today.year - 14 }),
        ),
      );
      expect(signupRes.status).toBe(201);
      const cookie = sessionCookie(signupRes);

      const levelRes = await welcomeLevelHandler(
        post("/api/v1/welcome/level", { learnerLevel: "8" }, { cookie }),
      );
      expect(levelRes.status).toBe(200);

      const welcomeRes = await welcomeHandler(
        new Request("http://localhost/api/v1/welcome", { headers: { cookie } }),
      );
      expect(welcomeRes.status).toBe(200);
      const welcomeJson = (await welcomeRes.json()) as {
        suggestions: Array<{ courseId: string }>;
      };
      expect(welcomeJson.suggestions.length).toBeGreaterThan(0);

      const worldCreateRes = await worldsPostHandler(
        post(
          "/api/v1/worlds",
          { courseId: welcomeJson.suggestions[0]!.courseId, origin: "browsed" },
          { cookie },
        ),
      );
      expect(worldCreateRes.status).toBe(201);
      const worldId = ((await worldCreateRes.json()) as { world: { id: string } }).world.id;

      const completeRes = await welcomeCompleteHandler(
        post("/api/v1/welcome/complete", { action: "world", worldId }, { cookie }),
      );
      expect(completeRes.status).toBe(200);

      const startRes = await startSessionHandler(
        post("/api/v1/sessions/start", { mode: "learn", worldId }, { cookie }),
      );
      expect(startRes.status).toBe(201);
      const startJson = (await startRes.json()) as {
        session: { id: string };
        initialStep: { kind: string; stepSeq: number };
      };
      expect(startJson.session.id.startsWith("ses_")).toBe(true);
      expect(startJson.initialStep).toBeTruthy();
      expect(startJson.initialStep.stepSeq).toBe(1);

      const homeRes = await homeHandler(
        new Request("http://localhost/api/v1/home", { headers: { cookie } }),
      );
      expect(homeRes.status).toBe(200);
      const homeJson = (await homeRes.json()) as {
        worlds: Array<{ id: string; progress: { done: number; total: number } }>;
        dashboard?: {
          reviewsDueToday: number;
          streakAndTime: { daysLearnedThisWeek: number; lessonsFinished: number };
          achievements: { sparksTotal: number };
        };
      };
      const pickedWorld = homeJson.worlds.find((w) => w.id === worldId);
      expect(pickedWorld?.progress.done).toBe(0);
      expect(homeJson.dashboard?.reviewsDueToday).toBe(0);
      expect(homeJson.dashboard?.streakAndTime.daysLearnedThisWeek).toBe(0);
      expect(homeJson.dashboard?.achievements.sparksTotal).toBe(0);
    } finally {
      if (savedMinAge === undefined) delete process.env.PILOT_MIN_AGE;
      else process.env.PILOT_MIN_AGE = savedMinAge;
      if (savedParentAck === undefined) delete process.env.PILOT_PARENT_ACK;
      else process.env.PILOT_PARENT_ACK = savedParentAck;
      if (savedSignupMode === undefined) delete process.env.SIGNUP_MODE;
      else process.env.SIGNUP_MODE = savedSignupMode;
    }
  });

  it("allows under-13 sign-up when PILOT_MIN_AGE is unset while withholding AI opt-in and refusing typed topics", async () => {
    const savedMinAge = process.env.PILOT_MIN_AGE;
    const savedParentAck = process.env.PILOT_PARENT_ACK;
    delete process.env.PILOT_MIN_AGE;
    process.env.PILOT_PARENT_ACK = "true";

    try {
      const signupRes = await signupHandler(
        post(
          "/api/v1/auth/signup",
          adultBody(uniqueEmail("under13"), { birthYear: today.year - 12 }),
        ),
      );
      expect(signupRes.status).toBe(201);
      const cookie = sessionCookie(signupRes);

      const welcomeJson = (await (
        await welcomeHandler(
          new Request("http://localhost/api/v1/welcome", { headers: { cookie } }),
        )
      ).json()) as {
        aiAllowed: boolean;
        student: { ai: { allowed: boolean; catalogSearchOnly?: boolean } };
      };
      expect(welcomeJson.aiAllowed).toBe(false);
      expect(welcomeJson.student.ai.allowed).toBe(false);
      expect(welcomeJson.student.ai.catalogSearchOnly).toBe(true);

      const homeJson = (await (
        await homeHandler(new Request("http://localhost/api/v1/home", { headers: { cookie } }))
      ).json()) as {
        aiAllowed: boolean;
        catalogSearchOnly: boolean;
      };
      expect(homeJson.aiAllowed).toBe(false);
      expect(homeJson.catalogSearchOnly).toBe(true);

      const typedRes = await worldsPostHandler(
        post("/api/v1/worlds", { topicText: "Solar eclipses", origin: "typed" }, { cookie }),
      );
      expect(typedRes.status).toBe(403);
    } finally {
      if (savedMinAge === undefined) delete process.env.PILOT_MIN_AGE;
      else process.env.PILOT_MIN_AGE = savedMinAge;
      if (savedParentAck === undefined) delete process.env.PILOT_PARENT_ACK;
      else process.env.PILOT_PARENT_ACK = savedParentAck;
    }
  });
});
