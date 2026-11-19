import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { AuthError, loginStaff } from "@/server/auth/service";
import { areDevToolsEnabled, isProductionRuntime, runtimeEnv } from "@/server/runtime-policy";

export const dynamic = "force-dynamic";

/**
 * Convenience developer shortcut for the local preview environment.
 * Server-enforced: answers 404 in production or when developer tools are disabled.
 * Holds credentials server-side so they are never bundled into the client build.
 */
export async function GET() {
  const env = runtimeEnv();
  if (isProductionRuntime(env) || !areDevToolsEnabled(env)) {
    return errorResponse(new AuthError("Not found", 404, "NOT_FOUND"));
  }
  return NextResponse.json({ available: true });
}

export async function POST() {
  const env = runtimeEnv();
  if (isProductionRuntime(env) || !areDevToolsEnabled(env)) {
    return errorResponse(new AuthError("Not found", 404, "NOT_FOUND"));
  }

  try {
    const result = await loginStaff(
      {
        email: "admin@demo.gaps",
        password: "AdminDemo2026!",
      },
      undefined,
      env,
    );

    const response = NextResponse.json({
      user: result.user,
      sessionToken: result.sessionToken,
    });
    response.headers.set("Set-Cookie", result.cookieHeader);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
