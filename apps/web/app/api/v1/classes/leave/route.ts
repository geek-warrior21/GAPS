import { NextResponse } from "next/server";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { leaveClass } from "@/server/classes/membership";
import { log } from "@/server/log";

/** A self-joined learner leaves their class. Their worlds, progress and Sparks stay. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    await leaveClass(principal.userId);
    log.info("classes.leave", { outcome: "left" });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
