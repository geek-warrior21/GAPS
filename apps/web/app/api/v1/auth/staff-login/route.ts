import { NextResponse } from "next/server";
import { StaffLoginRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import {
  enforceAccountRateLimit,
  enforceRateLimit,
  staffLoginAccountLimiter,
  staffLoginLimiter,
} from "@/server/auth/rate-limit";
import { loginStaff, StaffTotpEnrolmentRequired } from "@/server/auth/service";

/** Teacher and staff sign-in (SPEC §11): email + password, plus a TOTP code for staff admins. */
export async function POST(req: Request) {
  try {
    enforceRateLimit(staffLoginLimiter, req);
    const body: unknown = await req.json();
    const parsed = StaffLoginRequestSchema.parse(body);
    enforceAccountRateLimit(staffLoginAccountLimiter, parsed.email);
    const result = await loginStaff(parsed);

    const response = NextResponse.json({
      user: result.user,
      sessionToken: result.sessionToken,
      redirectTo: result.redirectTo,
    });
    response.headers.set("Set-Cookie", result.cookieHeader);
    return response;
  } catch (err) {
    // First sign-in: the secret goes only to someone who just gave the right password.
    if (err instanceof StaffTotpEnrolmentRequired) {
      return NextResponse.json(
        {
          error: { code: err.code, message: err.message },
          enrolment: { secret: err.secret, otpauthUri: err.otpauthUri },
        },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    return errorResponse(err);
  }
}
