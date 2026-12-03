import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { markClassNoticeSeen } from "@/server/classes/membership";

/** The learner has seen the one-time "no longer in your class" Home notice. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    await markClassNoticeSeen(principal.userId);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
