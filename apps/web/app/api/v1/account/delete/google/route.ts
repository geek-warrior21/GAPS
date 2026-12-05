import { NextResponse } from "next/server";
import type { GoogleStartResponse } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { getSelfDeletionEligibility } from "@/server/account/deletion";
import { isGoogleSignInEnabled } from "@/server/auth/google/config";
import { startGoogleDeleteConfirmation } from "@/server/auth/google/service";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { enforceRateLimit, googleStartLimiter } from "@/server/auth/rate-limit";
import { AuthError } from "@/server/auth/service";

export const dynamic = "force-dynamic";

/**
 * G3 (E4.3): a Google-only learner confirms deletion by signing in with Google again. Returns the
 * Google URL; the callback deletes only when the Google identity is this learner's.
 */
export async function POST(req: Request) {
  try {
    if (!isGoogleSignInEnabled()) {
      throw new AuthError("Not found", 404, "NOT_FOUND");
    }
    assertSameOrigin(req);
    enforceRateLimit(googleStartLimiter, req);
    const principal = await requirePrincipal(req, ["student"]);
    const eligibility = await getSelfDeletionEligibility(principal.userId);
    if (!eligibility.allowed || eligibility.method !== "google_reauth") {
      throw new AuthError(
        "This account can't be deleted this way.",
        403,
        "SELF_DELETE_NOT_ALLOWED",
      );
    }
    const result = startGoogleDeleteConfirmation(principal.userId);
    const payload: GoogleStartResponse = { url: result.url };
    const response = NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
    for (const cookie of result.setCookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
