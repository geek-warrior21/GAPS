import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createGoogleOidcClient, GoogleOidcError } from "./oidc-client";
import type { GoogleConfig } from "./config";

const CONFIG: GoogleConfig = {
  clientId: "test-client-id.apps.googleusercontent.com",
  clientSecret: "test-client-secret",
  sessionSecret: "test-session-secret-with-at-least-32-bytes",
  redirectUri: "http://localhost:3000/api/v1/auth/google/callback",
};

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;
let localJwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = "test-key-1";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
  localJwks = createLocalJWKSet({ keys: [publicJwk] });

  const otherPair = await generateKeyPair("RS256");
  otherPrivateKey = otherPair.privateKey;
});

async function signToken(
  claims: Record<string, unknown>,
  options: {
    key?: CryptoKey;
    kid?: string;
    issuer?: string;
    audience?: string;
    expirationTime?: string | number;
  } = {},
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: options.kid ?? "test-key-1" })
    .setIssuer(options.issuer ?? "https://accounts.google.com")
    .setAudience(options.audience ?? CONFIG.clientId)
    .setSubject(typeof claims.sub === "string" ? claims.sub : "sub_123456")
    .setIssuedAt()
    .setExpirationTime(options.expirationTime ?? "5m")
    .sign(options.key ?? privateKey);
}

describe("Google OIDC client", () => {
  it("verifies a valid ID token from either accepted issuer and extracts minimal claims per R5", async () => {
    const client = createGoogleOidcClient(CONFIG, { jwks: localJwks });

    const tokenWithHttpsIssuer = await signToken({
      sub: "sub_abc",
      email: "  Riya.Sen@Example.COM ",
      email_verified: true,
      nonce: "nonce-1",
      given_name: "Riya",
      name: "Riya Sen",
      picture: "https://example.com/avatar.png",
      locale: "en-IN",
    });
    expect(await client.verifyIdToken(tokenWithHttpsIssuer, "nonce-1")).toEqual({
      sub: "sub_abc",
      email: "riya.sen@example.com",
      displayName: "Riya",
    });

    const longName = "A".repeat(80);
    const tokenFallbackName = await signToken(
      {
        sub: "sub_def",
        email: "learner@example.com",
        email_verified: true,
        nonce: "nonce-2",
        given_name: "   ",
        name: longName,
      },
      { issuer: "accounts.google.com" },
    );
    expect(await client.verifyIdToken(tokenFallbackName, "nonce-2")).toEqual({
      sub: "sub_def",
      email: "learner@example.com",
      displayName: "A".repeat(64),
    });

    const tokenNoName = await signToken({
      sub: "sub_ghi",
      email: "noname@example.com",
      email_verified: true,
      nonce: "nonce-3",
    });
    expect(await client.verifyIdToken(tokenNoName, "nonce-3")).toEqual({
      sub: "sub_ghi",
      email: "noname@example.com",
      displayName: "Learner",
    });
  });

  it("rejects wrong aud, wrong iss, expired token, bad nonce, unverified email, and foreign keys", async () => {
    const client = createGoogleOidcClient(CONFIG, { jwks: localJwks });

    const validClaims = {
      sub: "sub_123",
      email: "riya@example.com",
      email_verified: true,
      nonce: "expected-nonce",
      given_name: "Riya",
    };

    const wrongAud = await signToken(validClaims, { audience: "wrong-client-id" });
    await expect(client.verifyIdToken(wrongAud, "expected-nonce")).rejects.toThrow(GoogleOidcError);

    const wrongIss = await signToken(validClaims, { issuer: "https://evil.example.com" });
    await expect(client.verifyIdToken(wrongIss, "expected-nonce")).rejects.toThrow(GoogleOidcError);

    const pastExp = Math.floor(Date.now() / 1000) - 120;
    const expired = await signToken(validClaims, { expirationTime: pastExp });
    await expect(client.verifyIdToken(expired, "expected-nonce")).rejects.toThrow(GoogleOidcError);

    const badNonce = await signToken({ ...validClaims, nonce: "different-nonce" });
    await expect(client.verifyIdToken(badNonce, "expected-nonce")).rejects.toMatchObject({
      reasonCode: "NONCE_MISMATCH",
    });

    const unverifiedEmail = await signToken({ ...validClaims, email_verified: false });
    await expect(client.verifyIdToken(unverifiedEmail, "expected-nonce")).rejects.toMatchObject({
      reasonCode: "EMAIL_NOT_VERIFIED",
    });

    const longSub = await signToken({ ...validClaims, sub: "s".repeat(256) });
    await expect(client.verifyIdToken(longSub, "expected-nonce")).rejects.toMatchObject({
      reasonCode: "INVALID_SUB",
    });

    const otherKeyToken = await signToken(validClaims, { key: otherPrivateKey });
    await expect(client.verifyIdToken(otherKeyToken, "expected-nonce")).rejects.toThrow(
      GoogleOidcError,
    );
  });

  it("exchanges authorization code with PKCE verifier and rejects failed responses", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ id_token: "id-tok-123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const client = createGoogleOidcClient(CONFIG, { jwks: localJwks, fetchFn: fetchMock });
    const exchanged = await client.exchangeCode("auth-code-1", "verifier-xyz");
    expect(exchanged).toEqual({ idToken: "id-tok-123" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(init?.method).toBe("POST");
    const sent = new URLSearchParams(String(init?.body));
    expect(sent.get("code")).toBe("auth-code-1");
    expect(sent.get("code_verifier")).toBe("verifier-xyz");
    expect(sent.get("grant_type")).toBe("authorization_code");
    expect(sent.get("client_id")).toBe(CONFIG.clientId);
    expect(sent.get("client_secret")).toBe(CONFIG.clientSecret);
    expect(sent.get("redirect_uri")).toBe(CONFIG.redirectUri);

    fetchMock.mockResolvedValueOnce(new Response("bad", { status: 400 }));
    await expect(client.exchangeCode("auth-code-1", "verifier-xyz")).rejects.toMatchObject({
      reasonCode: "TOKEN_EXCHANGE_HTTP_ERROR",
    });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
    await expect(client.exchangeCode("auth-code-1", "verifier-xyz")).rejects.toMatchObject({
      reasonCode: "MISSING_ID_TOKEN",
    });
  });
});
