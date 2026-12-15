import { NextResponse } from "next/server";
import { DisputeItemRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { reportItemFromQueue } from "@/server/intel/class-approval";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

/** E1.4: a class teacher reports the AI-made item behind a review queue entry. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const body = DisputeItemRequestSchema.parse(await req.json().catch(() => ({})));
    const result = await reportItemFromQueue(principal, id, body.reason, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
