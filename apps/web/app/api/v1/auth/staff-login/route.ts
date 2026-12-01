import { NextResponse } from "next/server";
import { StaffLoginRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { enforceRateLimit, staffLoginLimiter } from "@/server/auth/rate-limit";
import { loginStaff } from "@/server/auth/service";

/** Teacher and staff sign-in (SPEC §11): email + password, plus a TOTP code for staff admins. */
export async function POST(req: Request) {
  try {
    enforceRateLimit(staffLoginLimiter, req);
    const body: unknown = await req.json();
    const parsed = StaffLoginRequestSchema.parse(body);
    const result = await loginStaff(parsed);

    const response = NextResponse.json({
      user: result.user,
      sessionToken: result.sessionToken,
      redirectTo: result.redirectTo,
    });
    response.headers.set("Set-Cookie", result.cookieHeader);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
