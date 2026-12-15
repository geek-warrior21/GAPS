import { NextResponse } from "next/server";
import { ResolveFlagRequestSchema } from "@gaps/contracts";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { assertSameOrigin } from "@/server/auth/origin";
import { resolveTeacherFlag } from "@/server/teacher/service";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    assertSameOrigin(req);
    const { id } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const body: unknown = await req.json().catch(() => ({}));
    const parsed = ResolveFlagRequestSchema.parse(body ?? {});
    const flag = await resolveTeacherFlag(principal, id, parsed, getDb());
    return NextResponse.json({ flag });
  } catch (err) {
    return errorResponse(err);
  }
}
