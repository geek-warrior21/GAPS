import { areDevToolsEnabled, isLocalBrowserTestHarness } from "../../runtime-policy";
import { GoogleOidcError, type GoogleOidcClient, type GoogleVerifiedClaims } from "./oidc-client";

/**
 * Browser-test stand-in for Google's token and key endpoints. It is used only when
 * `GOOGLE_OIDC_MOCK=1` AND the process is the local browser-test harness (production build on a
 * loopback APP_BASE_URL with PLAYWRIGHT_TEST=1) or a development server with developer tools on.
 * A deployed app never accepts these codes.
 *
 * The "authorization code" is `e2e.<base64url JSON {sub, email, name, nonce}>`, made by the test's
 * stub of Google's consent page. The nonce must match the one sealed in the OAuth state cookie.
 */
export const MOCK_GOOGLE_CODE_PREFIX = "e2e.";

type Env = Readonly<Record<string, string | undefined>>;

export function isMockGoogleOidcAllowed(env: Env = process.env): boolean {
  if (env.GOOGLE_OIDC_MOCK !== "1") return false;
  return isLocalBrowserTestHarness(env) || areDevToolsEnabled(env);
}

interface MockClaims {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly nonce: string;
}

function parseMockCode(code: string): MockClaims {
  if (!code.startsWith(MOCK_GOOGLE_CODE_PREFIX)) {
    throw new GoogleOidcError("Not a mock code", "MOCK_CODE_INVALID");
  }
  try {
    const json: unknown = JSON.parse(
      Buffer.from(code.slice(MOCK_GOOGLE_CODE_PREFIX.length), "base64url").toString("utf8"),
    );
    const c = json as Partial<MockClaims>;
    if (
      typeof c.sub === "string" &&
      typeof c.email === "string" &&
      typeof c.name === "string" &&
      typeof c.nonce === "string" &&
      c.sub.length > 0 &&
      c.sub.length <= 255
    ) {
      return { sub: c.sub, email: c.email.trim().toLowerCase(), name: c.name, nonce: c.nonce };
    }
  } catch {
    // fall through
  }
  throw new GoogleOidcError("Mock code unreadable", "MOCK_CODE_INVALID");
}

export function createMockGoogleOidcClient(): GoogleOidcClient {
  return {
    async exchangeCode(code: string) {
      parseMockCode(code);
      return { idToken: code };
    },
    async verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleVerifiedClaims> {
      const claims = parseMockCode(idToken);
      if (claims.nonce !== expectedNonce) {
        throw new GoogleOidcError("Nonce mismatch", "NONCE_MISMATCH");
      }
      return { sub: claims.sub, email: claims.email, displayName: claims.name.slice(0, 64) };
    },
  };
}
