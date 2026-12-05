import { NextResponse } from "next/server";
import { AccountDeleteRequestSchema } from "@gaps/contracts";
import { requestSelfDeletion } from "@/server/account/deletion";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { buildClearCookie } from "@/server/auth/service";

/**
 * G3 (E4.3): a self-signed-up learner with a password deletes their own account by typing DELETE.
 * The account enters the 72-hour cool-down, every session is revoked and the cookie is cleared.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    const body = AccountDeleteRequestSchema.parse(await req.json().catch(() => null));
    const result = await requestSelfDeletion(principal.userId, {
      kind: "typed",
      text: body.confirmText,
    });
    const response = NextResponse.json({
      deletionScheduledFor: result.deletionScheduledFor.toISOString(),
    });
    response.headers.append("Set-Cookie", buildClearCookie());
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
