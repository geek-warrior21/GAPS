import { SERVER_ERRORS } from "../server-errors";
import { getAppBaseUrl } from "../env";
import { AuthError } from "./service";

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Refuses state-changing requests sent by another site. Browsers always send Origin on
 * cross-site POSTs; requests without it (server-to-server, tests) are allowed and still need
 * valid credentials or a session.
 */
export function assertSameOrigin(req: Request, appBaseUrl: string = getAppBaseUrl()): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const allowed = new Set([originOf(req.url), originOf(appBaseUrl)].filter(Boolean));
  if (!allowed.has(origin)) {
    throw new AuthError(SERVER_ERRORS.otherSiteRequest, 403, "ORIGIN_NOT_ALLOWED");
  }
}
