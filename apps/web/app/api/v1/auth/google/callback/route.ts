import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { extractOAuthCookie } from "@/server/auth/google/oauth-state";
import { completeGoogleAuth, type GoogleServiceDeps } from "@/server/auth/google/service";
import { AuthError } from "@/server/auth/service";

export const dynamic = "force-dynamic";

async function handleCallback(req: Request, deps?: GoogleServiceDeps): Promise<NextResponse> {
  const url = new URL(req.url);
  const cookieValue = extractOAuthCookie(req);
  const result = await completeGoogleAuth(url.searchParams, cookieValue, deps);
  if (!result) {
    return errorResponse(new AuthError("Not found", 404, "NOT_FOUND"));
  }

  const headers = new Headers({
    Location: result.redirectTo,
    "Cache-Control": "no-store",
  });
  for (const cookie of result.setCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new NextResponse(null, { status: 303, headers });
}

export async function GET(req: Request) {
  return handleCallback(req);
}
