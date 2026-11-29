import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { log } from "../../log";
import {
  getGoogleConfig,
  googleRedirectUri,
  isGoogleSignInEnabled,
  resetGoogleConfigWarningForTests,
} from "./config";
import {
  buildClearOAuthStateCookie,
  buildOAuthStateCookie,
  extractOAuthCookie,
  generateOAuthSecrets,
  sealOAuthState,
  unsealOAuthState,
  type OAuthStatePayload,
} from "./oauth-state";

const TEST_SECRET = "a-very-secret-test-key-at-least-32-bytes";
const OTHER_SECRET = "another-secret-test-key-at-least-32b";

const ENV_KEYS = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "SESSION_SECRET",
  "APP_BASE_URL",
  "COOKIE_INSECURE",
  "PLAYWRIGHT_TEST",
] as const;

const savedEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

afterEach(() => {
  for (const key of ENV_KEYS) {
    const val = savedEnv[key];
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
  resetGoogleConfigWarningForTests();
  vi.restoreAllMocks();
});

describe("Google OAuth configuration", () => {
  it("stays disabled by default when client credentials are absent", () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    process.env.SESSION_SECRET = TEST_SECRET;

    expect(isGoogleSignInEnabled()).toBe(false);
    expect(getGoogleConfig()).toBeNull();
  });

  it("treats missing or short SESSION_SECRET as disabled and logs one warning without leaking it", () => {
    process.env.GOOGLE_CLIENT_ID = "client-123";
    process.env.GOOGLE_CLIENT_SECRET = "secret-456";
    process.env.SESSION_SECRET = "short-secret-value";

    const warnSpy = vi.spyOn(log, "warn").mockImplementation(() => {});

    expect(isGoogleSignInEnabled()).toBe(false);
    expect(getGoogleConfig()).toBeNull();
    expect(isGoogleSignInEnabled()).toBe(false);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warnSpy.mock.calls[0]);
    expect(logged).not.toContain("short-secret-value");
    expect(logged).not.toContain("secret-456");
  });

  it("builds the canonical callback URI from APP_BASE_URL when enabled", () => {
    process.env.GOOGLE_CLIENT_ID = "client-123";
    process.env.GOOGLE_CLIENT_SECRET = "secret-456";
    process.env.SESSION_SECRET = TEST_SECRET;
    process.env.APP_BASE_URL = "http://localhost:3000/";

    expect(googleRedirectUri()).toBe("http://localhost:3000/api/v1/auth/google/callback");
    expect(getGoogleConfig()).toEqual({
      clientId: "client-123",
      clientSecret: "secret-456",
      sessionSecret: TEST_SECRET,
      redirectUri: "http://localhost:3000/api/v1/auth/google/callback",
    });
  });
});

describe("Google OAuth sealed state cookie", () => {
  const basePayload: OAuthStatePayload = {
    v: 1,
    state: "state-token-value",
    codeVerifier: "verifier-value",
    nonce: "nonce-value",
    intent: "signup",
    birth: { year: 1997, month: 5, day: 18 },
    deviceKind: "shared",
    issuedAt: 1_700_000_000_000,
  };

  it("round-trips sealed state payloads and validates PKCE S256 generation", () => {
    const sealed = sealOAuthState(basePayload, TEST_SECRET);
    const unsealed = unsealOAuthState(sealed, TEST_SECRET, basePayload.issuedAt + 30_000);
    expect(unsealed).toEqual(basePayload);

    const secrets = generateOAuthSecrets();
    const expectedChallenge = createHash("sha256")
      .update(secrets.codeVerifier, "ascii")
      .digest("base64url");
    expect(secrets.codeChallenge).toBe(expectedChallenge);
    expect(secrets.state).not.toBe(secrets.nonce);
    expect(secrets.nonce).not.toBe(secrets.codeVerifier);
  });

  it("rejects tampered, wrong-key, malformed, and expired state cookies", () => {
    const sealed = sealOAuthState(basePayload, TEST_SECRET);
    const now = basePayload.issuedAt + 1000;

    // Tampered ciphertext character
    const mid = Math.floor(sealed.length / 2);
    const flipped = sealed[mid] === "A" ? "B" : "A";
    const tampered = `${sealed.slice(0, mid)}${flipped}${sealed.slice(mid + 1)}`;
    expect(unsealOAuthState(tampered, TEST_SECRET, now)).toBeNull();

    // Wrong key
    expect(unsealOAuthState(sealed, OTHER_SECRET, now)).toBeNull();

    // Malformed strings
    expect(unsealOAuthState("", TEST_SECRET, now)).toBeNull();
    expect(unsealOAuthState("not valid base64!", TEST_SECRET, now)).toBeNull();
    expect(unsealOAuthState("abcd", TEST_SECRET, now)).toBeNull();

    // Expired after 10 minutes
    expect(unsealOAuthState(sealed, TEST_SECRET, basePayload.issuedAt + 600_000)).toEqual(
      basePayload,
    );
    expect(unsealOAuthState(sealed, TEST_SECRET, basePayload.issuedAt + 600_001)).toBeNull();
  });

  it("formats HttpOnly SameSite=Lax path-scoped cookies and extracts them from requests", () => {
    const setCookie = buildOAuthStateCookie("sealed_abc");
    expect(setCookie).toContain("gaps_oauth=sealed_abc");
    expect(setCookie).toContain("Path=/api/v1/auth/google");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Max-Age=600");

    const cleared = buildClearOAuthStateCookie();
    expect(cleared).toContain("gaps_oauth=;");
    expect(cleared).toContain("Path=/api/v1/auth/google");
    expect(cleared).toContain("Max-Age=0");

    const req = new Request("http://localhost/api/v1/auth/google/callback", {
      headers: { cookie: "other=1; gaps_oauth=sealed_abc; gaps_session=xyz" },
    });
    expect(extractOAuthCookie(req)).toBe("sealed_abc");
  });
});
