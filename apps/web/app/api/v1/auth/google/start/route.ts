import { NextResponse } from "next/server";
import { GoogleStartRequestSchema, type GoogleStartResponse } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { startGoogleAuth } from "@/server/auth/google/service";
import { isGoogleSignInEnabled } from "@/server/auth/google/config";
import { assertSameOrigin } from "@/server/auth/origin";
import { checkSignupPass } from "@/server/auth/signup-pass";
import { enforceRateLimit, googleStartLimiter } from "@/server/auth/rate-limit";
import { AuthError } from "@/server/auth/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    if (!isGoogleSignInEnabled()) {
      throw new AuthError("Not found", 404, "NOT_FOUND");
    }
    assertSameOrigin(req);
    enforceRateLimit(googleStartLimiter, req);

    const body: unknown = await req.json().catch(() => {
      throw new AuthError("Request body must be JSON.", 400, "VALIDATION_ERROR");
    });

    // Session 10: invite-only sign-up says "you need a code" before leaving for Google.
    const parsed = GoogleStartRequestSchema.safeParse(body);
    if (parsed.success && parsed.data.intent === "signup") {
      await checkSignupPass(getDb(), parsed.data.inviteCode, new Date());
    }
    const result = startGoogleAuth(body);
    const payload: GoogleStartResponse = { url: result.url };
    const response = NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
    for (const cookie of result.setCookies) {
      response.headers.append("Set-Cookie", cookie);
    }
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
