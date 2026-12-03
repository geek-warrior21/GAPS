import { describe, expect, it } from "vitest";
import { createMockGoogleOidcClient, isMockGoogleOidcAllowed } from "./mock-oidc";

const code = (claims: Record<string, string>) =>
  `e2e.${Buffer.from(JSON.stringify(claims), "utf8").toString("base64url")}`;

describe("mock Google OIDC (browser tests only)", () => {
  it("is allowed only on the local browser-test harness or a dev server with dev tools on", () => {
    const harness = {
      NODE_ENV: "production",
      PLAYWRIGHT_TEST: "1",
      APP_BASE_URL: "http://127.0.0.1:3100",
    };
    expect(isMockGoogleOidcAllowed({ ...harness, GOOGLE_OIDC_MOCK: "1" })).toBe(true);
    expect(isMockGoogleOidcAllowed(harness)).toBe(false);
    expect(
      isMockGoogleOidcAllowed({
        ...harness,
        GOOGLE_OIDC_MOCK: "1",
        APP_BASE_URL: "https://gaps.example.org",
      }),
    ).toBe(false);
    expect(isMockGoogleOidcAllowed({ NODE_ENV: "production", GOOGLE_OIDC_MOCK: "1" })).toBe(false);
    expect(
      isMockGoogleOidcAllowed({
        NODE_ENV: "development",
        DEV_TOOLS_ENABLED: "true",
        GOOGLE_OIDC_MOCK: "1",
      }),
    ).toBe(true);
    expect(
      isMockGoogleOidcAllowed({
        NODE_ENV: "production",
        DEV_TOOLS_ENABLED: "true",
        GOOGLE_OIDC_MOCK: "1",
      }),
    ).toBe(false);
  });

  it("checks the nonce and refuses anything that is not a mock code", async () => {
    const client = createMockGoogleOidcClient();
    const good = code({ sub: "s1", email: "A@Example.test", name: "Asha", nonce: "n1" });
    const { idToken } = await client.exchangeCode(good, "verifier");
    await expect(client.verifyIdToken(idToken, "n1")).resolves.toEqual({
      sub: "s1",
      email: "a@example.test",
      displayName: "Asha",
    });
    await expect(client.verifyIdToken(idToken, "other")).rejects.toMatchObject({
      reasonCode: "NONCE_MISMATCH",
    });
    await expect(client.exchangeCode("real-google-code", "v")).rejects.toMatchObject({
      reasonCode: "MOCK_CODE_INVALID",
    });
  });
});
