import { NextResponse } from "next/server";
import { SignupRequestSchema, type LearnerAuthResponse } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { AuthError } from "@/server/auth/service";
import { signupLearner } from "@/server/auth/learner";
import { assertSameOrigin } from "@/server/auth/origin";
import {
  enforceAccountRateLimit,
  enforceRateLimit,
  signupAccountLimiter,
  signupLimiter,
} from "@/server/auth/rate-limit";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    enforceRateLimit(signupLimiter, req);
    const body: unknown = await req.json().catch(() => {
      throw new AuthError("Request body must be JSON.", 400, "VALIDATION_ERROR");
    });
    const parsed = SignupRequestSchema.parse(body);
    enforceAccountRateLimit(signupAccountLimiter, parsed.email);
    const result = await signupLearner(parsed);

    // The session token travels only in the httpOnly cookie, never in the body.
    const payload: LearnerAuthResponse = { user: result.user };
    const response = NextResponse.json(payload, { status: 201 });
    response.headers.set("Set-Cookie", result.cookieHeader);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
