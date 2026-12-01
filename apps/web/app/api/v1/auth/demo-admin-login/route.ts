import { NextResponse } from "next/server";
import { DEMO_ADMIN_TOTP_SECRET, eq, getDb, totpCodeForStep, totpStepAt, users } from "@gaps/db";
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
    // Development only: the demo admin's code comes from its fixed dev secret, through the same
    // TOTP check as every staff sign-in. Clearing the last-used step lets a developer click twice
    // within one 30-second window; real sign-ins keep replay protection.
    const db = getDb();
    await db.update(users).set({ totpLastStep: null }).where(eq(users.email, "admin@demo.gaps"));
    const result = await loginStaff(
      {
        email: "admin@demo.gaps",
        password: "AdminDemo2026!",
        totp: totpCodeForStep(DEMO_ADMIN_TOTP_SECRET, totpStepAt(Date.now())),
      },
      db,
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
