import { NextResponse } from "next/server";
import { AcceptLegalRequestSchema } from "@gaps/contracts";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { acceptStudentLegalVersions } from "@/server/auth/learner";
import { assertSameOrigin } from "@/server/auth/origin";

export const dynamic = "force-dynamic";

/** POST /api/v1/me/legal-accept: records acceptance of bumped privacy/terms versions. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const principal = await requirePrincipal(req, ["student"]);
    const body: unknown = await req.json().catch(() => null);
    const parsed = AcceptLegalRequestSchema.parse(body);
    const legal = await acceptStudentLegalVersions(principal.userId, parsed);
    return NextResponse.json({ legal }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
