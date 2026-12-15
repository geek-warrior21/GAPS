import { NextResponse } from "next/server";
import { getDb } from "@gaps/db";
import { errorResponse } from "@/server/api";
import { requirePrincipal } from "@/server/auth/guard";
import { getTeacherCohortOverview } from "@/server/teacher/service";
import { isSchoolFeaturesEnabled, schoolFeatureNotFoundResponse } from "@/server/runtime-policy";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSchoolFeaturesEnabled()) return schoolFeatureNotFoundResponse();
  try {
    const { id } = await params;
    const principal = await requirePrincipal(req, ["teacher", "staff_admin"]);
    const result = await getTeacherCohortOverview(principal, id, getDb());
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
