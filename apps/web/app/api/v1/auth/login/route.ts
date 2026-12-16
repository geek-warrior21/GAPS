import { NextResponse } from "next/server";
import { LearnerLoginRequestSchema, type LearnerAuthResponse } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { AuthError } from "@/server/auth/service";
import { loginLearner } from "@/server/auth/learner";
import { assertSameOrigin } from "@/server/auth/origin";
import {
  enforceAccountRateLimit,
  enforceRateLimit,
  learnerLoginAccountLimiter,
  learnerLoginLimiter,
} from "@/server/auth/rate-limit";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    enforceRateLimit(learnerLoginLimiter, req);
    const body: unknown = await req.json().catch(() => {
      throw new AuthError("Request body must be JSON.", 400, "VALIDATION_ERROR");
    });
    const parsed = LearnerLoginRequestSchema.parse(body);
    enforceAccountRateLimit(learnerLoginAccountLimiter, parsed.email);
    const result = await loginLearner(parsed);

    // The session token travels only in the httpOnly cookie, never in the body.
    const payload: LearnerAuthResponse = { user: result.user };
    const response = NextResponse.json(payload);
    response.headers.set("Set-Cookie", result.cookieHeader);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
